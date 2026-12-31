/**
 * Server-authoritative XP.
 *
 * Until v1.6.2 the app wrote `points`, `level` and `badges` itself and the
 * rules accepted any number, so a modified client could put 9,999,999 XP on
 * every user's leaderboard. The rules now refuse those fields from clients;
 * this callable is the only writer.
 *
 * The client never names an amount. It names WHAT happened ("I logged meal
 * X") and the server:
 *   1. checks record X exists and belongs to the caller,
 *   2. derives the XP from the record itself (water amount, route distance),
 *   3. awards each record at most once (ledger: users/{uid}/xp_awards),
 *   4. caps each activity type per local day (users/{uid}/xp_days).
 *
 * A self-logged fitness app cannot prove a meal was eaten, so this does not
 * make fake logging impossible. It makes it pointless: the most anyone can
 * earn per day is what an honest heavy user earns, and nobody can write a
 * score directly.
 */
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { INTERACTIVE } from "./capacity";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "./db";
import { markFriendStreaksActed } from "./friendStreaks";
import { noteFriendWorkout } from "./friendWorkouts";
import {
  FULL_DAY_MULT, calorieTargetFor, caloriesReached, clampStepGoal, comboWindow, dayBefore, fullDayBonus, localDayStartMs, missingForFullDay, multiplierFor,
  type FullDayMissing,
} from "./comboCore";
import { formCheckXpForRecord } from "./formCheckXp";

// --- Level curve. MUST match src/services/missionUtils.ts (proof:backend
// asserts the two agree for every total from 0 to 500,000). ----------------
const MAX_LEVEL = 99;
const xpForLevel = (level: number): number => {
  const n = Math.min(MAX_LEVEL, Math.max(1, Math.floor(level))) - 1;
  return n * 100 + (n * (n - 1) * 50) / 2;
};
export const levelFor = (points: number): number => {
  const p = Number.isFinite(points) && points > 0 ? Math.floor(points) : 0;
  let level = 1;
  while (level < MAX_LEVEL && p >= xpForLevel(level + 1)) level++;
  return level;
};

// Amounts match XP_AWARDS / the old client call sites, so honest users see
// no change in what they earn.
export const XP = { meal: 15, workout: 40, wellness: 30, recharge: 10, badge: 150, onboarding: 100 };

/** Per local day, per activity type. Generous for real use, finite for abuse. */
export const DAILY_CAP: Record<string, number> = {
  meal: 120,      // 8 meals
  workout: 160,   // 4 sessions
  water: 160,     // 4 litres
  wellness: 60,   // 2 check-ins
  run: 5000,      // 50 km
  formcheck: 90,  // 2 sessions' worth of form checks (45 max each)
};

/** Fastest believable average speed per route type, km/h. */
const MAX_KMH: Record<string, number> = { walk: 10, run: 25, cycle: 60 };

/** Every badge id in src/services/badgeService.ts ALL_BADGES. */
export const BADGE_IDS = [
  "pioneer", "social_butterfly", "challenge_accepted", "nutrition_master",
  "scanner_pro", "ai_chef", "macro_master", "hydration_hero", "sleep_master",
  "wellness_zen", "iron_will", "calorie_crusher", "week_warrior", "marathoner",
  "early_bird", "night_owl", "streak_3", "streak_7", "streak_30", "centurion",
  "level_5", "comeback_kid",
];

const RECORD_COLLECTION: Record<string, string> = {
  meal: "meals",
  workout: "workouts",
  water: "water_logs",
  wellness: "wellness_logs",
  run: "activity_routes",
  // Form checks are read from the workout they were done in (its formChecks).
  formcheck: "workouts",
};

type Reason = "meal" | "workout" | "water" | "wellness" | "run" | "badge" | "onboarding" | "formcheck";
const REASONS: Reason[] = ["meal", "workout", "water", "wellness", "run", "badge", "onboarding", "formcheck"];
/** Reasons that are something the user DID today (badges and onboarding are not). */
const ACTED_REASONS: Reason[] = ["meal", "workout", "water", "wellness", "run"];

