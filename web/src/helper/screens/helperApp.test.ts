import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LIMITS } from '../../core/api';
import { helperText } from '../../text';
import { createStore, INITIAL_STATE, NO_UPLOADS, type AppState, type Store } from '../state';
import type { PhotoView } from '../uploader';
import { HELPER, type HelperActions, type HelperContext } from './context';
import { HelperApp } from './helperApp';

const SESSION = { sessionId: 's1', token: 't', limits: DEFAULT_LIMITS };

function photo(n: number, status: PhotoView['status']): PhotoView {
  return { id: `p${String(n)}`, n, status, thumb: new Blob() };
}

interface Setup {
  fixture: ComponentFixture<HelperApp>;
  store: Store;
  actions: { [K in keyof HelperActions]: ReturnType<typeof vi.fn> };
  el: HTMLElement;
  render: (patch: Partial<AppState>) => Promise<void>;
}

async function setup(initial: Partial<AppState>, appleMobile = false): Promise<Setup> {
  const store = createStore({ ...INITIAL_STATE, ...initial });
  const actions = {
    openCamera: vi.fn(),
    finishTapped: vi.fn(),
    finishAnyway: vi.fn(),
    dismissSheet: vi.fn(),
    retryFailed: vi.fn(),
    retryClaim: vi.fn(),
  };
  const context: HelperContext = {
    state: store.state,
    actions,
    appleMobile,
    askUrl: '/ask',
    thumbUrl: (id) => `blob:${id}`,
  };
  TestBed.configureTestingModule({
    providers: [provideZonelessChangeDetection(), { provide: HELPER, useValue: context }],
  });
  const fixture = TestBed.createComponent(HelperApp);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return {
    fixture,
    store,
    actions,
    el,
    render: async (patch) => {
      store.set(patch);
      await fixture.whenStable();
    },
  };
}

function button(el: HTMLElement, label: string): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

function text(el: Element): string {
  return el.textContent.replace(/\s+/g, ' ').trim();
}

describe('HelperApp', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('shows Opening with a disabled Open camera', async () => {
    const { el } = await setup({ screen: 'opening' });
    expect(text(el)).toContain(helperText.opening.title);
    expect(button(el, helperText.intro.openCamera).disabled).toBe(true);
  });

  it('opens the camera from the intro, with the Use Photo hint on iPhone only', async () => {
    const { el, actions } = await setup({ screen: 'intro', session: SESSION });
    expect(text(el)).toContain(helperText.intro.title);
    expect(el.querySelectorAll('.pp-steps__item')).toHaveLength(3);
    expect(text(el)).not.toContain(helperText.usePhoto);
    button(el, helperText.intro.openCamera).click();
    expect(actions.openCamera).toHaveBeenCalledTimes(1);
    TestBed.resetTestingModule();
    const apple = await setup({ screen: 'intro', session: SESSION }, true);
    expect(text(apple.el)).toContain(helperText.usePhoto);
  });

  it('shows the code problems with Try PicPlease, and Try again when unreachable', async () => {
    const { el, actions, render } = await setup({ screen: 'codeProblem', codeProblem: 'invalid' });
    expect(text(el)).toContain(helperText.codeInvalid.title);
    expect(el.querySelector('[role="status"]')?.getAttribute('aria-live')).toBe('assertive');
    expect(el.querySelector('a.pp-promo__link')?.getAttribute('href')).toBe('/ask');
    await render({ codeProblem: 'used' });
    expect(text(el)).toContain(helperText.codeUsed.title);
    await render({ codeProblem: 'unreachable' });
    expect(text(el)).toContain(helperText.unreachable.title);
    expect(el.querySelector('a.pp-promo__link')).toBeNull();
    button(el, helperText.unreachable.tryAgain).click();
    expect(actions.retryClaim).toHaveBeenCalledTimes(1);
  });

  it('says how many photos arrived on Session ended, and leaves the line out with none', async () => {
    const { el, render } = await setup({
      screen: 'ended',
      uploads: { ...NO_UPLOADS, sent: 3 },
    });
    expect(text(el)).toContain('3 photos reached their phone.');
    await render({ uploads: { ...NO_UPLOADS, sent: 1 } });
    expect(text(el)).toContain('1 photo reached their phone.');
    await render({ uploads: NO_UPLOADS });
    expect(text(el)).not.toContain('reached their phone');
    expect(text(el)).toContain(helperText.ended.rest);
  });

  it('labels each tile and shows the counts as chips', async () => {
    const { el, actions } = await setup({
      screen: 'shooting',
      session: SESSION,
      photos: [photo(1, 'sent'), photo(2, 'sending'), photo(3, 'waiting'), photo(4, 'failed')],
      uploads: { sent: 1, sending: 1, waiting: 1, failed: 1, active: 2 },
    });
    const labels = [...el.querySelectorAll('img')].map((img) => img.alt);
    expect(labels).toEqual([
      'Photo 1, sent',
      'Photo 2, sending',
      'Photo 3, waiting',
      'Photo 4, didn’t send',
    ]);
    expect(el.querySelector('img')?.getAttribute('src')).toBe('blob:p1');
    expect([...el.querySelectorAll('.pp-chip')].map(text)).toEqual([
      '1 sent',
      '1 sending',
      '1 waiting',
      '1 didn’t send',
    ]);
    expect(el.querySelector('.pp-sheet--many')).not.toBeNull();
    expect(text(el.querySelector('[role="alert"]') as Element)).toContain('1 photo didn’t send.');
    button(el, helperText.shooting.retry).click();
    expect(actions.retryFailed).toHaveBeenCalledTimes(1);
    button(el, helperText.shooting.finish).click();
    expect(actions.finishTapped).toHaveBeenCalledTimes(1);
  });

  it('shows offline, full and Keep this open on the grid', async () => {
    const { el, render } = await setup({
      screen: 'shooting',
      session: SESSION,
      photos: [photo(1, 'waiting')],
      uploads: { ...NO_UPLOADS, waiting: 1, active: 1 },
      online: false,
    });
    expect(text(el)).toContain(helperText.shooting.offline);
    expect(text(el)).toContain(helperText.shooting.offlineHint);
    expect(button(el, helperText.shooting.takeAnother).disabled).toBe(false);

    await render({ online: true, full: true, uploads: { ...NO_UPLOADS, sending: 5, active: 5 } });
    expect(text(el)).not.toContain(helperText.shooting.offline);
    expect(text(el)).toContain('5 photos are sending. You can take another in a moment.');
    expect(button(el, helperText.shooting.takeAnother).disabled).toBe(true);

    await render({ full: false, keepOpen: true });
    expect(text(el)).toContain(helperText.shooting.keepOpen);
  });

  it('shows Keep this page open and no buttons while wrapping up', async () => {
    const { el } = await setup({
      screen: 'wrappingUp',
      session: SESSION,
      photos: [photo(1, 'sending')],
      uploads: { ...NO_UPLOADS, sending: 1, active: 1 },
    });
    expect(text(el)).toContain(helperText.shooting.keepOpen);
    expect(el.querySelectorAll('.pp-sheet button')).toHaveLength(0);
  });

  it('shows All sent with Try PicPlease', async () => {
    const { el } = await setup({ screen: 'thanks' });
    expect(text(el)).toContain(helperText.thanks.title);
    expect(el.querySelector('a.pp-promo-card__link')?.getAttribute('href')).toBe('/ask');
  });
});

