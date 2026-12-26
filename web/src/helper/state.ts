/**
 * The helper's state, one object in an Angular signal (docs/web/flow-and-states.md). Components
 * read `state`; modules use get, set and subscribe, so they stay testable without Angular.
 */
import { signal, type Signal } from '@angular/core';
import type { Limits } from '../core/api';
import type { PhotoView, UploadCounts } from './uploader';

/**
 * opening: the claim runs; intro: before the first photo; shooting: the photo grid with Take
 * another and Finish; wrappingUp: finished, photos with a URL still sending (Keep this open, no
 * buttons); thanks: All sent; codeProblem: the code cannot be used; ended: the session was
 * stopped, revoked, expired or closed.
 */
export type Screen =
  'opening' | 'intro' | 'shooting' | 'wrappingUp' | 'thanks' | 'codeProblem' | 'ended';

/**
 * Why the code could not be used: used = someone claimed it first; invalid = wrong, unknown or
 * gone (these look identical on purpose); unreachable = no answer or a server error (Try again).
 */
export type CodeProblemReason = 'used' | 'invalid' | 'unreachable';

/** Bottom sheets over the current screen. finishPending: Finish while photos are not all sent. */
export type Sheet = 'photoRejected' | 'photoUnreadable' | 'finishPending';

export interface HelperSession {
  sessionId: string;
  token: string;
  limits: Limits;
}

export interface AppState {
  screen: Screen;
  session: HelperSession | null;
  codeProblem: CodeProblemReason | null;
  photos: readonly PhotoView[];
  uploads: UploadCounts;
  /** From the browser's online and offline events. */
  online: boolean;
  sheet: Sheet | null;
  /** "Keep this page open…": the helper came back to the page while photos were still sending. */
  keepOpen: boolean;
  /** Take another is refused: maxInFlight photos are sending (online only). */
  full: boolean;
  /** A photo from the camera app is being checked and encoded. */
  preparing: boolean;
}

export type Listener = (state: Readonly<AppState>) => void;

export interface Store {
  /** For components. */
  readonly state: Signal<Readonly<AppState>>;
  get(): Readonly<AppState>;
  set(patch: Partial<AppState>): void;
  subscribe(listener: Listener): () => void;
}

export const NO_UPLOADS: UploadCounts = { sent: 0, sending: 0, waiting: 0, failed: 0, active: 0 };

export const INITIAL_STATE: AppState = {
  screen: 'opening',
  session: null,
  codeProblem: null,
  photos: [],
  uploads: NO_UPLOADS,
  online: true,
  sheet: null,
  keepOpen: false,
  full: false,
  preparing: false,
};

export function createStore(initial: AppState = INITIAL_STATE): Store {
  const state = signal<Readonly<AppState>>(Object.freeze({ ...initial }));
  const listeners = new Set<Listener>();
  return {
    state: state.asReadonly(),
    get: () => state(),
    set(patch) {
      const next = Object.freeze({ ...state(), ...patch });
      state.set(next);
      for (const listener of [...listeners]) listener(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Photos not sent yet (sending, waiting or failed). */
export function unsent(state: Readonly<AppState>): number {
  const { sending, waiting, failed } = state.uploads;
  return sending + waiting + failed;
}
