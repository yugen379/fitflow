/**
 * Streak combo and the full-day bonus: the pure rules (owner, 2026-12-12).
 *
 *   x5   from a 5-day streak: every XP award is multiplied by 5
 *   x10  on a FULL DAY (workout done, calories on target, step goal hit):
 *        that day's XP becomes x10, paid once as a top-up, then every
 *        later award that day pays x10 as well
 *
 * The owner chose multiplied XP to count everywhere, leagues included.
 *
 * The streak here is the SERVER's: days with an entry in users/{uid}/xp_days,
 * which only awardXp writes (no client rule). The profile's `streak` field is
 * computed on the device and client-writable, so it is never trusted for XP.
 * Consequence, stated to the owner: a freeze day or a steps-only day keeps the
 * on-screen streak but not the combo streak.
 *
 * Zero imports, so `npm run proof:combo` runs it without Firebase.
 */

export const COMBO_STREAK_DAYS = 5;
export const COMBO_MULT = 5;
export const FULL_DAY_MULT = 10;
/** THE daily step goal. MUST match STEPS_GOAL in src/services/missionUtils.ts. */
export const STEPS_GOAL = 10000;

/** 'YYYY-MM-DD' for the day `back` days before `day`. */
export const dayBefore = (day: string, back: number): string => {
  const t = Date.parse(`${day}T00:00:00Z`) - back * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
};

/** The days that must all hold an award, besides today, for the x5 combo. */
export const comboWindow = (today: string): string[] =>
  Array.from({ length: COMBO_STREAK_DAYS - 1 }, (_, i) => dayBefore(today, i + 1));

/**
 * The multiplier for an award made today.
 * `actedBefore`: for each day of comboWindow(today), whether it holds an award.
 */
export const multiplierFor = (fullDay: boolean, actedBefore: boolean[]): number => {
  if (fullDay) return FULL_DAY_MULT;
  return actedBefore.length === COMBO_STREAK_DAYS - 1 && actedBefore.every(Boolean) ? COMBO_MULT : 1;
};

/** The one-time top-up that lifts everything earned today to x10. Never negative. */
export const fullDayBonus = (baseToday: number, paidToday: number): number =>
  Math.max(0, Math.round(clean(baseToday) * FULL_DAY_MULT - clean(paidToday)));

const clean = (n: unknown): number => {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? v : 0;
};

// ── Calorie target. MUST match computeDailyTargets(...).calories in
// src/lib/nutritionTargets.ts (proof:combo asserts they agree). ────────────
export const baseCaloriesFor = (goal?: string): number =>
  goal === "fat_loss" ? 1800 : goal === "muscle_gain" ? 2800 : 2200;

const roundCal = (n: number) => Math.max(0, Math.round(n || 0));

export interface TargetProfile {
  goal?: string;
  macroTargets?: { mode?: string; calorieTarget?: unknown; proteinG?: unknown; carbsG?: unknown; fatsG?: unknown } | null;
  dayTargets?: { enabled?: boolean; schedule?: Record<string, string>; workout?: { calories?: unknown }; rest?: { calories?: unknown } } | null;
}

/** `weekday` is 0 = Sunday .. 6 = Saturday, on the user's own clock. */
export const calorieTargetFor = (p: TargetProfile | null | undefined, weekday: number): number => {
  const mt = p?.macroTargets ?? undefined;
  const chosen = mt?.calorieTarget;
  let calories = typeof chosen === "number" && Number.isFinite(chosen) && chosen > 0
    ? roundCal(chosen)
    : baseCaloriesFor(p?.goal);
  if (mt?.mode === "grams") {
    const derived = roundCal(roundCal(Number(mt.proteinG) || 0) * 4 + roundCal(Number(mt.carbsG) || 0) * 4 + roundCal(Number(mt.fatsG) || 0) * 9);
    if (derived > 0) calories = derived;
  }
  const dt = p?.dayTargets ?? undefined;
  if (dt?.enabled && dt.schedule) {
    const kind = dt.schedule[String(weekday)];
    if (kind === "workout" || kind === "rest") {
      const ov = kind === "workout" ? dt.workout : dt.rest;
      const c = ov?.calories;
      if (typeof c === "number" && c > 0) calories = roundCal(c);
    }
  }
  return calories;
};

/** The mission's calorie row is done: 85-115% of target (missionUtils buildMission). */
export const caloriesOnTarget = (consumed: number, target: number): boolean =>
  target > 0 && consumed <= target * 1.15 && consumed >= target * 0.85;

/** Start of the user's local day, in UTC ms. */
export const localDayStartMs = (day: string, tzOffsetHours: number): number =>
  Date.parse(`${day}T00:00:00Z`) - tzOffsetHours * 3_600_000;

/**
 * A personal step goal, exactly as clampStepGoal in src/services/missionUtils.ts:
 * a multiple of 500 inside 1,000..50,000; anything else is the 10,000 default.
 */
export const clampStepGoal = (v: unknown): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) return STEPS_GOAL;
  return Math.min(50000, Math.max(1000, Math.round(v / 500) * 500));
};

/** The mission counts calories from 85% of target, over target included (owner, 2026-12-12). */
export const caloriesReached = (consumed: number, target: number): boolean =>
  target > 0 && consumed >= target * 0.85;

export type FullDayMissing = "workout" | "calories" | "steps";
export const missingForFullDay = (o: { workouts: number; consumed: number; target: number; steps: number; stepGoal?: unknown }): FullDayMissing[] => {
  const out: FullDayMissing[] = [];
  if (!(o.workouts >= 1)) out.push("workout");
  if (!caloriesReached(o.consumed, o.target)) out.push("calories");
  if (!(o.steps >= clampStepGoal(o.stepGoal))) out.push("steps");
  return out;
};
