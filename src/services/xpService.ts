import { app } from '../lib/firebase';
import { checkProgressionBadges } from './badgeService';
import { reportSwallowed } from '../lib/telemetry';

/**
 * XP is awarded by the SERVER (functions/src/xp.ts) since v1.6.2.
 *
 * The app used to `increment(points)` itself, and the rules accepted any value,
 * so a modified client could write any score onto the shared leaderboard. The
 * rules now reject `points`, `level` and `badges` from clients entirely.
 *
 * The app reports WHAT happened (the id of the meal / workout / water log /
 * wellness log / route it just saved). The server checks the record is the
 * caller's, works out the XP from the record itself, awards each record once
 * and caps each activity type per day. The new total reaches the UI through
 * the profile snapshot listener, exactly as before.
 */
/** 'formcheck' is read from the workout's own formChecks (refId = the workout id). */
export type XpReason = 'meal' | 'workout' | 'water' | 'wellness' | 'run' | 'badge' | 'onboarding' | 'formcheck';

export interface XpResult {
  awarded: number;
  points: number;
  level: number;
  duplicate?: boolean;
  capped?: boolean;
  badgeGranted?: boolean;
  /** XP before the combo. The server decides the combo, never the app. */
  base?: number;
  /** 1, 5 (5-day streak combo) or 10 (full day). */
  multiplier?: number;
}

// ── Streak combo (owner, 2026-12-12) ─────────────────────────────────────────
// x5 from a 5-day streak, x10 on a full day. The server applies it and says
// which one it used; the app only remembers the highest it was told today, to
// show it on the chest and the inline reward.

/** Fired after every award that paid XP: what the inline reward shows. */
export const XP_AWARDED_EVENT = 'fitflow:xp-awarded';
export interface XpAwardedDetail { reason: XpReason; awarded: number; base: number; multiplier: number; /** the stored total after this award */ points?: number }

const localDay = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const multKey = (uid: string) => `ff_combo_${uid}_${localDay()}`;
const remember = (uid: string, m: number | undefined) => {
  if (!m || m <= 1) return;
  try { if (m > comboToday(uid)) localStorage.setItem(multKey(uid), String(m)); } catch { /* private mode */ }
};
/** The highest multiplier the server paid today: 1, 5 or 10. */
export const comboToday = (uid: string): number => {
  try { return Number(localStorage.getItem(multKey(uid))) || 1; } catch { return 1; }
};

export interface DayBonusResult { awarded: number; points: number; level: number; duplicate?: boolean; missing?: string[]; multiplier?: number }
const bonusAsked = new Map<string, Promise<DayBonusResult | null>>();
/**
 * Ask the server for today's full-day bonus. Call it when the app sees the
 * mission complete; the server checks the day again itself. Once per app run
 * per day unless the server said something is still missing.
 */
export const claimFullDay = (uid: string): Promise<DayBonusResult | null> => {
  const key = `${uid}_${localDay()}`;
  const known = bonusAsked.get(key);
  if (known) return known;
  const ask = (async () => {
    try {
      const { getFunctions, httpsCallable } = await import('firebase/functions');
      const res = await httpsCallable<Record<string, never>, DayBonusResult>(getFunctions(app), 'claimDayBonus')({});
      remember(uid, res.data.multiplier);
      // Not a full day on the server yet (steps not synced, say): let a later call retry.
      if (res.data.missing?.length) bonusAsked.delete(key);
      return res.data;
    } catch (err) {
      bonusAsked.delete(key);
      reportSwallowed('xpService.claimFullDay', err, { uid });
      return null;
    }
  })();
  bonusAsked.set(key, ask);
  return ask;
};

/** The callable, loaded on first use so firebase/functions stays off the boot path. */
export const callAwardXp = async (reason: XpReason, refId = ''): Promise<XpResult> => {
  const { getFunctions, httpsCallable } = await import('firebase/functions');
  const res = await httpsCallable<{ reason: XpReason; refId: string }, XpResult>(
    getFunctions(app),
    'awardXp',
  )({ reason, refId });
  return res.data;
};

/**
 * Award XP for a record the user just saved. XP is a reward, never a blocker:
 * a failure here never breaks the logging flow, but it is counted, because XP
 * that silently fails to land is a progress bar that stops moving.
 */
const awards = new Map<string, Promise<XpResult | null>>();
/** What the server awarded for a record saved this session (null = not yet). */
export const awardFor = (refId: string): Promise<XpResult | null> => awards.get(refId) ?? Promise.resolve(null);
/** A form-check award shares the workout's id, so it is kept under its own key. */
const awardKey = (reason: XpReason, refId: string): string => (reason === 'formcheck' ? `formcheck:${refId}` : refId);
/** What the server awarded for a saved workout's form checks (null = not yet, or not awarded). */
export const formCheckAwardFor = (workoutId: string): Promise<XpResult | null> =>
  awards.get(awardKey('formcheck', workoutId)) ?? Promise.resolve(null);

export const awardXp = async (userId: string, reason: XpReason, refId: string): Promise<void> => {
  if (!userId || !refId) return;
  const call = callAwardXp(reason, refId);
  awards.set(awardKey(reason, refId), call.catch(() => null));
  try {
    const result = await call;
    const { points, level } = result;
    remember(userId, result.multiplier);
    // Sent for every saved log, even one past the daily XP cap (awarded 0): the
    // owner wants the chest screen on every log (2026-12-12).
    if (!result.duplicate && typeof window !== 'undefined') {
      const detail: XpAwardedDetail = {
        reason, awarded: result.awarded,
        base: result.base ?? result.awarded, multiplier: result.multiplier ?? 1, points,
      };
      window.dispatchEvent(new CustomEvent<XpAwardedDetail>(XP_AWARDED_EVENT, { detail }));
    }
    try {
      await checkProgressionBadges(userId, points, level);
    } catch (err) {
      reportSwallowed('xpService.progressionBadges', err, { userId, points, level });
    }
  } catch (err) {
    reportSwallowed('xpService.awardXp', err, { userId, reason });
  }
};
