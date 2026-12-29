/**
 * The traveler's session (docs/web/plan.md "Traveler flow", docs/mobile/requester.md): create, QR,
 * claim, receiving, stop, summary and restore after a reload. One state object in an Angular
 * signal; the socket, the timers and the photo work (A5) come in as dependencies.
 */
import { signal, type Signal } from '@angular/core';
import { ApiError, type ApiClient, type ApiErrorCode, type PendingPhoto } from '../core/api';
import { backoffMs } from '../core/realtime';
import type { RequesterEvent } from './realtime';
import type { RequesterTokenStore, StoredQr } from './tokenStore';

/**
 * opening: a reload is checking the stored session (nothing to tap yet); home: no session in this
 * tab; createFailed: `POST /sessions` failed; stopping: the stop call is on its way; stopped:
 * still receiving what the helper sent, Stop hidden, until the window closes.
 */
export type TravelerScreen =
  | 'opening'
  | 'home'
  | 'creating'
  | 'createFailed'
  | 'showingQR'
  | 'nobodyScanned'
  | 'claimed'
  | 'receiving'
  | 'stopping'
  | 'stopped'
  | 'summary';

export interface TravelerState {
  screen: TravelerScreen;
  sessionId: string | null;
  /** On showingQR. */
  qr: StoredQr | null;
  /** On createFailed. */
  createError: ApiErrorCode | null;
  /** On summary: photos saved in this session. */
  received: number;
  /** The socket dropped and has not had a snapshot since. */
  reconnecting: boolean;
  /** The helper finished (event or snapshot): no more photos come, saving still open. */
  helperFinished: boolean;
}

export const INITIAL_TRAVELER_STATE: TravelerState = {
  screen: 'opening',
  sessionId: null,
  qr: null,
  createError: null,
  received: 0,
  reconnecting: false,
  helperFinished: false,
};

/** The photo side of a session (A5): download, decode check, Save, ack, ledger. */
export interface Receiver {
  /** `photo.ready`. */
  photoReady(photoId: string): void;
  /** Photos waiting on the server, from a snapshot. */
  applyPending(photos: readonly PendingPhoto[]): void;
  /** The window closed or the session is over: stop the work. */
  close(): void;
  /** Photos saved in this session. */
  savedCount(): number;
}

export interface ReceiverContext {
  sessionId: string;
  token: string;
  /** The first photo is in the grid: claimed becomes receiving. */
  photoShown(): void;
}

export interface Connection {
  stop(): void;
  reconnectNow(): void;
}

export type Cancel = () => void;

export interface RequesterStoreDeps {
  api: Pick<ApiClient, 'createSession' | 'status' | 'stop' | 'revoke'>;
  tokens: RequesterTokenStore;
  connect(token: string, onEvent: (event: RequesterEvent) => void): Connection;
  makeReceiver(context: ReceiverContext): Receiver;
  /** Clears the session's ledger once the session is over for this tab. */
  forgetPhotos(sessionId: string): void;
  now?: () => number;
  schedule?: (run: () => void, ms: number) => Cancel;
}

/** At countdown zero with the session still pending: ask again every 3 s, 5 more times. */
export const RECHECK_DELAY_MS = 3000;
export const RECHECK_LIMIT = 5;

/** Stop errors that mean "no answer": keep Stop hidden and retry. */
const RETRY_CODES: readonly ApiErrorCode[] = ['NETWORK', 'INTERNAL_ERROR', 'RATE_LIMITED'];

interface Live {
  sessionId: string;
  token: string;
  receiver: Receiver;
  connection: Connection | null;
  cancelCountdown: Cancel | null;
  cancelStopRetry: Cancel | null;
}

export class RequesterStore {
  private readonly current = signal<Readonly<TravelerState>>(INITIAL_TRAVELER_STATE);
  readonly state: Signal<Readonly<TravelerState>> = this.current.asReadonly();
  private live: Live | null = null;
  private readonly now: () => number;
  private readonly schedule: (run: () => void, ms: number) => Cancel;

