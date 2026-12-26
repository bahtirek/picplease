/**
 * Start-up: claim with the link's secret (Opening shows meanwhile), or after a reload reuse this
 * tab's stored token and the photos not yet confirmed. Claim errors become a codeProblem reason;
 * "unreachable" offers Try again, which claims once more with the same secret.
 */
import { ApiError, type ApiClient } from '../core/api';
import type { HelperFlow } from './flow';
import type { ParsedLink } from './linkParser';
import type { PhotoStore } from './photoStore';
import type { CodeProblemReason, Store } from './state';
import type { TokenStore } from './tokenStore';

export interface StartupDeps {
  link: ParsedLink;
  api: Pick<ApiClient, 'claim'>;
  tokens: TokenStore;
  photos: PhotoStore;
  store: Store;
  flow: Pick<HelperFlow, 'begin'>;
}

export interface Startup {
  /** Resolves once the first screen after Opening is chosen. */
  start(): Promise<void>;
  /** Try again on Can't connect. */
  retry(): Promise<void>;
}

export function createStartup(deps: StartupDeps): Startup {
  const { store, tokens, photos, link } = deps;
  let claiming = false;

  const claim = async (): Promise<void> => {
    if (claiming || link.secret === null) return;
    claiming = true;
    store.set({ screen: 'opening', codeProblem: null });
    try {
      const claimed = await deps.api.claim(link.sessionId, link.secret);
      const session = {
        sessionId: link.sessionId,
        token: claimed.helperToken,
        limits: claimed.limits,
      };
      tokens.save(session);
      // A new session on this phone: photos left from another session go.
      await photos.keepOnly(session.sessionId);
      deps.flow.begin(session);
    } catch (error) {
      fail(store, claimProblem(error));
    } finally {
      claiming = false;
    }
  };

  return {
    async start() {
      store.set({ screen: 'opening', session: null, codeProblem: null });
      // After a reload the fragment is gone; the tab's own stored token carries on.
      const stored = tokens.load(link.sessionId);
      if (stored) {
        const restored = await photos.list(stored.sessionId).catch(() => []);
        deps.flow.begin(stored, restored, tokens.loadSent(stored.sessionId));
        return;
      }
      if (link.secret === null) {
        fail(store, 'invalid');
        return;
      }
      await claim();
    },
    async retry() {
      if (store.get().codeProblem !== 'unreachable') return;
      await claim();
    },
  };
}

/**
 * If only the answer to an earlier claim was lost, Try again gets ALREADY_CLAIMED and shows
 * "used": rare, and the backend cannot tell the two apart (docs/web/flow-and-states.md).
 */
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
