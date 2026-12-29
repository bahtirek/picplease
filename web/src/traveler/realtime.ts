/**
 * The traveler's WebSocket messages (docs/web/plan.md "Realtime messages"): `snapshot` (with
 * `pendingPhotos`), `session.claimed`, `photo.ready`, `session.expired`, `session.finished`, `window.closed`; close
 * 4401 or 4410 means the session is gone, any other close is `disconnected`. Malformed messages
 * are ignored.
 */
import { SESSION_STATES, readPendingList, type PendingPhoto, type SessionState } from '../core/api';
import { Realtime, type SocketOptions } from '../core/realtime';

export type RequesterEvent =
  | { type: 'snapshot'; state: SessionState; pending: PendingPhoto[] }
  | { type: 'claimed' }
  | { type: 'photoReady'; photoId: string }
  | { type: 'expired' }
  /** The helper finished: no more photos, the window stays open until they are saved. */
  | { type: 'finished' }
  | { type: 'windowClosed' }
  | { type: 'gone' }
  /** The socket dropped and is reconnecting; the next snapshot means it is back. */
  | { type: 'disconnected' };

export interface RequesterRealtimeDeps extends SocketOptions {
  url: string;
  token: string;
  onEvent: (event: RequesterEvent) => void;
}

export function createRequesterRealtime(deps: RequesterRealtimeDeps): Realtime {
  const { url, token, onEvent, ...options } = deps;
  return new Realtime({
    ...options,
    url,
    token,
    onGone: () => {
      onEvent({ type: 'gone' });
    },
    onDrop: () => {
      onEvent({ type: 'disconnected' });
    },
    onMessage: (type, data) => {
      const event = toEvent(type, data);
      if (event) onEvent(event);
    },
  });
}

export function toEvent(type: string, data: unknown): RequesterEvent | null {
  const record = isRecord(data) ? data : {};
  switch (type) {
    case 'snapshot': {
      const session = isRecord(record.session) ? record.session : {};
      const state = SESSION_STATES.find((s) => s === session.state);
      return state
        ? { type: 'snapshot', state, pending: readPendingList(record.pendingPhotos) }
        : null;
    }
    case 'session.claimed':
      return { type: 'claimed' };
    case 'photo.ready':
      return typeof record.photoId === 'string' && record.photoId !== ''
        ? { type: 'photoReady', photoId: record.photoId }
        : null;
    case 'session.expired':
      return { type: 'expired' };
    case 'session.finished':
      return { type: 'finished' };
    case 'window.closed':
      return { type: 'windowClosed' };
    default:
      return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
