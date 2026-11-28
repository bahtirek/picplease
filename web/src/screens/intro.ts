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

/** Line drawings on a 64 x 64 grid; colours and stroke come from the stylesheet. */
const CAMERA: Shape[] = [
  ['rect', { x: '6', y: '18', width: '52', height: '36', rx: '7' }],
  ['path', { d: 'M22 18l4-7h12l4 7' }],
  ['circle', { cx: '32', cy: '36', r: '10' }],
];
const CHECK: Shape[] = [
  ['circle', { cx: '32', cy: '32', r: '25' }],
  ['path', { d: 'M20 33l8 8 16-17' }],
];
const PHONE_TO_PHONE: Shape[] = [
  ['rect', { x: '3', y: '12', width: '20', height: '40', rx: '4' }],
  ['rect', { x: '41', y: '12', width: '20', height: '40', rx: '4' }],
  ['path', { d: 'M27 32h10M32 26l6 6-6 6' }],
];

function picture(shapes: Shape[]): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('class', 'intro-icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [tag, attrs] of shapes) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, value);
    svg.append(shape);
  }
  return svg;
}

function step(shapes: Shape[], label: string): HTMLLIElement {
  return h('li', { className: 'intro-step' }, picture(shapes), h('span', { text: label }));
}

export const intro: ScreenFactory = (_state, { flow }) => {
  const button = h('button', {
    className: 'button primary intro-start',
    text: TEXT.introStart,
    attrs: { type: 'button' },
    // No await before startCamera: getUserMedia must run inside this tap.
    onClick: () => {
      button.disabled = true;
      void flow.startCamera().finally(() => {
        button.disabled = false;
      });
    },
  });
  return {
    root: h(
      'div',
      { className: 'screen intro' },
      h('h1', { text: TEXT.introTitle }),
      h('p', { className: 'intro-body', text: TEXT.introBody }),
      h(
        'ol',
        { className: 'intro-steps' },
        step(CAMERA, TEXT.introStepShoot),
        step(CHECK, TEXT.introStepDone),
        step(PHONE_TO_PHONE, TEXT.introStepDeliver),
      ),
      button,
      h('p', { className: 'intro-note', text: TEXT.introNote }),
    ),
  };
};
