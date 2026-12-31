import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { travelerText } from '../../text';
import type { SaveResult } from '../photoSaver';
import type { ReceivedPhoto, ReceiverState, StopCheck } from '../receiver';
import { INITIAL_TRAVELER_STATE, type TravelerState } from '../requesterStore';
import { type SaveMode, TRAVELER, type TravelerContext } from './context';
import { TravelerApp } from './travelerApp';

const NOW = Date.parse('2026-12-26T10:00:00.000Z');
const QR = { pngBase64: 'iVBORw0KGgo=', expiresAt: '2026-12-26T10:04:32.000Z' };

interface StoreUrls {
  app: string | null;
  play: string | null;
}

const NO_PHOTOS: ReceiverState = { photos: [], savedCount: 0, saving: false, lastSave: null };

function photo(photoId: string, status: ReceivedPhoto['status']): ReceivedPhoto {
  return { photoId, status, url: status === 'arriving' ? null : `blob:${photoId}` };
}

async function setup(
  initial: Partial<TravelerState>,
  stores: StoreUrls = { app: null, play: 'https://play' },
  options: { photos?: Partial<ReceiverState>; saveMode?: SaveMode; appInstalled?: boolean } = {},
) {
  const state = signal<Readonly<TravelerState>>({ ...INITIAL_TRAVELER_STATE, ...initial });
  const photos = signal<Readonly<ReceiverState> | null>({ ...NO_PHOTOS, ...options.photos });
  const actions = {
    ask: vi.fn(),
    cancelAsking: vi.fn(),
    leaveExpired: vi.fn(),
    save: vi.fn<(photoIds?: readonly string[]) => Promise<SaveResult>>(() =>
      Promise.resolve('saved'),
    ),
    deletePhoto: vi.fn(),
    checkStop: vi.fn<() => Promise<StopCheck>>(() =>
      Promise.resolve({ kind: 'taking', uploading: 0 }),
    ),
    stop: vi.fn(),
    done: vi.fn(),
    askForMore: vi.fn(),
  };
  const wakeLock = { acquire: vi.fn(), release: vi.fn() };
  let now = NOW;
  const context: TravelerContext = {
    state,
    photos,
    saveMode: options.saveMode ?? 'saveImages',
    actions,
    wakeLock,
    appStoreUrl: stores.app,
    playStoreUrl: stores.play,
    appInstalled: signal(options.appInstalled ?? false),
    openAppUrl: 'intent://picplease.app/ask#Intent;scheme=https;package=app.picplease;end',
    now: () => now,
  };
  TestBed.configureTestingModule({
    providers: [provideZonelessChangeDetection(), { provide: TRAVELER, useValue: context }],
  });
  const fixture = TestBed.createComponent(TravelerApp);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return {
    el,
    actions,
    wakeLock,
    render: async (patch: Partial<TravelerState>) => {
      state.set({ ...state(), ...patch });
      await fixture.whenStable();
    },
    setPhotos: async (patch: Partial<ReceiverState>) => {
      photos.set({ ...(photos() ?? NO_PHOTOS), ...patch });
      await fixture.whenStable();
    },
    settle: () => fixture.whenStable(),
    advance: async (ms: number) => {
      now += ms;
      vi.advanceTimersByTime(ms);
      await fixture.whenStable();
    },
    destroy: () => {
      fixture.destroy();
    },
  };
}

function button(el: HTMLElement, label: string): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === label || b.getAttribute('aria-label') === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

function text(el: Element): string {
  return el.textContent.replace(/\s+/g, ' ').trim();
}

