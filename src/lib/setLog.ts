/**
 * Per-set strength logging: each set has its own weight and reps, an optional
 * RPE and a warm-up flag. Pure functions only (no React, no Firebase), so the
 * proof can drive them directly: npm run proof:setlog.
 *
 * Weights are kilograms everywhere in storage; display units are the caller's.
 *
 * An exercise log keeps its old summary fields (sets, reps, weight) alongside
 * `setLog`, so every older reader (history list, progression, volume chart)
 * still works: sets = working sets, reps/weight = the TOP working set.
 */

export interface SetEntry {
  /** kg (0 for bodyweight). */
  weight: number;
  reps: number;
  /** Rate of perceived exertion, 6-10 in half steps; absent = not rated. */
  rpe?: number;
  /** Warm-up sets count toward nothing: not records, not volume, not progression. */
  warmup?: boolean;
  /** Ticked as done during the session. */
  done?: boolean;
}

export const MAX_SETS = 20;
export const RPE_CHOICES = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10] as const;

const finite = (n: unknown, min: number, max: number): number => {
  const v = typeof n === 'number' ? n : Number(n);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;
};

/** Clean one set from any source (UI state, an old document). */
export const cleanSet = (s: Partial<SetEntry> | null | undefined): SetEntry => {
  const out: SetEntry = {
    weight: Math.round(finite(s?.weight, 0, 1000) * 100) / 100,
    reps: Math.round(finite(s?.reps, 0, 1000)),
  };
  const rpe = Number(s?.rpe);
  if (Number.isFinite(rpe) && rpe >= 6 && rpe <= 10) out.rpe = Math.round(rpe * 2) / 2;
  if (s?.warmup) out.warmup = true;
  if (s?.done) out.done = true;
  return out;
};

/** `n` identical rows to start an exercise from (a plan or the suggestion). */
export const seedSets = (n: number, weight: number, reps: number): SetEntry[] =>
  Array.from({ length: Math.round(finite(n, 1, MAX_SETS)) }, () => cleanSet({ weight, reps }));

/** Epley estimated one-rep max, the formula the app already used for PRs. */
export const estimate1RM = (weight: number, reps: number): number =>
  weight > 0 && reps > 0 ? Math.round(weight * (1 + reps / 30) * 10) / 10 : 0;

/** Sets that count: not warm-ups, with reps. */
export const workingSets = (sets: SetEntry[]): SetEntry[] => sets.filter((s) => !s.warmup && s.reps > 0);

/** The set a record is measured on: highest estimated 1RM, then heavier, then more reps. */
export const topSet = (sets: SetEntry[]): SetEntry | null => {
  let best: SetEntry | null = null;
  for (const s of workingSets(sets)) {
    if (!best) { best = s; continue; }
    const a = estimate1RM(s.weight, s.reps), b = estimate1RM(best.weight, best.reps);
    if (a > b || (a === b && (s.weight > best.weight || (s.weight === best.weight && s.reps > best.reps)))) best = s;
  }
  return best;
};

/** kg x reps over working sets. */
export const setVolume = (sets: SetEntry[]): number =>
  Math.round(workingSets(sets).reduce((t, s) => t + s.weight * s.reps, 0) * 10) / 10;

export interface ExerciseSummary { sets: number; reps: number; weight: number; volume: number; best1RM: number }

export const summarizeSets = (sets: SetEntry[]): ExerciseSummary => {
  const work = workingSets(sets);
  const top = topSet(sets);
  return {
    sets: work.length,
    reps: top?.reps ?? 0,
    weight: top?.weight ?? 0,
    volume: setVolume(sets),
    best1RM: top ? estimate1RM(top.weight, top.reps) : 0,
  };
};

/**
 * Sets to save for an exercise. Ticked sets when any were ticked; otherwise
 * every row with reps (finishing without ticking still logs what was entered,
 * as the single-entry form always did).
 */
export const setsToSave = (sets: SetEntry[]): SetEntry[] => {
  const ticked = sets.filter((s) => s.done);
  return (ticked.length ? ticked : sets.filter((s) => s.reps > 0)).map(({ done: _done, ...s }) => cleanSet(s));
};

