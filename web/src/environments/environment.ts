import type { Environment } from './types';

/** Production values. Public: they ship in the page. */
export const environment: Environment = {
  production: true,
  apiBase: 'https://api.picplease.app',
  wsUrl: 'wss://api.picplease.app/ws',
  // TODO(owner): App Store URL and app id (was VITE_APP_STORE_URL in .env.production).
  appStoreUrl: null,
  appStoreAppId: null,
  playStoreUrl: 'https://play.google.com/store/apps/details?id=app.picplease',
  androidPackage: 'app.picplease',
};
