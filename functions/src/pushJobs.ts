/**
 * Scheduled push jobs: the selection and paging core, separate from the
 * schedule so the proof can drive it with a fake sender.
 *
 * These jobs used to load every user with notifications on into memory, every
 * 30 minutes, then start one send per user at once. That is fine for a few
 * hundred users. At 100,000 it costs 9.6M reads a day for two jobs alone, and
 * would be expected to run out of memory or time before reaching most people.
 *
 * Now:
 *   • each query asks only for users who could be due, using fields kept by
 *     syncPublicProfile (pushTzBucket, pushReminderHourUtc),
 *   • results are read a page at a time and sent with bounded concurrency,
 *   • a time budget stops a run cleanly before the platform kills it.
 *
 * The queries only NARROW the candidates. Whether someone gets a push is still
 * decided per user by decideNudge, so a query can make a job cheaper but cannot
 * invent a send. `npm run proof:backend` compares it against a full scan.
 */
import { FieldValue, Query, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { db } from "./db";
// Push text in the user doc's `language` (English, unchanged, by default).
import { pushText, type PushTextKey } from "./pushText";
// Tested reminders: which copy / send hour each user gets (pure), and the log.
import {
  COPY_EXPERIMENT, TIME_EXPERIMENT, assignArm, copyKeysFor, sendHourFor, sendHoursOf,
  type PushExperimentTag, type Winners,
} from "./reminderCore";
import { loadWinners, newPushLogRef, writePushLog } from "./reminderExperiments";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export interface PushContent {
  title: string;
  body: string;
  type: string;
  /** Extra FCM data (string values only), e.g. the pushLog id. */
  data?: Record<string, string>;
  /** Experiment arms this push carries; set only inside a scheduled run. */
  exp?: PushExperimentTag;
}
export type PushSend = (token: string, push: PushContent) => Promise<void>;

export interface JobReport {
  /** User documents read: what this job costs. */
  candidates: number;
  sent: number;
  failed: number;
  stoppedEarly: boolean;
}

export interface JobOptions {
  now?: number;
  /** Stop starting new pages after this long; a run can't outlive its timeout. */
  budgetMs?: number;
  pageSize?: number;
  concurrency?: number;
  send: PushSend;
  /** False: decide and report without writing, for the proof's comparison. */
  stamp?: boolean;
  /** Called with each uid that would be pushed. */
  onDecision?: (uid: string, push: PushContent) => void;
  /** Experiment winners; read from experiments/* once per run when not given. */
  winners?: Winners;
}

const newReport = (): JobReport => ({ candidates: 0, sent: 0, failed: 0, stoppedEarly: false });

const runPool = async <T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>) => {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
};

/** Walks a query a page at a time, so memory stays flat however many match. */
export const forEachPage = async (
  query: Query,
  pageSize: number,
  deadline: number,
  report: { candidates: number; stoppedEarly: boolean },
  handlePage: (docs: QueryDocumentSnapshot[]) => Promise<void>,
): Promise<void> => {
  let last: QueryDocumentSnapshot | null = null;
  for (;;) {
    if (Date.now() > deadline) { report.stoppedEarly = true; return; }
    const paged: Query = last ? query.startAfter(last).limit(pageSize) : query.limit(pageSize);
    const snap = await paged.get();
    report.candidates += snap.size;
    if (snap.size) await handlePage(snap.docs);
    if (snap.size < pageSize) return;
    last = snap.docs[snap.docs.length - 1];
  }
};

// --- Derived fields ---------------------------------------------------------

/**
 * Indexed copies of what each job needs to select on. Maintained on every user
 * write by syncPublicProfile; scripts/backfill-push-fields.mjs covers existing
 * accounts. A user with no stored offset counts as UTC, as the jobs always did.
 */
export const pushFieldsFor = (u: Record<string, any>) => {
  const tz = typeof u.tzOffsetHours === "number" ? Math.round(u.tzOffsetHours * 4) / 4 : 0;
  const hour = typeof u.preferredWorkoutTime === "string"
    ? parseInt(u.preferredWorkoutTime.split(":")[0], 10)
    : NaN;
  return {
    pushTzBucket: tz,
    // floor: a +5:30 user at 08:00 is 02:30 UTC. Comparing that 2.5 to a whole
    // target hour never matched, so half-hour zones got no reminders at all.
    pushReminderHourUtc: Number.isNaN(hour) ? null : Math.floor((((hour - tz) % 24) + 24) % 24),
  };
};

const pushableUsers = () => db.collection("users").where("notificationsEnabled", "==", true);

// --- Workout reminders ------------------------------------------------------

