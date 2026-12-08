// What the finished task was, handed from the screen that logged it to the
// reward screens. Dependency-free, like fittyVictory.

export interface WinStats {
  minutes?: number;
  kcal?: number;
  sets?: number;
  steps?: number;
  km?: number;
  /** Server-awarded XP for this record; null when it could not be awarded now. */
  xp?: Promise<{ awarded: number; capped?: boolean; duplicate?: boolean } | null>;
}

const latest: Partial<Record<string, WinStats>> = {};
export const setWinStats = (kind: string, stats: WinStats): void => { latest[kind] = stats; };
export const winStatsFor = (kind: string): WinStats | null => latest[kind] ?? null;

/** Home knows the live step count; the quest screen borrows it. */
let knownSteps: { uid: string; day: string; steps: number } | null = null;
export const rememberSteps = (uid: string, day: string, steps: number): void => { knownSteps = { uid, day, steps }; };
export const stepsKnownFor = (uid: string, day: string): number | null =>
  knownSteps && knownSteps.uid === uid && knownSteps.day === day ? knownSteps.steps : null;