describe('TravelerApp', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it('opening waits with the button off; Home asks for a photo', async () => {
    const { el, actions, render } = await setup({ screen: 'opening' });
    expect(button(el, travelerText.home.ask).disabled).toBe(true);
    await render({ screen: 'home' });
    expect(text(el)).toContain(travelerText.home.title);
    expect(text(el)).toContain(travelerText.home.steps[2]);
    button(el, travelerText.home.ask).click();
    expect(actions.ask).toHaveBeenCalled();
  });

  it('shows only the store links that are set', async () => {
    const { el } = await setup({ screen: 'home' });
    const links = [...el.querySelectorAll('a')].map((a) => a.textContent.trim());
    expect(links).toEqual([travelerText.home.googlePlay]);
    TestBed.resetTestingModule();
    const none = await setup({ screen: 'home' }, { app: null, play: null });
    expect(none.el.querySelector('.pp-get-app')).toBeNull();
  });

  it('with the app installed, Open the app replaces the store links (test 10)', async () => {
    const { el } = await setup({ screen: 'home' }, undefined, { appInstalled: true });
    expect(el.querySelector('.pp-get-app')).toBeNull();
    const card = el.querySelector('.pp-open-app');
    expect(card && text(card)).toBe(
      `${travelerText.home.appInstalled}${travelerText.home.appInstalledBody} ${travelerText.home.openApp}`,
    );
    const links = [...el.querySelectorAll('a')];
    expect(links.map((a) => a.textContent.trim())).toEqual([travelerText.home.openApp]);
    expect(links[0]?.getAttribute('href')).toBe(
      'intent://picplease.app/ask#Intent;scheme=https;package=app.picplease;end',
    );
  });

  it('creating shows a busy Creating…', async () => {
    const { el } = await setup({ screen: 'creating' });
    const busy = button(el, travelerText.home.creating);
    expect(busy.disabled).toBe(true);
    expect(busy.getAttribute('aria-busy')).toBe('true');
  });

  it('create failed: connection or rate-limited text, and Try again', async () => {
    const { el, actions, render } = await setup({ screen: 'createFailed', createError: 'NETWORK' });
    const alert = el.querySelector('[role="alert"]');
    expect(alert && text(alert)).toBe(
      travelerText.createFailed.strong + travelerText.createFailed.connection,
    );
    await render({ createError: 'RATE_LIMITED' });
    expect(text(el)).toContain(travelerText.createFailed.rateLimited.trim());
    button(el, travelerText.home.tryAgain).click();
    expect(actions.ask).toHaveBeenCalled();
  });

  it('the QR shows the code, the countdown, and keeps the screen on', async () => {
    const { el, wakeLock, advance, render } = await setup({ screen: 'showingQR', qr: QR });
    const img = el.querySelector('img');
    expect(img?.getAttribute('src')).toBe(`data:image/png;base64,${QR.pngBase64}`);
    expect(img?.getAttribute('alt')).toBe(travelerText.qr.codeLabel);
    expect(text(el)).toContain(travelerText.qr.expiresIn('4:32'));
    expect(text(el)).toContain(travelerText.qr.waiting);
    expect(wakeLock.acquire).toHaveBeenCalled();
    await advance(2000);
    expect(el.querySelector('.pp-glass-chip')?.textContent.trim()).toBe(
      travelerText.qr.expiresIn('4:30'),
    );
    await render({ screen: 'claimed', qr: null });
    expect(wakeLock.release).toHaveBeenCalled();
    expect(text(el)).toContain(travelerText.connected.title);
  });

  it('the countdown is spoken once a minute, not every second', async () => {
    const { el, advance } = await setup({ screen: 'showingQR', qr: QR });
    const live = () => el.querySelector('[aria-live="polite"]')?.textContent.trim();
    expect(live()).toBe(travelerText.qr.expiresIn('4:32'));
    await advance(5000);
    expect(live()).toBe(travelerText.qr.expiresIn('4:32'));
    await advance(27_000);
    expect(live()).toBe(travelerText.qr.expiresIn('4:00'));
  });

  it('a dropped socket shows Reconnecting…', async () => {
    const { el, render } = await setup({ screen: 'showingQR', qr: QR });
    await render({ reconnecting: true });
    expect(text(el)).toContain(travelerText.qr.reconnecting);
    expect(text(el)).not.toContain(travelerText.qr.waiting);
  });

  it('✕ asks first; only Cancel QR code revokes (test 4)', async () => {
    const { el, actions } = await setup({ screen: 'showingQR', qr: QR });
    const dialog = el.querySelector('dialog');
    button(el, travelerText.qr.cancel).click();
    expect(dialog?.open).toBe(true);
    button(el, travelerText.cancelSheet.keep).click();
    expect(dialog?.open).toBe(false);
    expect(actions.cancelAsking).not.toHaveBeenCalled();
    button(el, travelerText.qr.cancel).click();
    button(el, travelerText.cancelSheet.cancel).click();
    expect(actions.cancelAsking).toHaveBeenCalledTimes(1);
    expect(dialog?.open).toBe(false);
  });

  it('Nobody scanned: Try again makes a fresh one, ✕ goes home, the lock is let go', async () => {
    const { el, actions, wakeLock, render } = await setup({ screen: 'showingQR', qr: QR });
    button(el, travelerText.qr.cancel).click();
    await render({ screen: 'nobodyScanned', qr: null });
    expect(el.querySelector('dialog')?.open).toBe(false);
    expect(text(el)).toContain(travelerText.nobodyScanned.title);
    expect(text(el)).toContain(travelerText.nobodyScanned.status);
    expect(wakeLock.release).toHaveBeenCalled();
    button(el, travelerText.nobodyScanned.tryAgain).click();
    expect(actions.ask).toHaveBeenCalled();
    button(el, travelerText.qr.cancel).click();
    expect(actions.leaveExpired).toHaveBeenCalled();
    expect(actions.cancelAsking).not.toHaveBeenCalled();
  });
});

