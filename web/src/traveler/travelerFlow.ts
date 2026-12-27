/**
 * Traveler flow entry at /ask (lazy chunk): builds the requester store, wires it to the API, the
 * socket, the wake lock and the page's visibility, restores a stored session and starts the
 * screens. The photo work (download, Save, ack) plugs in as the Receiver in slice A5.
 */
import { provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { ApiClient } from '../core/api';
import { ScreenWakeLock, type WakeLockDeps } from '../core/wakeLock';
import { environment } from '../environments/environment';
import { PhotoLedger } from './photoLedger';
import { createRequesterRealtime } from './realtime';
import { RequesterStore, type Receiver } from './requesterStore';
import { TRAVELER, type TravelerContext } from './screens/context';
import { TravelerApp } from './screens/travelerApp';
import { RequesterTokenStore } from './tokenStore';

/** Until A5: photos are not fetched yet. */
const NO_PHOTOS: Receiver = {
  photoReady: () => undefined,
  applyPending: () => undefined,
  close: () => undefined,
  savedCount: () => 0,
};

export async function startTraveler(): Promise<void> {
  const api = new ApiClient({ baseUrl: environment.apiBase });
  const store = new RequesterStore({
    api,
    tokens: new RequesterTokenStore(),
    connect: (token, onEvent) => {
      const realtime = createRequesterRealtime({ url: environment.wsUrl, token, onEvent });
      realtime.start();
      return realtime;
    },
    makeReceiver: () => NO_PHOTOS,
    forgetPhotos: (sessionId) => {
      new PhotoLedger(sessionId).clear();
    },
  });
  const wakeLock = new ScreenWakeLock({
    wakeLock: (navigator as { wakeLock?: WakeLockDeps['wakeLock'] }).wakeLock,
    document,
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') store.enterForeground();
  });

  const context: TravelerContext = {
    state: store.state,
    wakeLock,
    appStoreUrl: environment.appStoreUrl,
    playStoreUrl: environment.playStoreUrl,
    now: () => Date.now(),
    actions: {
      ask: () => void store.startAsking(),
      cancelAsking: () => void store.cancelAsking(),
      leaveExpired: () => {
        store.leaveExpired();
      },
    },
  };
  void store.restore();
  await bootstrapApplication(TravelerApp, {
    providers: [provideZonelessChangeDetection(), { provide: TRAVELER, useValue: context }],
  });
}
