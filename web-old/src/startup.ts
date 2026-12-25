/**
 * Start-up: parse the link, show the intro while the claim runs (or reuse this tab's token after a
 * reload), pick the first screen. The intro is shown once per session; a reload after it asks for
 * the camera at once (cameraAccess, whose button stays if the browser wants a tap).
 */
import { ApiError, type ApiClient } from './api';
import { readLink, type HistoryLike, type LocationLike } from './linkParser';
import type { CodeProblemReason, Store } from './state';
import type { TokenStore } from './tokenStore';

export interface StartupDeps {
  location: LocationLike;
  history: HistoryLike;
  api: Pick<ApiClient, 'claim'>;
  tokens: TokenStore;
  store: Store;
  /** Asks for the camera without a tap; called on a reload after the intro was shown. */
  requestCamera?: () => void;
}

export async function start(deps: StartupDeps): Promise<void> {
  const { store, tokens } = deps;
  store.set({ screen: 'opening', session: null, codeProblem: null, cameraProblem: null });

  const link = readLink(deps.location, deps.history);
  if (!link) {
    fail(store, 'invalid');
    return;
  }

  // After a reload the fragment is gone; the tab's own stored token carries on.
  const stored = tokens.load(link.sessionId);
  if (stored) {
    if (tokens.introShown(link.sessionId)) {
      // Reload after the intro: skip it and ask for the camera straight away.
      store.set({ screen: 'cameraAccess', session: stored });
      deps.requestCamera?.();
      return;
    }
    tokens.markIntroShown(link.sessionId);
    store.set({ screen: 'intro', session: stored });
    return;
  }
  if (link.secret === null) {
    fail(store, 'invalid');
    return;
  }

  // The intro shows while the claim is in flight; Start camera waits for the claim if needed.
  store.set({ screen: 'intro' });
  tokens.markIntroShown(link.sessionId);
  try {
    const claimed = await deps.api.claim(link.sessionId, link.secret);
    const session = {
      sessionId: link.sessionId,
      token: claimed.helperToken,
      limits: claimed.limits,
    };
    tokens.save(session);
    // Only the session changes: the helper may still be reading the intro, or Start camera is
    // already waiting for it.
    if (store.get().screen === 'intro') store.set({ session });
  } catch (error) {
    if (store.get().screen === 'intro') fail(store, claimProblem(error));
  }
}

/** The claim is not retried: the secret may already be spent if only the answer was lost. */
export function claimProblem(error: unknown): CodeProblemReason {
  if (!(error instanceof ApiError)) return 'unreachable';
  switch (error.code) {
    case 'ALREADY_CLAIMED':
      return 'used';
    case 'NOT_FOUND':
    case 'UNAUTHORIZED':
    case 'SESSION_GONE':
    case 'SESSION_FINISHED':
    case 'INVALID_REQUEST':
      return 'invalid';
    default:
      return 'unreachable';
  }
}

function fail(store: Store, reason: CodeProblemReason): void {
  store.set({ screen: 'codeProblem', session: null, codeProblem: reason });
}
