/**
 * Which photos of the session were saved and acknowledged (docs/mobile/requester.md steps 1, 6
 * and 7), in sessionStorage under `picplease.ledger.<id>`: ids and status only, never image bytes.
 * Written on every change, so a reload between Save and the ack acknowledges without saving twice.
 */
import { memoryStorage, tabStorage, type StorageLike } from '../core/storage';

export type LedgerStatus = 'saved' | 'acknowledged';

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
    if (this.entries.get(photoId) === 'acknowledged') return;
    this.set(photoId, 'saved');
  }

  markAcknowledged(photoId: string): void {
    this.set(photoId, 'acknowledged');
  }

  /** Saved but not acknowledged: ack these again, never save them again. */
  unacknowledged(): string[] {
    return [...this.entries].filter(([, s]) => s === 'saved').map(([id]) => id);
  }

  /** Saved in this session, acknowledged or not (the Stop sheet and the summary count). */
  savedCount(): number {
    return this.entries.size;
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
      Object.entries(value).filter(
        (entry): entry is [string, LedgerStatus] =>
          entry[1] === 'saved' || entry[1] === 'acknowledged',
      ),
    );
  } catch {
    return new Map();
  }
}
