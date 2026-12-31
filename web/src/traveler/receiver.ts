/**
 * The photo side of a traveler session (docs/web/plan.md "Traveler flow", docs/mobile/requester.md
 * "processPhoto"), plugged into the requester store as its Receiver. One photo at a time: ledger
 * check, download URL, fetch the bytes from R2, decode check, show it as not saved yet. Save (the
 * traveler's tap) shares or downloads the photos; only then are they marked saved in the ledger and
 * acknowledged (owner decision 3). An ack is retried until it gets through and never saves twice.
 * The bytes stay in memory; after a reload the photos not acknowledged are fetched again. Delete
 * (instead of Save) drops a photo not saved yet and acknowledges it, which deletes it on the server.
 */
import { signal, type Signal } from '@angular/core';
import { ApiError, type ApiClient, type ApiErrorCode, type PendingPhoto } from '../core/api';
import { backoffMs } from '../core/realtime';
import type { PhotoLedger } from './photoLedger';
import type { SavePhoto, SaveResult } from './photoSaver';
import type { Cancel, Receiver, ReceiverContext } from './requesterStore';

/** arriving: known, not shown yet (the grid's Arriving tile); ready: shown, not saved yet. */
export type ReceivedStatus = 'arriving' | 'ready' | 'saved';

export interface ReceivedPhoto {
  photoId: string;
  status: ReceivedStatus;
  /** An object URL for the grid once the photo is shown. */
  url: string | null;
}

export interface ReceiverState {
  /** In the order they became known. */
  photos: readonly ReceivedPhoto[];
  /** Saved in this session, also those saved before a reload (no longer in the grid). */
  savedCount: number;
  saving: boolean;
  /** The last Save; `cancelled` or `failed` shows "Not saved yet". */
  lastSave: SaveResult | null;
}

/**
 * Which Stop sheet (design, owner 2026-12-26): arriving ("Photos are still arriving") while the
 * helper uploads, or with no answer in 3 s (uploading null); taking ("Stop the session?") while the
 * helper is connected and nothing uploads; none once the helper finished and nothing uploads.
 */
export interface StopCheck {
  kind: 'arriving' | 'taking' | 'none';
  uploading: number | null;
}

export interface PhotoReceiverDeps {
  context: ReceiverContext;
  api: Pick<ApiClient, 'downloadUrl' | 'ack' | 'pendingPhotos'>;
  ledger: PhotoLedger;
  saver: { save(photos: readonly SavePhoto[]): Promise<SaveResult> };
  fetchPhoto(url: string): Promise<Blob>;
  decodes(blob: Blob): Promise<boolean>;
  createObjectUrl(blob: Blob): string;
  revokeObjectUrl(url: string): void;
  schedule?: (run: () => void, ms: number) => Cancel;
}

/** A photo failing this many times in a row waits for the next listing (snapshot or photo.ready). */
export const DOWNLOAD_ROUNDS = 5;
export const STOP_CHECK_TIMEOUT_MS = 3000;

/** The photo or the session is gone for this token: retrying cannot help. */
const FINAL_CODES: readonly ApiErrorCode[] = [
  'NOT_FOUND',
  'UNAUTHORIZED',
  'SESSION_GONE',
  'INVALID_REQUEST',
];

interface Entry {
  photoId: string;
  status: ReceivedStatus;
  blob: Blob | null;
  url: string | null;
  failures: number;
}

export class PhotoReceiver implements Receiver {
  private readonly current = signal<Readonly<ReceiverState>>({
    photos: [],
    savedCount: 0,
    saving: false,
    lastSave: null,
  });
  readonly state: Signal<Readonly<ReceiverState>> = this.current.asReadonly();

  private readonly entries = new Map<string, Entry>();
  private readonly queue: string[] = [];
  private readonly acks = new Set<string>();
  private readonly timers = new Set<() => void>();
  private downloading = false;
  private acking = false;
  private closed = false;
  private saving = false;
  private lastSave: SaveResult | null = null;
  /** From close on: the ledger is cleared with the session, so the count is kept here. */
  private savedAtClose: number | null = null;
  private readonly schedule: (run: () => void, ms: number) => Cancel;

