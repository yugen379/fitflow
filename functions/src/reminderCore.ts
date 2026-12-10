/**
 * Tested reminders: A/B experiments on push wording and timing.
 *
 * Pure, no imports, so `npm run proof:reminders` can load it with tsx and
 * prove every rule here without Firebase.
 *
 * What an experiment can change, and what it cannot:
 *   • COPY experiments pick which sentence a push uses. The text lives in
 *     pushText.ts, in all six languages, and arm "a" is always today's text.
 *   • TIME experiments pick the local hour a nudge may fire at, from a short
 *     list of daytime hours.
 *   • Neither can add a send. Whether a user is due at all, and the once-a-day
 *     guards (streakRiskNotifiedDate, winbackLastTier, mealNudgeDate,
 *     lastReminderDate), stay in pushJobs.decideNudge and run unchanged for
 *     every arm. The proof checks this by simulating days of runs per arm.
 *
 * Assignment is deterministic: arm = hash(uid + ":" + experimentId) % arms, so
 * a user always sees the same arm, and each experiment splits independently of
 * the others. Once an experiment has a winner (experiments/{id}.winner, written
 * by the daily aggregation), everyone gets the winner.
 *
 * To change the copy of a running experiment, add a NEW experiment id (bump
 * the _vN suffix) so old and new numbers never mix.
 */

export type NudgeType = "streak_risk" | "meal_nudge" | "winback" | "workout_reminder";

export interface Experiment {
  id: string;
  type: NudgeType;
  kind: "copy" | "time";
  /** The first arm is the control: what users got before experiments existed. */
  arms: readonly string[];
}

/** Title and body keys into pushText.ts. `{tier}` is filled with the win-back tier. */
export interface CopyKeys { title: string; body: string }

export const EXPERIMENTS: readonly Experiment[] = [
  { id: "streak_copy_v1", type: "streak_risk", kind: "copy", arms: ["a", "b", "c"] },
  { id: "streak_time_v1", type: "streak_risk", kind: "time", arms: ["h19", "h17"] },
  { id: "meal_copy_v1", type: "meal_nudge", kind: "copy", arms: ["a", "b"] },
  { id: "winback_copy_v1", type: "winback", kind: "copy", arms: ["a", "b"] },
  { id: "winback_time_v1", type: "winback", kind: "time", arms: ["h10", "h8"] },
  { id: "workout_copy_v1", type: "workout_reminder", kind: "copy", arms: ["a", "b"] },
];

export const EXPERIMENT_BY_ID: Readonly<Record<string, Experiment>> =
  Object.fromEntries(EXPERIMENTS.map((e) => [e.id, e]));

/** The copy and timing experiment each nudge type runs (workout has no timing:
 *  its hour is the user's own choice, and meal has a window, not a send hour). */
export const COPY_EXPERIMENT: Readonly<Record<NudgeType, string>> = {
  streak_risk: "streak_copy_v1",
  meal_nudge: "meal_copy_v1",
  winback: "winback_copy_v1",
  workout_reminder: "workout_copy_v1",
};
export const TIME_EXPERIMENT: Readonly<Partial<Record<NudgeType, string>>> = {
  streak_risk: "streak_time_v1",
  winback: "winback_time_v1",
};

/** pushText keys per copy arm. Arm "a" is the text these pushes always used. */
export const COPY: Readonly<Record<string, Readonly<Record<string, CopyKeys>>>> = {
  streak_copy_v1: {
    a: { title: "streak.title", body: "streak.body" },
    b: { title: "streak.b.title", body: "streak.b.body" },
    c: { title: "streak.c.title", body: "streak.c.body" },
  },
  meal_copy_v1: {
    a: { title: "meal.title", body: "meal.body" },
    b: { title: "meal.b.title", body: "meal.b.body" },
  },
  winback_copy_v1: {
    a: { title: "winback.{tier}.title", body: "winback.{tier}.body" },
    b: { title: "winback.b.title", body: "winback.b.body" },
  },
  workout_copy_v1: {
    a: { title: "workout.title", body: "workout.body" },
    b: { title: "workout.b.title", body: "workout.b.body" },
  },
};

/** Local hour per timing arm. The first arm is the hour the job always used. */
export const SEND_HOUR: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  streak_time_v1: { h19: 19, h17: 17 },
  winback_time_v1: { h10: 10, h8: 8 },
};

/** No experiment may move a push outside these local hours (inclusive). */
export const QUIET_HOURS_END = 8; // earliest local hour any arm may use
export const QUIET_HOURS_START = 22; // latest local hour is 21

export const allowedHour = (hour: number): boolean =>
  Number.isInteger(hour) && hour >= QUIET_HOURS_END && hour < QUIET_HOURS_START;

// --- Assignment -------------------------------------------------------------

/** FNV-1a over UTF-16 code units, then murmur3's finaliser so similar ids
 *  (user_1, user_2...) spread over every arm and experiments stay independent. */
export const hash32 = (s: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
};

/** experimentId → winning arm, from experiments/{id}.winner. */
export type Winners = Readonly<Record<string, string>>;

