/**
 * Traveler flow entry at /ask (lazy chunk): builds the requester store, wires it to the API, the
 * socket, the wake lock and the page's visibility, restores a stored session and starts the
 * screens. The photo work (download, Save, ack) is the PhotoReceiver, one per session; the screens
 * get the current one in slice A5b.
 */
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { ApiClient } from '../core/api';
import { ScreenWakeLock, type WakeLockDeps } from '../core/wakeLock';
import { environment } from '../environments/environment';
import { PhotoLedger } from './photoLedger';
import { decodes, fetchPhoto } from './download';
import { PhotoSaver } from './photoSaver';
import { createRequesterRealtime } from './realtime';
import { PhotoReceiver } from './receiver';
import { RequesterStore } from './requesterStore';
import { TRAVELER, type TravelerContext } from './screens/context';
import { TravelerApp } from './screens/travelerApp';
import { RequesterTokenStore } from './tokenStore';

export async function startTraveler(): Promise<void> {
  const api = new ApiClient({ baseUrl: environment.apiBase });
  const objectUrls = {
    createObjectUrl: (blob: Blob) => URL.createObjectURL(blob),
    revokeObjectUrl: (url: string) => {
      URL.revokeObjectURL(url);
    },
  };
  const saver = new PhotoSaver({ navigator, document, ...objectUrls });
  /** The session's photos, kept after the window closes for the summary until the next session. */
  const receiver = signal<PhotoReceiver | null>(null);
  const store = new RequesterStore({
    api,
    tokens: new RequesterTokenStore(),
    connect: (token, onEvent) => {
      const realtime = createRequesterRealtime({ url: environment.wsUrl, token, onEvent });
      realtime.start();
      return realtime;
    },
    makeReceiver: (context) => {
      receiver()?.dispose();
      const next = new PhotoReceiver({
        context,
        api,
        ledger: new PhotoLedger(context.sessionId),
        saver,
        fetchPhoto: (url) => fetchPhoto(url),
        decodes,
        ...objectUrls,
      });
      receiver.set(next);
      return next;
    },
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
