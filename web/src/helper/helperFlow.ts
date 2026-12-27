/**
 * Helper flow entry (lazy chunk): builds the store and the modules, wires them to the browser
 * (camera input, online and offline, lifecycle, realtime) and starts the Angular screens.
 */
import { provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { ApiClient } from '../core/api';
import { environment } from '../environments/environment';
import { createCameraInput } from './cameraInput';
import { isAppleMobile } from '../core/device';
import { HelperFlow } from './flow';
import { Lifecycle } from './lifecycle';
import type { ParsedLink } from './linkParser';
import { IndexedDbPhotoStore } from './photoStore';
import { createHelperRealtime } from './realtime';
import { HELPER, type HelperContext } from './screens/context';
import { HelperApp } from './screens/helperApp';
import { createStartup } from './startup';
import { createStore, INITIAL_STATE } from './state';
import { ThumbUrls } from './thumbs';
import { TokenStore } from './tokenStore';
import { connectRealtime, connectThumbs } from './wiring';

export async function startHelper(link: ParsedLink): Promise<void> {
  const store = createStore({ ...INITIAL_STATE, online: navigator.onLine });
  const api = new ApiClient({ baseUrl: environment.apiBase });
  const tokens = new TokenStore();
  const photos = new IndexedDbPhotoStore();
  const camera = createCameraInput(document, {
    picked: (file) => void flow.photoPicked(file),
    cancelled: () => {
      flow.cameraClosed();
    },
  });
  const flow = new HelperFlow({ store, api, tokens, photos, camera });
  const startup = createStartup({ link, api, tokens, photos, store, flow });
  const lifecycle = new Lifecycle({
    store,
    flow,
    api,
    apiBase: environment.apiBase,
    document,
    window,
  });

  window.addEventListener('online', () => {
    flow.setOnline(true);
  });
  window.addEventListener('offline', () => {
    flow.setOnline(false);
  });
  connectRealtime(store, (session) =>
    createHelperRealtime({ url: environment.wsUrl, token: session.token, flow }),
  );
  const thumbs = new ThumbUrls();
  connectThumbs(store, thumbs);
  lifecycle.start();

  const context: HelperContext = {
    state: store.state,
    appleMobile: isAppleMobile(navigator),
    askUrl: '/ask',
    thumbUrl: (id) => thumbs.get(id),
    actions: {
      openCamera: () => {
        flow.openCamera();
      },
      finishTapped: () => void flow.finishTapped(),
      finishAnyway: () => void flow.finishAnyway(),
      dismissSheet: () => {
        flow.dismissSheet();
      },
      retryFailed: () => {
        flow.retryFailed();
      },
      retryClaim: () => void startup.retry(),
    },
  };
  await bootstrapApplication(HelperApp, {
    providers: [provideZonelessChangeDetection(), { provide: HELPER, useValue: context }],
  });
  await startup.start();
}
