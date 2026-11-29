/**
 * The first screen after the scan: what the helper is asked to do, then Start camera. The helper
 * may not read the language, so the three pictures carry the meaning; they are decorative for
 * screen readers because each step's text says the same. The claim runs while this is shown.
 */
import { h } from './dom';
import { TEXT } from './text';
import type { ScreenFactory } from './types';

const SVG_NS = 'http://www.w3.org/2000/svg';

type Shape = [tag: 'path' | 'rect' | 'circle', attrs: Record<string, string>];

/**
 * Drawings on a 100 x 100 grid (icons on 24 x 24). Colours come from the stylesheet through the
 * `p-*` classes, so the pictures follow light and dark mode; no inline styles (strict CSP).
 */
const SHOOT: Shape[] = [
  [
    'rect',
    {
      x: '14',
      y: '20',
      width: '42',
      height: '34',
      rx: '5',
      class: 'p-peach',
      transform: 'rotate(-12 35 37)',
    },
  ],
  [
    'rect',
    {
      x: '46',
      y: '12',
      width: '42',
      height: '34',
      rx: '5',
      class: 'p-sky',
      transform: 'rotate(10 67 29)',
    },
  ],
  ['circle', { cx: '50', cy: '68', r: '23', class: 'p-orange' }],
  ['rect', { x: '38', y: '61', width: '24', height: '17', rx: '4', class: 'p-line-light' }],
  ['path', { d: 'M44 61l2.5-4h7l2.5 4', class: 'p-line-light' }],
  ['circle', { cx: '50', cy: '69.5', r: '4', class: 'p-line-light' }],
];
const DONE: Shape[] = [
  ['rect', { x: '8', y: '28', width: '74', height: '30', rx: '15', class: 'p-green' }],
  ['path', { d: 'M22 43l5.5 5.5 10-10', class: 'p-line-light' }],
  ['rect', { x: '46', y: '40', width: '24', height: '6', rx: '3', class: 'p-light' }],
  [
    'path',
    {
      d: 'M58 84V58a4 4 0 0 1 8 0v14v-4a4 4 0 0 1 8 0v6v-3a4 4 0 0 1 8 0v5v-2a4 4 0 0 1 8 0v12c0 7-5 11-11 11h-10c-6 0-11-6-11-13z',
      class: 'p-hand',
    },
  ],
];
const DELIVER: Shape[] = [
  ['rect', { x: '6', y: '20', width: '32', height: '58', rx: '6', class: 'p-phone' }],
  ['rect', { x: '15', y: '40', width: '14', height: '11', rx: '2', class: 'p-line-thin' }],
  ['circle', { cx: '22', cy: '45.5', r: '2.5', class: 'p-line-thin' }],
  ['circle', { cx: '34', cy: '76', r: '10', class: 'p-no' }],
  ['path', { d: 'M27.5 69.5l13 13', class: 'p-no-line' }],
  ['path', { d: 'M43 49h14M51 43l6 6-6 6', class: 'p-arrow' }],
  ['rect', { x: '62', y: '20', width: '32', height: '58', rx: '6', class: 'p-phone' }],
  ['rect', { x: '69', y: '38', width: '18', height: '14', rx: '2', class: 'p-peach' }],
  ['circle', { cx: '88', cy: '77', r: '10', class: 'p-green p-ring' }],
  ['path', { d: 'M83 77l3.5 3.5 6-6.5', class: 'p-line-light' }],
];
const LOCK: Shape[] = [
  ['rect', { x: '5', y: '11', width: '14', height: '10', rx: '2' }],
  ['path', { d: 'M8 11V8a4 4 0 0 1 8 0v3' }],
];
const CAMERA: Shape[] = [
  ['rect', { x: '2.5', y: '7', width: '19', height: '14', rx: '3' }],
  ['path', { d: 'M8 7l1.5-3h5L16 7' }],
  ['circle', { cx: '12', cy: '14', r: '3.5' }],
];

function picture(shapes: Shape[], className: string, size = 100): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  const box = String(size);
  svg.setAttribute('viewBox', `0 0 ${box} ${box}`);
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [tag, attrs] of shapes) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, value);
    svg.append(shape);
  }
  return svg;
}

/** One card: numbered picture (the number is a CSS counter, the list already says the order). */
function step(shapes: Shape[], tile: string, label: string, note?: string): HTMLLIElement {
  return h(
    'li',
    { className: 'intro-step' },
    h('div', { className: `intro-pic ${tile}` }, picture(shapes, 'intro-art')),
    h(
      'div',
      { className: 'intro-step-text' },
      h('span', { className: 'intro-step-label', text: label }),
      note && ' ',
      note && h('span', { className: 'intro-step-note', text: note }),
    ),
  );
}

export const intro: ScreenFactory = (_state, { flow }) => {
  const button = h(
    'button',
    {
      className: 'button primary intro-start',
      attrs: { type: 'button' },
      // No await before startCamera: getUserMedia must run inside this tap.
      onClick: () => {
        button.disabled = true;
        void flow.startCamera().finally(() => {
          button.disabled = false;
        });
      },
    },
    picture(CAMERA, 'intro-button-icon', 24),
    TEXT.introStart,
  );
  return {
    root: h(
      'div',
      { className: 'screen intro' },
      h(
        'div',
        { className: 'wordmark', attrs: { 'aria-hidden': 'true' } },
        'Pic',
        h('span', { text: 'Please' }),
      ),
      h('h1', { text: TEXT.introTitle }),
      h('p', { className: 'intro-body', text: TEXT.introBody }),
      h('p', { className: 'intro-reassure' }, picture(LOCK, 'intro-lock', 24), TEXT.introNoSignUp),
      h(
        'ol',
        { className: 'intro-steps' },
        step(SHOOT, 'tile-peach', TEXT.introStepShoot),
        step(DONE, 'tile-mint', TEXT.introStepDone),
        step(DELIVER, 'tile-sky', TEXT.introStepDeliver, TEXT.introStepDeliverNote),
      ),
      button,
      h('p', { className: 'intro-note', text: TEXT.introNote }),
    ),
  };
};
