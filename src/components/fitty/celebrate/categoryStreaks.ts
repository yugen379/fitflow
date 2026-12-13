// Per-category streaks (owner spec 2026-12-13, screens 2A/2B/2C): workout, meal and
// steps each count their own days in a row, next to the master streak (profile.streak,
// still the one master number). Counted from the real records only:
//   workout  a saved workout on that day (workouts collection)
//   meal     the meal mission done that day: 3 logged meals (meals collection; owner file 2026-12-13)
//   steps    the step goal reached on that day (step_days, today: Home's live count)
import { collection, getDocs, limit, query, where, type Timestamp } from 'firebase/firestore';
import { db } from '../../../lib/firestore';
import { dayKey } from '../../../services/retentionUtils';
import { fetchStepDay, fetchStepHistory } from '../../../services/stepSyncService';
import { readStepGoal } from '../../../services/stepGoal';
import { MISSION_MEALS } from '../../../services/missionUtils';
import { stepsKnownFor } from '../winStats';
import type { UserProfile } from '../../../types';
import type { WeekDay } from '../winData';

export type CatKind = 'workout' | 'meal' | 'steps';
export interface CatStreak { kind: CatKind; count: number; prev: number; week: WeekDay[]; firstToday: boolean; everBadge: boolean }

export const CAT_KINDS: readonly CatKind[] = ['workout', 'meal', 'steps'];
/** How far back a run is counted. A longer run shows as this many days. */
const LOOKBACK_DAYS = 120;

const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

const since = (days: number): Date => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - days);
  return d;
};

const toDate = (v: unknown): Date | null => {
  if (!v) return null;
  if (v instanceof Date) return v;
  const ts = v as Partial<Timestamp>;
  if (typeof ts.toDate === 'function') return ts.toDate();
  if (typeof v === 'number' || typeof v === 'string') { const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d; }
  return null;
};

/** Records that complete the mission in one day: a workout, 3 meals (MISSION_MEALS). */
const perDay = (coll: 'meals' | 'workouts'): number => (coll === 'meals' ? MISSION_MEALS : 1);

/** Days (dayKey) whose records of this collection complete that mission. */
const daysWith = async (uid: string, coll: 'meals' | 'workouts'): Promise<Set<string>> => {
  const snap = await getDocs(query(collection(db, coll), where('userId', '==', uid), where('timestamp', '>=', since(LOOKBACK_DAYS))));
  const count = new Map<string, number>();
  snap.forEach((d) => {
    // a write still pending has no server time yet: it is today's
    const k = dayKey(toDate(d.data().timestamp) ?? new Date());
    count.set(k, (count.get(k) ?? 0) + 1);
  });
  const need = perDay(coll);
  return new Set([...count].filter(([, n]) => n >= need).map(([k]) => k));
};

const stepDays = async (profile: UserProfile): Promise<Set<string>> => {
  const uid = profile.uid;
  const history = await fetchStepHistory(uid, LOOKBACK_DAYS + 1);
  const goal = readStepGoal(uid, profile.stepGoal);
  const today = dayKey(new Date());
  const live = stepsKnownFor(uid, today);
  if (live !== null && live !== undefined) history[today] = Math.max(history[today] ?? 0, live);
  return new Set(Object.entries(history).filter(([, n]) => n >= goal).map(([k]) => k));
};

/** Days in a row ending today (today counted when done), and the run before today. */
export const runOf = (done: Set<string>, now = new Date()): { count: number; prev: number } => {
  const back = (n: number) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
  let prev = 0;
  while (prev < LOOKBACK_DAYS && done.has(back(prev + 1))) prev += 1;
  const count = done.has(back(0)) ? prev + 1 : prev;
  return { count, prev };
};

const weekOf = (done: Set<string>, now = new Date()): WeekDay[] =>
  Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
    const key = dayKey(date);
    return { key, date, state: done.has(key) ? 'done' : 'missed' };
  });

const seenKey = (uid: string, kind: CatKind) => `ff_cat_seen_${uid}_${kind}`;
const badgeKey = (uid: string, kind: CatKind) => `ff_cat_badge_${uid}_${kind}`;

/** Marks today's category streak screen as shown (the next win of this kind today skips it). */
export const markCatSeen = (uid: string, kind: CatKind): void => write(seenKey(uid, kind), dayKey(new Date()));
/** Marks the badge as owned: later badge screens say "Powered Up!" instead of "Unlocked!". */
export const markBadgeOwned = (uid: string, kind: CatKind): void => write(badgeKey(uid, kind), '1');
export const badgeOwned = (uid: string, kind: CatKind): boolean => read(badgeKey(uid, kind)) === '1';