  constructor(private readonly deps: PhotoReceiverDeps) {
    this.schedule =
      deps.schedule ??
      ((run, ms) => {
        const id = setTimeout(run, ms);
        return () => {
          clearTimeout(id);
        };
      });
    // Saved before a reload, ack not answered: acknowledge, never save again.
    for (const photoId of deps.ledger.unacknowledged()) this.acks.add(photoId);
    this.publish();
    void this.ackLoop();
  }

  // Receiver

  photoReady(photoId: string): void {
    this.want(photoId);
  }

  applyPending(photos: readonly PendingPhoto[]): void {
    for (const photo of photos) this.want(photo.photoId);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.savedAtClose = this.deps.ledger.savedCount();
    this.queue.length = 0;
    this.acks.clear();
    for (const stop of [...this.timers]) stop();
    this.timers.clear();
  }

  savedCount(): number {
    return this.savedAtClose ?? this.deps.ledger.savedCount();
  }

  // For the screens

  /**
   * Save every shown photo not saved yet, or the ones named. Call it straight from the tap: the
   * share sheet opens before the first await.
   */
  async save(photoIds?: readonly string[]): Promise<SaveResult> {
    if (this.saving) return 'cancelled';
    const chosen = [...this.entries.values()].filter(
      (e): e is Entry & { blob: Blob } =>
        e.status === 'ready' && e.blob !== null && (!photoIds || photoIds.includes(e.photoId)),
    );
    if (chosen.length === 0) return 'saved';
    this.saving = true;
    const pending = this.deps.saver.save(chosen.map((e) => ({ photoId: e.photoId, blob: e.blob })));
    this.publish();
    let result: SaveResult;
    try {
      result = await pending;
    } catch {
      result = 'failed';
    }
    this.saving = false;
    this.lastSave = result;
    if (result === 'saved') {
      for (const entry of chosen) {
        entry.status = 'saved';
        if (this.closed) {
          // Saved on the summary: the session is over, so nothing to acknowledge.
          this.savedAtClose = (this.savedAtClose ?? 0) + 1;
          continue;
        }
        this.deps.ledger.markSaved(entry.photoId);
        this.acks.add(entry.photoId);
      }
      void this.ackLoop();
    }
    this.publish();
    return result;
  }

  /**
   * Delete a shown photo not saved yet: gone from the grid and memory, and acknowledged so the
   * server deletes it. On the summary the session is over: only the bytes here go (the server's
   * 48 hour clean-up takes the rest). Not while a Save runs (the photo may be in it).
   */
  deletePhoto(photoId: string): void {
    const entry = this.entries.get(photoId);
    if (this.saving || entry?.status !== 'ready') return;
    if (entry.url) this.deps.revokeObjectUrl(entry.url);
    this.entries.delete(photoId);
    if (!this.closed) {
      this.deps.ledger.markDeleting(photoId);
      this.acks.add(photoId);
      void this.ackLoop();
    }
    this.publish();
  }

  /** Before the Stop sheet: what the helper is still doing (docs/mobile/requester.md). */
  async stopCheck(): Promise<StopCheck> {
    const { sessionId, token } = this.deps.context;
    let answer;
    try {
      answer = await Promise.race([
        this.deps.api.pendingPhotos(sessionId, token),
        this.wait(STOP_CHECK_TIMEOUT_MS).then(() => null),
      ]);
    } catch {
      answer = null;
    }
    if (!answer) return { kind: 'arriving', uploading: null };
    this.applyPending(answer.photos);
    if (answer.uploading > 0) return { kind: 'arriving', uploading: answer.uploading };
    return { kind: answer.state === 'claimed' ? 'taking' : 'none', uploading: 0 };
  }

  /** Done on the summary, or a new session: stop the work and free the photos' memory. */
  dispose(): void {
    this.close();
    for (const entry of this.entries.values()) {
      if (entry.url) this.deps.revokeObjectUrl(entry.url);
      entry.url = null;
      entry.blob = null;
    }
    this.entries.clear();
    this.publish();
  }

  // Private

  private want(photoId: string): void {
    if (this.closed) return;
    const status = this.deps.ledger.status(photoId);
    if (status === 'acknowledged' || status === 'deleted') return;
    if (status === 'saved' || status === 'deleting') {
      this.acks.add(photoId);
      void this.ackLoop();
      return;
    }
    if (this.entries.has(photoId)) return;
    this.entries.set(photoId, { photoId, status: 'arriving', blob: null, url: null, failures: 0 });
    this.queue.push(photoId);
    this.publish();
    void this.downloadLoop();
  }