export interface XpResult {
  awarded: number;
  points: number;
  level: number;
  duplicate?: boolean;
  capped?: boolean;
  badgeGranted?: boolean;
  /** XP before the combo (after the daily cap). Equal to `awarded` at x1. */
  base?: number;
  /** 1, 5 (streak combo) or 10 (full day). */
  multiplier?: number;
}

/**
 * XP the day's activity earned before any multiplier. Days written before the
 * combo existed have no `base` field: their per-reason totals are that base.
 */
const baseOfDay = (d: Record<string, any> | undefined): number => {
  if (!d) return 0;
  if (typeof d.base === "number") return d.base;
  return ACTED_REASONS.reduce((s, r) => s + (Number(d[r]) || 0), 0);
};
/** XP actually paid out for the day so far (x1 for days before the combo). */
const paidOfDay = (d: Record<string, any> | undefined): number =>
  d && typeof d.paid === "number" ? d.paid : baseOfDay(d);

/** 'YYYY-MM-DD' on the user's own clock, matching how the app keys its days. */
const localDay = (tzOffsetHours: unknown): string => {
  // Clamped to the real UTC-12..UTC+14 range: tzOffsetHours is client-written,
  // and an arbitrary offset would let a client jump to a fresh day key and
  // reset every daily cap (formcheck included). firestore.rules checks it too.
  const raw = typeof tzOffsetHours === "number" && Number.isFinite(tzOffsetHours) ? tzOffsetHours : 0;
  const off = Math.min(14, Math.max(-12, raw));
  return new Date(Date.now() + off * 3_600_000).toISOString().slice(0, 10);
};

/** XP a record is worth, read from the record itself. */
const xpForRecord = (reason: Reason, rec: Record<string, any>): number => {
  switch (reason) {
    case "meal": return XP.meal;
    case "workout": return XP.workout;
    // Rest Day Recharge (a wellness log carrying `recharge`) is a lighter check-in: +10.
    case "wellness": return Array.isArray(rec.recharge) ? XP.recharge : XP.wellness;
    case "water": {
      const ml = Number(rec.amount);
      return Number.isFinite(ml) && ml > 0 ? Math.floor(Math.min(ml, 2000) / 25) : 0;
    }
    case "run": {
      const km = Number(rec.distance);
      const seconds = Number(rec.duration);
      if (!Number.isFinite(km) || km <= 0 || !Number.isFinite(seconds) || seconds <= 0) return 0;
      const kmh = km / (seconds / 3600);
      const max = MAX_KMH[String(rec.type)] ?? MAX_KMH.run;
      // A 40 km "run" in 10 minutes is a forged record, not a fast athlete.
      if (kmh > max) return 0;
      return Math.floor(km * 100);
    }
    case "formcheck": return formCheckXpForRecord(rec);
    default: return 0;
  }
};

/**
 * Badges whose condition the server can check from the user doc. The rest are
 * granted once each on the client's word: 150 XP x 22 badges is a hard,
 * one-time ceiling, so trusting them cannot inflate a score without bound.
 */
const badgeConditionMet = (badgeId: string, u: Record<string, any>): boolean => {
  const points = Number(u.points) || 0;
  const streak = Math.max(Number(u.currentStreak) || 0, Number(u.streak) || 0);
  switch (badgeId) {
    case "centurion": return points >= 1000;
    case "level_5": return levelFor(points) >= 5;
    case "streak_3": return streak >= 3;
    case "streak_7": return streak >= 7;
    case "streak_30": return streak >= 30;
    default: return true;
  }
};

