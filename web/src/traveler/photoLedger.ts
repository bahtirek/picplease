/**
 * Which photos of the session were saved and acknowledged (docs/mobile/requester.md steps 1, 6
 * and 7), in sessionStorage under `picplease.ledger.<id>`: ids and status only, never image bytes.
 * Written on every change, so a reload between Save and the ack acknowledges without saving twice.
 * A photo the traveler deleted instead of saving is `deleting` until its ack (which deletes it on
 * the server) gets through, then `deleted`: never shown again, never counted as saved.
 */
import { memoryStorage, tabStorage, type StorageLike } from '../core/storage';

export type LedgerStatus = 'saved' | 'acknowledged' | 'deleting' | 'deleted';

const STATUSES: readonly LedgerStatus[] = ['saved', 'acknowledged', 'deleting', 'deleted'];

const PREFIX = 'picplease.ledger.';

export class PhotoLedger {
  private readonly storage: StorageLike;
  private readonly entries: Map<string, LedgerStatus>;

  constructor(
    readonly sessionId: string,
    storage: StorageLike | null = tabStorage(),
  ) {
    this.storage = storage ?? memoryStorage();
    this.entries = load(this.storage, PREFIX + sessionId);
  }

  status(photoId: string): LedgerStatus | null {
    return this.entries.get(photoId) ?? null;
  }

  markSaved(photoId: string): void {
    if (this.entries.has(photoId) && this.entries.get(photoId) !== 'saved') return;
    this.set(photoId, 'saved');
  }

  /** Deleted instead of saved: acknowledge it, never show it again. */
  markDeleting(photoId: string): void {
    if (this.entries.has(photoId)) return;
    this.set(photoId, 'deleting');
  }

  markAcknowledged(photoId: string): void {
    const status = this.entries.get(photoId);
    this.set(photoId, status === 'deleting' || status === 'deleted' ? 'deleted' : 'acknowledged');
  }

  /** Saved or deleted but not acknowledged: ack these again, never save or show them again. */
  unacknowledged(): string[] {
    return [...this.entries].filter(([, s]) => s === 'saved' || s === 'deleting').map(([id]) => id);
  }

  /** Saved in this session, acknowledged or not (the Stop sheet and the summary count). */
  savedCount(): number {
    return [...this.entries.values()].filter((s) => s === 'saved' || s === 'acknowledged').length;
  }

  clear(): void {
    this.entries.clear();
    try {
      this.storage.removeItem(PREFIX + this.sessionId);
    } catch {
      // Gone with the tab.
    }
  }

  private set(photoId: string, status: LedgerStatus): void {
    this.entries.set(photoId, status);
    try {
      this.storage.setItem(
        PREFIX + this.sessionId,
        JSON.stringify(Object.fromEntries(this.entries)),
      );
    } catch {
      // Kept in memory; a reload would fetch the photo again.
    }
  }
}

function load(storage: StorageLike, key: string): Map<string, LedgerStatus> {
  try {
    const raw = storage.getItem(key);
    const value: unknown = raw === null ? null : JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return new Map();
    return new Map(
      Object.entries(value).filter((entry): entry is [string, LedgerStatus] =>
        STATUSES.includes(entry[1] as LedgerStatus),
      ),
    );
  } catch {
    return new Map();
  }
}
