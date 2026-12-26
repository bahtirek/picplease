/**
 * The photo queue (docs/web/flow-and-states.md "One-photo flow"): request the upload URL, PUT the
 * bytes straight to R2 with the signed headers, then confirm. At most `limits.maxInFlight` photos
 * hold a slot at once, counted here with no backend call. While offline, photos wait (in the photo
 * store) and send by themselves when the connection is back. A photo that still fails after about a
 * minute of retries is marked failed and keeps its bytes until Retry (a new URL) or Finish.
 */
import { ApiError, type ApiClient, type FetchLike, type UploadTarget } from '../core/api';
import type { PhotoStore } from './photoStore';
import type { HelperSession } from './state';

/** finished: no new photos (the ones with a URL carry on); gone: everything stops. */
export type StopReason = 'finished' | 'gone';

/** waiting: not started, or paused until the connection is back. */
export type PhotoStatus = 'waiting' | 'sending' | 'sent' | 'failed';

export interface PhotoView {
  id: string;
  /** 1-based, counting the photos sent before a reload. */
  n: number;
  status: PhotoStatus;
  thumb: Blob;
}

export interface UploadCounts {
  sent: number;
  sending: number;
  waiting: number;
  failed: number;
  /** Photos holding one of the maxInFlight slots (sending, or started and waiting for the network). */
  active: number;
}

export interface UploaderSnapshot {
  photos: readonly PhotoView[];
  counts: UploadCounts;
}

export type AddResult = 'accepted' | 'full' | 'stopped';

export interface NewPhoto {
  blob: Blob;
  thumb: Blob;
}

export interface RestoredPhoto extends NewPhoto {
  id: string;
}

export interface UploaderDeps {
  api: Pick<ApiClient, 'issueUpload' | 'confirm'>;
  session: HelperSession;
  store: PhotoStore;
  fetch?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  newId?: () => string;
  /** Photos sent before a reload, for the count and the numbering. */
  sentBefore?: number;
  online?: boolean;
  onChange?: (snapshot: UploaderSnapshot) => void;
  onStop?: (reason: StopReason) => void;
}

/** Waits between attempts of a call that failed for a passing reason (about one minute in all). */
export const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15_000, 15_000, 15_000] as const;
/** Waits between PUT attempts to the same signed URL. */
export const PUT_RETRY_DELAYS_MS = [1000, 2000, 4000] as const;
/** A refused or expired URL is replaced at most this many times. */
export const MAX_NEW_URLS = 3;
const PUT_TIMEOUT_MS = 60_000;

const PASSING: readonly string[] = ['NETWORK', 'RATE_LIMITED', 'INTERNAL_ERROR'];

type EntryStatus = 'queued' | 'sending' | 'offline' | 'sent' | 'failed';

interface Entry {
  id: string;
  blob: Blob | null;
  thumb: Blob;
  status: EntryStatus;
}

class Discarded extends Error {
  override name = 'Discarded';
}

class UrlRefused extends Error {
  override name = 'UrlRefused';
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultId(): string {
  return globalThis.crypto.randomUUID();
}

export class Uploader {
  private readonly fetchFn: FetchLike;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly sentBefore: number;
  private entries: Entry[] = [];
  private online: boolean;
  private stopped: StopReason | null = null;
  private readonly aborts = new Set<AbortController>();
  private idleWaiters: (() => void)[] = [];
  private onlineWaiters: (() => void)[] = [];

  constructor(private readonly deps: UploaderDeps) {
    this.fetchFn = deps.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.sleep = deps.sleep ?? defaultSleep;
    this.now = deps.now ?? (() => Date.now());
    this.newId = deps.newId ?? defaultId;
    this.sentBefore = deps.sentBefore ?? 0;
    this.online = deps.online ?? true;
  }

  get stopReason(): StopReason | null {
    return this.stopped;
  }

  get counts(): UploadCounts {
    const count = (...statuses: EntryStatus[]) =>
      this.entries.filter((e) => statuses.includes(e.status)).length;
    return {
      sent: this.sentBefore + count('sent'),
      sending: count('sending'),
      waiting: count('queued', 'offline'),
      failed: count('failed'),
      active: count('sending', 'offline'),
    };
  }

