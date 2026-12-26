import { describe, expect, it, vi } from 'vitest';
import type { UploadTarget } from '../core/api';
import { CompressError } from './compressor';
import { HelperFlow, type FlowDeps, type PickedFile } from './flow';
import { MemoryPhotoStore } from './photoStore';
import { createStore, type HelperSession } from './state';
import { TokenStore, type StorageLike } from './tokenStore';

const SESSION: HelperSession = {
  sessionId: '3428da7f-d9f8-48a5-879b-971b2e1c3a54',
  token: 'session.token',
  limits: { maxInFlight: 2, maxPhotoBytes: 5 * 1024 * 1024, uploadUrlTtlSeconds: 600 },
};
const NOW = 1_800_000_000_000;
const JPEG = new Blob([new Uint8Array(10)], { type: 'image/jpeg' });
const FILE = new File([new Uint8Array(4)], 'photo.jpg', { lastModified: NOW - 2000 }) as PickedFile;
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function setup() {
  const store = createStore();
  const items = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    removeItem: (k) => items.delete(k),
  };
  const tokens = new TokenStore(storage);
  tokens.save(SESSION);
  const photos = new MemoryPhotoStore();
  let n = 0;
  const api = {
    issueUpload: vi.fn<FlowDeps['api']['issueUpload']>(() => {
      n += 1;
      const target: UploadTarget = {
        photoId: `p${String(n)}`,
        url: `https://r2.example/${String(n)}`,
        headers: {},
        expiresAt: '2026-12-25T10:10:00.000Z',
      };
      return Promise.resolve(target);
    }),
    confirm: vi.fn<FlowDeps['api']['confirm']>(() => Promise.resolve()),
    finish: vi.fn<FlowDeps['api']['finish']>(() =>
      Promise.resolve({ sessionId: SESSION.sessionId, state: 'finished' }),
    ),
  };
  const put = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(new Response(null, { status: 200 })),
  );
  const camera = { open: vi.fn() };
  const prepare = vi.fn<NonNullable<FlowDeps['prepare']>>(() =>
    Promise.resolve({ blob: JPEG, thumb: JPEG }),
  );
  const flow = new HelperFlow({
    store,
    api,
    tokens,
    photos,
    camera,
    prepare,
    now: () => NOW,
    uploader: { fetch: put, sleep: () => Promise.resolve() },
  });
  flow.begin(SESSION);
  /** Open camera, then the camera app returns the file. */
  const shoot = async (file: PickedFile = FILE) => {
    expect(flow.openCamera()).toBe(true);
    await flow.photoPicked(file);
  };
  return { store, flow, api, put, camera, prepare, tokens, photos, items, shoot };
}

