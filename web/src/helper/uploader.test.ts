import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiErrorCode, type UploadTarget } from '../core/api';
import { MemoryPhotoStore } from './photoStore';
import type { HelperSession } from './state';
import { MAX_NEW_URLS, RETRY_DELAYS_MS, Uploader, type UploaderDeps } from './uploader';

const SESSION: HelperSession = {
  sessionId: '3428da7f-d9f8-48a5-879b-971b2e1c3a54',
  token: 'session.token',
  limits: { maxInFlight: 5, maxPhotoBytes: 5 * 1024 * 1024, uploadUrlTtlSeconds: 600 },
};
const JPEG = new Blob([new Uint8Array(10)], { type: 'image/jpeg' });
const THUMB = new Blob([new Uint8Array(2)], { type: 'image/jpeg' });
const PHOTO = { blob: JPEG, thumb: THUMB };

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function target(n: number): UploadTarget {
  return {
    photoId: `photo-${String(n)}`,
    url: `https://r2.example/key-${String(n)}?X-Amz-Signature=s`,
    headers: { 'Content-Type': 'image/jpeg' },
    expiresAt: '2026-11-19T10:10:00.000Z',
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setup(overrides: Partial<UploaderDeps> = {}) {
  let issued = 0;
  let ids = 0;
  const issueUpload = vi.fn<UploaderDeps['api']['issueUpload']>(() => {
    issued += 1;
    return Promise.resolve(target(issued));
  });
  const confirm = vi.fn<UploaderDeps['api']['confirm']>(() => Promise.resolve());
  const put = vi.fn<NonNullable<UploaderDeps['fetch']>>(() =>
    Promise.resolve(new Response(null, { status: 200 })),
  );
  const sleep = vi.fn<NonNullable<UploaderDeps['sleep']>>(() => Promise.resolve());
  const onStop = vi.fn<NonNullable<UploaderDeps['onStop']>>();
  const store = new MemoryPhotoStore();
  const uploader = new Uploader({
    api: { issueUpload, confirm },
    session: SESSION,
    store,
    fetch: put,
    sleep,
    onStop,
    newId: () => `local-${String((ids += 1))}`,
    ...overrides,
  });
  return { uploader, issueUpload, confirm, put, sleep, onStop, store };
}

const apiError = (code: ApiErrorCode) => new ApiError(code, null);
const hang = (_url: string, init: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => {
      reject(new DOMException('aborted', 'AbortError'));
    });
  });

