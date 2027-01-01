// Retention analytics — Firestore I/O (#4).
//
// recordActiveDay drops one idempotent marker per user per local day; getRetention
// reads the markers and computes streaks + D1/D7/D30 via the pure retentionUtils.
// Best-effort: instrumentation must never break the app, so everything degrades
// gracefully and never throws.

import { collection, doc, setDoc, getDocs, updateDoc, query, where, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firestore';
import { dayKey, computeRetention, streakWithFreezes, streakState, daysBetweenKeys, RetentionStats, StreakState } from './retentionUtils';
import { getFreezeDays } from './streakFreezeService';
import { reportSwallowed } from '../lib/telemetry';
import { checkAndAwardBadge, checkStreakBadge } from './badgeService';
import { getLanguage } from '../i18n/i18n';

/**
 * Mark today active for this user. Idempotent (one doc per uid+day). Never throws.
 *
 * Also denormalizes lastActiveDay + currentStreak onto the user doc and resets the
 * win-back tier (the user is back). The proactive-engagement Cloud Functions read
 * those cheap fields instead of re-querying every user's activity_days — see
 * engagementUtils / functions/src/index.ts (streak-risk + win-back).
 */
/**
 * The day this session has already recorded, per uid.
 *
 * Recording is idempotent, but the denormalisation below reads every active-day
 * marker the user has. That is fine once per day; it is not fine on every meal
 * and workout write, which is where this is now called from. Once today is
 * banked there is nothing left to recompute until the date changes.
 */
let recordedFor: { uid: string; day: string; visit: boolean } | null = null;

/**
 * Days the user DID something: only markers flagged `acted`.
 *
 * Older builds (up to v1.6.17, still on Play) wrote a flagless marker on every
 * app OPEN, so counting flagless markers turned "opened the app 8 days" into an
 * 8-day streak for someone who had done nothing (owner, 2026-12-10: "today is
 * supposed to be day 1"). Every action since v1.6.18 writes `acted: true`.
 */
export const streakDaysOf = (markers: Array<Record<string, unknown>>): string[] =>
  markers.filter((m) => m.acted === true)
    .map((m) => m.day).filter((d): d is string => typeof d === 'string');

/** Where the streak stands right now, from the markers themselves. */
export const getStreakState = async (uid: string): Promise<StreakState> => {
  const [snap, freezeDays] = await Promise.all([
    getDocs(query(collection(db, 'activity_days'), where('userId', '==', uid))),
    getFreezeDays(uid),
  ]);
  return streakState(streakDaysOf(snap.docs.map((d) => d.data())), freezeDays, dayKey(new Date()));
};

/**
 * Mark today active for this user. Idempotent (one doc per uid+day). Never throws.
 *
 * Also denormalizes lastActiveDay + currentStreak + streak onto the user doc and
 * resets the win-back tier (the user is back). The proactive-engagement Cloud
 * Functions read those cheap fields instead of re-querying every user's
 * activity_days — see engagementUtils / functions/src/index.ts (streak-risk +
 * win-back).
 *
 * `streak` is written alongside `currentStreak` because `streak` is the field the
 * entire UI reads — Home, Profile, Analytics, both leaderboards, the AI coach's
 * context and the XP bar. It used to be maintained by a separate counter that
 * measured ELAPSED HOURS rather than calendar days, so it incremented again on
 * every extra log within 24h and reset to 1 whenever two consecutive days were
 * more than 24h apart (logging at 08:00 then 08:01 the next day broke it). There
 * is now exactly one streak in the app, and it is this proof-tested one.
 */
export const recordActiveDay = async (uid: string, visit = false, doneAt?: Date): Promise<void> => {
  if (!uid) return;
  const day = dayKey(new Date());
  // Done on an earlier day, sent now (offline queue): that day is marked and the streak worked out again.
  // Today is not earned by it.
  const doneDay = doneAt && !visit ? dayKey(doneAt) : day;
  if (doneDay < day) return recordEarlierDay(uid, doneDay, day);
  // A visit never needs repeating; an action still counts after a visit.
  if (recordedFor && recordedFor.uid === uid && recordedFor.day === day && (visit || !recordedFor.visit)) return;
  // Nor after a restart: each start read the person's whole history again and rewrote the profile, which drew every screen twice.
  const visitMark = `${day}|${getLanguage()}`;
  if (visit) { try { if (localStorage.getItem(`ff_visit_done_${uid}`) === visitMark) return; } catch { /* private mode */ } }
  try {
    // Two separate flags, so a visit and an action can land in either order.
    await setDoc(
      doc(db, 'activity_days', `${uid}_${day}`),
      { userId: uid, day, timestamp: serverTimestamp(), ...(visit ? { visit: true } : { acted: true }) },
      { merge: true },
    );
  } catch (err) {
    // The log still succeeded, so this stays non-fatal. It is not harmless
    // though: this marker IS the streak, and a day lost here is a streak
    // broken for a reason the user will never be able to explain.
    reportSwallowed('analytics.recordActiveDay.marker', err, { uid, day });
  }
  // Best-effort denormalization for the server-side nudge engine and the UI.
  try {
    const snap = await getDocs(query(collection(db, 'activity_days'), where('userId', '==', uid)));
    const days = snap.docs.map((d) => d.data().day as string).filter((d) => typeof d === 'string');

    // The most recent day BEFORE today, for the comeback badge. Computed before
    // today is appended so it cannot see itself.
    const previousDay = days
      .filter((d) => (daysBetweenKeys(d, day) ?? 0) > 0)
      .sort()
      .pop();

    const freezeDays = await getFreezeDays(uid);
    const earned = streakDaysOf(snap.docs.map((d) => d.data()));
    const before = streakState(earned.filter((d) => d !== day), freezeDays, day);
    if (!visit) {
      if (!earned.includes(day)) earned.push(day);
      if (before.paused) {
        try { localStorage.setItem(`ff_streak_revived_${uid}`, day); } catch { /* private mode */ }
      }
    }
    const currentStreak = streakWithFreezes(earned, freezeDays, day);
    await updateDoc(doc(db, 'users', uid), {
      lastActiveDay: day,
      currentStreak,
      // One streak, one number, everywhere.
      streak: currentStreak,
      winbackLastTier: 0,
      // The device's app language, so scheduled pushes and recaps (server-written)
      // follow it even for someone who never opened the language picker.
      language: getLanguage(),
      updatedAt: serverTimestamp(),
    });
    recordedFor = { uid, day, visit };
    if (visit) { try { localStorage.setItem(`ff_visit_done_${uid}`, visitMark); } catch { /* private mode */ } }

    // Badges that depend on the streak had no caller at all until now, so
    // "On A Roll", "Consistency King" and "Unstoppable" were displayed in the
    // Profile gallery as goals nobody could ever reach.
    await checkStreakBadge(uid, currentStreak);
    // A 7-day (or longer) streak is a win worth a review ask; the policy
    // allows at most one ask per 120 days, so a long streak cannot nag.
    if (!visit && currentStreak >= 7) {
      void import('./reviewService').then((m) => m.maybeAskForReview('streak_7')).catch(() => {});
    }
    const gap = previousDay ? daysBetweenKeys(previousDay, day) : null;
    if (gap !== null && gap >= 7) await checkAndAwardBadge(uid, 'comeback_kid');
  } catch (err) {
    // Non-fatal by design, but everything downstream reads these fields:
    // the streak the whole UI shows, the server-side nudge engine, and the
    // streak + comeback badges. Failing here is silent and total.
    reportSwallowed('analytics.recordActiveDay.denormalize', err, { uid, day });
  }
};

const recordEarlierDay = async (uid: string, doneDay: string, today: string): Promise<void> => {
  try {
    await setDoc(
      doc(db, 'activity_days', `${uid}_${doneDay}`),
      { userId: uid, day: doneDay, timestamp: serverTimestamp(), acted: true },
      { merge: true },
    );
  } catch (err) {
    reportSwallowed('analytics.recordActiveDay.marker', err, { uid, day: doneDay });
  }
  try {
    const [snap, freezeDays] = await Promise.all([
      getDocs(query(collection(db, 'activity_days'), where('userId', '==', uid))),
      getFreezeDays(uid),
    ]);
    const earned = [...new Set([...streakDaysOf(snap.docs.map((d) => d.data())), doneDay])];
    const currentStreak = streakWithFreezes(earned, freezeDays, today);
    await updateDoc(doc(db, 'users', uid), { currentStreak, streak: currentStreak, updatedAt: serverTimestamp() });
    await checkStreakBadge(uid, currentStreak);
  } catch (err) {
    reportSwallowed('analytics.recordActiveDay.denormalize', err, { uid, day: doneDay });
  }
};

/**
 * Fetch all active-day markers and compute retention stats. signupDate falls back
 * to the earliest active day, then to today. Returns a sensible single-day result
 * on any failure so the UI always has something to render.
 */
export const getRetentionStats = async (
  uid: string,
  signupDate?: Date | null,
): Promise<RetentionStats> => {
  const today = dayKey(new Date());
  try {
    const snap = await getDocs(query(collection(db, 'activity_days'), where('userId', '==', uid)));
    const days = snap.docs.map((d) => d.data().day as string).filter((d) => typeof d === 'string');
    const sorted = [...days].sort();
    const signupDay = signupDate ? dayKey(signupDate) : (sorted.length ? sorted[0] : today);
    // Always count today as active (the user is here right now).
    if (!days.includes(today)) days.push(today);
    const stats = computeRetention(signupDay, days, today);
    // Retention counts visits; the streak only counts days something was done.
    const earned = streakDaysOf(snap.docs.map((d) => d.data()));
    const freezeDays = await getFreezeDays(uid);
    return {
      ...stats,
      currentStreak: streakWithFreezes(earned, freezeDays, today),
      longestStreak: computeRetention(signupDay, earned, today).longestStreak,
    };
  } catch (err) {
    // The fallback FABRICATES a plausible answer (a brand-new one-day
    // streak) so the UI has something to render. That is a lie the user
    // cannot detect, so it must not also be a lie the developer cannot see.
    reportSwallowed('analytics.getRetentionStats.fallback', err, { uid });
    return computeRetention(today, [today], today);
  }
};