export interface Assignment {
  experimentId: string;
  arm: string;
  /** True when the arm is the experiment's declared winner, not a random split. */
  locked: boolean;
}

/**
 * The arm this user gets. No uid (a caller outside a scheduled run) gets the
 * control arm, so existing callers see exactly the old behaviour.
 */
export const assignArm = (uid: string | undefined, experimentId: string, winners?: Winners): Assignment => {
  const exp = EXPERIMENT_BY_ID[experimentId];
  if (!exp) throw new Error(`unknown experiment ${experimentId}`);
  const w = winners?.[experimentId];
  if (typeof w === "string" && exp.arms.includes(w)) return { experimentId, arm: w, locked: true };
  if (!uid) return { experimentId, arm: exp.arms[0], locked: false };
  return { experimentId, arm: exp.arms[hash32(`${uid}:${experimentId}`) % exp.arms.length], locked: false };
};

/** Title/body pushText keys for a copy arm (win-back control is per tier). */
export const copyKeysFor = (experimentId: string, arm: string, tier?: number): CopyKeys => {
  const keys = COPY[experimentId]?.[arm];
  if (!keys) throw new Error(`no copy for ${experimentId}/${arm}`);
  const fill = (k: string) => k.replace("{tier}", String(tier ?? ""));
  return { title: fill(keys.title), body: fill(keys.body) };
};

/** Local send hour for a timing arm. */
export const sendHourFor = (experimentId: string, arm: string): number => {
  const h = SEND_HOUR[experimentId]?.[arm];
  if (typeof h !== "number") throw new Error(`no send hour for ${experimentId}/${arm}`);
  return h;
};

/** Every hour any arm of a timing experiment can fire at (for the queries). */
export const sendHoursOf = (experimentId: string): number[] => Object.values(SEND_HOUR[experimentId] ?? {});

/** What a send records about its experiments (pushLog fields). */
export interface PushExperimentTag {
  copy: Assignment;
  time?: Assignment;
  dayKey: string;
}

// --- Statistics -------------------------------------------------------------

/** erf, Abramowitz & Stegun 7.1.26 (absolute error < 1.5e-7). */
export const erf = (x: number): number => {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
};

export const normalCdf = (z: number): number => 0.5 * (1 + erf(z / Math.SQRT2));

export interface ZTest { z: number; p: number }

/**
 * Two-proportion z-test (pooled), two-sided. x = successes, n = trials.
 * No data, or no variance at all, gives z 0 and p 1: never a "significant" result.
 */
export const twoProportionZ = (x1: number, n1: number, x2: number, n2: number): ZTest => {
  if (!(n1 > 0 && n2 > 0)) return { z: 0, p: 1 };
  const p1 = x1 / n1;
  const p2 = x2 / n2;
  const pooled = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
  if (!(se > 0)) return { z: 0, p: 1 };
  const z = (p1 - p2) / se;
  if (z === 0) return { z: 0, p: 1 }; // erf(0) is 1e-9 off in the approximation
  const p = Math.min(1, Math.max(0, 2 * (1 - normalCdf(Math.abs(z)))));
  return { z, p };
};

export interface ArmCounts { sent: number; opened: number }

export interface WinnerDecision {
  winner: string | null;
  reason: string;
  /** Best arm against each other arm on open rate. */
  tests: { arm: string; vs: string; z: number; p: number }[];
}

export const MIN_SENDS_PER_ARM = 200;
export const ALPHA = 0.05;

/**
 * A winner only when every arm has at least `minSends` sends AND the arm with
 * the best open rate beats every other arm with p < alpha / (arms - 1)
 * (Bonferroni, so a 3-arm test is not easier to "win" than a 2-arm one).
 */
export const chooseWinner = (
  counts: Readonly<Record<string, ArmCounts>>,
  opts: { minSends?: number; alpha?: number } = {},
): WinnerDecision => {
  const minSends = opts.minSends ?? MIN_SENDS_PER_ARM;
  const alpha = opts.alpha ?? ALPHA;
  const arms = Object.keys(counts);
  if (arms.length < 2) return { winner: null, reason: "fewer than two arms", tests: [] };
  const short = arms.filter((a) => !(counts[a].sent >= minSends));
  if (short.length) return { winner: null, reason: `not enough sends yet (${short.join(", ")} under ${minSends})`, tests: [] };
  const rate = (a: string) => counts[a].opened / counts[a].sent;
  const ranked = [...arms].sort((a, b) => rate(b) - rate(a));
  const best = ranked[0];
  const corrected = alpha / (arms.length - 1);
  const tests = ranked.slice(1).map((other) => {
    const t = twoProportionZ(counts[best].opened, counts[best].sent, counts[other].opened, counts[other].sent);
    return { arm: best, vs: other, z: t.z, p: t.p };
  });
  const clear = tests.every((t) => t.z > 0 && t.p < corrected);
  return clear
    ? { winner: best, reason: `${best} beats every other arm at p < ${corrected}`, tests }
    : { winner: null, reason: `no clear winner yet (needs p < ${corrected} against every arm)`, tests };
};

/** Two hours after a send: the window "acted" counts. */
export const ACTED_WINDOW_MS = 2 * 3_600_000;