export const runWorkoutReminders = async (opts: JobOptions): Promise<JobReport> => {
  const now = opts.now ?? Date.now();
  const report = newReport();
  // Runs every 30 minutes and matches the hour 30 minutes out, so two runs match
  // the same hour; lastReminderDate stops the second. Keyed on the TARGET day so
  // the guard also holds across midnight UTC.
  const target = new Date(now + 30 * 60_000);
  const today = target.toISOString().slice(0, 10);
  const winners = opts.winners ?? await loadWinners();

  await forEachPage(
    pushableUsers().where("pushReminderHourUtc", "==", target.getUTCHours()),
    opts.pageSize ?? 500,
    Date.now() + (opts.budgetMs ?? 8 * 60_000),
    report,
    (docs) => runPool(docs, opts.concurrency ?? 25, async (doc) => {
      const u = doc.data();
      if (!u.fcmToken || !u.preferredWorkoutTime || u.lastReminderDate === today) return;
      const time = { time: u.preferredWorkoutTime };
      // Copy experiment only: the hour is the user's own choice, so it is never moved.
      const copy = assignArm(doc.id, COPY_EXPERIMENT.workout_reminder, winners);
      const keys = copyKeysFor(copy.experimentId, copy.arm);
      const push: PushContent = {
        title: pushText(u.language, keys.title as PushTextKey),
        body: pushText(u.language, keys.body as PushTextKey, time),
        type: "workout_reminder",
        exp: { copy, dayKey: today },
      };
      await deliver(doc, u.fcmToken, push, { lastReminderDate: today }, "reminder",
        pushText(u.language, "workout.inbox", time), opts, report);
    }),
  );
  return report;
};

const deliver = async (
  doc: QueryDocumentSnapshot,
  token: string,
  push: PushContent,
  stamp: Record<string, unknown>,
  inboxType: string,
  inboxBody: string,
  opts: JobOptions,
  report: JobReport,
) => {
  opts.onDecision?.(doc.id, push);
  if (opts.stamp === false) return;
  // Tested reminders: the log id is made first so it can ride in the FCM data
  // (the app reports a tap with it); the log itself is written only once FCM
  // has accepted the push, so a failed send is never counted as sent.
  const logRef = push.exp ? newPushLogRef() : null;
  const outgoing: PushContent = logRef ? { ...push, data: { ...(push.data ?? {}), logId: logRef.id } } : push;
  try {
    await opts.send(token, outgoing);
    await doc.ref.set(stamp, { merge: true });
    if (logRef && push.exp) {
      try {
        await writePushLog(logRef, doc.id, push.type, push.exp, Date.now());
      } catch (err) {
        console.warn("pushLog write failed for", doc.id, err);
      }
    }
    await db.collection("notifications").add({
      userId: doc.id,
      title: push.title,
      body: inboxBody,
      type: inboxType,
      read: false,
      timestamp: FieldValue.serverTimestamp(),
    });
    report.sent++;
  } catch (err) {
    report.failed++;
    console.warn(`${push.type} failed for`, doc.id, err);
  }
};

// --- Trial ending -----------------------------------------------------------

export const runTrialReminders = async (opts: JobOptions & { trialDays: number }): Promise<JobReport> => {
  const now = opts.now ?? Date.now();
  const report = newReport();
  // On the final day of the trial: 0 < time left <= 24h.
  const startedAfter = new Date(now - opts.trialDays * DAY_MS);
  const startedBy = new Date(now - (opts.trialDays - 1) * DAY_MS);

  await forEachPage(
    pushableUsers().where("trialStartedAt", ">", startedAfter).where("trialStartedAt", "<=", startedBy),
    opts.pageSize ?? 500,
    Date.now() + (opts.budgetMs ?? 8 * 60_000),
    report,
    (docs) => runPool(docs, opts.concurrency ?? 25, async (doc) => {
      const u = doc.data();
      // Skip users who already pay.
      if (u.subscriptionType === "premium" || u.trialEndingNotifiedAt || !u.fcmToken) return;
      await deliver(doc, u.fcmToken, {
        title: pushText(u.language, "trial.title"),
        body: pushText(u.language, "trial.body"),
        type: "trial_ending",
      }, { trialEndingNotifiedAt: FieldValue.serverTimestamp() }, "system", pushText(u.language, "trial.inbox"), opts, report);
    }),
  );
  return report;
};

