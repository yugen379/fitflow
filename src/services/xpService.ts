import { app } from '../lib/firebase';
import { checkProgressionBadges } from './badgeService';
import { reportSwallowed } from '../lib/telemetry';
import { stepOwner } from '../lib/stepOwner';
import { PRIZE_XP, prizeDone } from './prizeDay';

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
  /** 2 while the Trifecta 2x XP boost paid this award (on top of the multiplier). */
  boost?: number;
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

// ── Celebration rewards (owner spec, 2026-12-13) ─────────────────────────────
// The green Energy balls on the chests are this XP. The server checks the day
// and pays; the app only shows what came back. No XP_AWARDED_EVENT here: these
// are paid inside a celebration screen, which shows them itself.

export type CatKind = 'workout' | 'meal' | 'steps';
interface QuestChestServer { awarded: number; points: number; level: number; duplicate?: boolean; notDone?: boolean }
interface TrifectaServer { chest: number; bonus: number; points: number; level: number; boostUntil: number; duplicate?: boolean; missing?: string[] }

const callable = async <I, O>(name: string, data: I): Promise<O> => {
  const { getFunctions, httpsCallable } = await import('firebase/functions');
  return (await httpsCallable<I, O>(getFunctions(app), name)(data)).data;
};

/** How long a claim waits for today's steps to be stored (offline, the write never answers). */
const STEPS_UP_MS = 5000;
/**
 * Puts the steps this device counted today on the server before a claim that needs them. The normal sync writes at most
 * every 90 s, so a goal just reached was often not there yet: the steps chest answered "not done" and the Grand Chest
 * opened with +0, and neither asked again that day (review, 2026-12-28).
 */
const stepsUp = async (uid: string): Promise<void> => {
  try {
    const [{ pedometer }, { upsertStepDay }] = await Promise.all([import('../lib/pedometer'), import('./stepSyncService')]);
    if (stepOwner() !== uid) return; // the steps on this phone are another account's
    const s = pedometer.getSnapshot();
    if (s.date !== localDay()) return;
    const write = upsertStepDay(uid, { day: s.date, steps: s.steps, distanceKm: s.distanceKm, calories: s.calories, activeMs: s.activeMs, source: s.manual > 0 ? 'client+typed' : 'client' }, { force: true });
    await Promise.race([write, new Promise((r) => setTimeout(r, STEPS_UP_MS))]);
  } catch (err) {
    reportSwallowed('xpService.stepsUp', err, { uid });
  }
};

/**
 * A category's daily quest chest: workout 15, meal 20 (paid for the FIRST meal of
 * the day; later meals get none, owner 2026-12-13), steps 25 XP, once per
 * kind per day, only when the server sees that quest done today. awarded is 0
 * when already claimed today (duplicate) or not done yet on the server (notDone);
 * null when the call failed.
 */
export const claimQuestChest = async (uid: string, kind: CatKind): Promise<{ awarded: number; points: number; duplicate?: boolean; notDone?: boolean } | null> => {
  if (!uid) return null;
  try {
    if (kind === 'steps') await stepsUp(uid);
    const r = await callable<{ kind: CatKind }, QuestChestServer>('claimQuestChest', { kind });
    // Paid earlier today but its chest was never seen (the app closed first): show it with the amount that was paid.
    // Nothing is paid twice; `points` already holds it.
    if (r.duplicate && !prizeDone(uid, kind)) return { awarded: PRIZE_XP[kind], points: r.points };
    return { awarded: r.awarded, points: r.points, ...(r.duplicate ? { duplicate: true } : {}), ...(r.notDone ? { notDone: true } : {}) };
  } catch (err) {
    reportSwallowed('xpService.claimQuestChest', err, { uid, kind });
    return null;
  }
};

const BOOST_KEY = (uid: string) => `ff_xp_boost_${uid}`;
const TRIFECTA_PAID_KEY = (uid: string) => `ff_trifecta_paid_${uid}`;
/** What the Trifecta paid on this device today. The server answers a second claim (the app reopened
 *  mid-finale) with chest 0 / bonus 0: the replayed finale shows this instead (proof:grandprize). */
const trifectaPaidToday = (uid: string): { chest: number; bonus: number } | null => {
  try {
    const v = JSON.parse(localStorage.getItem(TRIFECTA_PAID_KEY(uid)) || 'null') as { day?: string; chest?: number; bonus?: number } | null;
    return v && v.day === localDay() ? { chest: Number(v.chest) || 0, bonus: Number(v.bonus) || 0 } : null;
  } catch { return null; }
};
/**
 * All three missions done: the Grand Chest (+100) and the Trifecta bonus
 * (+100), once a day, plus the 2x XP boost (30 minutes, and tomorrow's first
 * award). chest/bonus are 0 when already paid today; null when the call failed or
 * the server does not have the whole day yet (nothing paid: the screen offers "Try again").
 */
export const claimTrifecta = async (uid: string): Promise<{ chest: number; bonus: number; points: number; boostUntil: number } | null> => {
  if (!uid) return null;
  try {
    await stepsUp(uid);
    const r = await callable<Record<string, never>, TrifectaServer>('claimTrifecta', {});
    if (r.missing?.length) return null;
    if (r.boostUntil > 0) { try { localStorage.setItem(BOOST_KEY(uid), String(r.boostUntil)); } catch { /* private mode */ } }
    if (r.chest > 0 || r.bonus > 0) { try { localStorage.setItem(TRIFECTA_PAID_KEY(uid), JSON.stringify({ day: localDay(), chest: r.chest, bonus: r.bonus })); } catch { /* private mode */ } }
    // already paid today (a finale reopened after a reload): the same prize is shown again, never paid twice (points already hold it)
    const paid = r.duplicate ? trifectaPaidToday(uid) : null;
    return { chest: paid?.chest ?? r.chest, bonus: paid?.bonus ?? r.bonus, points: r.points, boostUntil: r.boostUntil };
  } catch (err) {
    reportSwallowed('xpService.claimTrifecta', err, { uid });
    return null;
  }
};

/**
 * When the 2x XP boost ends (ms epoch), 0 if none. Read from the profile the
 * server wrote (xpBoostUntil), else what this device was told by claimTrifecta.
 */
export const boostActiveUntil = (profile: { uid?: string } | null | undefined): number => {
  if (!profile) return 0;
  const fromServer = Number((profile as { xpBoostUntil?: unknown }).xpBoostUntil) || 0;
  let local = 0;
  if (profile.uid) { try { local = Number(localStorage.getItem(BOOST_KEY(profile.uid))) || 0; } catch { /* private mode */ } }
  const until = Math.max(fromServer, local);
  return until > Date.now() ? until : 0;
};