describe('SheetDialog', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  function dialog(el: HTMLElement): HTMLDialogElement {
    return el.querySelector('dialog') as HTMLDialogElement;
  }

  it('opens the photo sheets as a modal dialog and closes with the state', async () => {
    const { el, actions, render } = await setup({ screen: 'intro', session: SESSION });
    expect(dialog(el).open).toBe(false);
    await render({ sheet: 'photoRejected' });
    expect(dialog(el).open).toBe(true);
    expect(text(dialog(el))).toContain(helperText.photoRejected.title);
    button(dialog(el), helperText.sheetOpenCamera).click();
    expect(actions.openCamera).toHaveBeenCalledTimes(1);
    button(dialog(el), helperText.sheetCancel).click();
    expect(actions.dismissSheet).toHaveBeenCalledTimes(1);

    await render({ sheet: 'photoUnreadable' });
    expect(text(dialog(el))).toContain(helperText.photoUnreadable.title);
    await render({ sheet: null });
    expect(dialog(el).open).toBe(false);
  });

  it('treats Esc and a tap on the backdrop as the safe action', async () => {
    const { el, actions } = await setup({
      screen: 'intro',
      session: SESSION,
      sheet: 'photoRejected',
    });
    const cancel = new Event('cancel', { cancelable: true });
    dialog(el).dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    dialog(el).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(actions.dismissSheet).toHaveBeenCalledTimes(2);
    (el.querySelector('.pp-dialog__title') as HTMLElement).click();
    expect(actions.dismissSheet).toHaveBeenCalledTimes(2);
  });

  it('shows the live progress on Photos still sending', async () => {
    const { el, actions, render } = await setup({
      screen: 'shooting',
      session: SESSION,
      sheet: 'finishPending',
      uploads: { ...NO_UPLOADS, sent: 2, sending: 1, active: 1 },
    });
    expect(text(dialog(el))).toContain('1 photo left');
    expect(text(dialog(el))).toContain('2 of 3');
    expect(dialog(el).querySelector('progress')?.value).toBe(2);
    await render({ uploads: { ...NO_UPLOADS, sent: 1, sending: 2, active: 2 } });
    expect(text(dialog(el))).toContain('2 photos left');
    button(dialog(el), helperText.finishPending.wait).click();
    expect(actions.dismissSheet).toHaveBeenCalledTimes(1);
    button(dialog(el), helperText.finishPending.finishAnyway).click();
    expect(actions.finishAnyway).toHaveBeenCalledTimes(1);
  });

  it('says how many did not send, with Retry, when photos failed', async () => {
    const { el, actions } = await setup({
      screen: 'shooting',
      session: SESSION,
      sheet: 'finishPending',
      uploads: { ...NO_UPLOADS, sent: 1, failed: 2 },
    });
    expect(text(dialog(el))).toContain(helperText.finishFailed.title);
    expect(text(dialog(el))).toContain(
      '2 photos didn’t send. If you finish now, they won’t be sent.',
    );
    button(dialog(el), helperText.finishFailed.retry).click();
    expect(actions.retryFailed).toHaveBeenCalledTimes(1);
    expect(actions.dismissSheet).toHaveBeenCalledTimes(1);
  });
});
