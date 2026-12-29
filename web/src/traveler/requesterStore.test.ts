import { describe, expect, it, vi } from 'vitest';
import { ApiError, type CreatedSession, type SessionState } from '../core/api';
import { memoryStorage } from '../core/storage';
import type { RequesterEvent } from './realtime';
import {
  RECHECK_DELAY_MS,
  RECHECK_LIMIT,
  RequesterStore,
  type Receiver,
  type ReceiverContext,
} from './requesterStore';
import { RequesterTokenStore, type RequesterSession } from './tokenStore';

const NOW = Date.parse('2026-12-26T10:00:00.000Z');
const EXPIRES = '2026-12-26T10:05:00.000Z';

let counter = 0;
function created(): CreatedSession {
  counter += 1;
  const n = String(counter);
  return {
    sessionId: `s${n}`,
    qrPngBase64: `png${n}`,
    requesterToken: `s${n}.requesterPart`,
    expiresAt: EXPIRES,
  };
}

const status = (sessionId: string, state: SessionState) => Promise.resolve({ sessionId, state });

interface Timer {
  run: () => void;
  ms: number;
  cancelled: boolean;
}

function setup(stored?: RequesterSession) {
  const storage = memoryStorage();
  const tokens = new RequesterTokenStore(storage);
  if (stored) tokens.save(stored);
  const api = {
    createSession: vi.fn(() => Promise.resolve(created())),
    status: vi.fn((id: string) => status(id, 'pending')),
    stop: vi.fn((id: string) => status(id, 'stopped')),
    revoke: vi.fn((id: string) => status(id, 'revoked')),
  };
  const connections: {
    token: string;
    emit: (event: RequesterEvent) => void;
    stop: ReturnType<typeof vi.fn>;
    reconnectNow: ReturnType<typeof vi.fn>;
  }[] = [];
  type Mock = ReturnType<typeof vi.fn>;
  const receivers: {
    context: ReceiverContext;
    saved: number;
    photoReady: Mock;
    applyPending: Mock;
    close: Mock;
  }[] = [];
  const timers: Timer[] = [];
  const forgetPhotos = vi.fn();
  const store = new RequesterStore({
    api,
    tokens,
    forgetPhotos,
    now: () => NOW,
    schedule: (run, ms) => {
      const timer = { run, ms, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    connect: (token, emit) => {
      const connection = { token, emit, stop: vi.fn(), reconnectNow: vi.fn() };
      connections.push(connection);
      return connection;
    },
    makeReceiver: (context) => {
      const receiver = {
        context,
        saved: 0,
        photoReady: vi.fn(),
        applyPending: vi.fn(),
        close: vi.fn(),
        savedCount: () => receiver.saved,
      };
      receivers.push(receiver);
      const asReceiver: Receiver = receiver;
      return asReceiver;
    },
  });
  const pending = () => timers.filter((t) => !t.cancelled);
  /** Runs the last live timer and lets its promise settle. */
  const fire = async () => {
    const timer = pending().at(-1);
    if (!timer) throw new Error('no timer');
    timer.cancelled = true;
    timer.run();
    await flush();
  };
  const emit = (event: RequesterEvent) => {
    connections.at(-1)?.emit(event);
  };
  return {
    store,
    api,
    tokens,
    storage,
    connections,
    receivers,
    timers,
    pending,
    fire,
    emit,
    forgetPhotos,
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const screen = (store: RequesterStore) => store.get().screen;

async function asking() {
  const t = setup();
  await t.store.restore();
  await t.store.startAsking();
  return t;
}

async function claimed() {
  const t = await asking();
  t.emit({ type: 'claimed' });
  return t;
}

describe('requester store: asking (test 3)', () => {
  it('starts on opening and goes home with no stored session', async () => {
    const { store } = setup();
    expect(screen(store)).toBe('opening');
    await store.startAsking();
    expect(screen(store)).toBe('opening');
    await store.restore();
    expect(screen(store)).toBe('home');
  });

  it('creates, stores the token and the QR, connects and runs the countdown', async () => {
    const t = setup();
    await t.store.restore();
    const run = t.store.startAsking();
    expect(screen(t.store)).toBe('creating');
    await run;
    const id = t.store.get().sessionId ?? '';
    expect(t.store.get()).toMatchObject({
      screen: 'showingQR',
      qr: { pngBase64: expect.stringMatching(/^png/) as string, expiresAt: EXPIRES },
    });
    expect(t.tokens.current()).toMatchObject({ sessionId: id, stopPending: false });
    expect(t.connections[0]?.token).toBe(`${id}.requesterPart`);
    expect(t.pending()[0]?.ms).toBe(5 * 60_000);
  });

  it('a failed create shows createFailed with the code, and can try again', async () => {
    const t = setup();
    await t.store.restore();
    t.api.createSession.mockRejectedValueOnce(new ApiError('RATE_LIMITED', 429));
    await t.store.startAsking();
    expect(t.store.get()).toMatchObject({ screen: 'createFailed', createError: 'RATE_LIMITED' });
    await t.store.startAsking();
    expect(screen(t.store)).toBe('showingQR');
  });

  it('session.claimed goes to claimed and forgets the QR', async () => {
    const t = await claimed();
    expect(t.store.get()).toMatchObject({ screen: 'claimed', qr: null });
    expect(t.tokens.current()?.qr).toBeNull();
    expect(t.pending()).toHaveLength(0);
  });

  it('the first photo shown goes to receiving', async () => {
    const t = await claimed();
    t.receivers[0]?.context.photoShown();
    expect(screen(t.store)).toBe('receiving');
  });

  it('photo.ready on the QR screen claims and passes the photo on', async () => {
    const t = await asking();
    t.emit({ type: 'photoReady', photoId: 'p1' });
    expect(screen(t.store)).toBe('claimed');
    expect(t.receivers[0]?.photoReady).toHaveBeenCalledWith('p1');
  });

  it('session.expired shows nobodyScanned and ends the session; Try again makes a fresh one', async () => {
    const t = await asking();
    const first = t.store.get().sessionId ?? '';
    t.emit({ type: 'expired' });
    expect(screen(t.store)).toBe('nobodyScanned');
    expect(t.tokens.current()).toBeNull();
    expect(t.connections[0]?.stop).toHaveBeenCalled();
    expect(t.forgetPhotos).toHaveBeenCalledWith(first);
    await t.store.startAsking();
    expect(screen(t.store)).toBe('showingQR');
    expect(t.store.get().sessionId).not.toBe(first);
  });

  it('close 4410 on the QR screen is nobodyScanned', async () => {
    const t = await asking();
    t.emit({ type: 'gone' });
    expect(screen(t.store)).toBe('nobodyScanned');
  });

  it('at countdown zero it asks the server, then rechecks while pending', async () => {
    const t = await asking();
    await t.fire();
    expect(t.api.status).toHaveBeenCalledTimes(1);
    expect(screen(t.store)).toBe('showingQR');
    expect(t.pending()[0]?.ms).toBe(RECHECK_DELAY_MS);
    for (let i = 0; i < RECHECK_LIMIT; i += 1) await t.fire();
    expect(t.api.status).toHaveBeenCalledTimes(RECHECK_LIMIT + 1);
    expect(screen(t.store)).toBe('nobodyScanned');
  });

  it('at countdown zero a claimed answer goes to claimed, an expired one to nobodyScanned', async () => {
    const a = await asking();
    a.api.status.mockImplementationOnce((id: string) => status(id, 'claimed'));
    await a.fire();
    expect(screen(a.store)).toBe('claimed');
    const b = await asking();
    b.api.status.mockImplementationOnce((id: string) => status(id, 'expired'));
    await b.fire();
    expect(screen(b.store)).toBe('nobodyScanned');
  });

  it('ignores events from an ended session', async () => {
    const t = await asking();
    const old = t.connections[0];
    t.emit({ type: 'expired' });
    await t.store.startAsking();
    old?.emit({ type: 'claimed' });
    expect(screen(t.store)).toBe('showingQR');
  });
});

describe('requester store: cancel and stop (test 4)', () => {
  it('a dropped socket shows reconnecting until the next snapshot', async () => {
    const t = await asking();
    t.emit({ type: 'disconnected' });
    expect(t.store.get().reconnecting).toBe(true);
    t.emit({ type: 'snapshot', state: 'pending', pending: [] });
    expect(t.store.get()).toMatchObject({ screen: 'showingQR', reconnecting: false });
    t.emit({ type: 'disconnected' });
    t.emit({ type: 'expired' });
    expect(t.store.get()).toMatchObject({ screen: 'nobodyScanned', reconnecting: false });
  });

  it('✕ on Nobody scanned goes home', async () => {
    const t = await asking();
    t.emit({ type: 'expired' });
    t.store.leaveExpired();
    expect(t.store.get().screen).toBe('home');
  });

  it('Cancel on the QR screen calls revoke, never stop, and goes home', async () => {
    const t = await asking();
    const id = t.store.get().sessionId;
    await t.store.cancelAsking();
    expect(t.api.revoke).toHaveBeenCalledWith(id, `${id ?? ''}.requesterPart`);
    expect(t.api.stop).not.toHaveBeenCalled();
    expect(screen(t.store)).toBe('home');
    expect(t.tokens.current()).toBeNull();
    expect(t.pending()).toHaveLength(0);
  });

  it('a failed revoke still goes home', async () => {
    const t = await asking();
    t.api.revoke.mockRejectedValueOnce(new ApiError('NETWORK', null));
    await t.store.cancelAsking();
    expect(screen(t.store)).toBe('home');
  });

  it('Stop calls stop, never revoke, and stays receiving with Stop hidden', async () => {
    const t = await claimed();
    const run = t.store.stopReceiving();
    expect(screen(t.store)).toBe('stopping');
    expect(t.tokens.current()?.stopPending).toBe(true);
    await run;
    expect(t.api.stop).toHaveBeenCalledTimes(1);
    expect(t.api.revoke).not.toHaveBeenCalled();
    expect(screen(t.store)).toBe('stopped');
    expect(t.tokens.current()?.stopPending).toBe(false);
    expect(t.receivers[0]?.close).not.toHaveBeenCalled();
  });

  it('a stop answered closed goes to the summary with the saved count', async () => {
    const t = await claimed();
    const receiver = t.receivers[0];
    if (receiver) receiver.saved = 3;
    t.api.stop.mockImplementationOnce((id: string) => status(id, 'closed'));
    await t.store.stopReceiving();
    expect(t.store.get()).toMatchObject({ screen: 'summary', received: 3 });
    expect(receiver?.close).toHaveBeenCalled();
  });

  it('an unanswered stop is retried with the backoff until answered', async () => {
    const t = await claimed();
    t.api.stop
      .mockRejectedValueOnce(new ApiError('NETWORK', null))
      .mockRejectedValueOnce(new ApiError('INTERNAL_ERROR', 502));
    await t.store.stopReceiving();
    expect(screen(t.store)).toBe('stopped');
    expect(t.tokens.current()?.stopPending).toBe(true);
    expect(t.pending()[0]?.ms).toBe(1000);
    await t.fire();
    expect(t.pending()[0]?.ms).toBe(2000);
    await t.fire();
    expect(t.api.stop).toHaveBeenCalledTimes(3);
    expect(t.pending()).toHaveLength(0);
    expect(t.tokens.current()?.stopPending).toBe(false);
  });

  it('a snapshot in stopped settles an unanswered stop', async () => {
    const t = await claimed();
    t.api.stop.mockRejectedValueOnce(new ApiError('NETWORK', null));
    await t.store.stopReceiving();
    t.emit({ type: 'snapshot', state: 'stopped', pending: [{ photoId: 'p1', uploadedAt: '' }] });
    expect(t.pending()).toHaveLength(0);
    expect(t.tokens.current()?.stopPending).toBe(false);
    expect(t.receivers[0]?.applyPending).toHaveBeenCalledWith([{ photoId: 'p1', uploadedAt: '' }]);
  });

  it('back on the page, an unanswered stop is sent at once and the socket reconnects', async () => {
    const t = await claimed();
    t.api.stop.mockRejectedValueOnce(new ApiError('NETWORK', null));
    await t.store.stopReceiving();
    t.store.enterForeground();
    await flush();
    expect(t.connections[0]?.reconnectNow).toHaveBeenCalled();
    expect(t.api.stop).toHaveBeenCalledTimes(2);
    expect(t.pending()).toHaveLength(0);
  });

  it('a stop refused as gone goes to the summary', async () => {
    const t = await claimed();
    t.api.stop.mockRejectedValueOnce(new ApiError('SESSION_GONE', 410));
    await t.store.stopReceiving();
    expect(screen(t.store)).toBe('summary');
  });
});

describe('requester store: helper finished', () => {
  it('session.finished, or a snapshot in finished, marks the helper done and keeps receiving', async () => {
    const a = await claimed();
    expect(a.store.get().helperFinished).toBe(false);
    a.emit({ type: 'finished' });
    expect(a.store.get()).toMatchObject({ screen: 'claimed', helperFinished: true });
    expect(a.connections[0]?.stop).not.toHaveBeenCalled();
    const b = await claimed();
    b.emit({ type: 'snapshot', state: 'finished', pending: [] });
    expect(b.store.get()).toMatchObject({ screen: 'claimed', helperFinished: true });
  });

  it('a new session starts with the helper not done', async () => {
    const t = await claimed();
    t.emit({ type: 'finished' });
    t.emit({ type: 'windowClosed' });
    t.store.done();
    await t.store.startAsking();
    expect(t.store.get().helperFinished).toBe(false);
  });
});

describe('requester store: window closed (test 3)', () => {
  it('window.closed shows the summary; Done goes home and clears the session', async () => {
    const t = await claimed();
    const id = t.store.get().sessionId;
    t.emit({ type: 'snapshot', state: 'claimed', pending: [] });
    t.emit({ type: 'windowClosed' });
    expect(screen(t.store)).toBe('summary');
    expect(t.tokens.current()).toBeNull();
    expect(t.forgetPhotos).toHaveBeenCalledWith(id);
    expect(t.connections[0]?.stop).toHaveBeenCalled();
    t.store.done();
    expect(t.store.get()).toMatchObject({ screen: 'home', sessionId: null, received: 0 });
  });

  it('a snapshot in closed, or close 4410 after the claim, shows the summary', async () => {
    const a = await claimed();
    a.emit({ type: 'snapshot', state: 'closed', pending: [] });
    expect(screen(a.store)).toBe('summary');
    const b = await claimed();
    b.emit({ type: 'gone' });
    expect(screen(b.store)).toBe('summary');
  });
});

describe('requester store: restore after a reload (test 3)', () => {
  const stored = (patch: Partial<RequesterSession> = {}): RequesterSession => ({
    sessionId: 'r1',
    token: 'r1.requesterPart',
    qr: null,
    stopPending: false,
    ...patch,
  });
  const QR = { pngBase64: 'png', expiresAt: EXPIRES };

  it('pending with the QR shows it again with the time left', async () => {
    const t = setup(stored({ qr: QR }));
    await t.store.restore();
    expect(t.store.get()).toMatchObject({ screen: 'showingQR', sessionId: 'r1', qr: QR });
    expect(t.connections[0]?.token).toBe('r1.requesterPart');
    expect(t.pending()[0]?.ms).toBe(5 * 60_000);
  });

  it('pending without a QR is revoked and goes home', async () => {
    const t = setup(stored());
    await t.store.restore();
    expect(screen(t.store)).toBe('home');
    expect(t.api.revoke).toHaveBeenCalledWith('r1', 'r1.requesterPart');
    expect(t.tokens.current()).toBeNull();
  });

  it('claimed reconnects on Claimed and drops the stored QR', async () => {
    const t = setup(stored({ qr: QR }));
    t.api.status.mockImplementationOnce((id: string) => status(id, 'claimed'));
    await t.store.restore();
    expect(screen(t.store)).toBe('claimed');
    expect(t.tokens.current()?.qr).toBeNull();
    expect(t.connections).toHaveLength(1);
  });

  it('finished reconnects on Claimed with the helper done', async () => {
    const t = setup(stored());
    t.api.status.mockImplementationOnce((id: string) => status(id, 'finished'));
    await t.store.restore();
    expect(t.store.get()).toMatchObject({ screen: 'claimed', helperFinished: true });
  });

  it('an unanswered stop is sent again after a reload', async () => {
    const t = setup(stored({ stopPending: true }));
    t.api.status.mockImplementationOnce((id: string) => status(id, 'claimed'));
    await t.store.restore();
    expect(t.api.stop).toHaveBeenCalledWith('r1', 'r1.requesterPart');
    expect(screen(t.store)).toBe('stopped');
    expect(t.tokens.current()?.stopPending).toBe(false);
  });

  it('stopped resumes with Stop hidden and no new stop', async () => {
    const t = setup(stored({ stopPending: true }));
    t.api.status.mockImplementationOnce((id: string) => status(id, 'stopped'));
    await t.store.restore();
    expect(screen(t.store)).toBe('stopped');
    expect(t.api.stop).not.toHaveBeenCalled();
  });

  it.each(['expired', 'revoked', 'closed'] as const)(
    '%s clears the session and goes home',
    async (state) => {
      const t = setup(stored());
      t.api.status.mockImplementationOnce((id: string) => status(id, state));
      await t.store.restore();
      expect(screen(t.store)).toBe('home');
      expect(t.tokens.current()).toBeNull();
      expect(t.forgetPhotos).toHaveBeenCalledWith('r1');
      expect(t.connections).toHaveLength(0);
    },
  );

  it('a refused token clears the session', async () => {
    const t = setup(stored());
    t.api.status.mockRejectedValueOnce(new ApiError('UNAUTHORIZED', 401));
    await t.store.restore();
    expect(screen(t.store)).toBe('home');
    expect(t.tokens.current()).toBeNull();
  });

  it('no answer carries on from what the tab knows', async () => {
    const a = setup(stored({ qr: QR }));
    a.api.status.mockRejectedValueOnce(new ApiError('NETWORK', null));
    await a.store.restore();
    expect(screen(a.store)).toBe('showingQR');
    const b = setup(stored({ stopPending: true }));
    b.api.status.mockRejectedValueOnce(new ApiError('NETWORK', null));
    await b.store.restore();
    expect(b.api.stop).toHaveBeenCalled();
    expect(screen(b.store)).toBe('stopped');
  });
});
