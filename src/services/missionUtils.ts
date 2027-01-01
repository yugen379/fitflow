// Today's Mission + XP/Level — pure, deterministic engine.
//
// This module has NO browser, React, or Firebase imports so it can be unit-tested
// by a Node harness (`npm run proof:mission`) exactly like `coachBriefing.ts`.
//
// Two responsibilities:
//   1. The LEVEL CURVE — one progressive formula for turning lifetime XP (the
//      `users.points` field) into a level. Before this module existed, `level`
//      was written once at signup and never again, and Home faked progress with
//      `points % 100`. Every consumer (Home XP bar, Profile, level badges) now
//      derives from computeLevel so they can never disagree.
//   2. TODAY'S MISSION — the Home hero widget's brain. Turns a snapshot of the
//      day into exactly three rows (workout / calories / steps), picks the ONE
//      next action to highlight, and flags streak-risk urgency. The app must
//      always answer "what should I do RIGHT NOW?" — this is where that answer
//      is computed, deterministically, so it is provable and works offline.
//
// Targets come from coachBriefing.computeTargets so the mission can never
// contradict what the proactive coach is nudging about.

import { computeTargets } from './coachBriefing';
import { t } from '../i18n/i18n'; // pure, import-free

// ─── XP awards ────────────────────────────────────────────────────────────────
// Centralised award sizes for the two core actions (wired in dataService).
// Existing award sites (water ml/25, wellness +30, badges +150, runs km×100)
// keep their historical values — changing them would retroactively devalue
// what users already earned.
export const XP_AWARDS = {
  meal: 15,
  workout: 40,
} as const;

// ─── Level curve ──────────────────────────────────────────────────────────────
// Progressive scaling: each level costs 50 XP more than the last.
//   L1→2: 100 · L2→3: 150 · L3→4: 200 · L4→5: 250 · L5→6: 300 …
// Cumulative: L2 at 100, L3 at 250, L4 at 450, L5 at 700, L6 at 1,000 — so the
// Centurion badge (1,000 XP) and Level 6 land together, and onboarding's
// starter 100 XP delivers the classic instant Level 2 early win.
const MAX_LEVEL = 99;

/** XP needed to go from `level` to `level + 1`. */
export const xpToNext = (level: number): number => {
  const l = Math.min(MAX_LEVEL, Math.max(1, Math.floor(Number.isFinite(level) ? level : 1)));
  return 100 + (l - 1) * 50;
};

/** Total lifetime XP required to *reach* `level`. */
export const xpForLevel = (level: number): number => {
  const l = Math.min(MAX_LEVEL, Math.max(1, Math.floor(Number.isFinite(level) ? level : 1)));
  // Sum of arithmetic series 100 + 150 + … for (l-1) terms.
  const n = l - 1;
  return n * 100 + (n * (n - 1) * 50) / 2;
};

export interface LevelInfo {
  level: number;        // 1..99
  intoLevel: number;    // XP earned inside the current level
  toNext: number;       // XP needed to finish the current level
  pct: number;          // 0..100 progress through the current level
}

/** Lifetime XP → level info. Garbage in (NaN, negatives, strings) → Level 1. */
export const computeLevel = (points: unknown): LevelInfo => {
  const p =
    typeof points === 'number' && Number.isFinite(points) && points > 0
      ? Math.floor(points)
      : 0;
  let level = 1;
  while (level < MAX_LEVEL && p >= xpForLevel(level + 1)) level++;
  const base = xpForLevel(level);
  const toNext = xpToNext(level);
  const intoLevel = Math.min(p - base, toNext);
  return {
    level,
    intoLevel,
    toNext,
    pct: Math.min(100, Math.max(0, Math.round((intoLevel / toNext) * 100))),
  };
};

// ─── Today's Mission ──────────────────────────────────────────────────────────

// THE daily step goal, used everywhere steps appear. The mission used 8,000 while
// the Steps card on the same Home screen said 10,000 (found on an Android 16
// emulator, v1.6.3 review). One number now, the classic 10k.
// Since 2026-12-12 (owner) this is only the DEFAULT: users set their own goal on
// the Steps page (src/services/stepGoal.ts), and every screen reads that.
export const STEPS_GOAL = 10000;
export const DEFAULT_STEPS_GOAL = STEPS_GOAL;
export const STEP_GOAL_MIN = 1000;
export const STEP_GOAL_MAX = 50000;
export const STEP_GOAL_INCREMENT = 500;