  constructor(private readonly deps: RequesterStoreDeps) {
    this.now = deps.now ?? (() => Date.now());
    this.schedule =
      deps.schedule ??
      ((run, ms) => {
        const id = setTimeout(run, ms);
        return () => {
          clearTimeout(id);
        };
      });
  }

  get(): Readonly<TravelerState> {
    return this.current();
  }

  // Actions

  /** "Ask someone nearby", and Try again on createFailed and nobodyScanned (a fresh session). */
  async startAsking(): Promise<void> {
    const { screen } = this.get();
    if (screen !== 'home' && screen !== 'createFailed' && screen !== 'nobodyScanned') return;
    this.set({ screen: 'creating', createError: null, qr: null, sessionId: null });
    let created;
    try {
      created = await this.deps.api.createSession();
    } catch (error) {
      this.set({ screen: 'createFailed', createError: codeOf(error) });
      return;
    }
    if (this.get().screen !== 'creating') return;
    const qr: StoredQr = { pngBase64: created.qrPngBase64, expiresAt: created.expiresAt };
    this.deps.tokens.save({
      sessionId: created.sessionId,
      token: created.requesterToken,
      qr,
      stopPending: false,
    });
    this.showQr(this.begin(created.sessionId, created.requesterToken), qr);
  }

  /** Cancel on the QR screen: nobody scanned, so revoke. */
  async cancelAsking(): Promise<void> {
    const live = this.live;
    if (!live || this.get().screen !== 'showingQR') return;
    this.endSession(live);
    this.set({ screen: 'home', sessionId: null, qr: null });
    try {
      await this.deps.api.revoke(live.sessionId, live.token);
    } catch {
      // Unrevoked, it expires on its own; the token is gone from the tab.
    }
  }

  /** ✕ on Nobody scanned: back to Home. */
  leaveExpired(): void {
    if (this.get().screen === 'nobodyScanned') this.set({ screen: 'home' });
  }

  /** Stop sheet confirmed: call stop, never revoke, and cancel nothing (owner 2026-11-26). */
  async stopReceiving(): Promise<void> {
    const live = this.live;
    const { screen } = this.get();
    if (!live || (screen !== 'claimed' && screen !== 'receiving')) return;
    this.set({ screen: 'stopping' });
    this.deps.tokens.update(live.sessionId, { stopPending: true });
    await this.sendStop(live, 0);
  }

  /** Summary → Done. */
  done(): void {
    if (this.get().screen !== 'summary') return;
    this.set({ ...INITIAL_TRAVELER_STATE, screen: 'home' });
  }

  /** The receiver showed its first photo. */
  photoShown(): void {
    if (this.get().screen === 'claimed') this.set({ screen: 'receiving' });
  }

  /** The tab is visible again: reconnect a dropped socket now, and send an unanswered stop. */
  enterForeground(): void {
    const live = this.live;
    if (!live || !this.isLive()) return;
    live.connection?.reconnectNow();
    if (this.get().screen === 'stopped' && live.cancelStopRetry) {
      live.cancelStopRetry();
      live.cancelStopRetry = null;
      void this.sendStop(live, 0);
    }
  }