describe('TravelerApp: receiving', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  const shown = {
    photos: [photo('p1', 'saved'), photo('p2', 'ready'), photo('p3', 'arriving')],
    savedCount: 1,
  };

  it('Connected until a photo shows: waiting tiles, Save off, no Ask for more', async () => {
    const { el } = await setup({ screen: 'claimed' });
    expect(text(el)).toContain(travelerText.connected.title);
    expect(text(el)).toContain(travelerText.receiving.taking);
    expect(el.querySelectorAll('.pp-tile-waiting')).toHaveLength(3);
    expect(button(el, travelerText.receiving.saveAll).disabled).toBe(true);
    expect(() => button(el, travelerText.summary.askForMore)).toThrow();
  });

  it('the grid has saved, not saved and Arriving tiles; Save all', async () => {
    const { el, actions } = await setup({ screen: 'receiving' }, undefined, { photos: shown });
    expect(text(el.querySelector('h1') as Element)).toBe(travelerText.receiving.title(2));
    const alts = [...el.querySelectorAll('img')].map((i) => i.getAttribute('alt'));
    expect(alts).toEqual([
      travelerText.receiving.tile.saved(1),
      travelerText.receiving.tile.ready(2),
    ]);
    expect(el.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
      travelerText.receiving.tile.arriving,
    );
    expect(text(el)).toContain(travelerText.receiving.hintSaveImages);
    button(el, travelerText.receiving.saveAll).click();
    expect(actions.save).toHaveBeenLastCalledWith();
    expect(button(el, travelerText.receiving.tile.open(1))).toBeTruthy();
    expect(button(el, travelerText.receiving.tile.open(2))).toBeTruthy();
    expect(actions.save).toHaveBeenCalledTimes(1);
  });

  describe('the viewer', () => {
    const viewer = (el: HTMLElement) => el.querySelector('.pp-viewer') as HTMLDialogElement;
    const big = (el: HTMLElement) => viewer(el).querySelector('img')?.getAttribute('alt');

    it('a tap on a photo opens it big; Close closes', async () => {
      const { el, actions, settle } = await setup({ screen: 'receiving' }, undefined, {
        photos: shown,
      });
      expect(viewer(el).open).toBe(false);
      button(el, travelerText.receiving.tile.open(2)).click();
      await settle();
      expect(viewer(el).open).toBe(true);
      expect(viewer(el).getAttribute('aria-label')).toBe(travelerText.receiving.viewer.label(2, 2));
      expect(big(el)).toBe(travelerText.receiving.tile.ready(2));
      expect(actions.save).not.toHaveBeenCalled();
      button(viewer(el), travelerText.receiving.viewer.close).click();
      await settle();
      expect(viewer(el).open).toBe(false);
    });

    it('Save photo saves that photo and closes the viewer once saved', async () => {
      const { el, actions, settle } = await setup({ screen: 'receiving' }, undefined, {
        photos: shown,
      });
      button(el, travelerText.receiving.tile.open(2)).click();
      await settle();
      button(viewer(el), travelerText.receiving.viewer.save).click();
      expect(actions.save).toHaveBeenLastCalledWith(['p2']);
      await settle();
      expect(viewer(el).open).toBe(false);
    });

    it.each<SaveResult>(['cancelled', 'failed'])(
      'a %s Save photo keeps the viewer open',
      async (result) => {
        const { el, actions, settle } = await setup({ screen: 'receiving' }, undefined, {
          photos: shown,
        });
        actions.save.mockResolvedValueOnce(result);
        button(el, travelerText.receiving.tile.open(2)).click();
        await settle();
        button(viewer(el), travelerText.receiving.viewer.save).click();
        await settle();
        expect(viewer(el).open).toBe(true);
        expect(big(el)).toBe(travelerText.receiving.tile.ready(2));
      },
    );

    it('a saved photo has no Save photo; arrow keys and swipes go to the next photo', async () => {
      const { el, settle } = await setup({ screen: 'receiving' }, undefined, { photos: shown });
      button(el, travelerText.receiving.tile.open(1)).click();
      await settle();
      expect(big(el)).toBe(travelerText.receiving.tile.saved(1));
      expect(() => button(viewer(el), travelerText.receiving.viewer.save)).toThrow();
      viewer(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      await settle();
      expect(big(el)).toBe(travelerText.receiving.tile.ready(2));
      // Arriving has no bytes: the end of the list.
      viewer(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      await settle();
      expect(big(el)).toBe(travelerText.receiving.tile.ready(2));
      const stage = viewer(el).querySelector('.pp-viewer__stage') as HTMLElement;
      stage.dispatchEvent(
        new PointerEvent('pointerdown', { clientX: 100, clientY: 200, bubbles: true }),
      );
      stage.dispatchEvent(
        new PointerEvent('pointerup', { clientX: 220, clientY: 210, bubbles: true }),
      );
      stage.click();
      await settle();
      expect(viewer(el).open).toBe(true);
      expect(big(el)).toBe(travelerText.receiving.tile.saved(1));
      stage.click();
      await settle();
      expect(viewer(el).open).toBe(false);
    });

    it('Delete asks first; Cancel keeps the photo, Delete removes it and shows the next', async () => {
      const shownTwo = {
        photos: [photo('p1', 'ready'), photo('p2', 'ready')],
        savedCount: 0,
      };
      const { el, actions, settle, setPhotos } = await setup({ screen: 'receiving' }, undefined, {
        photos: shownTwo,
      });
      const sheet = () =>
        [...el.querySelectorAll('dialog')].find((d) =>
          d.textContent.includes(travelerText.receiving.viewer.deleteTitle),
        ) as HTMLDialogElement;
      button(el, travelerText.receiving.tile.open(1)).click();
      await settle();
      button(viewer(el), travelerText.receiving.viewer.delete).click();
      await settle();
      expect(sheet().open).toBe(true);
      expect(text(sheet())).toContain(travelerText.receiving.viewer.deleteBody);
      button(sheet(), travelerText.receiving.viewer.deleteCancel).click();
      await settle();
      expect(sheet()).toBeUndefined();
      expect(actions.deletePhoto).not.toHaveBeenCalled();
      button(viewer(el), travelerText.receiving.viewer.delete).click();
      await settle();
      button(sheet(), travelerText.receiving.viewer.delete).click();
      expect(actions.deletePhoto).toHaveBeenCalledWith('p1');
      await setPhotos({ photos: [photo('p2', 'ready')] });
      expect(viewer(el).open).toBe(true);
      expect(big(el)).toBe(travelerText.receiving.tile.ready(1));
    });

    it('a saved photo has no Delete', async () => {
      const { el, settle } = await setup({ screen: 'receiving' }, undefined, { photos: shown });
      button(el, travelerText.receiving.tile.open(1)).click();
      await settle();
      expect(() => button(viewer(el), travelerText.receiving.viewer.delete)).toThrow();
    });

    it('closes when its photo leaves the grid', async () => {
      const { el, settle, setPhotos } = await setup({ screen: 'receiving' }, undefined, {
        photos: shown,
      });
      button(el, travelerText.receiving.tile.open(2)).click();
      await settle();
      await setPhotos({ photos: [photo('p1', 'saved')] });
      expect(viewer(el).open).toBe(false);
    });
  });

  it('the hint follows how Save works: another share sheet, or downloads', async () => {
    const share = await setup({ screen: 'receiving' }, undefined, {
      photos: shown,
      saveMode: 'share',
    });
    expect(text(share.el)).toContain(travelerText.receiving.hintShare);
    TestBed.resetTestingModule();
    const download = await setup({ screen: 'receiving' }, undefined, {
      photos: shown,
      saveMode: 'download',
    });
    expect(text(download.el)).toContain(travelerText.receiving.hintDownload);
  });

  it('a cancelled Save shows Not saved yet with Save N photos', async () => {
    const { el } = await setup({ screen: 'receiving' }, undefined, {
      photos: { ...shown, lastSave: 'cancelled' },
    });
    expect(text(el)).toContain(travelerText.receiving.notSavedChip(1, 1));
    expect(text(el)).toContain(travelerText.receiving.notSavedStrong);
    expect(button(el, travelerText.receiving.saveCount(1)).disabled).toBe(false);
    expect(el.querySelector('.pp-tile__badge--unsaved')).not.toBeNull();
  });

  it('once the helper finished: "Your helper is done" and "Save your photos to finish."', async () => {
    const { el, setPhotos } = await setup(
      { screen: 'receiving', helperFinished: true },
      undefined,
      { photos: shown },
    );
    expect(text(el)).toContain(travelerText.receiving.helperDone);
    expect(text(el)).not.toContain(travelerText.receiving.taking);
    expect(text(el)).toContain(travelerText.receiving.hintSaveToFinish);
    expect(button(el, travelerText.receiving.saveAll).disabled).toBe(false);
    await setPhotos({ photos: [photo('p1', 'saved')], savedCount: 1 });
    expect(text(el)).toContain(travelerText.receiving.helperDone);
    expect(text(el)).not.toContain(travelerText.receiving.hintSaveToFinish);
  });

  it('a dropped socket shows the Reconnecting chip', async () => {
    const { el } = await setup({ screen: 'receiving', reconnecting: true }, undefined, {
      photos: shown,
    });
    expect(text(el)).toContain(travelerText.receiving.reconnecting);
    expect(text(el)).not.toContain(travelerText.receiving.taking);
  });

  it('Done: "Stop the session?" while the helper takes photos; there is no ✕ (test 5)', async () => {
    const { el, actions, settle } = await setup({ screen: 'receiving' }, undefined, {
      photos: shown,
    });
    expect(el.querySelector('.pp-receive-bar')?.querySelectorAll('button')).toHaveLength(1);
    const dialog = el.querySelector('dialog');
    button(el, travelerText.receiving.done).click();
    await settle();
    expect(dialog?.open).toBe(true);
    expect(text(el)).toContain(travelerText.stopSheet.takingBody(2));
    button(el, travelerText.stopSheet.keep).click();
    await settle();
    expect(dialog?.open).toBe(false);
    expect(actions.stop).not.toHaveBeenCalled();
    button(el, travelerText.receiving.done).click();
    await settle();
    expect(dialog?.open).toBe(true);
    [...el.querySelectorAll('dialog button')]
      .find((b) => b.textContent.trim() === travelerText.stopSheet.stop)
      ?.dispatchEvent(new MouseEvent('click'));
    await settle();
    expect(actions.stop).toHaveBeenCalledTimes(1);
    expect(dialog?.open).toBe(false);
  });

  it('"Photos are still arriving" shows the progress and closes when the last is in', async () => {
    const { el, actions, settle } = await setup({ screen: 'receiving' }, undefined, {
      photos: shown,
    });
    actions.checkStop.mockResolvedValueOnce({ kind: 'arriving', uploading: 1 });
    button(el, travelerText.receiving.done).click();
    await settle();
    const dialog = el.querySelector('dialog');
    expect(dialog?.open).toBe(true);
    expect(text(el)).toContain(travelerText.stopSheet.arrivingBody(1));
    expect(text(el)).toContain(travelerText.stopSheet.arrivingCount(2, 3));
    actions.checkStop.mockResolvedValueOnce({ kind: 'taking', uploading: 0 });
    await vi.advanceTimersByTimeAsync(3000);
    await settle();
    expect(dialog?.open).toBe(false);
    expect(actions.stop).not.toHaveBeenCalled();
  });

  it('no answer counts as arriving, with no count', async () => {
    const { el, actions, settle } = await setup({ screen: 'claimed' });
    actions.checkStop.mockResolvedValueOnce({ kind: 'arriving', uploading: null });
    button(el, travelerText.receiving.done).click();
    await settle();
    expect(text(el)).toContain(travelerText.stopSheet.arrivingBody(null));
    expect(el.querySelector('progress')).toBeNull();
  });

  it('no sheet once the helper finished: Done stops at once; Done hides after Stop', async () => {
    const { el, actions, settle, render } = await setup({ screen: 'receiving' }, undefined, {
      photos: shown,
    });
    actions.checkStop.mockResolvedValueOnce({ kind: 'none', uploading: 0 });
    button(el, travelerText.receiving.done).click();
    await settle();
    expect(el.querySelector('dialog')?.open).toBe(false);
    expect(actions.stop).toHaveBeenCalledTimes(1);
    await render({ screen: 'stopped' });
    expect(() => button(el, travelerText.receiving.done)).toThrow();
    expect(text(el)).toContain(travelerText.receiving.stopped);
  });

  it('Done hides once the helper finished, and an open Stop sheet closes', async () => {
    const { el, settle, render } = await setup({ screen: 'receiving' }, undefined, {
      photos: shown,
    });
    button(el, travelerText.receiving.done).click();
    await settle();
    const dialog = el.querySelector('dialog');
    expect(dialog?.open).toBe(true);
    await render({ helperFinished: true });
    expect(dialog?.open).toBe(false);
    expect(() => button(el, travelerText.receiving.done)).toThrow();
    expect(text(el)).toContain(travelerText.receiving.helperDone);
  });

  it('the summary: N photos saved, Done and Ask for more', async () => {
    const { el, actions } = await setup({ screen: 'summary', received: 2 }, undefined, {
      photos: { photos: [photo('p1', 'saved'), photo('p2', 'saved')], savedCount: 2 },
    });
    expect(text(el.querySelector('h1') as Element)).toBe(travelerText.summary.title(2));
    expect(text(el)).toContain(travelerText.summary.allSaved);
    expect(text(el)).toContain(travelerText.summary.closed);
    expect(() => button(el, travelerText.receiving.saveAll)).toThrow();
    button(el, travelerText.summary.done).click();
    expect(actions.done).toHaveBeenCalled();
    button(el, travelerText.summary.askForMore).click();
    expect(actions.askForMore).toHaveBeenCalled();
  });
});
