import { describe, expect, it, vi } from 'vitest';
import { ApiError, DEFAULT_LIMITS, type ServerErrorCode } from '../core/api';
import { MemoryPhotoStore } from './photoStore';
import { claimProblem, createStartup, type StartupDeps } from './startup';
import { createStore } from './state';
import { TokenStore, type StorageLike } from './tokenStore';

const ID = '3428da7f-d9f8-48a5-879b-971b2e1c3a54';
const SECRET = 'pairing-secret';

function memoryStorage() {
  const items = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    removeItem: (k) => items.delete(k),
  };
  return { items, storage };
}

function setup(secret: string | null = SECRET) {
  const store = createStore();
  const { items, storage } = memoryStorage();
  const tokens = new TokenStore(storage);
  const photos = new MemoryPhotoStore();
  const claim = vi.fn<StartupDeps['api']['claim']>(() =>
    Promise.resolve({ sessionId: ID, helperToken: 'helper.token', limits: DEFAULT_LIMITS }),
  );
  const flow = { begin: vi.fn() };
  const startup = createStartup({
    link: { sessionId: ID, secret },
    api: { claim },
    tokens,
    photos,
    store,
    flow,
  });
  return { store, items, tokens, photos, claim, flow, startup };
}

describe('startup', () => {
  it('shows Opening while the claim runs, then begins with the session', async () => {
    const { store, startup, claim, flow, tokens } = setup();
    const started = startup.start();
    expect(store.get().screen).toBe('opening');
    await started;
    expect(claim).toHaveBeenCalledExactlyOnceWith(ID, SECRET);
    const session = { sessionId: ID, token: 'helper.token', limits: DEFAULT_LIMITS };
    expect(flow.begin).toHaveBeenCalledExactlyOnceWith(session);
    expect(tokens.load(ID)).toEqual(session);
  });

  it('a new session deletes photos left from another session', async () => {
    const { startup, photos } = setup();
    const blob = new Blob(['x']);
    await photos.put({ id: 'a', sessionId: 'other', blob, thumb: blob, createdAt: 1 });
    await startup.start();
    expect(photos.photos.size).toBe(0);
  });

  it('wrong secret and unknown session lead to the same codeProblem (test 16)', async () => {
    for (const code of ['NOT_FOUND', 'UNAUTHORIZED', 'SESSION_GONE'] as const) {
      const { store, startup, claim } = setup();
      claim.mockRejectedValueOnce(new ApiError(code, null));
      await startup.start();
      expect(store.get()).toMatchObject({ screen: 'codeProblem', codeProblem: 'invalid' });
    }
  });

  it.each([
    ['ALREADY_CLAIMED', 'used'],
    ['SESSION_FINISHED', 'invalid'],
    ['INVALID_REQUEST', 'invalid'],
    ['INTERNAL_ERROR', 'unreachable'],
    ['RATE_LIMITED', 'unreachable'],
    ['NETWORK', 'unreachable'],
  ] as const)('claim error %s is %s', (code, reason) => {
    expect(claimProblem(new ApiError(code as ServerErrorCode | 'NETWORK', null))).toBe(reason);
  });

  it('treats a non-ApiError failure as unreachable', () => {
    expect(claimProblem(new TypeError('x'))).toBe('unreachable');
  });

  it('Try again claims once more with the same secret', async () => {
    const { store, startup, claim, flow } = setup();
    claim.mockRejectedValueOnce(new ApiError('NETWORK', null));
    await startup.start();
    expect(store.get().codeProblem).toBe('unreachable');
    const retrying = startup.retry();
    expect(store.get().screen).toBe('opening');
    await retrying;
    expect(claim).toHaveBeenCalledTimes(2);
    expect(claim.mock.calls[1]).toEqual([ID, SECRET]);
    expect(flow.begin).toHaveBeenCalledOnce();
  });

  it('Try again does nothing unless the problem is the connection', async () => {
    const { startup, claim } = setup();
    claim.mockRejectedValueOnce(new ApiError('ALREADY_CLAIMED', null));
    await startup.start();
    await startup.retry();
    expect(claim).toHaveBeenCalledOnce();
  });

  it('a link with no secret is codeProblem without calling the API (test 2)', async () => {
    const { store, startup, claim } = setup(null);
    await startup.start();
    expect(store.get()).toMatchObject({ screen: 'codeProblem', codeProblem: 'invalid' });
    expect(claim).not.toHaveBeenCalled();
  });

  it('a reload (fragment gone) reuses the stored token, photos and sent count', async () => {
    const { startup, claim, flow, tokens, photos } = setup(null);
    const session = { sessionId: ID, token: 'helper.token', limits: DEFAULT_LIMITS };
    tokens.save(session);
    tokens.saveSent(ID, 3);
    const blob = new Blob(['x']);
    const stored = { id: 'a', sessionId: ID, blob, thumb: blob, createdAt: 1 };
    await photos.put(stored);
    await startup.start();
    expect(claim).not.toHaveBeenCalled();
    expect(flow.begin).toHaveBeenCalledExactlyOnceWith(session, [stored], 3);
  });

  it('stores the token in sessionStorage only, keyed by session id (test 14)', async () => {
    const { startup, items } = setup();
    await startup.start();
    expect([...items.keys()]).toEqual([`picplease.helper.${ID}`]);
  });

  it('still works when storage is unavailable', async () => {
    const store = createStore();
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const flow = { begin: vi.fn() };
    const startup = createStartup({
      link: { sessionId: ID, secret: SECRET },
      api: {
        claim: () => Promise.resolve({ sessionId: ID, helperToken: 't', limits: DEFAULT_LIMITS }),
      },
      tokens: new TokenStore(broken),
      photos: new MemoryPhotoStore(),
      store,
      flow,
    });
    await startup.start();
    expect(flow.begin).toHaveBeenCalledOnce();
  });
});

describe('tokenStore', () => {
  it('keeps the sent count and clears it with the session', () => {
    const { items, storage } = memoryStorage();
    const tokens = new TokenStore(storage);
    tokens.save({ sessionId: ID, token: 't', limits: DEFAULT_LIMITS });
    tokens.saveSent(ID, 4);
    expect(tokens.loadSent(ID)).toBe(4);
    expect(tokens.loadSent('other')).toBe(0);
    tokens.clear(ID);
    expect(items.size).toBe(0);
  });
});

describe('MemoryPhotoStore', () => {
  it('lists a session oldest first, keeps only one session, deletes a session', async () => {
    const store = new MemoryPhotoStore();
    const blob = new Blob(['x']);
    await store.put({ id: 'b', sessionId: ID, blob, thumb: blob, createdAt: 2 });
    await store.put({ id: 'a', sessionId: ID, blob, thumb: blob, createdAt: 1 });
    await store.put({ id: 'c', sessionId: 'other', blob, thumb: blob, createdAt: 0 });
    expect((await store.list(ID)).map((p) => p.id)).toEqual(['a', 'b']);
    await store.keepOnly(ID);
    expect(store.photos.has('c')).toBe(false);
    await store.deleteSession(ID);
    expect(store.photos.size).toBe(0);
  });
});