  /** Page open: pick up the session stored in this tab, if any. */
  async restore(): Promise<void> {
    if (this.get().screen !== 'opening') return;
    const stored = this.deps.tokens.current();
    if (!stored) {
      this.set({ screen: 'home' });
      return;
    }
    let state;
    try {
      state = (await this.deps.api.status(stored.sessionId, stored.token)).state;
    } catch (error) {
      if (!RETRY_CODES.includes(codeOf(error))) {
        this.forget(stored.sessionId);
        this.set({ screen: 'home' });
        return;
      }
      // No answer: carry on from what the tab knows; the socket's snapshot settles it.
      state = stored.qr ? 'pending' : 'claimed';
    }
    if (this.get().screen !== 'opening') return;

    switch (state) {
      case 'pending': {
        if (!stored.qr) {
          this.forget(stored.sessionId);
          this.set({ screen: 'home' });
          void this.deps.api.revoke(stored.sessionId, stored.token).catch(() => undefined);
          return;
        }
        this.showQr(this.begin(stored.sessionId, stored.token), stored.qr);
        return;
      }
      case 'claimed':
      case 'finished':
      case 'stopped': {
        if (stored.qr) this.deps.tokens.update(stored.sessionId, { qr: null });
        const live = this.begin(stored.sessionId, stored.token);
        const resend = stored.stopPending && state !== 'stopped';
        if (state === 'stopped') this.deps.tokens.update(live.sessionId, { stopPending: false });
        this.set({
          screen: state === 'stopped' || resend ? 'stopped' : 'claimed',
          sessionId: live.sessionId,
          helperFinished: state === 'finished',
        });
        this.connect(live);
        if (resend) await this.sendStop(live, 0);
        return;
      }
      default:
        this.forget(stored.sessionId);
        this.set({ screen: 'home' });
    }
  }

  handleEvent(event: RequesterEvent): void {
    const live = this.live;
    if (!live || !this.isLive()) return;
    const { screen } = this.get();
    switch (event.type) {
      case 'snapshot':
        if (this.get().reconnecting) this.set({ reconnecting: false });
        this.applySnapshot(live, event.state, event.pending);
        return;
      case 'disconnected':
        this.set({ reconnecting: true });
        return;
      case 'claimed':
        if (screen === 'showingQR') this.claim(live);
        return;
      case 'photoReady':
        if (screen === 'showingQR') this.claim(live);
        live.receiver.photoReady(event.photoId);
        return;
      case 'expired':
        if (screen === 'showingQR') this.expire(live);
        return;
      case 'finished':
        if (screen === 'showingQR') this.claim(live);
        this.set({ helperFinished: true });
        return;
      case 'windowClosed':
        if (this.isReceiving()) this.closeWindow(live);
        return;
      case 'gone':
        if (screen === 'showingQR') this.expire(live);
        else this.closeWindow(live);
        return;
    }
  }

  // Private

  private applySnapshot(live: Live, state: string, pending: readonly PendingPhoto[]): void {
    const { screen } = this.get();
    switch (state) {
      case 'pending':
        return;
      case 'claimed':
      case 'finished':
        if (screen === 'showingQR') this.claim(live);
        if (state === 'finished') this.set({ helperFinished: true });
        live.receiver.applyPending(pending);
        return;
      case 'stopped':
        // Also when the stop answer was lost: the server has it.
        if (screen === 'showingQR') this.claim(live);
        this.cancelStopRetry(live);
        this.deps.tokens.update(live.sessionId, { stopPending: false });
        this.set({ screen: 'stopped' });
        live.receiver.applyPending(pending);
        return;
      case 'expired':
        if (screen === 'showingQR') this.expire(live);
        else this.closeWindow(live);
        return;
      default:
        this.closeWindow(live);
    }
  }

  private begin(sessionId: string, token: string): Live {
    const live: Live = {
      sessionId,
      token,
      receiver: this.deps.makeReceiver({
        sessionId,
        token,
        photoShown: () => {
          if (this.live === live) this.photoShown();
        },
      }),
      connection: null,
      cancelCountdown: null,
      cancelStopRetry: null,
    };
    this.live = live;
    this.set({ reconnecting: false, helperFinished: false });
    return live;
  }

  private showQr(live: Live, qr: StoredQr): void {
    this.set({ screen: 'showingQR', sessionId: live.sessionId, qr });
    this.connect(live);
    const wait = Math.max(0, Date.parse(qr.expiresAt) - this.now());
    live.cancelCountdown = this.schedule(
      () => void this.countdownReachedZero(live, 0),
      Number.isNaN(wait) ? 0 : wait,
    );
  }

  private connect(live: Live): void {
    live.connection = this.deps.connect(live.token, (event) => {
      if (this.live === live) this.handleEvent(event);
    });
  }

