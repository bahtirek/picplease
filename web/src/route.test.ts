import { describe, expect, it, vi } from 'vitest';
import type { HistoryLike, LocationLike } from './helper/linkParser';
import { pickRoute, startApp, type FlowLoaders } from './route';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function at(href: string): { location: LocationLike; history: HistoryLike & { calls: string[] } } {
  const url = new URL(href);
  const location = { href, pathname: url.pathname, search: url.search, hash: url.hash };
  const calls: string[] = [];
  const history = {
    state: null,
    replaceState: (_data: unknown, _unused: string, next?: string | URL | null) => {
      calls.push(`replace ${String(next)}`);
      // The real address bar loses the fragment.
      location.hash = '';
      location.href = new URL(String(next), href).href;
    },
    calls,
  };
  return { location, history };
}

function loaders(calls: string[]): FlowLoaders {
  return {
    helper: () => {
      calls.push('load helper');
      return Promise.resolve({
        startHelper: (link) => {
          calls.push(`start helper ${link.sessionId} ${String(link.secret)}`);
          return Promise.resolve();
        },
      });
    },
    traveler: () => {
      calls.push('load traveler');
      return Promise.resolve({
        startTraveler: () => {
          calls.push('start traveler');
          return Promise.resolve();
        },
      });
    },
  };
}

describe('pickRoute', () => {
  it('picks the helper flow for a session link and keeps the secret', () => {
    const { location, history } = at(`https://picplease.app/s/${ID}#s3cret`);
    expect(pickRoute(location, history)).toEqual({
      flow: 'helper',
      link: { sessionId: ID, secret: 's3cret' },
    });
  });

  it('picks the traveler flow for /ask, with or without a trailing slash', () => {
    for (const path of ['/ask', '/ask/']) {
      const { location, history } = at(`https://picplease.app${path}`);
      expect(pickRoute(location, history)).toEqual({ flow: 'traveler' });
    }
  });

  it('picks nothing for other paths or a broken session link', () => {
    for (const path of ['/', '/asking', '/s/not-an-id#x', '/ask/more']) {
      const { location, history } = at(`https://picplease.app${path}`);
      expect(pickRoute(location, history)).toBeNull();
    }
  });

  it('clears the fragment of a broken session link too', () => {
    const { location, history } = at('https://picplease.app/s/not-an-id#s3cret');
    pickRoute(location, history);
    expect(history.calls).toEqual(['replace /s/not-an-id']);
  });
});

describe('startApp', () => {
  it('clears the fragment before the helper flow loads', async () => {
    const { location, history } = at(`https://picplease.app/s/${ID}#s3cret`);
    const calls = history.calls;
    await startApp(location, history, loaders(calls));
    expect(calls).toEqual([`replace /s/${ID}`, 'load helper', `start helper ${ID} s3cret`]);
    expect(location.href).not.toContain('s3cret');
  });

  it('loads only the traveler flow on /ask', async () => {
    const { location, history } = at('https://picplease.app/ask');
    const calls: string[] = [];
    await startApp(location, history, loaders(calls));
    expect(calls).toEqual(['load traveler', 'start traveler']);
  });

  it('loads no flow on other paths', async () => {
    const { location, history } = at('https://picplease.app/');
    const load = { helper: vi.fn(), traveler: vi.fn() };
    await startApp(location, history, load);
    expect(load.helper).not.toHaveBeenCalled();
    expect(load.traveler).not.toHaveBeenCalled();
  });
});
