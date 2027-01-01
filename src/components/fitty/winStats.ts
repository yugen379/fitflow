// What the finished task was, handed from the screen that logged it to the
// reward screens. Dependency-free, like fittyVictory.

export interface WinStats {
  minutes?: number;
  kcal?: number;
  sets?: number;
  steps?: number;
  km?: number;
  /** A meal: its protein in grams (owner spec 2026-12-13, the third summary card). */
  protein?: number;
  /** A workout: share of the planned exercises that were logged, 0-100. */
  completion?: number;
  /** Server-awarded XP for this record; null when it could not be awarded now. */
  xp?: Promise<{ awarded: number; capped?: boolean; duplicate?: boolean; notDone?: boolean } | null>;
}

let latest: Partial<Record<string, { day: string; stats: WinStats }>> = {};
const dayNow = (): string => new Date().toDateString();
export const setWinStats = (kind: string, stats: WinStats): void => { latest[kind] = { day: dayNow(), stats }; };
/** Today's only: yesterday's numbers must never stand on today's screen. */
export const winStatsFor = (kind: string): WinStats | null => { const hit = latest[kind]; return hit && hit.day === dayNow() ? hit.stats : null; };
/** Another account signed in. */
export const clearWinStats = (): void => { latest = {}; };

/** Home knows the live step count; the quest screen borrows it. */
let knownSteps: { uid: string; day: string; steps: number } | null = null;
export const rememberSteps = (uid: string, day: string, steps: number): void => { knownSteps = { uid, day, steps }; };
export const stepsKnownFor = (uid: string, day: string): number | null =>
  knownSteps && knownSteps.uid === uid && knownSteps.day === day ? knownSteps.steps : null;
