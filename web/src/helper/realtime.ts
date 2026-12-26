/**
 * The helper's WebSocket (optional): used only to learn that the session finished or ended
 * (docs/web/flow-and-states.md "Leaving the page").
 */
import { Realtime, type SocketOptions } from '../core/realtime';
import type { HelperFlow } from './flow';

const GONE_STATES: readonly string[] = ['revoked', 'expired', 'closed', 'stopped'];

export interface HelperRealtimeDeps extends SocketOptions {
  url: string;
  token: string;
  flow: Pick<HelperFlow, 'sessionFinished' | 'sessionEnded'>;
}

export function createHelperRealtime(deps: HelperRealtimeDeps): Realtime {
  const { flow, url, token, ...options } = deps;
  return new Realtime({
    ...options,
    url,
    token,
    onGone: () => {
      flow.sessionEnded();
    },
    onMessage: (type, data) => {
      if (type === 'snapshot') {
        const state = (data as { session?: { state?: unknown } } | undefined)?.session?.state;
        if (state === 'finished') void flow.sessionFinished();
        else if (typeof state === 'string' && GONE_STATES.includes(state)) flow.sessionEnded();
      } else if (type === 'session.finished') {
        void flow.sessionFinished();
      } else if (type === 'session.ended') {
        flow.sessionEnded();
      }
    },
  });
}
