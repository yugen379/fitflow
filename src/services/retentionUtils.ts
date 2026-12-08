// Retention analytics — pure computation over a set of "active day" markers.
//
// No browser/Firebase imports → fully unit-testable by `npm run proof:retention`.
// analyticsService.ts handles the Firestore I/O (recording active days, fetching
// them); this module turns a signup date + the set of active-day strings into the
// product metrics: streaks, rolling active counts, and D1/D7/D30 retention.

export interface RetentionStats {
  totalActiveDays: number;
  currentStreak: number;       // consecutive days ending today (grace: counts if active yesterday)
  longestStreak: number;       // longest consecutive run ever
  activeLast7: number;         // active days within the last 7 (incl. today)
  activeLast30: number;        // active days within the last 30 (incl. today)
  daysSinceSignup: number;
  d1: boolean;                 // returned ≥1 day after signup
  d7: boolean;                 // returned ≥7 days after signup
  d30: boolean;                // returned ≥30 days after signup
}

// 'YYYY-MM-DD' in LOCAL time (matches how active days are recorded on-device).
export const dayKey = (d: Date): string => {
  const dt = d instanceof Date && !isNaN(d.getTime()) ? d : new Date();
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

// Convert a 'YYYY-MM-DD' string to a whole-day ordinal (days since epoch, UTC) so
// gaps/streaks are pure integer arithmetic and immune to DST/timezone drift.
// Returns null for anything malformed.
const dayOrdinal = (key: unknown): number | null => {
  if (typeof key !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key.trim());
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const ms = Date.UTC(y, mo - 1, d);
  const dt = new Date(ms);
  // Reject impossible dates that JS rolled over (e.g. 2024-02-31).
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return Math.floor(ms / 86400000);
};

// The pause rule (owner, 2026-12-08): up to PAUSE_DAYS missed days PAUSE a
// streak at its number; one workout, meal or mission within that window brings
// it back. Longer than that and it resets. Gaps that closed before the rule
// shipped keep the old strict reading, so no history is inflated.
export const PAUSE_DAYS = 5;
export const PAUSE_RULE_FROM = '2026-12-08';

/** Does the run survive `missed` uncovered days that end at `laterOrd`? */
const bridges = (missed: number, laterOrd: number, ruleFrom: string): boolean => {
  if (missed <= 0) return true;
  const from = dayOrdinal(ruleFrom);
  return missed <= PAUSE_DAYS && (from === null || laterOrd >= from);
};

/**
 * Compute retention/consistency stats. Pure: deterministic for the same inputs.
 * Tolerates malformed/duplicate day strings, an unknown signup, and active days
 * that predate signup. Never throws.
 */
export const computeRetention = (
  signupDay: string,
  activeDays: string[],
  todayDay: string,
): RetentionStats => {
  const todayOrd = dayOrdinal(todayDay) ?? Math.floor(Date.now() / 86400000);

  // Unique, valid, sorted ascending day ordinals.
  const ordSet = new Set<number>();
  for (const k of Array.isArray(activeDays) ? activeDays : []) {
    const o = dayOrdinal(k);
    if (o !== null) ordSet.add(o);
  }
  const ords = Array.from(ordSet).sort((a, b) => a - b);

  const signupOrd = dayOrdinal(signupDay) ?? (ords.length ? ords[0] : todayOrd);
  const daysSinceSignup = Math.max(0, todayOrd - signupOrd);

  // Longest consecutive run anywhere.
  let longestStreak = 0, run = 0, prev: number | null = null;
  for (const o of ords) {
    run = prev !== null && bridges(o - prev - 1, o, PAUSE_RULE_FROM) ? run + 1 : 1;
    if (run > longestStreak) longestStreak = run;
    prev = o;
  }

  // Current streak, under the same pause rule as everywhere else.
  const currentStreak = streakWithFreezes(activeDays, [], todayDay);

  const activeLast7 = ords.filter((o) => o > todayOrd - 7 && o <= todayOrd).length;
  const activeLast30 = ords.filter((o) => o > todayOrd - 30 && o <= todayOrd).length;

  // Cohort retention: did the user return at least N days after signing up?
  const maxOffset = ords.reduce((mx, o) => Math.max(mx, o - signupOrd), 0);
  const d1 = maxOffset >= 1;
  const d7 = maxOffset >= 7;
  const d30 = maxOffset >= 30;

  return {
    totalActiveDays: ords.length,
    currentStreak,
    longestStreak,
    activeLast7,
    activeLast30,
    daysSinceSignup,
    d1,
    d7,
    d30,
  };
};

// Re-export the ordinal helper for freeze math (kept private above for encapsulation).
const toOrd = dayOrdinal;

/**
 * Current streak that survives across "freeze" days (Feature 5 — streak freeze).
 * A freeze day BRIDGES a gap so the run isn't reset, but does NOT add to the count
 * (mirrors how Duolingo's streak freeze preserves the number without inflating it).
 *
 * With an empty freezeDays list this returns EXACTLY computeRetention().currentStreak,
 * so it's a safe drop-in. Pure + total — never throws.
 */
export const streakWithFreezes = (
  activeDays: string[],
  freezeDays: string[],
  todayDay: string,
  ruleFrom: string = PAUSE_RULE_FROM,
): number => streakState(activeDays, freezeDays, todayDay, ruleFrom).streak;

export interface StreakState {
  streak: number;
  /** A live streak with at least one missed day: waiting for the user. */
  paused: boolean;
  /** Days, counting today, left to bring a paused streak back. */
  daysLeft: number;
}

export const streakState = (
  activeDays: string[],
  freezeDays: string[],
  todayDay: string,
  ruleFrom: string = PAUSE_RULE_FROM,
): StreakState => {
  const todayOrd = toOrd(todayDay) ?? Math.floor(Date.now() / 86400000);
  const active = new Set<number>();
  for (const k of Array.isArray(activeDays) ? activeDays : []) {
    const o = toOrd(k);
    if (o !== null && o <= todayOrd) active.add(o);
  }
  const covered = new Set<number>(active);
  for (const k of Array.isArray(freezeDays) ? freezeDays : []) {
    const o = toOrd(k);
    if (o !== null && o <= todayOrd) covered.add(o);
  }
  const none = { streak: 0, paused: false, daysLeft: 0 };
  const ords = Array.from(covered).sort((a, b) => b - a);
  if (!ords.length) return none;
  // Today is still open, so it never counts as missed.
  const missed = Math.max(0, todayOrd - ords[0] - 1);
  if (!bridges(missed, todayOrd, ruleFrom)) return none;

  let streak = 0;
  for (let i = 0; i < ords.length; i++) {
    if (i > 0 && !bridges(ords[i - 1] - ords[i] - 1, ords[i - 1], ruleFrom)) break;
    if (active.has(ords[i])) streak++; // freeze days bridge but don't increment
  }
  const paused = streak > 0 && missed > 0;
  return { streak, paused, daysLeft: paused ? PAUSE_DAYS - missed + 1 : 0 };
};

/**
 * Whole days from `fromKey` to `toKey`, both 'YYYY-MM-DD'. Negative if `toKey`
 * is earlier; null if either side is malformed.
 *
 * Both sides go through the UTC-anchored ordinal, so this is immune to DST and
 * to the local offset — unlike subtracting two `Date`s, which is what made the
 * old streak counter break on any day longer or shorter than exactly 24 hours.
 */
export const daysBetweenKeys = (fromKey: string, toKey: string): number | null => {
  const a = dayOrdinal(fromKey);
  const b = dayOrdinal(toKey);
  return a === null || b === null ? null : b - a;
};