/**
 * Any value → a valid personal step goal: a whole multiple of 500 inside
 * 1,000..50,000. Non-numbers (strings, NaN, null) → the 10,000 default.
 * Firestore rules enforce the same range on `users.stepGoal`.
 */
export const clampStepGoal = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULT_STEPS_GOAL;
  const rounded = Math.round(v / STEP_GOAL_INCREMENT) * STEP_GOAL_INCREMENT;
  return Math.min(STEP_GOAL_MAX, Math.max(STEP_GOAL_MIN, rounded));
};

export interface MissionSnapshot {
  /** The user's chosen daily calorie target, when set. */
  calorieTarget?: number;
  hour: number;                    // 0–23, user-local
  goal?: string;                   // 'muscle_gain' | 'fat_loss' | ...
  weightKg?: number;
  caloriesConsumed?: number;       // today
  mealsLogged?: number;            // today
  workoutsToday?: number;          // sessions completed today
  /** Steps today from Health Connect; null/undefined = not connected. 0 is a real value. */
  steps?: number | null;
  streak?: number;
  /** The user's personal daily step goal; absent/garbage → 10,000. */
  stepGoal?: number;
}

/**
 * The food mission is calories eaten against the day's own target (owner, 2027-01-01: "meals shouldn't be 3, it should
 * be how many calories"). Reached from 85% of the target, over it included: the same line as caloriesReached in
 * functions/src/comboCore.ts, so the row, the streak and the server's rewards agree.
 */
export const caloriesReached = (consumed: number, target: number): boolean => target > 0 && consumed >= target * 0.85;

export type MissionTaskId = 'workout' | 'calories' | 'steps';
export type MissionTaskState = 'done' | 'next' | 'pending' | 'over';

/**
 * Does this row count toward the mission? 'over' (calories past the band)
 * COUNTS (owner, 2026-12-12): eating past the target still means the calorie
 * goal was reached. The row keeps its own 'over' state only so it can still say
 * "Over target — review meals". Every counter (ring, quests, widget, chest)
 * must use this, so the number and the ticks never disagree.
 */
export const taskCounts = (state: MissionTaskState): boolean => state === 'done' || state === 'over';

export interface MissionTask {
  id: MissionTaskId;
  icon: string;
  label: string;
  current: number;
  target: number;
  unit: string;
  pct: number;                     // 0..100 bar fill
  state: MissionTaskState;
  action: { label: string; route: string; kind?: 'navigate' | 'steps-connect' };
}

export interface Mission {
  tasks: MissionTask[];            // always exactly 3, fixed order
  next: MissionTaskId | null;      // null ⇔ complete
  done: number;
  total: number;
  complete: boolean;
  urgency: 'normal' | 'streak-risk';
  headline: string;
}

const clampHour = (h: number): number => {
  if (!Number.isFinite(h)) return 12;
  return Math.min(23, Math.max(0, Math.floor(h)));
};

const pos = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

const pctOf = (current: number, target: number): number =>
  Math.min(100, Math.max(0, Math.round((current / Math.max(1, target)) * 100)));

/**
 * The deterministic heart of the Home hero. Pure function: same snapshot in,
 * same mission out. Never throws — every input is sanitised — and always
 * returns exactly three rows so the widget's layout can never jump around.
 */
