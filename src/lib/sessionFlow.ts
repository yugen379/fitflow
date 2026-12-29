// The active workout session as a small, pure state machine.
//
// Hick's law: at any moment the session screen offers ONE primary action. This
// module decides which one, from the same data the screen renders (the set
// rows, the rest timer, the save flag), so the rule can be proved without a
// browser (scripts/session-proof.mjs) and the screen cannot drift from it.
//
// Import-free on purpose (only types): safe for tsx proof harnesses.

import type { SetEntry } from './setLog';

/** What the screen is doing right now. */
export type SessionState =
  /** Sets left to lift in the current exercise (or superset group). */
  | 'set'
  /** Every set of the current exercise is ticked: rate it, move on. */
  | 'exerciseDone'
  /** The rest timer is running. */
  | 'rest'
  /** Finish was pressed; the workout is being written. */
  | 'saving'
  /** The session summary. */
  | 'summary';

/** The one primary action of each state. */
export type PrimaryAction = 'doneSet' | 'next' | 'finish' | 'skipRest' | 'saving' | 'close';

export interface SessionSnapshot {
  step: 'active' | 'summary';
  restRemaining: number | null;
  isSaving: boolean;
  /** Set rows of every member of the current group, in group order (one entry when no superset). */
  groupRows: SetEntry[][];
  /** True when the current group is the last thing in the workout. */
  isLastGroup: boolean;
}

export const allDone = (groupRows: SetEntry[][]): boolean =>
  groupRows.length > 0 && groupRows.every((rows) => rows.length > 0 && rows.every((r) => r.done));

export const sessionStateOf = (s: SessionSnapshot): SessionState => {
  if (s.step === 'summary') return 'summary';
  if (s.isSaving) return 'saving';
  if (s.restRemaining !== null) return 'rest';
  return allDone(s.groupRows) ? 'exerciseDone' : 'set';
};

export const primaryActionFor = (state: SessionState, isLastGroup: boolean): PrimaryAction => {
  switch (state) {
    case 'set': return 'doneSet';
    case 'exerciseDone': return isLastGroup ? 'finish' : 'next';
    case 'rest': return 'skipRest';
    case 'saving': return 'saving';
    case 'summary': return 'close';
  }
};

/**
 * The secondary way forward, shown as a quiet text button under the primary
 * one: you can always leave an exercise early (unticked rows with reps are
 * still saved, exactly as before). Null when the primary action already IS
 * that step, so the screen never shows the same action twice.
 */
export const secondaryAdvanceFor = (state: SessionState, isLastGroup: boolean): 'next' | 'finish' | null =>
  state === 'set' ? (isLastGroup ? 'finish' : 'next') : null;

/**
 * The set the primary "Done set" button ticks next.
 *
 * A superset is lifted in rounds: A1 set 1, A2 set 1, A1 set 2 ... so the
 * target is the member whose first open set comes earliest, the earlier
 * member winning a tie. That is the order the rest rule (superset.shouldRest)
 * expects: ticking A1 never rests, ticking the last member of a round does.
 */
export const nextTick = (groupRows: SetEntry[][]): { member: number; row: number } | null => {
  let best: { member: number; row: number } | null = null;
  groupRows.forEach((rows, member) => {
    const row = rows.findIndex((r) => !r.done);
    if (row < 0) return;
    if (!best || row < best.row) best = { member, row };
  });
  return best;
};

/** "Set 2 of 4" for the hero, counted over the whole group. */
export const setProgress = (groupRows: SetEntry[][]): { done: number; total: number; current: number } => {
  const total = groupRows.reduce((n, rows) => n + rows.length, 0);
  const done = groupRows.reduce((n, rows) => n + rows.filter((r) => r.done).length, 0);
  return { done, total, current: Math.min(total, done + 1) };
};

/**
 * The segmented track across the whole workout: one segment per exercise,
 * filled 0..1. Exercises before the current group are full; the current group
 * fills by its ticked sets; the rest are empty.
 */
export const trackFill = (
  exerciseCount: number,
  group: number[],
  groupRows: SetEntry[][],
  finished = false,
): number[] => {
  const first = group[0] ?? 0;
  const { done, total } = setProgress(groupRows);
  const part = total > 0 ? done / total : 0;
  return Array.from({ length: exerciseCount }, (_, i) => {
    if (finished || i < first) return 1;
    if (group.includes(i)) return part;
    return 0;
  });
};

/** Whole-workout progress 0..1, for the track's aria value and the shine sweep. */
export const overallProgress = (fill: number[]): number =>
  fill.length ? fill.reduce((a, b) => a + b, 0) / fill.length : 0;

// ---------------------------------------------------------------------------
// XP shown during the session. The SERVER awards XP (functions/src/xp.ts);
// these numbers only preview what it will award, so they must match it.
// ---------------------------------------------------------------------------

/** functions/src/xp.ts XP.workout. */
export const WORKOUT_XP = 40;

/**
 * XP the session is on course to bank when it is finished: the workout award
 * once anything has been lifted, plus the form checks. Shown as "pending",
 * never added to the profile total by the client.
 */
export const pendingSessionXp = (anySetDone: boolean, formCheckXp: number): number =>
  (anySetDone ? WORKOUT_XP : 0) + Math.max(0, formCheckXp);

/**
 * How long the ONE primary button ignores taps after it changed. The session
 * keeps its primary action under the same thumb, so the second tap of a double
 * tap used to land on the NEXT state's action: Done set -> Skip rest, Skip
 * rest -> Done set, and on the last set of the last exercise Done set ->
 * Finish session (saving before the effort / exercise-done state was seen).
 */
export const PRIMARY_SETTLE_MS = 400;

/**
 * Tap guard for the primary slot: `seen(primary)` on every render's primary
 * action, `allow()` on every tap. Taps within `ms` of an in-session change are
 * ignored. The first primary, and a new session opening after the summary
 * ('close' -> 'doneSet'), stamp nothing: the session's first tap is never eaten.
 * `slot` is what the same button acts on (the superset's exercise): when it moves on, that is a change as well.
 */
export const createTapGuard = (ms: number = PRIMARY_SETTLE_MS, now: () => number = () => Date.now()) => {
  let changedAt = -Infinity;
  let last: PrimaryAction | undefined;
  let lastSlot = -1;
  return {
    seen: (p: PrimaryAction, at: number = now(), slot = -1): void => {
      if (last !== undefined && (p !== last || slot !== lastSlot) && last !== 'close' && p !== 'close') changedAt = at;
      last = p;
      lastSlot = slot;
    },
    allow: (at: number = now()): boolean => at - changedAt >= ms,
  };
};

/**
 * Finish runs once. A fast double tap on the finish button (or the last set's
 * primary action racing a tap on "Finish session") used to be able to call
 * finishSession twice: two workout documents, two win screens.
 */
export const createOnceGuard = () => {
  let used = false;
  return {
    take: (): boolean => {
      if (used) return false;
      used = true;
      return true;
    },
    reset: (): void => { used = false; },
    get used(): boolean { return used; },
  };
};
