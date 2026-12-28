import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain ES module script without types
import { checkDist } from './check-dist.mjs';

const check = checkDist as (dir: string) => string[];
const GOOD_HTML =
  '<!doctype html><html><head><script type="module" crossorigin src="/assets/index-a.js"></script>' +
  '<link rel="stylesheet" href="/assets/index-a.css"><link rel="manifest" href="manifest.webmanifest">' +
  '<link rel="icon" type="image/svg+xml" href="favicon.svg">' +
  '</head><body><main id="app"></main></body></html>';
const AASA = JSON.stringify({
  applinks: {
    details: [{ appIDs: ['44NBW3DS2Q.app.picplease.ios'], components: [{ '/': '/s/*' }] }],
  },
});
/** A page with only the manifest and icon links, so each case trips one rule. */
const linked = (body: string) =>
  `<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="favicon.svg">${body}`;
const MANIFEST = JSON.stringify({
  related_applications: [{ platform: 'play', id: 'app.picplease' }],
});

let dir: string;
function dist(files: Record<string, string>): string {
  dir = mkdtempSync(join(tmpdir(), 'dist-'));
  mkdirSync(join(dir, '.well-known'));
  for (const [path, content] of Object.entries(files)) writeFileSync(join(dir, path), content);
  return dir;
}
const complete = (overrides: Record<string, string> = {}) => ({
  'index.html': GOOD_HTML,
  '.well-known/apple-app-site-association': AASA,
  '.well-known/assetlinks.json': '[]',
  'manifest.webmanifest': MANIFEST,
  'favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  ...overrides,
});

describe('dist check', () => {
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('passes a build that fits the CSP and has the link files', () => {
    expect(check(dist(complete()))).toEqual([]);
  });

  it('wants the tab icon linked and present', () => {
    expect(
      check(dist(complete({ 'index.html': '<link rel="manifest" href="manifest.webmanifest">' }))),
    ).toEqual(['index.html does not link favicon.svg']);
    rmSync(dir, { recursive: true });
    const files: Record<string, string> = complete();
    delete files['favicon.svg'];
    expect(check(dist(files))).toEqual(['favicon.svg is missing']);
  });

  it('refuses inline scripts, inline styles and other origins', () => {
    expect(check(dist(complete({ 'index.html': linked('<script>alert(1)</script>') })))).toEqual([
      'index.html has an inline script',
    ]);
    rmSync(dir, { recursive: true });
    expect(
      check(dist(complete({ 'index.html': linked('<div style="color:red"></div>') }))),
    ).toEqual(['index.html has inline styles']);
    rmSync(dir, { recursive: true });
    expect(
      check(
        dist(
          complete({ 'index.html': linked('<script src="https://cdn.example/x.js"></script>') }),
        ),
      ),
    ).toEqual(['index.html loads from another origin']);
  });

  it('refuses missing or wrong link files', () => {
    expect(
      check(
        dist({
          'index.html': GOOD_HTML,
          '.well-known/apple-app-site-association': '{}',
          'manifest.webmanifest': MANIFEST,
          'favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
        }),
      ),
    ).toEqual([
      'apple-app-site-association does not map /s/* to 44NBW3DS2Q.app.picplease.ios',
      '.well-known/assetlinks.json is missing',
    ]);
  });

  it('needs the manifest, linked from index.html, naming the Play app', () => {
    const unlinked = GOOD_HTML.replace('<link rel="manifest" href="manifest.webmanifest">', '');
    expect(check(dist(complete({ 'index.html': unlinked })))).toEqual([
      'index.html does not link manifest.webmanifest',
    ]);
    rmSync(dir, { recursive: true, force: true });
    const other = JSON.stringify({ related_applications: [{ platform: 'play', id: 'other' }] });
    expect(check(dist(complete({ 'manifest.webmanifest': other })))).toEqual([
      'manifest.webmanifest does not list the Play app app.picplease',
    ]);
    rmSync(dir, { recursive: true, force: true });
    expect(check(dist(complete({ 'manifest.webmanifest': '{' })))).toEqual([
      'manifest.webmanifest is not valid JSON',
    ]);
  });
});