describe('helper flow', () => {
  it('begins on the intro; Open camera opens the camera app inside the tap', () => {
    const { store, flow, camera } = setup();
    expect(store.get().screen).toBe('intro');
    expect(flow.openCamera()).toBe(true);
    expect(camera.open).toHaveBeenCalledOnce();
    expect(flow.cameraOpen).toBe(true);
    flow.cameraClosed();
    expect(flow.cameraOpen).toBe(false);
    expect(store.get().screen).toBe('intro');
  });

  it('the first photo moves to the grid and sends', async () => {
    const { store, flow, shoot, put } = setup();
    await shoot();
    expect(flow.cameraOpen).toBe(false);
    expect(store.get().screen).toBe('shooting');
    expect(store.get().photos).toHaveLength(1);
    await flush();
    expect(put).toHaveBeenCalledOnce();
    expect(store.get().uploads.sent).toBe(1);
  });

  it('a photo older than about 60 s is rejected: not uploaded, not stored', async () => {
    const { store, shoot, prepare, photos } = setup();
    const old = new File([new Uint8Array(4)], 'old.jpg', {
      lastModified: NOW - 61_000,
    }) as PickedFile;
    await shoot(old);
    expect(store.get().sheet).toBe('photoRejected');
    expect(store.get().screen).toBe('intro');
    expect(prepare).not.toHaveBeenCalled();
    expect(photos.photos.size).toBe(0);
  });

  it('a photo that cannot be read shows the unreadable sheet; Open camera closes it', async () => {
    const { store, flow, shoot, prepare, camera } = setup();
    prepare.mockRejectedValueOnce(new CompressError('Cannot decode'));
    await shoot();
    expect(store.get().sheet).toBe('photoUnreadable');
    expect(store.get().photos).toHaveLength(0);
    expect(flow.openCamera()).toBe(true);
    expect(store.get().sheet).toBeNull();
    expect(camera.open).toHaveBeenCalledTimes(2);
  });

  it('Take another is refused while the limit is sending, and allowed offline', async () => {
    const { store, flow, shoot, put } = setup();
    put.mockImplementation(() => new Promise(() => undefined));
    await shoot();
    await shoot();
    await flush();
    expect(store.get().full).toBe(true);
    expect(flow.openCamera()).toBe(false);
    flow.setOnline(false);
    expect(store.get().full).toBe(false);
    expect(flow.openCamera()).toBe(true);
  });

  it('Finish with everything sent: finish now, then thanks; token and photos cleared', async () => {
    const { store, flow, shoot, api, items } = setup();
    await shoot();
    await flush();
    await flow.finishTapped();
    expect(api.finish).toHaveBeenCalledExactlyOnceWith(SESSION.sessionId, SESSION.token);
    expect(store.get().screen).toBe('thanks');
    expect(items.size).toBe(0);
  });

  it('Finish with photos sending asks first; Wait keeps shooting', async () => {
    const { store, flow, shoot, put, api } = setup();
    put.mockImplementation(() => new Promise(() => undefined));
    await shoot();
    await flow.finishTapped();
    expect(store.get().sheet).toBe('finishPending');
    expect(api.finish).not.toHaveBeenCalled();
    flow.dismissSheet();
    expect(store.get().sheet).toBeNull();
    expect(store.get().screen).toBe('shooting');
  });

  it('the last photo sent while the sheet is open carries on to All sent', async () => {
    const gate = deferred<Response>();
    const { store, flow, shoot, put, api } = setup();
    put.mockImplementationOnce(() => gate.promise);
    await shoot();
    await flow.finishTapped();
    gate.resolve(new Response(null, { status: 200 }));
    await flush();
    await flush();
    expect(api.finish).toHaveBeenCalledOnce();
    expect(store.get().screen).toBe('thanks');
  });

  it('Finish anyway: finish now, Keep this open while photos with a URL finish, then thanks', async () => {
    const gate = deferred<Response>();
    const { store, flow, shoot, put, api } = setup();
    put.mockImplementationOnce(() => gate.promise);
    await shoot();
    await flush();
    flow.setOnline(false);
    await shoot();
    expect(store.get().uploads.waiting).toBe(1);
    await flow.finishTapped();
    const finishing = flow.finishAnyway();
    await flush();
    expect(api.finish).toHaveBeenCalledOnce();
    expect(store.get().screen).toBe('wrappingUp');
    expect(store.get().uploads.waiting).toBe(0);
    gate.resolve(new Response(null, { status: 200 }));
    await finishing;
    expect(store.get().screen).toBe('thanks');
    expect(store.get().uploads.sent).toBe(1);
  });

  it('a failed photo: Retry sends it again', async () => {
    const { store, flow, shoot, api } = setup();
    api.issueUpload.mockRejectedValueOnce(new Error('broken'));
    await shoot();
    await flush();
    expect(store.get().uploads.failed).toBe(1);
    flow.retryFailed();
    await flush();
    await flush();
    expect(store.get().uploads).toMatchObject({ failed: 0, sent: 1 });
  });

  it('goes to ended when the session is gone, without calling finish', async () => {
    const { store, flow, shoot, api, put, photos } = setup();
    put.mockImplementation(() => new Promise(() => undefined));
    await shoot();
    flow.sessionEnded();
    expect(store.get().screen).toBe('ended');
    expect(api.finish).not.toHaveBeenCalled();
    expect(photos.photos.size).toBe(0);
    expect(flow.openCamera()).toBe(false);
  });

  it('a session finished by the server wraps up without calling finish', async () => {
    const { store, flow, shoot, api } = setup();
    await shoot();
    await flush();
    await flow.sessionFinished();
    expect(api.finish).not.toHaveBeenCalled();
    expect(store.get().screen).toBe('thanks');
  });

  it('a failed finish call still ends on thanks', async () => {
    const { store, flow, api } = setup();
    store.set({ screen: 'shooting' });
    api.finish.mockRejectedValueOnce(new Error('offline'));
    await flow.finishTapped();
    expect(store.get().screen).toBe('thanks');
  });

  it('sessionEnded while wrapping up wins over thanks', async () => {
    const gate = deferred<Response>();
    const { store, flow, shoot, put } = setup();
    put.mockImplementationOnce(() => gate.promise);
    await shoot();
    await flow.finishTapped();
    const finishing = flow.finishAnyway();
    flow.sessionEnded();
    gate.resolve(new Response(null, { status: 200 }));
    await finishing;
    expect(store.get().screen).toBe('ended');
  });

  it('Keep this open shows when coming back with photos not sent, and goes once they are', async () => {
    const gate = deferred<Response>();
    const { store, flow, shoot, put } = setup();
    put.mockImplementationOnce(() => gate.promise);
    await shoot();
    flow.pageReturned();
    expect(store.get().keepOpen).toBe(true);
    gate.resolve(new Response(null, { status: 200 }));
    await flush();
    await flush();
    expect(store.get().keepOpen).toBe(false);
  });

  it('a reload restores the stored photos and the sent count', async () => {
    const { flow, store, tokens } = setup();
    tokens.saveSent(SESSION.sessionId, 2);
    flow.begin(
      SESSION,
      [{ id: 'x', sessionId: SESSION.sessionId, blob: JPEG, thumb: JPEG, createdAt: 1 }],
      tokens.loadSent(SESSION.sessionId),
    );
    expect(store.get().screen).toBe('shooting');
    expect(store.get().photos[0]).toMatchObject({ id: 'x', n: 3 });
    await flush();
    await flush();
    expect(store.get().uploads.sent).toBe(3);
  });
});