  get snapshot(): UploaderSnapshot {
    return {
      photos: this.entries.map((e, i) => ({
        id: e.id,
        n: this.sentBefore + i + 1,
        status: viewStatus(e.status),
        thumb: e.thumb,
      })),
      counts: this.counts,
    };
  }

  /** True when another photo may be taken: offline photos only wait, so offline is always yes. */
  get canAdd(): boolean {
    if (this.stopped !== null) return false;
    return !this.online || this.counts.active < this.deps.session.limits.maxInFlight;
  }

  add(photo: NewPhoto): AddResult {
    if (this.stopped !== null) return 'stopped';
    if (!this.canAdd) return 'full';
    const entry: Entry = {
      id: this.newId(),
      blob: photo.blob,
      thumb: photo.thumb,
      status: 'queued',
    };
    this.entries.push(entry);
    void this.deps.store.put({
      id: entry.id,
      sessionId: this.deps.session.sessionId,
      blob: photo.blob,
      thumb: photo.thumb,
      createdAt: this.now(),
    });
    this.pump();
    this.changed();
    return 'accepted';
  }

  /** Photos from the store after a reload: they wait their turn like new ones. */
  restore(photos: readonly RestoredPhoto[]): void {
    if (this.stopped !== null) return;
    for (const p of photos) {
      if (this.entries.some((e) => e.id === p.id)) continue;
      this.entries.push({ id: p.id, blob: p.blob, thumb: p.thumb, status: 'queued' });
    }
    this.pump();
    this.changed();
  }

  setOnline(online: boolean): void {
    if (this.online === online) return;
    this.online = online;
    if (online) this.releaseOnline();
    this.pump();
    this.changed();
  }

  /** Retry: every failed photo starts again with a new upload URL. */
  retryFailed(): void {
    if (this.stopped !== null) return;
    for (const e of this.entries) if (e.status === 'failed') e.status = 'queued';
    this.pump();
    this.changed();
  }