/** Core award logic, shared by the callable and the proof harness. */
export const awardXpFor = async (uid: string, reason: Reason, refId: string): Promise<XpResult> => {
  const userRef = db.doc(`users/${uid}`);
  const ledgerKey = reason === "onboarding" ? "onboarding" : `${reason}_${refId}`;
  const ledgerRef = userRef.collection("xp_awards").doc(ledgerKey);

  return db.runTransaction(async (tx) => {
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) throw new HttpsError("not-found", "Profile not found");
    const u = userSnap.data() as Record<string, any>;
    const points = Number(u.points) || 0;

    const ledger = await tx.get(ledgerRef);
    if (ledger.exists) return { awarded: 0, points, level: levelFor(points), duplicate: true };

    let xp = 0;
    let base = 0;
    let mult = 1;
    let capped = false;
    let boost = 1;
    let usedNextDayBoost = false;
    let badge: string | null = null;
    const day = localDay(u.tzOffsetHours);
    const dayRef = userRef.collection("xp_days").doc(day);

    if (reason === "onboarding") {
      xp = XP.onboarding;
      badge = "pioneer";
    } else if (reason === "badge") {
      if (!BADGE_IDS.includes(refId)) throw new HttpsError("invalid-argument", "Unknown badge");
      const owned: string[] = Array.isArray(u.badges) ? u.badges : [];
      if (owned.includes(refId)) return { awarded: 0, points, level: levelFor(points), duplicate: true };
      if (!badgeConditionMet(refId, u)) throw new HttpsError("failed-precondition", "Badge not earned yet");
      xp = XP.badge;
      badge = refId;
    } else {
      const recSnap = await tx.get(db.doc(`${RECORD_COLLECTION[reason]}/${refId}`));
      if (!recSnap.exists || recSnap.data()?.userId !== uid) {
        throw new HttpsError("permission-denied", "That record is not yours");
      }
      const earned = xpForRecord(reason, recSnap.data() as Record<string, any>);
      const daySnap = await tx.get(dayRef);
      // The combo streak: the four days before today each hold an award.
      // xp_days is server-written only, unlike the profile's `streak`.
      const before = await Promise.all(comboWindow(day).map((d) => tx.get(userRef.collection("xp_days").doc(d))));
      const today = daySnap.data();
      const used = Number(today?.[reason]) || 0;
      const room = Math.max(0, DAILY_CAP[reason] - used);
      // The cap is on the base, before the combo: x10 cannot raise what a day can earn ten-fold twice.
      base = Math.min(earned, room);
      capped = earned > room;
      mult = multiplierFor(today?.fullDay === true, before.map((s) => s.exists));
      // Order: daily cap on the base -> combo/full-day multiplier -> 2x boost.
      // The boost's extra is kept OUT of the day's `paid`, so the full-day x10
      // top-up (base x10 - paid) is never eaten by a boost.
      if (base > 0) {
        if (boostActiveAt(u, Date.now())) boost = 2;
        else if (u.xpBoostNextDay === day) { boost = 2; usedNextDayBoost = true; }
      }
      const paidNow = base * mult;
      xp = paidNow * boost;
      if (base > 0) {
        tx.set(dayRef, {
          [reason]: used + base,
          base: baseOfDay(today) + base,
          paid: paidOfDay(today) + paidNow,
          ...(boost > 1 ? { boostExtra: (Number(today?.boostExtra) || 0) + (xp - paidNow) } : {}),
        }, { merge: true });
      }
    }

    // Written even when xp is 0, so a capped or forged record is not retried.
    tx.set(ledgerRef, {
      reason, refId, xp, day,
      ...(reason === "onboarding" || reason === "badge" ? {} : { base, mult }),
      ...(boost > 1 ? { boost } : {}),
      at: FieldValue.serverTimestamp(),
    });

    const nextPoints = points + xp;
    const update: Record<string, any> = { points: nextPoints, level: levelFor(nextPoints) };
    if (badge) update.badges = FieldValue.arrayUnion(badge);
    // "Tomorrow's first session" is one award: spent once used.
    if (usedNextDayBoost) update.xpBoostNextDay = FieldValue.delete();
    tx.update(userRef, update);

    return {
      awarded: xp,
      points: nextPoints,
      level: levelFor(nextPoints),
      ...(capped ? { capped: true } : {}),
      ...(badge ? { badgeGranted: true } : {}),
      ...(reason === "onboarding" || reason === "badge" ? {} : { base, multiplier: mult }),
      ...(boost > 1 ? { boost } : {}),
    };
  });
};

