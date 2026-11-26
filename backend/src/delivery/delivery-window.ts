import type { PhotosRepository, WindowCounts } from '../database/photos.repository';

export type WindowState = WindowCounts;

/** Counts in flight, left and delivered for a session in one statement. */
export function loadWindowState(
  photos: PhotosRepository,
  sessionId: string,
): Promise<WindowState | null> {
  return photos.windowCounts(sessionId);
}

/**
 * The window closes when every uploaded photo has been downloaded and the helper can add
 * no more: finished with nothing in flight, or stopped (photos in flight when stopped never
 * arrive, so they do not count). Once true it stays true: neither state gets new upload
 * slots, and a stopped session promotes nothing.
 */
export function isClosable(state: WindowState): boolean {
  if (state.left !== 0) return false;
  if (state.state === 'stopped') return true;
  return state.state === 'finished' && state.inFlight === 0;
}
