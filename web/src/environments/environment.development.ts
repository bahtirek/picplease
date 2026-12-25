import type { Environment } from './types';

/** Local values: the backend from `npm run start:dev` in backend/. Used by `ng serve`. */
export const environment: Environment = {
  production: false,
  apiBase: 'http://localhost:3000',
  wsUrl: 'ws://localhost:3000/ws',
  appStoreUrl: null,
  appStoreAppId: null,
  playStoreUrl: 'https://play.google.com/store/apps/details?id=app.picplease',
  androidPackage: 'app.picplease',
};