export interface DayBonusResult {
  /** The top-up paid now (0 if already paid or not a full day). */
  awarded: number;
  points: number;
  level: number;
  /** Already paid earlier today. */
  duplicate?: boolean;
  /** What is still missing for a full day, when it is not one yet. */
  missing?: FullDayMissing[];
  multiplier?: number;
}

/**
 * The full-day bonus: once the day's mission is complete (workout, calories on
 * target, step goal), everything earned today becomes x10. Paid once, as one
 * ledger entry `fullday_<day>`, so the league trigger counts it like any award.
 * Its own callable because the last task done may be steps, which never pass
 * through awardXp.
 *
 * What the server checks: workouts and meals from their own collections, the
 * calorie target from the profile with the app's formula. Steps come from
 * step_days, which the device writes: a known, once-a-day-bounded weakness.
 */
export const claimDayBonusFor = async (uid: string): Promise<DayBonusResult> => {
  const userRef = db.doc(`users/${uid}`);
  return db.runTransaction(async (tx) => {
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) throw new HttpsError("not-found", "Profile not found");
    const u = userSnap.data() as Record<string, any>;
    const points = Number(u.points) || 0;
    // clamped like localDay(): the offset is client-written
    const off = Math.min(14, Math.max(-12, typeof u.tzOffsetHours === "number" && Number.isFinite(u.tzOffsetHours) ? u.tzOffsetHours : 0));
    const day = localDay(off);
    const dayRef = userRef.collection("xp_days").doc(day);
    const ledgerRef = userRef.collection("xp_awards").doc(`fullday_${day}`);
    const [daySnap, ledger] = await Promise.all([tx.get(dayRef), tx.get(ledgerRef)]);
    if (ledger.exists || daySnap.data()?.fullDay === true) {
      return { awarded: 0, points, level: levelFor(points), duplicate: true, multiplier: FULL_DAY_MULT };
    }

    const f = await dayFacts(tx, uid, u, day, off);
    const missing = missingForFullDay(f);
    if (missing.length) return { awarded: 0, points, level: levelFor(points), missing };

    const today = daySnap.data();
    const base = baseOfDay(today);
    const bonus = fullDayBonus(base, paidOfDay(today));
    tx.set(dayRef, { fullDay: true, base, paid: base * FULL_DAY_MULT }, { merge: true });
    tx.set(ledgerRef, {
      reason: "fullday", refId: day, xp: bonus, day, base, mult: FULL_DAY_MULT,
      at: FieldValue.serverTimestamp(),
    });
    const nextPoints = points + bonus;
    tx.update(userRef, { points: nextPoints, level: levelFor(nextPoints) });
    return { awarded: bonus, points: nextPoints, level: levelFor(nextPoints), multiplier: FULL_DAY_MULT };
  });
};

export const claimDayBonus = onCall(INTERACTIVE, async (request): Promise<DayBonusResult> => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required");
  return claimDayBonusFor(uid);
});

export const awardXp = onCall(INTERACTIVE, async (request): Promise<XpResult> => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required");
  const { reason, refId } = (request.data || {}) as { reason?: unknown; refId?: unknown };
  if (typeof reason !== "string" || !REASONS.includes(reason as Reason)) {
    throw new HttpsError("invalid-argument", "Unknown reason");
  }
  const id = typeof refId === "string" ? refId : "";
  if (reason !== "onboarding" && !/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    throw new HttpsError("invalid-argument", "Bad record id");
  }
  const result = await awardXpFor(uid, reason as Reason, id);
  // Friend streaks: a real action (the record was checked above; a forged one
  // threw) marks today on the caller's friend streaks. A reward on top of the
  // award, so it can never fail it. Awaited: work left running after a v2
  // function returns can be cut off.
  if (ACTED_REASONS.includes(reason as Reason)) {
    try { await markFriendStreaksActed(uid); } catch (e) { console.error("friend streak mark failed", uid, e); }
  }
  // Friend workouts: a checked, first-time workout award puts the workout's
  // public face on the caller's friend pairs, where friends give kudos.
  if (reason === "workout" && !result.duplicate) {
    try { await noteFriendWorkout(uid, id); } catch (e) { console.error("friend workout note failed", uid, e); }
  }
  return result;
});

