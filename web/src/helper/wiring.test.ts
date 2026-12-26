import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_LIMITS } from '../core/api';
import { createStore, INITIAL_STATE } from './state';
import { ThumbUrls } from './thumbs';
import { connectRealtime, connectThumbs } from './wiring';

const SESSION = { sessionId: 's1', token: 't1', limits: DEFAULT_LIMITS };

describe('connectRealtime', () => {
  it('starts one socket per session token and stops it when the session is over', () => {
    const store = createStore(INITIAL_STATE);
    const socket = { start: vi.fn(), stop: vi.fn() };
    const create = vi.fn(() => socket);
    connectRealtime(store, create);
    expect(create).not.toHaveBeenCalled();
    store.set({ session: SESSION, screen: 'intro' });
    store.set({ screen: 'shooting' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(SESSION);
    expect(socket.start).toHaveBeenCalledTimes(1);
    store.set({ screen: 'thanks' });
    expect(socket.stop).toHaveBeenCalledTimes(1);
  });
});

describe('connectThumbs', () => {
  it('follows the photos and revokes all URLs once the session is over', () => {
    const store = createStore(INITIAL_STATE);
    const api = { createObjectURL: vi.fn(() => 'blob:1'), revokeObjectURL: vi.fn() };
    const thumbs = new ThumbUrls(api);
    connectThumbs(store, thumbs);
    store.set({ photos: [{ id: 'a', n: 1, status: 'sending', thumb: new Blob() }] });
    expect(thumbs.get('a')).toBe('blob:1');
    store.set({ screen: 'ended' });
    expect(api.revokeObjectURL).toHaveBeenCalledWith('blob:1');
    expect(thumbs.get('a')).toBeUndefined();
  });
});
