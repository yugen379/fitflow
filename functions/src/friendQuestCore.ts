/**
 * Friend quests and friend workouts: the pure rules. Zero imports, so the
 * proofs load this file in plain Node, and src/lib/friendQuestUtils.ts (the
 * client copy) is checked against it there (proof:socialquest).
 *
 * A friend quest is one shared weekly goal for the two members of an ACTIVE
 * friend streak pair (friendStreaks/{pairId}, the app's existing friend
 * relation): combined N workouts, or combined N minutes, this week.
 *
 * The week is the UTC week (Monday 00:00 UTC to the next Monday). Two friends
 * can live in different time zones; one shared clock is what makes "one quest
 * per pair per week" a document id (`<weekKey>_<pairId>`) instead of a race.
 *
 * Progress on the quest doc is what each member's app reports (display only).
 * The reward never trusts it: the server recounts both members' real workouts
 * for the week before paying (functions/src/friendQuests.ts).
 */

export type QuestMetric = "workouts" | "minutes";
export const QUEST_METRICS: QuestMetric[] = ["workouts", "minutes"];

/** Combined goal bounds. Mirrored in firestore.rules (questGoalOk). */
export const QUEST_GOAL_LIMITS: Record<QuestMetric, { min: number; max: number }> = {
  workouts: { min: 2, max: 30 },
  minutes: { min: 30, max: 1500 },
};
/** Goals offered in the app. */
export const QUEST_GOAL_PRESETS: Record<QuestMetric, number[]> = {
  workouts: [3, 5, 8],
  minutes: [60, 120, 240],
};
/** One member's reported progress bound. Mirrored in firestore.rules (questProgressOk). */
export const QUEST_PROGRESS_MAX: Record<QuestMetric, number> = { workouts: 50, minutes: 3000 };

/** Energy (XP) each member gets once the pair meets the goal. Fixed, not multiplied. */
export const FRIEND_QUEST_XP = 50;
/** A finished quest can still be claimed this many days after its week ends. */
export const QUEST_CLAIM_GRACE_DAYS = 2;
/** Recent workouts kept per member on the pair doc (what friends can give kudos on). */
export const FRIEND_WORKOUTS_KEPT = 3;

const DAY_MS = 86_400_000;

/** The Monday (UTC) of the week containing `nowMs`, as 'YYYY-MM-DD'. */
export const questWeekKey = (nowMs: number): string => {
  const d = new Date(nowMs);
  const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const dow = (new Date(t).getUTCDay() + 6) % 7; // Monday = 0
  return new Date(t - dow * DAY_MS).toISOString().slice(0, 10);
};

/** [start, end) of a quest week in ms; null when the key is not a real Monday. */
export const questWeekRange = (weekKey: unknown): { start: number; end: number } | null => {
  if (typeof weekKey !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(weekKey);
  if (!m) return null;
  const start = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(start);
  if (d.toISOString().slice(0, 10) !== weekKey || d.getUTCDay() !== 1) return null;
  return { start, end: start + 7 * DAY_MS };
};

/** Whole days left in the quest week (1 on its last day, 0 once it is over). */
export const questDaysLeft = (weekKey: string, nowMs: number): number => {
  const r = questWeekRange(weekKey);
  if (!r || nowMs >= r.end) return 0;
  return Math.max(1, Math.ceil((r.end - Math.max(nowMs, r.start)) / DAY_MS));
};

export const isQuestMetric = (m: unknown): m is QuestMetric =>
  typeof m === "string" && (QUEST_METRICS as string[]).includes(m);

export const isValidQuestGoal = (metric: unknown, goal: unknown): boolean =>
  isQuestMetric(metric) && typeof goal === "number" && Number.isInteger(goal) &&
  goal >= QUEST_GOAL_LIMITS[metric].min && goal <= QUEST_GOAL_LIMITS[metric].max;

/** The pair's id, as friendStreakCore.pairIdOf: sorted uids joined by '_'. */
export const questPairId = (a: string, b: string): string => (a < b ? `${a}_${b}` : `${b}_${a}`);

/** The quest doc id: one per pair per week. */
export const questIdOf = (weekKey: string, pairId: string): string => `${weekKey}_${pairId}`;

/** What one member's workouts add to a quest: a count, or whole minutes. */
export const questValueOf = (metric: QuestMetric, durationsMin: number[]): number =>
  metric === "workouts"
    ? durationsMin.length
    : durationsMin.reduce((s, m) => s + (Number.isFinite(m) && m > 0 ? Math.min(Math.round(m), 600) : 0), 0);

/** May a quest still be claimed at `nowMs`? (Its week started, and has not been over for more than the grace.) */
export const questClaimOpen = (weekKey: string, nowMs: number): boolean => {
  const r = questWeekRange(weekKey);
  return !!r && nowMs >= r.start && nowMs < r.end + QUEST_CLAIM_GRACE_DAYS * DAY_MS;
};

/** A workout as friends see it on the pair doc. */
export interface FriendWorkout { id: string; type: string; minutes: number; at: number }

/** Newest first, de-duplicated by id, at most FRIEND_WORKOUTS_KEPT. */
export const pushFriendWorkout = (list: unknown, w: FriendWorkout): FriendWorkout[] => {
  const prev = (Array.isArray(list) ? list : []).filter((x): x is FriendWorkout =>
    !!x && typeof x === "object" && typeof (x as FriendWorkout).id === "string" && (x as FriendWorkout).id !== w.id);
  return [w, ...prev].sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0)).slice(0, FRIEND_WORKOUTS_KEPT);
};