// --- Engagement nudges ------------------------------------------------------
//
// All decision logic mirrors src/services/engagementUtils.ts (proven by
// `npm run proof:engagement`). KEEP THESE CONSTANTS IN SYNC with that module.
//   streak-risk: streak >= 2, active yesterday (not today), local hour >= 19
//   meal-nudge : local hour 12–15, nothing logged today
//   win-back   : exactly 1/3/7/14/30 days since last active, fired at ~10:00 local
// Idempotency lives in user-doc fields written here via the admin SDK (which
// bypasses Firestore rules): streakRiskNotifiedDate, mealNudgeDate, winbackLastTier.
// The client resets winbackLastTier to 0 on every active day (analyticsService).
const ENG = {
  STREAK_RISK_MIN: 2,
  STREAK_RISK_HOUR: 19,
  MEAL_NUDGE_HOUR_START: 12,
  MEAL_NUDGE_HOUR_END: 15,
  WINBACK_TIERS: [1, 3, 7, 14, 30] as readonly number[],
  WINBACK_HOUR: 10, // local hour to send the daily win-back check (once/day/user)
};

// Tested reminders (reminderCore.ts) change only WHICH sentence a nudge uses and,
// for streak-risk and win-back, which local hour it fires at. The control arms
// are exactly ENG.STREAK_RISK_HOUR / ENG.WINBACK_HOUR and the original text, and
// every once-a-day guard below applies to every arm unchanged.
const STREAK_TIME = TIME_EXPERIMENT.streak_risk!;
const WINBACK_TIME = TIME_EXPERIMENT.winback!;
const STREAK_EARLIEST_HOUR = Math.min(...sendHoursOf(STREAK_TIME));
const WINBACK_HOURS = sendHoursOf(WINBACK_TIME);

/** Title and body for a copy arm (win-back control picks its text by tier). */
const armCopy = (
  experimentId: string, arm: string, lang: unknown, vars?: Record<string, string | number>, tier?: number,
): { title: string; body: string } => {
  const keys = copyKeysFor(experimentId, arm, tier);
  return {
    title: pushText(lang, keys.title as PushTextKey, vars),
    body: pushText(lang, keys.body as PushTextKey, vars),
  };
};

// 'YYYY-MM-DD' (UTC fields of a wall-clock-shifted instant) → whole-day ordinal.
const dayOrdinal = (key: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
  if (!m) return null;
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS);
};

export type Nudge = PushContent & { update: Record<string, unknown> };

/**
 * Whether this user gets a push right now, and which. At most one per run.
 *
 * `uid` places the user in the reminder experiments; without it (callers
 * outside a scheduled run) every experiment gives its control arm, which is
 * exactly the behaviour before experiments existed. `winners` pins decided
 * experiments to their winning arm.
 */
export const decideNudge = (u: Record<string, any>, now: number, uid?: string, winners?: Winners): Nudge | null => {
  if (!u.fcmToken) return null;
  // User-local wall clock (offsetHours = localHour - utcHour; default UTC).
  const offsetHours = typeof u.tzOffsetHours === "number" ? u.tzOffsetHours : 0;
  const localMs = now + offsetHours * HOUR_MS;
  const local = new Date(localMs);
  const hourLocal = local.getUTCHours();
  const today = local.toISOString().slice(0, 10);
  const todayOrd = dayOrdinal(today)!;
  const startOfTodayMs = Math.floor(localMs / DAY_MS) * DAY_MS - offsetHours * HOUR_MS;

  const lastActiveDay: string | null = typeof u.lastActiveDay === "string" ? u.lastActiveDay : null;
  const lastActiveOrd = lastActiveDay ? dayOrdinal(lastActiveDay) : null;
  const streak = Number(u.currentStreak) || 0;
  // Experiment tags ride on the push only inside a scheduled run (uid given).
  const tag = (copy: ReturnType<typeof assignArm>, time?: ReturnType<typeof assignArm>) =>
    uid ? { exp: { copy, ...(time ? { time } : {}), dayKey: today } } : {};

  // --- 1. Streak-at-risk (highest priority) ---
  const streakTime = assignArm(uid, STREAK_TIME, winners);
  if (
    streak >= ENG.STREAK_RISK_MIN &&
    lastActiveOrd !== null &&
    todayOrd - lastActiveOrd === 1 &&
    hourLocal >= sendHourFor(STREAK_TIME, streakTime.arm) &&
    u.streakRiskNotifiedDate !== today
  ) {
    const copyArm = assignArm(uid, COPY_EXPERIMENT.streak_risk, winners);
    const copy = armCopy(copyArm.experimentId, copyArm.arm, u.language, { n: streak });
    return {
      title: copy.title,
      body: copy.body,
      type: "streak_risk",
      update: { streakRiskNotifiedDate: today },
      ...tag(copyArm, streakTime),
    };
  }

  // --- 2. Win-back (fired once/day at the arm's local hour, ~10:00 control) ---
  const winbackTime = assignArm(uid, WINBACK_TIME, winners);
  if (lastActiveOrd !== null && hourLocal === sendHourFor(WINBACK_TIME, winbackTime.arm)) {
    const gap = todayOrd - lastActiveOrd;
    const lastTier = Number(u.winbackLastTier) || 0;
    if (ENG.WINBACK_TIERS.includes(gap) && gap > lastTier) {
      const copyArm = assignArm(uid, COPY_EXPERIMENT.winback, winners);
      const copy = armCopy(copyArm.experimentId, copyArm.arm, u.language, undefined, gap);
      return {
        title: copy.title, body: copy.body, type: "winback", update: { winbackLastTier: gap },
        ...tag(copyArm, winbackTime),
      };
    }
  }

  // --- 3. Meal-time nudge (lowest priority, midday) ---
  if (hourLocal >= ENG.MEAL_NUDGE_HOUR_START && hourLocal < ENG.MEAL_NUDGE_HOUR_END && u.mealNudgeDate !== today) {
    const lastMealMs = u.lastMealAt?.toMillis ? u.lastMealAt.toMillis()
      : (typeof u.lastMealAt?._seconds === "number" ? u.lastMealAt._seconds * 1000 : null);
    if (!(lastMealMs != null && lastMealMs >= startOfTodayMs)) {
      const copyArm = assignArm(uid, COPY_EXPERIMENT.meal_nudge, winners);
      const copy = armCopy(copyArm.experimentId, copyArm.arm, u.language);
      return {
        title: copy.title,
        body: copy.body,
        type: "meal_nudge",
        update: { mealNudgeDate: today },
        ...tag(copyArm),
      };
    }
  }
  return null;
};

