/**
 * The traveler's session for this tab, in sessionStorage (docs/web/plan.md "Ledger and token"):
 * `picplease.requester.current` holds the session id, `picplease.requester.<id>` the token, the QR
 * while nobody has scanned (owner 2026-12-26: a reload shows it again) and a stop not answered yet.
 * Never localStorage, never logged, never in a URL. Without storage it lives in memory only.
 */
import { memoryStorage, tabStorage, type StorageLike } from '../core/storage';

/** The QR shown until someone scans. It carries the helper secret: same care as the token. */
export interface StoredQr {
  pngBase64: string;
  expiresAt: string;
}

export interface RequesterSession {
  sessionId: string;
  token: string;
  /** Null once someone scanned. */
  qr: StoredQr | null;
  /** Stop was tapped and the server has not answered: a reload sends it again. */
  stopPending: boolean;
}

const CURRENT = 'picplease.requester.current';
const PREFIX = 'picplease.requester.';

export class RequesterTokenStore {
  private readonly storage: StorageLike;

  constructor(storage: StorageLike | null = tabStorage()) {
    this.storage = storage ?? memoryStorage();
  }

  save(session: RequesterSession): void {
    this.write(PREFIX + session.sessionId, JSON.stringify(session));
    this.write(CURRENT, session.sessionId);
  }

  /** The session of this tab, or null. A broken record is cleared. */
  current(): RequesterSession | null {
    const id = this.read(CURRENT);
    if (id === null || id === '') return null;
    const session = parse(id, this.read(PREFIX + id));
    if (!session) this.clear(id);
    return session;
  }

  update(sessionId: string, patch: Partial<Pick<RequesterSession, 'qr' | 'stopPending'>>): void {
    const session = parse(sessionId, this.read(PREFIX + sessionId));
    if (session) this.write(PREFIX + sessionId, JSON.stringify({ ...session, ...patch }));
  }

  clear(sessionId: string): void {
    this.remove(PREFIX + sessionId);
    if (this.read(CURRENT) === sessionId) this.remove(CURRENT);
  }

  private read(key: string): string | null {
    try {
      return this.storage.getItem(key);
    } catch {
      return null;
    }
  }

  private write(key: string, value: string): void {
    try {
      this.storage.setItem(key, value);
    } catch {
      // Full or refused: the session still runs; a reload starts over.
    }
  }

  private remove(key: string): void {
    try {
      this.storage.removeItem(key);
    } catch {
      // The tab's storage goes away with the tab.
    }
  }
}

function parse(sessionId: string, raw: string | null): RequesterSession | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Partial<RequesterSession>;
    if (value.sessionId !== sessionId || typeof value.token !== 'string' || value.token === '') {
      return null;
    }
    const qr = value.qr;
    return {
      sessionId,
      token: value.token,
      qr:
        qr && typeof qr.pngBase64 === 'string' && typeof qr.expiresAt === 'string'
          ? { pngBase64: qr.pngBase64, expiresAt: qr.expiresAt }
          : null,
      stopPending: value.stopPending === true,
    };
  } catch {
    return null;
  }
}