export const buildMission = (snapIn: MissionSnapshot): Mission => {
  const snap = snapIn || ({} as MissionSnapshot);
  const hour = clampHour(snap.hour);
  const cal = pos(snap.caloriesConsumed);
  const meals = pos(snap.mealsLogged);
  const workouts = pos(snap.workoutsToday);
  const streak = pos(snap.streak);
  const stepsConnected =
    typeof snap.steps === 'number' && Number.isFinite(snap.steps) && snap.steps >= 0;
  const steps = stepsConnected ? Math.floor(snap.steps as number) : 0;
  const targets = computeTargets(snap.goal, snap.weightKg, snap.calorieTarget);

  // Workout — done after one session. Evenings suggest the quick version
  // (feedback engine: a missed session becomes a smaller ask, not a bigger one).
  const workoutDone = workouts > 0;
  const workout: MissionTask = {
    id: 'workout',
    icon: '💪',
    label: t('Workout'),
    current: Math.min(workouts, 1),
    target: 1,
    unit: 'session',
    pct: workoutDone ? 100 : 0,
    state: workoutDone ? 'done' : 'pending',
    action: {
      label: workoutDone ? t('View session') : hour >= 17 ? t('Quick 15-min') : t('Start workout'),
      route: '/workout',
    },
  };

  // Calories — eaten today out of the day's target, e.g. 1,340/1,900 (owner, 2027-01-01; it was "Meals x/3").
  // Past 115% of the target the row flips to 'over': it COUNTS as done (taskCounts),
  // but the action steers correction ("Review meals").
  const calOver = cal > targets.calories * 1.15;
  const calDone = caloriesReached(cal, targets.calories);
  const calories: MissionTask = {
    id: 'calories',
    icon: '🥗',
    label: t('Calories'),
    current: Math.round(cal),
    target: targets.calories,
    unit: 'kcal',
    pct: pctOf(cal, targets.calories),
    state: calOver ? 'over' : calDone ? 'done' : 'pending',
    action: {
      label: calOver ? t('Review meals') : meals === 0 ? t('Log first meal') : t('Log meal'),
      route: '/track',
    },
  };

  // Steps — counted by the OS in the background; the only manual action is
  // connecting Health Connect (or topping up with a walk).
  const stepGoal = snap.stepGoal === undefined ? DEFAULT_STEPS_GOAL : clampStepGoal(snap.stepGoal);
  const stepsDone = stepsConnected && steps >= stepGoal;
  const stepsTask: MissionTask = {
    id: 'steps',
    icon: '👟',
    label: t('Steps'),
    current: steps,
    target: stepGoal,
    unit: 'steps',
    pct: stepsConnected ? pctOf(steps, stepGoal) : 0,
    state: stepsDone ? 'done' : 'pending',
    action: stepsConnected
      ? { label: t('Take a walk'), route: '/steps' }
      : { label: t('Set up'), route: '/steps', kind: 'steps-connect' },
  };

  const tasks: MissionTask[] = [workout, calories, stepsTask];
  const done = tasks.filter((t) => taskCounts(t.state)).length;
  const complete = done === tasks.length;

  // The ONE next action. Mornings with nothing eaten start with breakfast
  // (fuel before training); otherwise training leads, then food, then steps.
  // 'over' calories count as done, so they are never "next" — the row's own
  // state already carries the review-meals message.
  let next: MissionTaskId | null = null;
  if (!complete) {
    const undone = (id: MissionTaskId) =>
      tasks.find((t) => t.id === id && !taskCounts(t.state));
    const order: MissionTaskId[] =
      hour < 12 && meals === 0 ? ['calories', 'workout', 'steps'] : ['workout', 'calories', 'steps'];
    for (const id of order) {
      if (undone(id)) { next = id; break; }
    }
  }
  for (const t of tasks) {
    if (t.id === next && t.state === 'pending') t.state = 'next';
  }

  // Streak-risk: evening, an established streak, and nothing on the board (the step goal keeps the streak too).
  // Warning UI only — nothing is ever deducted. Losing the streak IS the
  // penalty; the app's job is to prevent it, not to pile on.
  const urgency: Mission['urgency'] =
    streak >= 3 && hour >= 19 && workouts === 0 && meals === 0 && !stepsDone ? 'streak-risk' : 'normal';

  // Lower-case task names for the mid-sentence slot ("calories first").
  const nextLabel = next === 'workout' ? t('workout') : next === 'calories' ? t('meals') : next === 'steps' ? t('steps') : '';
  const headline = complete
    ? t('Mission complete — recover well.')
    : urgency === 'streak-risk'
      ? t('Protect your {n}-day streak.', { n: streak })
      : next === null
        // Defensive only: since 'over' counts as done, every unfinished row is
        // pending, so next is always set when the mission is not complete.
        ? t('{done} of {total} done — rein the calories back in.', { done, total: tasks.length })
        : done === 0
          ? t("Today's mission — {task} first.", { task: nextLabel })
          : t('{done} of {total} done — {task} next.', { done, total: tasks.length, task: nextLabel });

  return { tasks, next, done, total: tasks.length, complete, urgency, headline };
};
