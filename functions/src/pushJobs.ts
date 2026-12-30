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
// Fitty's voice (copy bank) and the learned send hour, both pure.
import { pickLine, renderLine, type FittyNudgeKind } from "./fittyNudgeLines";
import { isDaytimeHour, localDayAt, nudgeSlotHour, nudgeSlotHourUtc, usualHourOf } from "./nudgeTiming";
import type { Assignment } from "./reminderCore";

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
/** FCM says the app is no longer on that device: the token will never work again. */
export const isDeadToken = (err: any): boolean =>
  err?.code === "messaging/registration-token-not-registered" || err?.errorInfo?.code === "messaging/registration-token-not-registered";

/** Forget a dead token, unless the user has registered a new one meanwhile. */
export const dropDeadToken = async (uid: string, token: string): Promise<void> => {
  const ref = db.doc(`users/${uid}`);
  await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).data()?.fcmToken === token) tx.update(ref, { fcmToken: FieldValue.delete() });
  }).catch((e) => console.warn("dropping a dead token failed for", uid, e));
};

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
    // The daily nudge's learned slot (nudgeTiming.ts), null until there are
    // enough days of activity to learn from.
    pushNudgeHourUtc: nudgeSlotHourUtc(usualHourOf(u.activityHours), tz),
  };
};

/** True when any field pushFieldsFor keeps differs from what the doc holds. */
export const pushFieldsStale = (u: Record<string, any>): boolean => {
  const want = pushFieldsFor(u) as Record<string, unknown>;
  return Object.keys(want).some((k) => (u[k] ?? null) !== want[k]);
};

// --- One push a day, across every kind -----------------------------------------
//
// users/{uid}.lastNudgeDay is the user's LOCAL day of the last engagement push
// or workout reminder. Both jobs check it and stamp it, so a user gets at most
// one of them per local day. The older per-kind fields are read too, so the
// day this ships nobody who already had a push today gets a second one.
const nudgedToday = (u: Record<string, any>, localDay: string): boolean =>
  u.lastNudgeDay === localDay || u.streakRiskNotifiedDate === localDay || u.mealNudgeDate === localDay;

/**
 * Per-kind opt-outs: users/{uid}.notifPrefs = { streak, meals, comeback, social }
 * (booleans, written by Settings). Missing or anything but `false` means on.
 * `social` has no server-sent push yet; it is honoured here for when it does.
 */
export type NotifPrefKey = "streak" | "meals" | "comeback" | "social";
export const prefAllows = (u: Record<string, any>, key: NotifPrefKey): boolean => {
  const p = u?.notifPrefs;
  return !(p && typeof p === "object" && p[key] === false);
};
export const PREF_OF: Readonly<Record<FittyNudgeKind, NotifPrefKey>> = {
  streak_risk: "streak",
  winback: "comeback",
  meal_nudge: "meals",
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
      const r = decideWorkoutReminder(u, now, doc.id, winners);
      if (!r) return;
      const { update, inbox, ...push } = r;
      await deliver(doc, u.fcmToken, push, update, "reminder", inbox, opts, report);
    }),
  );
  return report;
};

/**
 * The workout reminder for this user at `now`, or null. It shares the one-a-day
 * cap with the engagement nudges (lastNudgeDay, the user's local day of the
 * workout time), so a day never brings both.
 */
