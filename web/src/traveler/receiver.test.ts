import { describe, expect, it, vi } from 'vitest';
import { ApiError, type PendingPhotos } from '../core/api';
import { memoryStorage } from '../core/storage';
import { PhotoLedger } from './photoLedger';
import type { SaveResult } from './photoSaver';
import { DOWNLOAD_ROUNDS, PhotoReceiver, STOP_CHECK_TIMEOUT_MS } from './receiver';

interface Timer {
  run: () => void;
  ms: number;
  cancelled: boolean;
}

const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

function setup(options: { ledger?: PhotoLedger; saveResult?: SaveResult } = {}) {
  const storage = memoryStorage();
  const ledger = options.ledger ?? new PhotoLedger('s1', storage);
  const timers: Timer[] = [];
  const photoShown = vi.fn();
  const api = {
    downloadUrl: vi.fn((photoId: string) =>
      Promise.resolve({ photoId, url: `https://r2.test/${photoId}`, expiresAt: '' }),
    ),
    ack: vi.fn((_photoId: string) => Promise.resolve()),
    pendingPhotos: vi.fn((): Promise<PendingPhotos> =>
      Promise.resolve({ state: 'claimed', photos: [], uploading: 0 }),
    ),
  };
  const saver = { save: vi.fn(() => Promise.resolve(options.saveResult ?? 'saved')) };
  const fetchPhoto = vi.fn((url: string) => Promise.resolve(new Blob([url])));
  const decodes = vi.fn(() => Promise.resolve(true));
  const revokeObjectUrl = vi.fn();
  const receiver = new PhotoReceiver({
    context: { sessionId: 's1', token: 's1.token', photoShown },
    api,
    ledger,
    saver,
    fetchPhoto,
    decodes,
    createObjectUrl: (blob) => `blob:${String(blob.size)}`,
    revokeObjectUrl,
    schedule: (run, ms) => {
      const timer = { run, ms, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  });
  const live = () => timers.filter((t) => !t.cancelled);
  const fire = async () => {
    const timer = live()[0];
    if (!timer) throw new Error('no timer');
    timer.cancelled = true;
    timer.run();
    await flush();
  };
  const statuses = () => receiver.state().photos.map((p) => `${p.photoId}:${p.status}`);
  return {
    receiver,
    api,
    ledger,
    storage,
    saver,
    fetchPhoto,
    decodes,
    photoShown,
    revokeObjectUrl,
    timers,
    live,
    fire,
    statuses,
  };
}

describe('PhotoReceiver: download and show', () => {
  it('fetches the signed URL, checks it decodes and shows it as not saved yet', async () => {
    const t = setup();
    t.receiver.photoReady('p1');
    expect(t.statuses()).toEqual(['p1:arriving']);
    await flush();
    expect(t.api.downloadUrl).toHaveBeenCalledWith('p1', 's1.token');
    expect(t.fetchPhoto).toHaveBeenCalledWith('https://r2.test/p1');
    expect(t.statuses()).toEqual(['p1:ready']);
    expect(t.receiver.state().photos[0]?.url).toMatch(/^blob:/);
    expect(t.photoShown).toHaveBeenCalledTimes(1);
    expect(t.api.ack).not.toHaveBeenCalled();
  });

  it('works on one photo at a time and ignores a photo it already has', async () => {
    const t = setup();
    let release: () => void = () => undefined;
    t.fetchPhoto.mockImplementationOnce(
      (url) =>
        new Promise<Blob>((resolve) => {
          release = () => {
            resolve(new Blob([url]));
          };
        }),
    );
    t.receiver.applyPending([
      { photoId: 'p1', uploadedAt: '' },
      { photoId: 'p2', uploadedAt: '' },
    ]);
    t.receiver.photoReady('p1');
    await flush();
    expect(t.fetchPhoto).toHaveBeenCalledTimes(1);
    release();
    await flush();
    expect(t.fetchPhoto).toHaveBeenCalledTimes(2);
    expect(t.statuses()).toEqual(['p1:ready', 'p2:ready']);
  });

  it('a download that does not decode is not shown and not acknowledged (test 8)', async () => {
    const t = setup();
    t.decodes.mockResolvedValue(false);
    t.receiver.photoReady('p1');
    await flush();
    expect(t.statuses()).toEqual(['p1:arriving']);
    for (let i = 1; i < DOWNLOAD_ROUNDS; i += 1) await t.fire();
    expect(t.fetchPhoto).toHaveBeenCalledTimes(DOWNLOAD_ROUNDS);
    expect(t.statuses()).toEqual([]);
    expect(t.live()).toHaveLength(0);
    expect(t.photoShown).not.toHaveBeenCalled();
    expect(t.api.ack).not.toHaveBeenCalled();
    expect(t.ledger.status('p1')).toBeNull();
  });

  it('retries a failed download with the backoff and shows it when it gets through', async () => {
    const t = setup();
    t.fetchPhoto.mockRejectedValueOnce(new Error('offline'));
    t.receiver.photoReady('p1');
    await flush();
    expect(t.live()[0]?.ms).toBe(1000);
    await t.fire();
    expect(t.statuses()).toEqual(['p1:ready']);
  });

  it('drops a photo the server no longer has; a later listing tries again', async () => {
    const t = setup();
    t.api.downloadUrl.mockRejectedValueOnce(new ApiError('NOT_FOUND', 404));
    t.receiver.photoReady('p1');
    await flush();
    expect(t.statuses()).toEqual([]);
    expect(t.live()).toHaveLength(0);
    t.receiver.applyPending([{ photoId: 'p1', uploadedAt: '' }]);
    await flush();
    expect(t.statuses()).toEqual(['p1:ready']);
  });
});

describe('PhotoReceiver: Save and ack', () => {
  async function shown(options?: Parameters<typeof setup>[0]) {
    const t = setup(options);
    t.receiver.applyPending([
      { photoId: 'p1', uploadedAt: '' },
      { photoId: 'p2', uploadedAt: '' },
    ]);
    await flush();
    return t;
  }

  it('acknowledges only after Save succeeds (test 6)', async () => {
    const t = await shown();
    expect(t.api.ack).not.toHaveBeenCalled();
    expect(await t.receiver.save()).toBe('saved');
    await flush();
    expect(t.saver.save).toHaveBeenCalledWith([
      { photoId: 'p1', blob: expect.any(Blob) as Blob },
      { photoId: 'p2', blob: expect.any(Blob) as Blob },
    ]);
    expect(t.api.ack.mock.calls.map((c) => c[0])).toEqual(['p1', 'p2']);
    expect(t.ledger.status('p1')).toBe('acknowledged');
    expect(t.ledger.status('p2')).toBe('acknowledged');
    expect(t.statuses()).toEqual(['p1:saved', 'p2:saved']);
    expect(t.receiver.state().savedCount).toBe(2);
    expect(t.receiver.savedCount()).toBe(2);
  });

  it.each<SaveResult>(['cancelled', 'failed'])(
    'a %s save acknowledges nothing and shows Not saved yet (test 6)',
    async (result) => {
      const t = await shown({ saveResult: result });
      expect(await t.receiver.save()).toBe(result);
      await flush();
      expect(t.api.ack).not.toHaveBeenCalled();
      expect(t.ledger.savedCount()).toBe(0);
      expect(t.statuses()).toEqual(['p1:ready', 'p2:ready']);
      expect(t.receiver.state().lastSave).toBe(result);
    },
  );

  it('Delete drops a photo not saved yet and acknowledges it, without saving', async () => {
    const t = await shown();
    t.receiver.deletePhoto('p1');
    await flush();
    expect(t.statuses()).toEqual(['p2:ready']);
    expect(t.revokeObjectUrl).toHaveBeenCalledTimes(1);
    expect(t.saver.save).not.toHaveBeenCalled();
    expect(t.api.ack.mock.calls.map((c) => c[0])).toEqual(['p1']);
    expect(t.ledger.status('p1')).toBe('deleted');
    expect(t.receiver.savedCount()).toBe(0);
    // A later listing or a reload never shows it again.
    t.receiver.applyPending([{ photoId: 'p1', uploadedAt: '' }]);
    await flush();
    expect(t.statuses()).toEqual(['p2:ready']);
  });

  it('Delete does nothing to a saved photo or while a Save runs', async () => {
    const t = await shown();
    await t.receiver.save(['p1']);
    await flush();
    t.receiver.deletePhoto('p1');
    const saving = t.receiver.save(['p2']);
    t.receiver.deletePhoto('p2');
    await saving;
    await flush();
    expect(t.statuses()).toEqual(['p1:saved', 'p2:saved']);
    expect(t.ledger.status('p1')).toBe('acknowledged');
  });

  it('saves only the photos named, and calls the saver before any await', async () => {
    const t = await shown();
    const saving = t.receiver.save(['p2']);
    expect(t.saver.save).toHaveBeenCalledTimes(1);
    expect(t.receiver.state().saving).toBe(true);
    await saving;
    expect(t.saver.save).toHaveBeenCalledWith([{ photoId: 'p2', blob: expect.any(Blob) as Blob }]);
    expect(t.statuses()).toEqual(['p1:ready', 'p2:saved']);
    expect(t.receiver.state().saving).toBe(false);
  });

  it('a retried ack never saves twice (test 7)', async () => {
    const t = await shown();
    t.api.ack
      .mockRejectedValueOnce(new ApiError('NETWORK', null))
      .mockRejectedValueOnce(new ApiError('INTERNAL_ERROR', 500));
    await t.receiver.save(['p1']);
    await flush();
    expect(t.ledger.status('p1')).toBe('saved');
    expect(t.live()[0]?.ms).toBe(1000);
    await t.fire();
    expect(t.live()[0]?.ms).toBe(2000);
    await t.fire();
    expect(t.ledger.status('p1')).toBe('acknowledged');
    expect(t.api.ack).toHaveBeenCalledTimes(3);
    expect(t.saver.save).toHaveBeenCalledTimes(1);
    // The same photo listed again is neither fetched nor saved again.
    t.receiver.applyPending([{ photoId: 'p1', uploadedAt: '' }]);
    await flush();
    expect(t.api.downloadUrl).toHaveBeenCalledTimes(2);
  });

  it('a photo the server already acknowledged counts as acknowledged', async () => {
    const t = await shown();
    t.api.ack.mockRejectedValueOnce(new ApiError('NOT_FOUND', 404));
    await t.receiver.save(['p1']);
    await flush();
    expect(t.ledger.status('p1')).toBe('acknowledged');
    expect(t.live()).toHaveLength(0);
  });
});

describe('PhotoReceiver: after a reload', () => {
  it('acks saved photos without saving, skips acknowledged ones and fetches the rest (test 7)', async () => {
    const storage = memoryStorage();
    const before = new PhotoLedger('s1', storage);
    before.markSaved('p1');
    before.markSaved('p2');
    before.markAcknowledged('p2');
    const t = setup({ ledger: new PhotoLedger('s1', storage) });
    await flush();
    expect(t.api.ack.mock.calls.map((c) => c[0])).toEqual(['p1']);
    t.receiver.applyPending([
      { photoId: 'p1', uploadedAt: '' },
      { photoId: 'p2', uploadedAt: '' },
      { photoId: 'p3', uploadedAt: '' },
    ]);
    await flush();
    expect(t.api.downloadUrl.mock.calls.map((c) => c[0])).toEqual(['p3']);
    expect(t.statuses()).toEqual(['p3:ready']);
    expect(t.saver.save).not.toHaveBeenCalled();
    expect(t.receiver.state().savedCount).toBe(2);
  });
});

describe('PhotoReceiver: Stop sheet check (test 5)', () => {
  it.each([
    [
      { state: 'claimed', uploading: 2 },
      { kind: 'arriving', uploading: 2 },
    ],
    [
      { state: 'claimed', uploading: 0 },
      { kind: 'taking', uploading: 0 },
    ],
    [
      { state: 'finished', uploading: 0 },
      { kind: 'none', uploading: 0 },
    ],
    [
      { state: 'finished', uploading: 1 },
      { kind: 'arriving', uploading: 1 },
    ],
  ] as const)('%j gives %j', async (answer, expected) => {
    const t = setup();
    t.api.pendingPhotos.mockResolvedValue({ ...answer, photos: [] });
    expect(await t.receiver.stopCheck()).toEqual(expected);
  });

  it('no answer within 3 s counts as uploading', async () => {
    const t = setup();
    t.api.pendingPhotos.mockReturnValue(new Promise(() => undefined));
    const check = t.receiver.stopCheck();
    await flush();
    expect(t.live()[0]?.ms).toBe(STOP_CHECK_TIMEOUT_MS);
    await t.fire();
    expect(await check).toEqual({ kind: 'arriving', uploading: null });
  });

  it('an error counts as uploading, and listed photos are fetched', async () => {
    const t = setup();
    t.api.pendingPhotos.mockRejectedValueOnce(new ApiError('NETWORK', null));
    expect(await t.receiver.stopCheck()).toEqual({ kind: 'arriving', uploading: null });
    t.api.pendingPhotos.mockResolvedValueOnce({
      state: 'claimed',
      photos: [{ photoId: 'p9', uploadedAt: '' }],
      uploading: 0,
    });
    await t.receiver.stopCheck();
    await flush();
    expect(t.statuses()).toEqual(['p9:ready']);
  });
});

describe('PhotoReceiver: close and dispose', () => {
  it('close stops the ack retries and writes nothing more to the ledger', async () => {
    const t = setup();
    t.receiver.photoReady('p1');
    await flush();
    t.api.ack.mockRejectedValue(new ApiError('NETWORK', null));
    await t.receiver.save();
    await flush();
    expect(t.live()).toHaveLength(1);
    t.receiver.close();
    await flush();
    expect(t.live()).toHaveLength(0);
    expect(t.api.ack).toHaveBeenCalledTimes(1);
    t.receiver.photoReady('p2');
    await flush();
    expect(t.api.downloadUrl).toHaveBeenCalledTimes(1);
    expect(t.receiver.savedCount()).toBe(1);
  });

  it('keeps the photos after close for the summary; dispose frees them', async () => {
    const t = setup();
    t.receiver.photoReady('p1');
    await flush();
    t.receiver.close();
    expect(t.statuses()).toEqual(['p1:ready']);
    t.receiver.dispose();
    expect(t.revokeObjectUrl).toHaveBeenCalledTimes(1);
    expect(t.statuses()).toEqual([]);
  });

  it('a Delete on the summary only frees the photo here', async () => {
    const t = setup();
    t.receiver.photoReady('p1');
    await flush();
    t.receiver.close();
    t.receiver.deletePhoto('p1');
    await flush();
    expect(t.statuses()).toEqual([]);
    expect(t.api.ack).not.toHaveBeenCalled();
  });

  it('keeps the saved count after close; a Save on the summary counts but acks nothing', async () => {
    const t = setup();
    t.receiver.photoReady('p1');
    t.receiver.photoReady('p2');
    await flush();
    await t.receiver.save(['p1']);
    await flush();
    t.receiver.close();
    t.ledger.clear();
    expect(t.receiver.savedCount()).toBe(1);
    const acks = t.api.ack.mock.calls.length;
    await t.receiver.save();
    await flush();
    expect(t.receiver.state().savedCount).toBe(2);
    expect(t.api.ack).toHaveBeenCalledTimes(acks);
  });
});
