/**
 * Offering the native app on /ask (docs/web/plan.md "Opening the native app"): the iPhone's Smart
 * App Banner, and on Android "Open the app" once Chrome reports the app installed.
 */

/** One entry of Chrome's getInstalledRelatedApps (the manifest's related_applications that are installed). */
export interface RelatedApp {
  readonly platform: string;
  readonly id?: string;
}

export interface RelatedAppsNavigator {
  getInstalledRelatedApps?: () => Promise<readonly RelatedApp[]>;
}

/**
 * True when Chrome reports the Android app installed. False where the browser cannot tell
 * (Safari, Firefox, Chrome before the app declares the website) or the call fails.
 */
export async function isAppInstalled(
  nav: RelatedAppsNavigator,
  androidPackage: string,
): Promise<boolean> {
  if (typeof nav.getInstalledRelatedApps !== 'function') return false;
  try {
    const apps = await nav.getInstalledRelatedApps();
    return apps.some((app) => app.platform === 'play' && app.id === androidPackage);
  } catch {
    return false;
  }
}

/** Opens https://picplease.app/ask in the Android app (Chrome goes to Play if it is missing). */
export function openAppUrl(androidPackage: string): string {
  return `intent://picplease.app/ask#Intent;scheme=https;package=${androidPackage};end`;
}

/**
 * Apple's Smart App Banner on /ask: "Open" with the app installed, else the App Store. Added by
 * the traveler flow, so the helper's /s/ page never shows it. No id: no banner.
 */
export function addSmartAppBanner(doc: Document, appStoreAppId: string | null): void {
  if (!appStoreAppId || !/^\d+$/.test(appStoreAppId)) return;
  if (doc.head.querySelector('meta[name="apple-itunes-app"]')) return;
  const meta = doc.createElement('meta');
  meta.name = 'apple-itunes-app';
  meta.content = `app-id=${appStoreAppId}, app-argument=https://picplease.app/ask`;
  doc.head.append(meta);
}