// ── Celebration rewards (owner spec, 2026-12-13) ───────────────────────────
// Energy on screen is this XP. The client never names an amount.

export const BOOST_MS = 30 * 60_000;
export const QUEST_CHEST_XP = { workout: 15, meal: 20, steps: 25 } as const;
export const TRIFECTA_CHEST_XP = 100;
export const TRIFECTA_BONUS_XP = 100;
export type QuestKind = keyof typeof QUEST_CHEST_XP;
const QUEST_KINDS = Object.keys(QUEST_CHEST_XP) as QuestKind[];
/** The meal quest is the food MISSION: the day's calorie target reached (owner, 2027-01-01). App versions up to 1.6.41
 * still count 3 meals, so 3 logged meals keep paying too. */
export const QUEST_MEALS = 3;

const boostActiveAt = (u: Record<string, any>, now: number): boolean =>
  typeof u.xpBoostUntil === "number" && now < u.xpBoostUntil;

interface DayFacts { workouts: number; meals: number; consumed: number; target: number; steps: number; stepGoal: unknown }

/** Today's real activity, read inside the transaction (shared by the full-day, quest and trifecta claims). */
const dayFacts = async (tx: FirebaseFirestore.Transaction, uid: string, u: Record<string, any>, day: string, off: number): Promise<DayFacts> => {
  const start = localDayStartMs(day, off);
  const range = (col: string) => db.collection(col).where("userId", "==", uid)
    .where("timestamp", ">=", new Date(start)).where("timestamp", "<", new Date(start + 86_400_000));
  const [meals, workouts, steps] = await Promise.all([
    tx.get(range("meals")),
    tx.get(range("workouts")),
    tx.get(db.doc(`step_days/${uid}_${day}`)),
  ]);
  const consumed = meals.docs.reduce((s, d) => s + (Number(d.data().calories) || 0), 0);
  const weekday = new Date(start + off * 3_600_000).getUTCDay();
  return {
    workouts: workouts.size, meals: meals.size, consumed,
    target: calorieTargetFor(u, weekday),
    steps: Number(steps.data()?.steps) || 0,
    stepGoal: u.stepGoal,
  };
};

export const questDone = (kind: QuestKind, f: DayFacts): boolean =>
  kind === "workout" ? f.workouts >= 1
    : kind === "meal" ? caloriesReached(f.consumed, f.target) || f.meals >= QUEST_MEALS
      : f.steps >= clampStepGoal(f.stepGoal);

const clampedOffset = (u: Record<string, any>): number =>
  Math.min(14, Math.max(-12, typeof u.tzOffsetHours === "number" && Number.isFinite(u.tzOffsetHours) ? u.tzOffsetHours : 0));

export interface QuestChestResult { awarded: number; points: number; level: number; duplicate?: boolean; notDone?: boolean }

/**
 * A category's daily quest chest: workout 15, meal 20 (when the day's calories are reached; owner 2027-01-01), steps 25 XP, once per
 * kind per local day, only when that quest is really done today. Ledger
 * `quest_<kind>_<day>`, so the league trigger counts it like any award.
 * Not multiplied: a fixed chest amount is what the screen promises.
 */