  /** Resolves once no photo holds a slot. */
  whenIdle(): Promise<void> {
    if (this.counts.active === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /** The session finished: photos without a URL are dropped, those with one finish. */
  finish(): void {
    this.stop('finished');
  }

  /** The session is gone: abort every upload. */
  end(): void {
    this.stop('gone');
  }

  private pump(): void {
    if (this.stopped !== null || !this.online) return;
    const max = this.deps.session.limits.maxInFlight;
    for (const entry of this.entries) {
      if (this.counts.active >= max) break;
      if (entry.status === 'queued') void this.send(entry);
    }
  }

  private async send(entry: Entry): Promise<void> {
    entry.status = 'sending';
    this.changed();
    let outcome: 'sent' | 'failed' | 'discarded';
    try {
      const blob = entry.blob;
      if (!blob) throw new Discarded();
      let target = await this.issue(entry);
      for (let newUrls = 0; ; newUrls += 1) {
        try {
          await this.put(entry, target, blob);
          break;
        } catch (error) {
          if (!(error instanceof UrlRefused) || newUrls >= MAX_NEW_URLS) throw error;
          target = await this.issue(entry);
        }
      }
      await this.confirm(entry, target.photoId);
      outcome = 'sent';
    } catch (error) {
      outcome = error instanceof Discarded ? 'discarded' : 'failed';
    }
    if (outcome === 'sent') {
      entry.status = 'sent';
      entry.blob = null;
      void this.deps.store.delete(entry.id);
    } else if (outcome === 'discarded') {
      this.drop(entry);
    } else if (this.stopped !== null) {
      // Failed after Finish: nobody can retry it any more.
      this.drop(entry);
    } else {
      entry.status = 'failed';
    }
    this.pump();
    this.changed();
    if (this.counts.active === 0) this.releaseIdle();
  }

  private issue(entry: Entry): Promise<UploadTarget> {
    const { api, session } = this.deps;
    return this.withRetries(
      entry,
      () => {
        // A session that finished takes no new URLs; one that is gone takes nothing.
        if (this.stopped !== null) throw new Discarded();
        return api.issueUpload(session.sessionId, session.token);
      },
      (code) => PASSING.includes(code) || code === 'UPLOAD_LIMIT_REACHED',
    );
  }

  private confirm(entry: Entry, photoId: string): Promise<void> {
    const { api, session } = this.deps;
    return this.withRetries(
      entry,
      () => {
        if (this.isGone()) throw new Discarded();
        return api.confirm(photoId, session.token);
      },
      // INVALID_REQUEST: the object is not visible yet; the photo stays pending and confirm is safe
      // to repeat.
      (code) => PASSING.includes(code) || code === 'INVALID_REQUEST',
    );
  }

  /**
   * Calls fn, waiting and trying again on passing errors; session errors stop the uploader. A
   * network error while offline waits for the connection without using up a retry.
   */
  private async withRetries<T>(
    entry: Entry,
    fn: () => Promise<T>,
    passing: (code: string) => boolean,
  ): Promise<T> {
    for (let attempt = 0; ;) {
      try {
        return await fn();
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (error.code === 'SESSION_FINISHED') {
          this.stop('finished');
          throw new Discarded();
        }
        if (error.code === 'SESSION_GONE' || error.code === 'UNAUTHORIZED') {
          // The helper token is refused once the session is stopped, revoked, expired or closed.
          this.stop('gone');
          throw new Discarded();
        }
        if (error.code === 'NETWORK' && !this.online) {
          await this.waitOnline(entry);
          continue;
        }
        const delay = RETRY_DELAYS_MS[attempt];
        if (!passing(error.code) || delay === undefined) throw error;
        attempt += 1;
        await this.sleep(delay);
        if (this.isGone()) throw new Discarded();
      }
    }
  }

  /** PUT to R2 with exactly the signed headers. 4xx means the URL is expired or refused. */
  private async put(entry: Entry, target: UploadTarget, blob: Blob): Promise<void> {
    for (let attempt = 0; ;) {
      if (this.isGone()) throw new Discarded();
      const abort = new AbortController();
      this.aborts.add(abort);
      const timer = setTimeout(() => {
        abort.abort();
      }, PUT_TIMEOUT_MS);
      let status: number | null;
      try {
        const response = await this.fetchFn(target.url, {
          method: 'PUT',
          headers: { ...target.headers },
          body: blob,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal: abort.signal,
        });
        status = response.status;
      } catch {
        status = null;
      } finally {
        clearTimeout(timer);
        this.aborts.delete(abort);
      }
      if (this.isGone()) throw new Discarded();
      if (status !== null && status >= 200 && status < 300) return;
      if (status !== null && status >= 400 && status < 500) throw new UrlRefused();
      if (status === null && !this.online) {
        await this.waitOnline(entry);
        continue;
      }
      const delay = PUT_RETRY_DELAYS_MS[attempt];
      // Out of retries on the same URL: a fresh one may help (it may also have expired).
      if (delay === undefined) throw new UrlRefused();
      attempt += 1;
      await this.sleep(delay);
    }
  }

  private async waitOnline(entry: Entry): Promise<void> {
    entry.status = 'offline';
    this.changed();
    await new Promise<void>((resolve) => this.onlineWaiters.push(resolve));
    if (this.isGone()) throw new Discarded();
    entry.status = 'sending';
    this.changed();
  }

  /** A method, not a field check, so TypeScript does not narrow it across awaits. */
  private isGone(): boolean {
    return this.stopped === 'gone';
  }

  private drop(entry: Entry): void {
    this.entries = this.entries.filter((e) => e !== entry);
    void this.deps.store.delete(entry.id);
  }

  private stop(reason: StopReason): void {
    if (this.stopped === 'gone' || this.stopped === reason) return;
    this.stopped = reason;
    // Photos without a slot will never send now.
    for (const e of [...this.entries]) {
      if (e.status === 'queued' || e.status === 'failed') this.drop(e);
    }
    if (reason === 'gone') {
      for (const abort of this.aborts) abort.abort();
      this.releaseOnline();
    }
    this.deps.onStop?.(reason);
    this.changed();
    if (this.counts.active === 0) this.releaseIdle();
  }

  private changed(): void {
    this.deps.onChange?.(this.snapshot);
  }

  private releaseIdle(): void {
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const resolve of waiters) resolve();
  }

  private releaseOnline(): void {
    const waiters = this.onlineWaiters;
    this.onlineWaiters = [];
    for (const resolve of waiters) resolve();
  }
}

function viewStatus(status: EntryStatus): PhotoStatus {
  if (status === 'queued' || status === 'offline') return 'waiting';
  return status;
}