  private claim(live: Live): void {
    this.cancelCountdown(live);
    this.deps.tokens.update(live.sessionId, { qr: null });
    this.set({ screen: 'claimed', qr: null });
  }

  /** The countdown is display only: at zero, ask the server before showing Nobody scanned. */
  private async countdownReachedZero(live: Live, check: number): Promise<void> {
    live.cancelCountdown = null;
    if (!this.onQr(live)) return;
    let state: string | null;
    try {
      state = (await this.deps.api.status(live.sessionId, live.token)).state;
    } catch {
      state = null;
    }
    if (!this.onQr(live)) return;
    switch (state) {
      case 'claimed':
      case 'finished':
      case 'stopped':
        this.claim(live);
        return;
      case 'expired':
      case 'revoked':
      case 'closed':
        this.expire(live);
        return;
      default:
        if (check >= RECHECK_LIMIT) {
          this.expire(live);
          return;
        }
        live.cancelCountdown = this.schedule(
          () => void this.countdownReachedZero(live, check + 1),
          RECHECK_DELAY_MS,
        );
    }
  }

  /** One stop call. No answer keeps Stop hidden and retries with the socket's backoff. */
  private async sendStop(live: Live, attempt: number): Promise<void> {
    let state;
    try {
      state = (await this.deps.api.stop(live.sessionId, live.token)).state;
    } catch (error) {
      if (this.live !== live || !this.isStopped()) return;
      if (RETRY_CODES.includes(codeOf(error))) {
        this.set({ screen: 'stopped' });
        this.cancelStopRetry(live);
        live.cancelStopRetry = this.schedule(() => {
          live.cancelStopRetry = null;
          if (this.live === live && this.isStopped()) void this.sendStop(live, attempt + 1);
        }, backoffMs(attempt));
      } else {
        this.closeWindow(live);
      }
      return;
    }
    if (this.live !== live || !this.isStopped()) return;
    this.deps.tokens.update(live.sessionId, { stopPending: false });
    if (state === 'closed') this.closeWindow(live);
    else this.set({ screen: 'stopped' });
  }

  private expire(live: Live): void {
    this.endSession(live);
    this.set({ screen: 'nobodyScanned', sessionId: null, qr: null });
  }

  private closeWindow(live: Live): void {
    live.receiver.close();
    const received = live.receiver.savedCount();
    this.endSession(live);
    this.set({ screen: 'summary', sessionId: null, qr: null, received });
  }

  /** Stops the socket and the timers and forgets the token and the ledger. */
  private endSession(live: Live): void {
    live.connection?.stop();
    live.connection = null;
    this.cancelCountdown(live);
    this.cancelStopRetry(live);
    this.forget(live.sessionId);
    if (this.live === live) this.live = null;
    this.set({ reconnecting: false });
  }

  /** The session is over for this tab: its token and its ledger go. */
  private forget(sessionId: string): void {
    this.deps.tokens.clear(sessionId);
    this.deps.forgetPhotos(sessionId);
  }

  private cancelCountdown(live: Live): void {
    live.cancelCountdown?.();
    live.cancelCountdown = null;
  }

  private cancelStopRetry(live: Live): void {
    live.cancelStopRetry?.();
    live.cancelStopRetry = null;
  }

  private onQr(live: Live): boolean {
    return this.live === live && this.get().screen === 'showingQR';
  }

  private isLive(): boolean {
    return this.get().screen === 'showingQR' || this.isReceiving();
  }

  /** After the claim, until the summary. */
  private isReceiving(): boolean {
    const { screen } = this.get();
    return screen === 'claimed' || screen === 'receiving' || this.isStopped();
  }

  private isStopped(): boolean {
    const { screen } = this.get();
    return screen === 'stopping' || screen === 'stopped';
  }

  private set(patch: Partial<TravelerState>): void {
    this.current.set(Object.freeze({ ...this.current(), ...patch }));
  }
}

function codeOf(error: unknown): ApiErrorCode {
  return error instanceof ApiError ? error.code : 'NETWORK';
}
