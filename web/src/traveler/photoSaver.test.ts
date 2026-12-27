import { describe, expect, it, vi } from 'vitest';
import { PhotoSaver, type ShareLike } from './photoSaver';

const photos = [
  { photoId: 'p1', blob: new Blob(['a'], { type: 'image/jpeg' }) },
  { photoId: 'p2', blob: new Blob(['b'], { type: 'image/jpeg' }) },
];

function setup(navigator: ShareLike) {
  const revokeObjectUrl = vi.fn();
  const scheduled: (() => void)[] = [];
  const clicks: { href: string; download: string }[] = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicks.push({ href: this.href, download: this.download });
  });
  const saver = new PhotoSaver({
    navigator,
    document,
    createObjectUrl: (blob) => `blob:https://picplease.app/${String(blob.size)}`,
    revokeObjectUrl,
    now: () => new Date(2026, 11, 26, 10, 3),
    schedule: (run) => {
      scheduled.push(run);
    },
  });
  return { saver, revokeObjectUrl, scheduled, clicks, click };
}

describe('PhotoSaver', () => {
  it('shares the photos as JPEG files where the browser can share files', async () => {
    const share = vi.fn((_data: { files: File[] }) => Promise.resolve());
    const t = setup({ canShare: () => true, share });
    expect(t.saver.sharesFiles()).toBe(true);
    const result = t.saver.save(photos);
    expect(share).toHaveBeenCalledTimes(1); // before any await: the tap's user gesture
    expect(await result).toBe('saved');
    const files = share.mock.calls[0]?.[0].files ?? [];
    expect(files.map((f) => [f.name, f.type])).toEqual([
      ['PicPlease-20261226-1003-1.jpg', 'image/jpeg'],
      ['PicPlease-20261226-1003-2.jpg', 'image/jpeg'],
    ]);
    expect(t.clicks).toHaveLength(0);
    t.click.mockRestore();
  });

  it('a closed share sheet is cancelled, any other error failed', async () => {
    const abort = new DOMException('closed', 'AbortError');
    const t = setup({ canShare: () => true, share: () => Promise.reject(abort) });
    expect(await t.saver.save(photos)).toBe('cancelled');
    const u = setup({
      canShare: () => true,
      share: () => Promise.reject(new DOMException('no', 'NotAllowedError')),
    });
    expect(await u.saver.save(photos)).toBe('failed');
    t.click.mockRestore();
  });

  it('downloads each photo when files cannot be shared', async () => {
    const share = vi.fn(() => Promise.resolve());
    const t = setup({ canShare: () => false, share });
    expect(t.saver.sharesFiles()).toBe(false);
    expect(await t.saver.save(photos)).toBe('saved');
    expect(share).not.toHaveBeenCalled();
    expect(t.clicks.map((c) => c.download)).toEqual([
      'PicPlease-20261226-1003-1.jpg',
      'PicPlease-20261226-1003-2.jpg',
    ]);
    expect(document.querySelectorAll('a[download]')).toHaveLength(0);
    expect(t.revokeObjectUrl).not.toHaveBeenCalled();
    for (const run of t.scheduled) run();
    expect(t.revokeObjectUrl).toHaveBeenCalledTimes(2);
    t.click.mockRestore();
  });

  it('downloads where the browser has no share at all', async () => {
    const t = setup({});
    expect(t.saver.sharesFiles()).toBe(false);
    expect(await t.saver.save(photos)).toBe('saved');
    expect(t.clicks).toHaveLength(2);
    t.click.mockRestore();
  });
});
