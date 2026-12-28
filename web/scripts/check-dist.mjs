// Checks the build output against the hosting rules (docs/web/hosting.md): no inline scripts or
// styles (the CSP allows only 'self'), no external URLs in index.html, valid app link files, the tab icon, and a
// manifest naming the Android app (Chrome's getInstalledRelatedApps for "Open the app").
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const TEAM_APP_ID = '44NBW3DS2Q.app.picplease.ios';
export const ANDROID_PACKAGE = 'app.picplease';

export function checkDist(dir) {
  const problems = [];
  const read = (path) => {
    try {
      return readFileSync(join(dir, path), 'utf8');
    } catch {
      problems.push(`${path} is missing`);
      return null;
    }
  };

  const html = read('index.html');
  if (html !== null) {
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (!/\bsrc=/.test(match[1]) || match[2].trim() !== '')
        problems.push('index.html has an inline script');
    }
    if (/<style\b/i.test(html) || /\sstyle=/i.test(html))
      problems.push('index.html has inline styles');
    if (/\s(?:src|href)="(?:https?:)?\/\//i.test(html))
      problems.push('index.html loads from another origin');
    if (!/<link\b[^>]*\brel="manifest"[^>]*\bhref="\/?manifest\.webmanifest"/i.test(html))
      problems.push('index.html does not link manifest.webmanifest');
    if (!/<link\b[^>]*\brel="icon"[^>]*\bhref="\/?favicon\.svg"/i.test(html))
      problems.push('index.html does not link favicon.svg');
  }
  read('favicon.svg');

  const aasa = read('.well-known/apple-app-site-association');
  if (aasa !== null) {
    try {
      const details = JSON.parse(aasa).applinks?.details ?? [];
      const ok = details.some(
        (d) => d.appIDs?.includes(TEAM_APP_ID) && d.components?.some((c) => c['/'] === '/s/*'),
      );
      if (!ok) problems.push(`apple-app-site-association does not map /s/* to ${TEAM_APP_ID}`);
    } catch {
      problems.push('apple-app-site-association is not valid JSON');
    }
  }

  const assetlinks = read('.well-known/assetlinks.json');
  if (assetlinks !== null) {
    try {
      if (!Array.isArray(JSON.parse(assetlinks))) problems.push('assetlinks.json is not an array');
    } catch {
      problems.push('assetlinks.json is not valid JSON');
    }
  }
  const manifest = read('manifest.webmanifest');
  if (manifest !== null) {
    try {
      const apps = JSON.parse(manifest).related_applications ?? [];
      if (!apps.some((app) => app.platform === 'play' && app.id === ANDROID_PACKAGE))
        problems.push(`manifest.webmanifest does not list the Play app ${ANDROID_PACKAGE}`);
    } catch {
      problems.push('manifest.webmanifest is not valid JSON');
    }
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = checkDist(process.argv[2] ?? 'dist/browser');
  if (problems.length > 0) {
    for (const problem of problems) console.error(`dist check: ${problem}`);
    process.exit(1);
  }
  console.log('dist check: ok');
}
