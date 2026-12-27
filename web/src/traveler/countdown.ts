/** The QR countdown: display only (the store asks the server at zero). */

/** Whole seconds left, rounded up, never below 0. */
export function secondsLeft(expiresAt: string, now: number): number {
  const ms = Date.parse(expiresAt) - now;
  return Number.isNaN(ms) ? 0 : Math.max(0, Math.ceil(ms / 1000));
}

/** "4:32". */
export function formatLeft(seconds: number): string {
  const s = Math.max(0, seconds);
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
}

/** Screen readers hear the countdown once a minute, then at 0:30 and 0:10 (designs/README.md). */
export function isAnnounced(seconds: number): boolean {
  return seconds > 0 && (seconds % 60 === 0 || seconds === 30 || seconds === 10);
}
