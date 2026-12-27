import { describe, expect, it } from 'vitest';
import { memoryStorage, type StorageLike } from '../core/storage';
import { RequesterTokenStore, type RequesterSession } from './tokenStore';

const SESSION: RequesterSession = {
  sessionId: 'abc',
  token: 'abc.requesterPart',
  qr: { pngBase64: 'iVBO', expiresAt: '2026-12-26T10:05:00.000Z' },
  stopPending: false,
};

describe('requester token store (test 9)', () => {
  it('keeps the current id and the session under their keys in the given storage', () => {
    const storage = memoryStorage();
    const tokens = new RequesterTokenStore(storage);
    tokens.save(SESSION);
    expect(storage.data.get('picplease.requester.current')).toBe('abc');
    expect(JSON.parse(storage.data.get('picplease.requester.abc') ?? '')).toEqual(SESSION);
    expect(new RequesterTokenStore(storage).current()).toEqual(SESSION);
  });

  it('defaults to sessionStorage, never localStorage', () => {
    sessionStorage.clear();
    localStorage.clear();
    new RequesterTokenStore().save(SESSION);
    expect(sessionStorage.getItem('picplease.requester.abc')).toContain('requesterPart');
    expect(localStorage.length).toBe(0);
    sessionStorage.clear();
  });

  it('updates the QR and the stop flag, and clears both keys', () => {
    const storage = memoryStorage();
    const tokens = new RequesterTokenStore(storage);
    tokens.save(SESSION);
    tokens.update('abc', { qr: null, stopPending: true });
    expect(tokens.current()).toEqual({ ...SESSION, qr: null, stopPending: true });
    tokens.clear('abc');
    expect(tokens.current()).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it('drops a broken record', () => {
    const storage = memoryStorage();
    storage.setItem('picplease.requester.current', 'abc');
    storage.setItem('picplease.requester.abc', '{"sessionId":"other","token":"t"}');
    expect(new RequesterTokenStore(storage).current()).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it('works in memory when storage throws', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    const tokens = new RequesterTokenStore(broken);
    expect(() => {
      tokens.save(SESSION);
    }).not.toThrow();
    expect(tokens.current()).toBeNull();
    const memory = new RequesterTokenStore(null);
    memory.save(SESSION);
    expect(memory.current()).toEqual(SESSION);
  });
});
