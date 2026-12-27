/** What the traveler's components get: the state signal and the actions (wired in travelerFlow.ts). */
import { InjectionToken, type Signal } from '@angular/core';
import type { TravelerState } from '../requesterStore';

export interface TravelerActions {
  /** Ask for a photo, and Try again on Couldn't start and Nobody scanned. */
  ask(): void;
  /** Cancel QR code in the Cancel sheet: revoke. */
  cancelAsking(): void;
  /** ✕ on Nobody scanned. */
  leaveExpired(): void;
}

export interface TravelerContext {
  readonly state: Signal<Readonly<TravelerState>>;
  readonly actions: TravelerActions;
  /** Keeps the screen on while the QR shows. */
  readonly wakeLock: { acquire(): void; release(): void };
  /** Null hides the link. */
  readonly appStoreUrl: string | null;
  readonly playStoreUrl: string | null;
  now(): number;
}

export const TRAVELER = new InjectionToken<TravelerContext>('TravelerContext');
