/**
 * A recording the native service kept alive across app restarts is recovered
 * when the page opens (TrackActivity). That is right for a run interrupted by a
 * phone call, and wrong for one forgotten for days: the timer reads 126 hours,
 * the calories read 6,000, and Save would store a 127-hour "run".
 *
 * Past this many elapsed hours a live session is treated as forgotten and the
 * page offers to discard it. No real walk, run or ride lasts a day.
 */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

/** True for a recording or paused session that has run longer than a day. */
export const isStaleSession = (state: string, elapsedMs: number): boolean =>
  (state === 'recording' || state === 'paused') && elapsedMs > STALE_AFTER_MS;
