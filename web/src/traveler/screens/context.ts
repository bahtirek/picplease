/** What the traveler's components get: the state signals and the actions (wired in travelerFlow.ts). */
import { InjectionToken, type Signal } from '@angular/core';
import type { SaveResult } from '../photoSaver';
import type { ReceiverState, StopCheck } from '../receiver';
import type { TravelerState } from '../requesterStore';

export interface TravelerActions {
  /** Ask someone nearby, and Try again on Couldn't start and Nobody scanned. */
  ask(): void;
  /** Cancel QR code in the Cancel sheet: revoke. */
  cancelAsking(): void;
  /** ✕ on Nobody scanned. */
  leaveExpired(): void;
  /**
   * Save all shown photos not saved yet, or the ones named. Call it straight from the tap. Answers
   * how it went (`cancelled` with no session).
   */
  save(photoIds?: readonly string[]): Promise<SaveResult>;
  /** Delete in the viewer, after the question: a shown photo not saved yet. */
  deletePhoto(photoId: string): void;
  /** ✕ and Done on Receiving: which Stop sheet to show (answers within about 3 s). */
  checkStop(): Promise<StopCheck>;
  /** Stop session in the Stop sheet, or Done with no sheet: call stop, never revoke. */
  stop(): void;
  /** Done on the summary: free the photos, back to Home. */
  done(): void;
  /** Ask for more on the summary: Done, then a fresh code. */
  askForMore(): void;
}

/** The hint above Save: the iPhone share sheet's Save Images, another share sheet, or downloads. */
export type SaveMode = 'saveImages' | 'share' | 'download';

export interface TravelerContext {
  readonly state: Signal<Readonly<TravelerState>>;
  /** The current session's photos; null before the first session and after Done. */
  readonly photos: Signal<Readonly<ReceiverState> | null>;
  readonly actions: TravelerActions;
  readonly saveMode: SaveMode;
  /** Keeps the screen on while the QR shows. */
  readonly wakeLock: { acquire(): void; release(): void };
  /** Null hides the link. */
  readonly appStoreUrl: string | null;
  readonly playStoreUrl: string | null;
  /** True once Chrome reports the Android app installed: Home offers "Open the app". */
  readonly appInstalled: Signal<boolean>;
  /** The intent:// link that opens /ask in the Android app. */
  readonly openAppUrl: string;
  now(): number;
}

export const TRAVELER = new InjectionToken<TravelerContext>('TravelerContext');
