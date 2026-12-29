import { describe, expect, it } from 'vitest';
import { CLOSE_GONE, type SocketLike } from '../core/realtime';
import { createRequesterRealtime, toEvent, type RequesterEvent } from './realtime';

class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  readonly sent: string[] = [];
  constructor(readonly url: string) {}
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.onclose = null;
  }
}

function setup() {
  const sockets: FakeSocket[] = [];
  const events: RequesterEvent[] = [];
  let wake: (() => void) | null = null;
  const realtime = createRequesterRealtime({
    url: 'wss://api.picplease.app/ws',
    token: 'abc.requesterPart',
    onEvent: (event) => events.push(event),
    createSocket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    sleep: () =>
      new Promise<void>((resolve) => {
        wake = resolve;
      }),
    jitter: () => 1,
  });
  realtime.start();
  const last = () => sockets.at(-1) as FakeSocket;
  return { realtime, sockets, events, last, wake: () => wake?.() };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('requester realtime', () => {
  it('sends the token in the first message, never in the URL (test 9)', () => {
    const { last } = setup();
    last().onopen?.();
    expect(last().url).not.toContain('requesterPart');
    expect(JSON.parse(last().sent[0] ?? '')).toEqual({ type: 'auth', token: 'abc.requesterPart' });
  });

  it('maps the requester messages and ignores the rest', () => {
    const { last, events } = setup();
    const send = (type: string, data: unknown = {}) => {
      last().onmessage?.({ data: JSON.stringify({ type, data }) });
    };
    send('snapshot', {
      role: 'requester',
      session: { sessionId: 'abc', state: 'claimed' },
      pendingPhotos: [{ photoId: 'p1', sizeBytes: 1, uploadedAt: 't' }],
    });
    send('session.claimed');
    send('photo.ready', { photoId: 'p2' });
    send('photo.ready', {});
    send('session.expired');
    send('session.finished', { sessionId: 'abc' });
    send('window.closed', { delivered: 3 });
    send('session.ended');
    last().onmessage?.({ data: 'not json' });
    expect(events).toEqual([
      { type: 'snapshot', state: 'claimed', pending: [{ photoId: 'p1', uploadedAt: 't' }] },
      { type: 'claimed' },
      { type: 'photoReady', photoId: 'p2' },
      { type: 'expired' },
      { type: 'finished' },
      { type: 'windowClosed' },
    ]);
  });

  it('a snapshot with an unknown state is ignored', () => {
    expect(toEvent('snapshot', { session: { state: 'weird' } })).toBeNull();
  });

  it('close 4410 is gone', () => {
    const { last, events } = setup();
    last().onclose?.({ code: CLOSE_GONE });
    expect(events).toEqual([{ type: 'gone' }]);
  });

  it('any other close is disconnected, and a stop is not', () => {
    const { realtime, last, events } = setup();
    last().onclose?.({ code: 1006 });
    expect(events).toEqual([{ type: 'disconnected' }]);
    realtime.stop();
    expect(events).toHaveLength(1);
  });

  it('reconnectNow connects at once and drops the waiting reconnect', async () => {
    const { realtime, sockets, last, wake } = setup();
    realtime.reconnectNow();
    expect(sockets).toHaveLength(1);
    last().onclose?.({ code: 1006 });
    await flush();
    expect(sockets).toHaveLength(1);
    realtime.reconnectNow();
    expect(sockets).toHaveLength(2);
    wake();
    await flush();
    expect(sockets).toHaveLength(2);
    realtime.stop();
    realtime.reconnectNow();
    expect(sockets).toHaveLength(2);
  });
});