/** Volume of any saved exercise log, old (sets x reps x weight) or per-set. */
export const logVolume = (log: { setLog?: unknown; sets?: unknown; reps?: unknown; weight?: unknown } | null | undefined): number => {
  if (log && Array.isArray(log.setLog) && log.setLog.length) return setVolume(log.setLog.map((s) => cleanSet(s as SetEntry)));
  return (Number(log?.sets) || 0) * (Number(log?.reps) || 0) * (Number(log?.weight) || 0);
};

// ---- Plate calculator ---------------------------------------------------------

export interface PlateLoad {
  bar: number;
  /** Plates for ONE side, heaviest first. */
  perSide: number[];
  /** What the bar + plates actually weigh (may be under the target). */
  loaded: number;
  /** target - loaded; > 0 when the target cannot be made with these plates. */
  shortBy: number;
  /** Target is lighter than the empty bar. */
  belowBar: boolean;
}

export const PLATE_SETS = {
  kg: { bar: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25] },
  lb: { bar: 45, plates: [45, 35, 25, 10, 5, 2.5] },
} as const;

/**
 * Plates per side for a barbell total, in the user's display unit (a 225 lb
 * lifter thinks in 45 lb plates, not 20.4 kg ones). Greedy is exact for these
 * standard plate sets.
 */
export const platesFor = (total: number, unit: 'kg' | 'lb'): PlateLoad => {
  const { bar, plates } = PLATE_SETS[unit];
  const t = finite(total, 0, 2000);
  if (t < bar) return { bar, perSide: [], loaded: bar, shortBy: 0, belowBar: true };
  let side = Math.round(((t - bar) / 2) * 1000) / 1000;
  const perSide: number[] = [];
  for (const p of plates) {
    while (side + 1e-9 >= p && perSide.length < 30) { perSide.push(p); side = Math.round((side - p) * 1000) / 1000; }
  }
  const loaded = Math.round((bar + 2 * perSide.reduce((a, b) => a + b, 0)) * 100) / 100;
  return { bar, perSide, loaded, shortBy: Math.round((t - loaded) * 100) / 100, belowBar: false };
};

// ---- Progress per exercise ----------------------------------------------------

export interface ProgressPoint {
  /** ms since epoch */
  at: number;
  weight: number;
  reps: number;
  e1rm: number;
}

const sameExercise = (log: { exerciseId?: unknown; name?: unknown }, id: string, name: string): boolean => {
  const n = (v: unknown) => String(v ?? '').trim().toLowerCase();
  return (!!id && n(log.exerciseId) === n(id)) || (!!name && n(log.name) === n(name));
};

/**
 * One point per session that logged this exercise: its top working set
 * (per-set logs) or its single weight x reps (older logs). Oldest first.
 * Matched by exercise id, or by name for sessions an AI plan named itself.
 */
export const exerciseProgress = (
  workouts: { timestamp?: unknown; exerciseLogs?: unknown }[],
  exerciseId: string,
  name = '',
): ProgressPoint[] => {
  const out: ProgressPoint[] = [];
  for (const w of workouts) {
    const ts = w.timestamp as { toMillis?: () => number; seconds?: number } | number | undefined;
    const at = typeof ts === 'number' ? ts : ts?.toMillis?.() ?? (ts?.seconds ? ts.seconds * 1000 : NaN);
    if (!Number.isFinite(at) || !Array.isArray(w.exerciseLogs)) continue;
    let best: ProgressPoint | null = null;
    for (const log of w.exerciseLogs as Record<string, unknown>[]) {
      if (!log || !sameExercise(log, exerciseId, name)) continue;
      const top = Array.isArray(log.setLog) && log.setLog.length
        ? topSet((log.setLog as Partial<SetEntry>[]).map(cleanSet))
        : cleanSet({ weight: log.weight as number, reps: log.reps as number });
      if (!top || top.reps <= 0) continue;
      const p = { at, weight: top.weight, reps: top.reps, e1rm: estimate1RM(top.weight, top.reps) };
      if (!best || p.e1rm > best.e1rm || (p.e1rm === best.e1rm && p.reps > best.reps)) best = p;
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => a.at - b.at);
};