export const decideWorkoutReminder = (
  u: Record<string, any>, now: number, uid?: string, winners?: Winners,
): (PushContent & { update: Record<string, unknown>; inbox: string }) | null => {
  const target = new Date(now + 30 * 60_000);
  const today = target.toISOString().slice(0, 10);
  if (!u.fcmToken || !u.preferredWorkoutTime || u.lastReminderDate === today) return null;
  const localDay = localDayAt(target.getTime(), u.tzOffsetHours);
  if (nudgedToday(u, localDay)) return null;
  const time = { time: u.preferredWorkoutTime };
  // Copy experiment only: the hour is the user's own choice, so it is never moved.
  const copy = assignArm(uid, COPY_EXPERIMENT.workout_reminder, winners);
  const keys = copyKeysFor(copy.experimentId, copy.arm);
  return {
    title: pushText(u.language, keys.title as PushTextKey),
    body: pushText(u.language, keys.body as PushTextKey, time),
    type: "workout_reminder",
    ...(uid ? { exp: { copy, dayKey: today } } : {}),
    update: { lastReminderDate: today, lastNudgeDay: localDay },
    inbox: pushText(u.language, "workout.inbox", time),
  };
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
    await doc.ref.update(stamp); // never set(): the account may have just been deleted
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
    if (isDeadToken(err)) await dropDeadToken(doc.id, token);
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
// One push a day at most, in Fitty's voice, at the time the user usually starts.
//
// WHICH push (the day's plan, from days since the last active day, `gap`):
//   gap 0      meal_nudge   if no meal is logged yet today
//   gap 1      streak_risk  if the streak is 2+ (else the comeback line),
//              falling back to meal_nudge when that kind is switched off
//   gap 2..5   winback      the comeback line, one a day
//   gap 6+     nothing      the missed-streak nudges pause after Day 5
//                           (owner rule, CLAUDE.md s5: "capped at 1 per day for
//                           5 days, then auto-pause after Day 5"). They start
//                           again when the user is active again.
//   A kind switched off in users/{uid}.notifPrefs is skipped.
//
// WHEN (users/{uid}.activityHours, learned by nudgeLearning.ts):
//   learned  the local hour LEAD_HOURS before the usual first-activity hour,
//            kept inside 08:00-21:59 (nudgeTiming.nudgeSlotHour)
//   not yet  the fixed hours the job always used: streak-risk from 19:00 (or
//            its tested 17:00 arm), comeback at 10:00 (or 08:00 arm), meal
//            12:00-14:59. These still mirror src/services/engagementUtils.ts
//            (STREAK_RISK_MIN/HOUR, MEAL_NUDGE_HOUR_*): KEEP IN SYNC.
//   never    22:00-07:59 local (quiet hours), whatever the plan says.
//
// TEXT: a line from fittyNudgeLines.ts, never the user's previous line
// (lastNudgeLineId), in the user's language.
//
// The stamp is lastNudgeDay (local day) + lastNudgeLineId; the older per-kind
// fields (streakRiskNotifiedDate, mealNudgeDate, winbackLastTier) are still
// written so anything reading them keeps working.
const ENG = {
  STREAK_RISK_MIN: 2,
  STREAK_RISK_HOUR: 19,
  MEAL_NUDGE_HOUR_START: 12,
  MEAL_NUDGE_HOUR_END: 15,
  WINBACK_HOUR: 10,
};
/** Days after the last active day that may bring a missed-streak nudge. */
export const COMEBACK_DAYS = 5;

// Tested reminders (reminderCore.ts): the fixed-hour fallback keeps its timing
// arms. The copy experiments for these three kinds ended when Fitty's lines
// replaced their text; each push now logs its line id as the copy "arm" of
// FITTY_COPY_EXP, so open rates per line stay measurable in pushLog.
const STREAK_TIME = TIME_EXPERIMENT.streak_risk!;
const WINBACK_TIME = TIME_EXPERIMENT.winback!;
const STREAK_EARLIEST_HOUR = Math.min(...sendHoursOf(STREAK_TIME));
const WINBACK_HOURS = sendHoursOf(WINBACK_TIME);
export const FITTY_COPY_EXP = "fitty_lines_v1";
export const LEARNED_TIME_EXP = "nudge_learned_hour_v1";

// 'YYYY-MM-DD' (UTC fields of a wall-clock-shifted instant) → whole-day ordinal.
const dayOrdinal = (key: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
  if (!m) return null;
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS);
};

export type Nudge = PushContent & { update: Record<string, unknown> };

