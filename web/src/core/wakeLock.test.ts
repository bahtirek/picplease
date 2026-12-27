import { describe, expect, it, vi } from 'vitest';
import { ScreenWakeLock, type SentinelLike, type WakeLockDeps } from './wakeLock';

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setup(refuse = false) {
  const sentinels: { release: ReturnType<typeof vi.fn> }[] = [];
  const listeners = new Set<() => void>();
  const doc = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  const request = vi.fn(() => {
    if (refuse) return Promise.reject(new Error('NotAllowedError'));
    const sentinel = { release: vi.fn(() => Promise.resolve()) };
    sentinels.push(sentinel);
    return Promise.resolve<SentinelLike>(sentinel);
  });
  const lock = new ScreenWakeLock({
    wakeLock: { request },
    document: doc as unknown as WakeLockDeps['document'],
  });
  const show = (state: DocumentVisibilityState) => {
    doc.visibilityState = state;
    listeners.forEach((fn) => {
      fn();
    });
  };
  return { lock, request, sentinels, listeners, show };
}

describe('ScreenWakeLock', () => {
  it('asks for the screen lock once and releases it', async () => {
    const { lock, request, sentinels, listeners } = setup();
    lock.acquire();
    lock.acquire();
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('screen');
    lock.release();
    expect(sentinels[0]?.release).toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });

  it('asks again when the page is visible after being hidden', async () => {
    const { lock, request, show } = setup();
    lock.acquire();
    await flush();
    show('hidden');
    show('visible');
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('a lock granted after release is let go at once', async () => {
    const { lock, sentinels } = setup();
    lock.acquire();
    lock.release();
    await flush();
    expect(sentinels[0]?.release).toHaveBeenCalled();
  });

  it('a refusal or a missing API changes nothing', async () => {
    const { lock } = setup(true);
    lock.acquire();
    await flush();
    lock.release();
    const none = new ScreenWakeLock({
      document: {
        visibilityState: 'visible',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    none.acquire();
    none.release();
  });
});
