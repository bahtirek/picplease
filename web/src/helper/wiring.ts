/**
 * Store watchers used by helperFlow.ts: the WebSocket runs from the claim until All sent or Session
 * ended; the grid's thumbnail URLs follow the photos and go when the session is over.
 */
import type { AppState, Store } from './state';
import type { ThumbUrls } from './thumbs';

export interface Startable {
  start(): void;
  stop(): void;
}

function over(state: Readonly<AppState>): boolean {
  return state.screen === 'thanks' || state.screen === 'ended' || state.screen === 'codeProblem';
}

/** Starts one socket per session token; stops it when the session is over. */
export function connectRealtime(
  store: Store,
  create: (session: NonNullable<AppState['session']>) => Startable,
): () => void {
  let socket: Startable | null = null;
  let token: string | null = null;
  const watch = (state: Readonly<AppState>): void => {
    if (over(state) || !state.session) {
      socket?.stop();
      socket = null;
      token = null;
      return;
    }
    if (state.session.token === token) return;
    socket?.stop();
    token = state.session.token;
    socket = create(state.session);
    socket.start();
  };
  const unsubscribe = store.subscribe(watch);
  watch(store.get());
  return () => {
    unsubscribe();
    socket?.stop();
  };
}

export function connectThumbs(store: Store, thumbs: ThumbUrls): () => void {
  const watch = (state: Readonly<AppState>): void => {
    if (over(state)) thumbs.clear();
    else thumbs.sync(state.photos);
  };
  const unsubscribe = store.subscribe(watch);
  watch(store.get());
  return unsubscribe;
}