/**
 * Whether this user gets a push right now, and which. At most one per local day.
 *
 * `uid` seeds the line choice and the timing arms and tags the push for
 * pushLog; without it (callers outside a scheduled run) the timing arms are
 * the control hours and no tag is attached. `winners` pins decided timing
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

  // Quiet hours and the one-a-day cap come before anything else.
  if (!isDaytimeHour(hourLocal)) return null;
  if (nudgedToday(u, today)) return null;

  const lastActiveDay: string | null = typeof u.lastActiveDay === "string" ? u.lastActiveDay : null;
  const lastActiveOrd = lastActiveDay ? dayOrdinal(lastActiveDay) : null;
  if (lastActiveOrd === null) return null;
  const gap = todayOrd - lastActiveOrd;
  // After Day 5 the missed-streak nudges pause until the user is back.
  if (gap < 0 || gap > COMEBACK_DAYS) return null;
  const streak = Number(u.currentStreak) || 0;

  const lastMealMs = u.lastMealAt?.toMillis ? u.lastMealAt.toMillis()
    : (typeof u.lastMealAt?._seconds === "number" ? u.lastMealAt._seconds * 1000 : null);
  const mealToday = lastMealMs != null && lastMealMs >= startOfTodayMs;

  // The day's plan: the first kind that applies and is switched on.
  const candidates: FittyNudgeKind[] =
    gap === 0 ? ["meal_nudge"]
      : gap === 1 ? [streak >= ENG.STREAK_RISK_MIN ? "streak_risk" : "winback", "meal_nudge"]
        : ["winback"];
  const kind = candidates.find((k) => prefAllows(u, PREF_OF[k]) && (k !== "meal_nudge" || !mealToday));
  if (!kind) return null;

  // When: the learned slot, else the kind's fixed hour.
  const slot = nudgeSlotHour(usualHourOf(u.activityHours));
  let time: Assignment | undefined;
  if (slot !== null) {
    if (hourLocal !== slot) return null;
    time = { experimentId: LEARNED_TIME_EXP, arm: "learned", locked: false };
  } else if (kind === "streak_risk") {
    time = assignArm(uid, STREAK_TIME, winners);
    if (hourLocal < sendHourFor(STREAK_TIME, time.arm)) return null;
  } else if (kind === "winback") {
    time = assignArm(uid, WINBACK_TIME, winners);
    if (hourLocal !== sendHourFor(WINBACK_TIME, time.arm)) return null;
  } else if (hourLocal < ENG.MEAL_NUDGE_HOUR_START || hourLocal >= ENG.MEAL_NUDGE_HOUR_END) {
    return null;
  }

  const line = pickLine(kind, u.lastNudgeLineId, `${uid ?? ""}:${today}`);
  const text = renderLine(line, u.language, { n: streak });
  const legacy: Record<string, unknown> =
    kind === "streak_risk" ? { streakRiskNotifiedDate: today }
      : kind === "meal_nudge" ? { mealNudgeDate: today }
        : { winbackLastTier: gap };
  return {
    title: text.title,
    body: text.body,
    type: kind,
    data: { lineId: line.id },
    update: { lastNudgeDay: today, lastNudgeLineId: line.id, ...legacy },
    ...(uid ? {
      exp: {
        copy: { experimentId: FITTY_COPY_EXP, arm: line.id, locked: false },
        ...(time ? { time } : {}),
        dayKey: today,
      },
    } : {}),
  };
};

// Every UTC offset in use today falls on a quarter hour between -12 and +14.
const TZ_BUCKETS = Array.from({ length: 109 }, (_, i) => -12 + i * 0.25);

/**
 * The queries that can hold someone due right now. First, everyone whose
 * learned slot starts in this UTC hour (one indexed query). Then the fixed-hour
 * fallback, one query per time zone at most: the three kinds fire in separate
 * local hours, so most of the day a zone needs no query at all. The queries
 * only narrow the candidates; decideNudge decides.
 */
export const nudgeQueriesAt = (now: number): Query[] => {
  const out: Query[] = [pushableUsers().where("pushNudgeHourUtc", "==", new Date(now).getUTCHours())];
  for (const tz of TZ_BUCKETS) {
    const localMs = now + tz * HOUR_MS;
    const hour = new Date(localMs).getUTCHours();
    const dayKey = (daysAgo: number) => new Date(localMs - daysAgo * DAY_MS).toISOString().slice(0, 10);
    const zone = pushableUsers().where("pushTzBucket", "==", tz);
    // Earliest hour any streak / comeback timing arm can fire (decideNudge
    // checks each user's own arm), so no arm's users are left unqueried.
    if (hour >= STREAK_EARLIEST_HOUR && hour < 22) out.push(zone.where("lastActiveDay", "==", dayKey(1)));
    else if (WINBACK_HOURS.includes(hour)) {
      out.push(zone.where("lastActiveDay", "in", Array.from({ length: COMEBACK_DAYS }, (_, i) => dayKey(i + 1))));
    } else if (hour >= ENG.MEAL_NUDGE_HOUR_START && hour < ENG.MEAL_NUDGE_HOUR_END) out.push(zone);
  }
  return out;
};

export const runEngagementNudges = async (opts: JobOptions): Promise<JobReport> => {
  const now = opts.now ?? Date.now();
  const report = newReport();
  const deadline = Date.now() + (opts.budgetMs ?? 8 * 60_000);
  const winners = opts.winners ?? await loadWinners();
  // A user can match the learned-slot query and a fallback query in one run.
  const seen = new Set<string>();
  for (const query of nudgeQueriesAt(now)) {
    try {
      await forEachPage(query, opts.pageSize ?? 500, deadline, report, (docs) =>
        runPool(docs, opts.concurrency ?? 25, async (doc) => {
          if (seen.has(doc.id)) return;
          seen.add(doc.id);
          const u = doc.data();
          const nudge = decideNudge(u, now, doc.id, winners);
          if (!nudge) return;
          const { update, ...push } = nudge;
          await deliver(doc, u.fcmToken, push, update, "reminder", push.body, opts, report);
        }),
      );
    } catch (err) {
      // One failed query (say, an index still building) must not stop the rest.
      console.warn("engagement query failed", err);
    }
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