describe('uploader', () => {
  it('sends one photo: URL, PUT with the signed headers only, confirm, then forgets it', async () => {
    const { uploader, issueUpload, put, confirm, store } = setup();
    expect(uploader.add(PHOTO)).toBe('accepted');
    expect(store.photos.size).toBe(1);
    await uploader.whenIdle();
    expect(issueUpload).toHaveBeenCalledWith(SESSION.sessionId, SESSION.token);
    const [url, init] = put.mock.calls[0] ?? [];
    expect(url).toBe(target(1).url);
    expect(init).toMatchObject({ method: 'PUT', body: JPEG, credentials: 'omit' });
    expect(init?.headers).toEqual({ 'Content-Type': 'image/jpeg' });
    expect(confirm).toHaveBeenCalledWith('photo-1', SESSION.token);
    expect(uploader.counts).toEqual({ sent: 1, sending: 0, waiting: 0, failed: 0, active: 0 });
    expect(uploader.snapshot.photos).toEqual([
      { id: 'local-1', n: 1, status: 'sent', thumb: THUMB },
    ]);
    expect(store.photos.size).toBe(0);
  });

  it('never exceeds 5 in flight (test 6)', async () => {
    const gates: Deferred<undefined>[] = [];
    const { uploader, issueUpload } = setup();
    issueUpload.mockImplementation(() => {
      const gate = deferred<undefined>();
      gates.push(gate);
      return gate.promise.then(() => target(gates.length));
    });
    const results = Array.from({ length: 7 }, () => uploader.add(PHOTO));
    expect(results).toEqual([...Array<string>(5).fill('accepted'), 'full', 'full']);
    expect(uploader.counts.active).toBe(5);
    expect(uploader.canAdd).toBe(false);
    await flush();
    expect(issueUpload).toHaveBeenCalledTimes(5);

    gates[0]?.resolve(undefined);
    await flush();
    expect(uploader.counts).toMatchObject({ active: 4, sent: 1 });
    expect(uploader.add(PHOTO)).toBe('accepted');
    expect(uploader.add(PHOTO)).toBe('full');
    for (const gate of gates) gate.resolve(undefined);
    await flush();
    for (const gate of gates) gate.resolve(undefined);
    await uploader.whenIdle();
    expect(uploader.counts.sent).toBe(6);
  });

  it('retries confirm after a network error without duplicating the photo (test 8)', async () => {
    const { uploader, issueUpload, put, confirm, sleep } = setup();
    confirm.mockRejectedValueOnce(apiError('NETWORK'));
    confirm.mockRejectedValueOnce(apiError('INVALID_REQUEST'));
    uploader.add(PHOTO);
    await uploader.whenIdle();
    expect(confirm).toHaveBeenCalledTimes(3);
    expect(confirm.mock.calls.every(([photoId]) => photoId === 'photo-1')).toBe(true);
    expect(issueUpload).toHaveBeenCalledOnce();
    expect(put).toHaveBeenCalledOnce();
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(uploader.counts.sent).toBe(1);
  });

  it('stops on SESSION_FINISHED: no new photos, the ones with a URL finish (test 9)', async () => {
    const firstPut = deferred<Response>();
    const { uploader, issueUpload, put, onStop } = setup();
    put.mockImplementationOnce(() => firstPut.promise);
    uploader.add(PHOTO);
    await flush();
    expect(put).toHaveBeenCalledOnce();

    issueUpload.mockRejectedValueOnce(apiError('SESSION_FINISHED'));
    uploader.add(PHOTO);
    await flush();
    expect(onStop).toHaveBeenCalledExactlyOnceWith('finished');
    expect(uploader.stopReason).toBe('finished');
    expect(uploader.add(PHOTO)).toBe('stopped');
    expect(uploader.canAdd).toBe(false);

    firstPut.resolve(new Response(null, { status: 200 }));
    await uploader.whenIdle();
    expect(uploader.counts).toEqual({ sent: 1, sending: 0, waiting: 0, failed: 0, active: 0 });
    expect(uploader.snapshot.photos).toHaveLength(1);
  });

  it.each(['SESSION_GONE', 'UNAUTHORIZED'] as const)(
    '%s aborts every upload and discards',
    async (code) => {
      const signals: AbortSignal[] = [];
      const { uploader, put, issueUpload, onStop } = setup();
      put.mockImplementation((url, init) => {
        if (init.signal) signals.push(init.signal);
        return hang(url, init);
      });
      uploader.add(PHOTO);
      await flush();
      issueUpload.mockRejectedValueOnce(apiError(code));
      uploader.add(PHOTO);
      await uploader.whenIdle();
      expect(onStop).toHaveBeenCalledExactlyOnceWith('gone');
      expect(signals[0]?.aborted).toBe(true);
      expect(uploader.counts).toEqual({ sent: 0, sending: 0, waiting: 0, failed: 0, active: 0 });
      expect(uploader.add(PHOTO)).toBe('stopped');
    },
  );

  it('end() from outside aborts and discards', async () => {
    const { uploader, put, onStop } = setup();
    put.mockImplementation(hang);
    uploader.add(PHOTO);
    await flush();
    uploader.end();
    await uploader.whenIdle();
    expect(onStop).toHaveBeenCalledWith('gone');
    expect(uploader.counts.sent + uploader.counts.failed).toBe(0);
  });

  it('waits and tries again when the server says the limit is reached', async () => {
    const { uploader, issueUpload, sleep } = setup();
    issueUpload.mockRejectedValueOnce(apiError('UPLOAD_LIMIT_REACHED'));
    issueUpload.mockRejectedValueOnce(apiError('RATE_LIMITED'));
    uploader.add(PHOTO);
    await uploader.whenIdle();
    expect(issueUpload).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([RETRY_DELAYS_MS[0], RETRY_DELAYS_MS[1]]);
    expect(uploader.counts.sent).toBe(1);
  });

  it('gets a new URL when R2 refuses the PUT, up to 3 times', async () => {
    const { uploader, put, issueUpload, confirm } = setup();
    put.mockResolvedValueOnce(new Response(null, { status: 403 }));
    uploader.add(PHOTO);
    await uploader.whenIdle();
    expect(issueUpload).toHaveBeenCalledTimes(2);
    expect(put.mock.calls[1]?.[0]).toBe(target(2).url);
    expect(confirm).toHaveBeenCalledExactlyOnceWith('photo-2', SESSION.token);

    put.mockResolvedValue(new Response(null, { status: 403 }));
    issueUpload.mockClear();
    uploader.add(PHOTO);
    await uploader.whenIdle();
    expect(issueUpload).toHaveBeenCalledTimes(1 + MAX_NEW_URLS);
    expect(uploader.counts).toMatchObject({ sent: 1, failed: 1 });
  });

  it('retries the same URL after a network error during the PUT', async () => {
    const { uploader, put, issueUpload } = setup();
    put.mockRejectedValueOnce(new TypeError('offline'));
    put.mockResolvedValueOnce(new Response(null, { status: 503 }));
    uploader.add(PHOTO);
    await uploader.whenIdle();
    expect(put).toHaveBeenCalledTimes(3);
    expect(new Set(put.mock.calls.map(([url]) => url))).toEqual(new Set([target(1).url]));
    expect(issueUpload).toHaveBeenCalledOnce();
    expect(uploader.counts.sent).toBe(1);
  });

  it('marks a photo failed after about a minute, keeps it, and Retry gets a new URL', async () => {
    const { uploader, issueUpload, put, store } = setup();
    issueUpload.mockRejectedValue(apiError('NETWORK'));
    uploader.add(PHOTO);
    await uploader.whenIdle();
    expect(issueUpload).toHaveBeenCalledTimes(RETRY_DELAYS_MS.length + 1);
    expect(uploader.counts).toMatchObject({ failed: 1, active: 0 });
    expect(uploader.snapshot.photos[0]?.status).toBe('failed');
    expect(store.photos.size).toBe(1);

    issueUpload.mockReset().mockResolvedValue(target(9));
    uploader.retryFailed();
    await flush();
    await uploader.whenIdle();
    expect(put.mock.calls[0]?.[0]).toBe(target(9).url);
    expect(uploader.counts).toMatchObject({ sent: 1, failed: 0 });
    expect(store.photos.size).toBe(0);
  });

  it('offline: photos wait (also beyond 5) and send by themselves once online', async () => {
    const { uploader, issueUpload } = setup({ online: false });
    for (let i = 0; i < 7; i += 1) expect(uploader.add(PHOTO)).toBe('accepted');
    expect(issueUpload).not.toHaveBeenCalled();
    expect(uploader.counts).toMatchObject({ waiting: 7, active: 0 });
    expect(uploader.snapshot.photos.every((p) => p.status === 'waiting')).toBe(true);

    uploader.setOnline(true);
    expect(uploader.counts).toMatchObject({ active: 5, waiting: 2 });
    expect(uploader.canAdd).toBe(false);
    await flush();
    await uploader.whenIdle();
    await flush();
    await uploader.whenIdle();
    expect(uploader.counts.sent).toBe(7);
  });

  it('a network error while offline waits for the connection without using up retries', async () => {
    const { uploader, issueUpload, sleep } = setup();
    issueUpload.mockImplementationOnce(() => {
      uploader.setOnline(false);
      return Promise.reject(apiError('NETWORK'));
    });
    uploader.add(PHOTO);
    await flush();
    expect(uploader.snapshot.photos[0]?.status).toBe('waiting');
    expect(uploader.counts.active).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
    uploader.setOnline(true);
    await uploader.whenIdle();
    expect(uploader.counts.sent).toBe(1);
  });

  it('finish drops the photos without a URL and the failed ones', async () => {
    const firstPut = deferred<Response>();
    const { uploader, put, store, issueUpload } = setup();
    put.mockImplementationOnce(() => firstPut.promise);
    uploader.add(PHOTO);
    await flush();
    uploader.setOnline(false);
    uploader.add(PHOTO);
    expect(uploader.counts.waiting).toBe(1);
    uploader.finish();
    expect(uploader.counts).toMatchObject({ waiting: 0, active: 1 });
    expect(store.photos.size).toBe(1);
    uploader.setOnline(true);
    firstPut.resolve(new Response(null, { status: 200 }));
    await uploader.whenIdle();
    expect(issueUpload).toHaveBeenCalledOnce();
    expect(uploader.counts.sent).toBe(1);
    expect(store.photos.size).toBe(0);
  });

  it('restores photos after a reload, numbered after the ones already sent', async () => {
    const { uploader, issueUpload } = setup({ sentBefore: 2 });
    uploader.restore([{ id: 'stored-1', ...PHOTO }]);
    expect(uploader.snapshot.photos[0]).toMatchObject({ id: 'stored-1', n: 3 });
    await flush();
    await uploader.whenIdle();
    expect(issueUpload).toHaveBeenCalledOnce();
    expect(uploader.counts.sent).toBe(3);
  });

  it('reports changes', async () => {
    const onChange = vi.fn();
    const { uploader } = setup({ onChange });
    uploader.add(PHOTO);
    await uploader.whenIdle();
    const statuses = onChange.mock.calls.map(
      ([s]) => (s as Uploader['snapshot']).photos[0]?.status,
    );
    expect(statuses[0]).toBe('sending');
    expect(statuses.at(-1)).toBe('sent');
  });
});