export const claimQuestChestFor = async (uid: string, kind: QuestKind): Promise<QuestChestResult> => {
  const userRef = db.doc(`users/${uid}`);
  return db.runTransaction(async (tx) => {
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) throw new HttpsError("not-found", "Profile not found");
    const u = userSnap.data() as Record<string, any>;
    const points = Number(u.points) || 0;
    const off = clampedOffset(u);
    const day = localDay(off);
    const ledgerRef = userRef.collection("xp_awards").doc(`quest_${kind}_${day}`);
    const ledger = await tx.get(ledgerRef);
    if (ledger.exists) return { awarded: 0, points, level: levelFor(points), duplicate: true };
    const f = await dayFacts(tx, uid, u, day, off);
    if (!questDone(kind, f)) return { awarded: 0, points, level: levelFor(points), notDone: true };
    const xp = QUEST_CHEST_XP[kind];
    tx.set(ledgerRef, { reason: "quest", refId: `${kind}_${day}`, xp, day, at: FieldValue.serverTimestamp() });
    const nextPoints = points + xp;
    tx.update(userRef, { points: nextPoints, level: levelFor(nextPoints) });
    return { awarded: xp, points: nextPoints, level: levelFor(nextPoints) };
  });
};

export interface TrifectaResult {
  chest: number; bonus: number; points: number; level: number;
  /** ms epoch the 2x boost runs until (0 when nothing was paid now). */
  boostUntil: number;
  duplicate?: boolean; missing?: QuestKind[];
}

/**
 * All three daily missions complete (the three quests: a workout, the day's calories, the step goal):
 * the Grand Chest (+100) and the Trifecta bonus (+100), once per local day,
 * as one ledger entry `trifecta_<day>` (xp 200) for the league trigger.
 * Starts the 2x XP boost: 30 minutes from now, and tomorrow's first award.
 */
export const claimTrifectaFor = async (uid: string): Promise<TrifectaResult> => {
  const userRef = db.doc(`users/${uid}`);
  return db.runTransaction(async (tx) => {
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) throw new HttpsError("not-found", "Profile not found");
    const u = userSnap.data() as Record<string, any>;
    const points = Number(u.points) || 0;
    const off = clampedOffset(u);
    const day = localDay(off);
    const ledgerRef = userRef.collection("xp_awards").doc(`trifecta_${day}`);
    const ledger = await tx.get(ledgerRef);
    const nothing = { chest: 0, bonus: 0, points, level: levelFor(points) };
    if (ledger.exists) {
      return { ...nothing, duplicate: true, boostUntil: typeof u.xpBoostUntil === "number" ? u.xpBoostUntil : 0 };
    }
    const f = await dayFacts(tx, uid, u, day, off);
    const missing = QUEST_KINDS.filter((k) => !questDone(k, f));
    if (missing.length) return { ...nothing, boostUntil: 0, missing };
    const xp = TRIFECTA_CHEST_XP + TRIFECTA_BONUS_XP;
    const boostUntil = Date.now() + BOOST_MS;
    tx.set(ledgerRef, {
      reason: "trifecta", refId: day, xp, day,
      chest: TRIFECTA_CHEST_XP, bonus: TRIFECTA_BONUS_XP,
      at: FieldValue.serverTimestamp(),
    });
    const nextPoints = points + xp;
    tx.update(userRef, {
      points: nextPoints, level: levelFor(nextPoints),
      xpBoostUntil: boostUntil,
      xpBoostNextDay: dayBefore(day, -1),
    });
    return { chest: TRIFECTA_CHEST_XP, bonus: TRIFECTA_BONUS_XP, points: nextPoints, level: levelFor(nextPoints), boostUntil };
  });
};

export const claimQuestChest = onCall(INTERACTIVE, async (request): Promise<QuestChestResult> => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required");
  const kind = (request.data || {}).kind;
  if (typeof kind !== "string" || !QUEST_KINDS.includes(kind as QuestKind)) {
    throw new HttpsError("invalid-argument", "Unknown quest");
  }
  return claimQuestChestFor(uid, kind as QuestKind);
});

export const claimTrifecta = onCall(INTERACTIVE, async (request): Promise<TrifectaResult> => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required");
  return claimTrifectaFor(uid);
});
