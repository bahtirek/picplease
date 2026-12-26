/** What the helper's components get: the state signal and the actions (wired in helperFlow.ts). */
import { InjectionToken, type Signal } from '@angular/core';
import type { AppState } from '../state';

export interface HelperActions {
  /** Open camera, Take another, the photo sheets' Open camera: call inside the tap. */
  openCamera(): void;
  finishTapped(): void;
  finishAnyway(): void;
  /** The safe action of a sheet: Wait, Cancel, Esc, a tap on the backdrop. */
  dismissSheet(): void;
  retryFailed(): void;
  /** Try again on Can't connect. */
  retryClaim(): void;
}

export interface HelperContext {
  readonly state: Signal<Readonly<AppState>>;
  readonly actions: HelperActions;
  /** iPhone and iPad: the camera app asks for "Use Photo" after each shot. */
  readonly appleMobile: boolean;
  /** The traveler page, for Try PicPlease. */
  readonly askUrl: string;
  thumbUrl(photoId: string): string | undefined;
}

export const HELPER = new InjectionToken<HelperContext>('HelperContext');
