/**
 * Picks the flow from the address before anything else runs (docs/web/plan.md, "One app, two
 * flows"). For a session link the secret is read and the fragment cleared before the helper flow
 * is loaded, so the secret is never visible while a chunk downloads.
 */
import {
  readLink,
  type HistoryLike,
  type LocationLike,
  type ParsedLink,
} from './helper/linkParser';

export type Route = { flow: 'helper'; link: ParsedLink } | { flow: 'traveler' };

const SESSION_PREFIX = /^\/s\//;
const ASK_PATH = /^\/ask\/?$/;

/** Returns null for any other path (Nginx does not serve those). */
export function pickRoute(location: LocationLike, history: HistoryLike): Route | null {
  if (SESSION_PREFIX.test(location.pathname)) {
    const link = readLink(location, history);
    return link ? { flow: 'helper', link } : null;
  }
  if (ASK_PATH.test(location.pathname)) return { flow: 'traveler' };
  return null;
}

export interface FlowLoaders {
  helper: () => Promise<{ startHelper: (link: ParsedLink) => Promise<void> }>;
  traveler: () => Promise<{ startTraveler: () => Promise<void> }>;
}

export async function startApp(
  location: LocationLike,
  history: HistoryLike,
  load: FlowLoaders,
): Promise<void> {
  const route = pickRoute(location, history);
  if (route?.flow === 'helper') {
    const { startHelper } = await load.helper();
    await startHelper(route.link);
  } else if (route?.flow === 'traveler') {
    const { startTraveler } = await load.traveler();
    await startTraveler();
  }
}