  private async downloadLoop(): Promise<void> {
    if (this.downloading) return;
    this.downloading = true;
    try {
      for (let photoId = this.queue.shift(); photoId; photoId = this.queue.shift()) {
        const entry = this.entries.get(photoId);
        if (!entry || entry.status !== 'arriving') continue;
        const outcome = await this.fetchOne(photoId);
        if (this.closed) return;
        if (outcome instanceof Blob) this.show(entry, outcome);
        else if (outcome === 'drop') this.drop(entry);
        else this.retryLater(entry);
      }
    } finally {
      this.downloading = false;
    }
  }

  /** Steps 2 to 4. A failure leaves the photo pending on the server. */
  private async fetchOne(photoId: string): Promise<Blob | 'retry' | 'drop'> {
    let url: string;
    try {
      url = (await this.deps.api.downloadUrl(photoId, this.deps.context.token)).url;
    } catch (error) {
      return error instanceof ApiError && FINAL_CODES.includes(error.code) ? 'drop' : 'retry';
    }
    let blob: Blob;
    try {
      blob = await this.deps.fetchPhoto(url);
    } catch {
      return 'retry';
    }
    return (await this.deps.decodes(blob)) ? blob : 'retry';
  }

  private show(entry: Entry, blob: Blob): void {
    entry.blob = blob;
    entry.url = this.deps.createObjectUrl(blob);
    entry.status = 'ready';
    entry.failures = 0;
    this.publish();
    this.deps.context.photoShown();
  }

  /** Not shown and not acknowledged; the next listing that names it tries again. */
  private drop(entry: Entry): void {
    this.entries.delete(entry.photoId);
    this.publish();
  }

  private retryLater(entry: Entry): void {
    entry.failures += 1;
    if (entry.failures >= DOWNLOAD_ROUNDS) {
      this.drop(entry);
      return;
    }
    this.later(
      () => {
        if (this.entries.get(entry.photoId) !== entry || entry.status !== 'arriving') return;
        this.queue.push(entry.photoId);
        void this.downloadLoop();
      },
      backoffMs(entry.failures - 1),
    );
  }

  /** Step 7: one ack at a time, retried with the realtime backoff while the page is open. */
  private async ackLoop(): Promise<void> {
    if (this.acking) return;
    this.acking = true;
    let failures = 0;
    try {
      for (let photoId = this.first(); photoId; photoId = this.first()) {
        try {
          await this.deps.api.ack(photoId, this.deps.context.token);
        } catch (error) {
          if (this.closed) return;
          const code = error instanceof ApiError ? error.code : 'NETWORK';
          if (code === 'NOT_FOUND') {
            // Already acknowledged (or deleted) on the server: nothing left to do.
            this.acknowledged(photoId);
          } else if (FINAL_CODES.includes(code)) {
            // The token no longer works; the ledger keeps it saved (or deleting), never done twice.
            this.acks.delete(photoId);
          } else {
            await this.wait(backoffMs(failures));
            failures += 1;
          }
          continue;
        }
        if (this.closed) return;
        failures = 0;
        this.acknowledged(photoId);
      }
    } finally {
      this.acking = false;
    }
  }

  private acknowledged(photoId: string): void {
    this.deps.ledger.markAcknowledged(photoId);
    this.acks.delete(photoId);
  }

  private first(): string | undefined {
    return this.closed ? undefined : this.acks.values().next().value;
  }

  private later(run: () => void, ms: number): void {
    const cancel = this.schedule(() => {
      this.timers.delete(stop);
      run();
    }, ms);
    const stop = () => {
      cancel();
      this.timers.delete(stop);
    };
    this.timers.add(stop);
  }

  /** Resolves after ms, or at once when the receiver closes. */
  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (this.closed) {
        resolve();
        return;
      }
      const cancel = this.schedule(() => {
        this.timers.delete(stop);
        resolve();
      }, ms);
      const stop = () => {
        cancel();
        this.timers.delete(stop);
        resolve();
      };
      this.timers.add(stop);
    });
  }

  private publish(): void {
    this.current.set(
      Object.freeze({
        photos: [...this.entries.values()].map((e) =>
          Object.freeze({ photoId: e.photoId, status: e.status, url: e.url }),
        ),
        savedCount: this.savedCount(),
        saving: this.saving,
        lastSave: this.lastSave,
      }),
    );
  }
}