const build = (uid: string, kind: CatKind, done: Set<string>): CatStreak => {
  const { count, prev } = runOf(done);
  const today = dayKey(new Date());
  return {
    kind,
    count,
    prev,
    week: weekOf(done),
    firstToday: done.has(today) && read(seenKey(uid, kind)) !== today,
    everBadge: badgeOwned(uid, kind),
  };
};

const fullDoneDays = (profile: UserProfile, kind: CatKind): Promise<Set<string>> =>
  kind === 'steps' ? stepDays(profile) : daysWith(profile.uid, kind === 'meal' ? 'meals' : 'workouts');

// ── Speed (perf, 2026-12-13) ─────────────────────────────────────────────
// Past days do not change, so the 120-day scan runs at most once a day per kind and
// is kept on the device; a win then only asks whether TODAY is done (one small read).
// v2: a meal day became 3 meals (owner file 2026-12-13), so the old 1-meal cache is not reused
const pastKey = (uid: string, kind: CatKind) => `ff_catdays2_${uid}_${kind}`;
const yesterdayKey = (): string => { const d = new Date(); return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1)); };

const readPast = (uid: string, kind: CatKind): Set<string> | null => {
  try {
    const v = JSON.parse(read(pastKey(uid, kind)) ?? 'null') as { through?: string; days?: string[] } | null;
    return v && v.through === yesterdayKey() && Array.isArray(v.days) ? new Set(v.days) : null;
  } catch { return null; }
};

const keepPast = (uid: string, kind: CatKind, done: Set<string>): void => {
  const today = dayKey(new Date());
  write(pastKey(uid, kind), JSON.stringify({ through: yesterdayKey(), days: [...done].filter((k) => k !== today) }));
};

/** Is today done, from today's records only. */
const todayDone = async (profile: UserProfile, kind: CatKind): Promise<boolean> => {
  const uid = profile.uid;
  const today = dayKey(new Date());
  if (kind === 'steps') {
    const live = stepsKnownFor(uid, today);
    const steps = Math.max(live ?? 0, await fetchStepDay(uid, today));
    return steps >= readStepGoal(uid, profile.stepGoal);
  }
  const coll = kind === 'meal' ? 'meals' : 'workouts';
  const need = perDay(coll);
  const snap = await getDocs(query(collection(db, coll),
    where('userId', '==', uid), where('timestamp', '>=', since(0)), limit(need)));
  return snap.size >= need;
};

const doneDays = async (profile: UserProfile, kind: CatKind): Promise<Set<string>> => {
  const past = readPast(profile.uid, kind);
  if (past) {
    if (await todayDone(profile, kind)) past.add(dayKey(new Date()));
    return past;
  }
  const done = await fullDoneDays(profile, kind);
  keepPast(profile.uid, kind, done);
  return done;
};

// A win asks for its streak as soon as it is known (FittyVictoryWatcher), and the stage
// asks again when it mounts: the second ask shares the first one's read.
const inflight = new Map<string, { at: number; p: Promise<Set<string>> }>();
const sharedDoneDays = (profile: UserProfile, kind: CatKind): Promise<Set<string>> => {
  const key = `${profile.uid}:${kind}`;
  const hit = inflight.get(key);
  if (hit && Date.now() - hit.at < 5000) return hit.p.then((d) => new Set(d));
  const p = doneDays(profile, kind);
  inflight.set(key, { at: Date.now(), p });
  return p.then((d) => new Set(d));
};

export const loadCatStreak = async (profile: UserProfile, kind: CatKind): Promise<CatStreak> => {
  const done = await sharedDoneDays(profile, kind).catch(() => new Set<string>());
  return build(profile.uid, kind, done);
};

/** Fills the past-days cache at idle (Home), so no win ever waits for the 120-day scan. */
export const warmCatStreaks = (profile: UserProfile): void => {
  for (const kind of CAT_KINDS) {
    if (readPast(profile.uid, kind)) continue;
    void fullDoneDays(profile, kind).then((done) => keepPast(profile.uid, kind, done)).catch(() => { /* offline: the win reads it */ });
  }
};

export const loadAllCatStreaks = async (profile: UserProfile): Promise<Record<CatKind, CatStreak>> => {
  const [workout, meal, steps] = await Promise.all(CAT_KINDS.map((k) => loadCatStreak(profile, k)));
  return { workout, meal, steps };
};
