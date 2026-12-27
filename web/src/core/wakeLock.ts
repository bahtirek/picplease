/**
 * Keeps the screen on while it is wanted (the traveler's QR screen). The browser drops the lock
 * when the page is hidden, so it is asked for again when the page is visible. Where the Wake Lock
 * API is missing or refuses, nothing happens: the screen may dim, the page still works.
 */

export interface SentinelLike {
  release(): Promise<void>;
}

export interface WakeLockDeps {
  /** `navigator.wakeLock`, if any. */
  wakeLock?: { request(type: 'screen'): Promise<SentinelLike> } | undefined;
  document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
}

export class ScreenWakeLock {
  private wanted = false;
  private sentinel: SentinelLike | null = null;
  private requesting = false;
  private readonly onVisibility = (): void => {
    if (this.deps.document.visibilityState === 'visible') {
      // A hidden page lost its lock.
      this.sentinel = null;
      void this.request();
    }
  };

  constructor(private readonly deps: WakeLockDeps) {}

  acquire(): void {
    if (this.wanted) return;
    this.wanted = true;
    this.deps.document.addEventListener('visibilitychange', this.onVisibility);
    void this.request();
  }

  release(): void {
    if (!this.wanted) return;
    this.wanted = false;
    this.deps.document.removeEventListener('visibilitychange', this.onVisibility);
    const sentinel = this.sentinel;
    this.sentinel = null;
    void sentinel?.release().catch(() => undefined);
  }

  private holding(): boolean {
    return this.sentinel !== null;
  }

  private async request(): Promise<void> {
    const api = this.deps.wakeLock;
    if (!api || this.sentinel || this.requesting) return;
    if (this.deps.document.visibilityState !== 'visible') return;
    this.requesting = true;
    let sentinel: SentinelLike;
    try {
      sentinel = await api.request('screen');
    } catch {
      return;
    } finally {
      this.requesting = false;
    }
    // Released, or granted twice, while the request was on its way.
    if (this.wanted && !this.holding()) this.sentinel = sentinel;
    else void sentinel.release().catch(() => undefined);
  }
}
