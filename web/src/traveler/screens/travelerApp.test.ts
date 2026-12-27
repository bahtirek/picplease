import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { travelerText } from '../../text';
import { INITIAL_TRAVELER_STATE, type TravelerState } from '../requesterStore';
import { TRAVELER, type TravelerContext } from './context';
import { TravelerApp } from './travelerApp';

const NOW = Date.parse('2026-12-26T10:00:00.000Z');
const QR = { pngBase64: 'iVBORw0KGgo=', expiresAt: '2026-12-26T10:04:32.000Z' };

interface StoreUrls {
  app: string | null;
  play: string | null;
}

async function setup(
  initial: Partial<TravelerState>,
  stores: StoreUrls = { app: null, play: 'https://play' },
) {
  const state = signal<Readonly<TravelerState>>({ ...INITIAL_TRAVELER_STATE, ...initial });
  const actions = { ask: vi.fn(), cancelAsking: vi.fn(), leaveExpired: vi.fn() };
  const wakeLock = { acquire: vi.fn(), release: vi.fn() };
  let now = NOW;
  const context: TravelerContext = {
    state,
    actions,
    wakeLock,
    appStoreUrl: stores.app,
    playStoreUrl: stores.play,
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