// Every UTC offset in use today falls on a quarter hour between -12 and +14.
const TZ_BUCKETS = Array.from({ length: 109 }, (_, i) => -12 + i * 0.25);

/**
 * The one query each time zone needs right now. The three triggers fire in
 * separate local hours, so each zone has at most one shape, and most of the day
 * it needs no query at all.
 */
export const nudgeQueriesAt = (now: number): Query[] => {
  const out: Query[] = [];
  for (const tz of TZ_BUCKETS) {
    const localMs = now + tz * HOUR_MS;
    const hour = new Date(localMs).getUTCHours();
    const dayKey = (daysAgo: number) => new Date(localMs - daysAgo * DAY_MS).toISOString().slice(0, 10);
    const zone = pushableUsers().where("pushTzBucket", "==", tz);
    // Earliest hour any streak / win-back timing arm can fire (decideNudge
    // checks each user's own arm), so no arm's users are left unqueried.
    if (hour >= STREAK_EARLIEST_HOUR) out.push(zone.where("lastActiveDay", "==", dayKey(1)));
    else if (WINBACK_HOURS.includes(hour)) out.push(zone.where("lastActiveDay", "in", ENG.WINBACK_TIERS.map(dayKey)));
    else if (hour >= ENG.MEAL_NUDGE_HOUR_START && hour < ENG.MEAL_NUDGE_HOUR_END) out.push(zone);
  }
  return out;
};

export const runEngagementNudges = async (opts: JobOptions): Promise<JobReport> => {
  const now = opts.now ?? Date.now();
  const report = newReport();
  const deadline = Date.now() + (opts.budgetMs ?? 8 * 60_000);
  const winners = opts.winners ?? await loadWinners();
  for (const query of nudgeQueriesAt(now)) {
    await forEachPage(query, opts.pageSize ?? 500, deadline, report, (docs) =>
      runPool(docs, opts.concurrency ?? 25, async (doc) => {
        const u = doc.data();
        const nudge = decideNudge(u, now, doc.id, winners);
        if (!nudge) return;
        const { update, ...push } = nudge;
        await deliver(doc, u.fcmToken, push, update, "reminder", push.body, opts, report);
      }),
    );
    if (report.stoppedEarly) break;
  }
  return report;
};

// --- Community count --------------------------------------------------------

export const COMMUNITY_GOALS = ["fat_loss", "muscle_gain", "maintenance", "athletic_performance"];

/**
 * Stores how many athletes share each goal, so Home can read ONE document
 * rather than hold a live listener on up to 500 profiles per user. It also
 * stops the number being capped at 500.
 */
export const refreshCommunityStats = async (): Promise<{ total: number; byGoal: Record<string, number> }> => {
  const profiles = db.collection("public_profiles");
  const count = async (q: Query) => (await q.count().get()).data().count;
  const [total, ...perGoal] = await Promise.all([
    count(profiles),
    ...COMMUNITY_GOALS.map((g) => count(profiles.where("goal", "==", g))),
  ]);
  const byGoal = Object.fromEntries(COMMUNITY_GOALS.map((g, i) => [g, perGoal[i]]));
  await db.doc("community_stats/global").set({ total, byGoal, updatedAt: FieldValue.serverTimestamp() });
  return { total, byGoal };
};
