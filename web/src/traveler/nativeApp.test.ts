import { afterEach, describe, expect, it } from 'vitest';
import { addSmartAppBanner, isAppInstalled, openAppUrl } from './nativeApp';

describe('isAppInstalled (test 10)', () => {
  it('is true only when Chrome reports the Play app', async () => {
    const reports = (apps: { platform: string; id?: string }[]) => ({
      getInstalledRelatedApps: () => Promise.resolve(apps),
    });
    expect(
      await isAppInstalled(reports([{ platform: 'play', id: 'app.picplease' }]), 'app.picplease'),
    ).toBe(true);
    expect(await isAppInstalled(reports([]), 'app.picplease')).toBe(false);
    expect(
      await isAppInstalled(reports([{ platform: 'play', id: 'other' }]), 'app.picplease'),
    ).toBe(false);
    expect(await isAppInstalled(reports([{ platform: 'webapp' }]), 'app.picplease')).toBe(false);
  });

  it('is false where the browser cannot tell or the call fails', async () => {
    expect(await isAppInstalled({}, 'app.picplease')).toBe(false);
    const failing = { getInstalledRelatedApps: () => Promise.reject(new Error('no')) };
    expect(await isAppInstalled(failing, 'app.picplease')).toBe(false);
  });
});

describe('openAppUrl', () => {
  it('opens /ask in the Android app', () => {
    expect(openAppUrl('app.picplease')).toBe(
      'intent://picplease.app/ask#Intent;scheme=https;package=app.picplease;end',
    );
  });
});

describe('addSmartAppBanner', () => {
  afterEach(() => {
    document.head.querySelectorAll('meta[name="apple-itunes-app"]').forEach((m) => {
      m.remove();
    });
  });
  const banners = () => document.head.querySelectorAll('meta[name="apple-itunes-app"]');

  it('adds the banner once, pointing the app at /ask', () => {
    addSmartAppBanner(document, '1234567890');
    addSmartAppBanner(document, '1234567890');
    expect(banners()).toHaveLength(1);
    expect(banners()[0]?.getAttribute('content')).toBe(
      'app-id=1234567890, app-argument=https://picplease.app/ask',
    );
  });

  it('leaves it out with no id or a malformed one', () => {
    addSmartAppBanner(document, null);
    addSmartAppBanner(document, 'abc, app-argument=x');
    expect(banners()).toHaveLength(0);
  });
});
