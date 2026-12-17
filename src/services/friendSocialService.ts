/**
 * Kudos and friend quests, client side. Built on the friend streak pair
 * (friendStreaks/{pairId}), the app's one friend relation: a friend is the
 * other member of an ACTIVE pair.
 *
 *   Kudos:  workouts/{workoutId}/kudos/{myUid}  { uid, at }   (rules: friends only, never the owner, one each)
 *   Quests: friendQuests/{weekKey}_{pairId}                    (rules: the two members; own progress only)
 *   Reward: the claimFriendQuest callable (server recounts real workouts; pays each member once)
 *
 * A friend's recent workouts come from the pair doc (`workouts.{uid}`), which
 * only the server writes (functions/src/friendWorkouts.ts).
 */
import {
  Timestamp, collection, deleteDoc, doc, getDocs, limit, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';
import type { Unsubscribe } from 'firebase/firestore';

import { app } from '../lib/firebase';
import { db } from '../lib/firestore';
import { t } from '../i18n/i18n';
import {
  FriendWorkout, QuestMetric, isQuestMetric, questIdOf, questValueOf, questWeekKey, questWeekRange,
} from '../lib/friendQuestUtils';

export interface FriendPair {
  pairId: string;
  partnerUid: string;
  partnerName: string;
  partnerPhoto: string;
  myName: string;
  /** Newest first. */
  partnerWorkouts: FriendWorkout[];
  myWorkouts: FriendWorkout[];
}

export interface FriendQuest {
  id: string;
  pairId: string;
  members: string[];
  weekKey: string;
  metric: QuestMetric;
  goal: number;
  createdBy: string;
  progress: Record<string, number>;
  claimed: Record<string, boolean>;
}

export interface Kudos { uid: string }

const workoutsOf = (v: unknown): FriendWorkout[] =>
  (Array.isArray(v) ? v : [])
    .filter((w) => w && typeof w.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(w.id))
    .map((w) => ({ id: w.id, type: String(w.type || 'Workout').slice(0, 40), minutes: Number(w.minutes) || 0, at: Number(w.at) || 0 }));

/** My ACTIVE friend pairs, with their recent workouts, live. */
export const watchFriendPairs = (me: string, next: (pairs: FriendPair[]) => void, onError?: (e: unknown) => void): Unsubscribe =>
  onSnapshot(
    query(collection(db, 'friendStreaks'), where('members', 'array-contains', me), limit(20)),
    (snap) => {
      const out: FriendPair[] = [];
      for (const d of snap.docs) {
        const x = d.data();
        if (x.status !== 'active' || !Array.isArray(x.members) || x.members.length !== 2) continue;
        const partnerUid = x.members.find((m: string) => m !== me);
        if (!partnerUid) continue;
        const cards = (x.cards && typeof x.cards === 'object' ? x.cards : {}) as Record<string, { name?: string; photoURL?: string }>;
        const w = (x.workouts && typeof x.workouts === 'object' ? x.workouts : {}) as Record<string, unknown>;
        out.push({
          pairId: d.id,
          partnerUid,
          partnerName: cards[partnerUid]?.name || t('Athlete'),
          partnerPhoto: cards[partnerUid]?.photoURL || '',
          myName: cards[me]?.name || t('Athlete'),
          partnerWorkouts: workoutsOf(w[partnerUid]),
          myWorkouts: workoutsOf(w[me]),
        });
      }
      next(out);
    },
    onError,
  );

const toQuest = (id: string, x: Record<string, unknown>): FriendQuest | null => {
  if (!Array.isArray(x.members) || x.members.length !== 2 || !isQuestMetric(x.metric)) return null;
  const progress: Record<string, number> = {};
  const p = (x.progress && typeof x.progress === 'object' ? x.progress : {}) as Record<string, unknown>;
  for (const m of x.members as string[]) progress[m] = Math.max(0, Number(p[m]) || 0);
  const c = (x.claimed && typeof x.claimed === 'object' ? x.claimed : {}) as Record<string, unknown>;
  return {
    id,
    pairId: String(x.pairId || ''),
    members: x.members as string[],
    weekKey: String(x.weekKey || ''),
    metric: x.metric,
    goal: Number(x.goal) || 0,
    createdBy: String(x.createdBy || ''),
    progress,
    claimed: Object.fromEntries((x.members as string[]).map((m) => [m, c[m] === true])),
  };
};

/** Every quest I am in (current and recent weeks), live. */
export const watchMyQuests = (me: string, next: (q: FriendQuest[]) => void, onError?: (e: unknown) => void): Unsubscribe =>
  onSnapshot(
    query(collection(db, 'friendQuests'), where('members', 'array-contains', me), limit(40)),
    (snap) => next(snap.docs.map((d) => toQuest(d.id, d.data())).filter((q): q is FriendQuest => q !== null)),
    onError,
  );

/** Who gave kudos on one workout, live. */
export const watchKudos = (workoutId: string, next: (k: Kudos[]) => void, onError?: (e: unknown) => void): Unsubscribe =>
  onSnapshot(
    collection(db, 'workouts', workoutId, 'kudos'),
    (snap) => next(snap.docs.map((d) => ({ uid: d.id }))),
    onError,
  );

export const giveKudos = (workoutId: string, me: string) =>
  setDoc(doc(db, 'workouts', workoutId, 'kudos', me), { uid: me, at: serverTimestamp() });
export const undoKudos = (workoutId: string, me: string) =>
  deleteDoc(doc(db, 'workouts', workoutId, 'kudos', me));

/** My value for a quest week, from my own workouts (count, or whole minutes). */
export const measureMyQuestWeek = async (me: string, metric: QuestMetric, weekKey: string): Promise<number> => {
  const r = questWeekRange(weekKey);
  if (!r) return 0;
  const snap = await getDocs(query(
    collection(db, 'workouts'),
    where('userId', '==', me),
    where('timestamp', '>=', Timestamp.fromMillis(r.start)),
    where('timestamp', '<', Timestamp.fromMillis(r.end)),
  ));
  return questValueOf(metric, snap.docs.map((d) => Number(d.data().duration) || 0));
};

const sorted = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

/** Start this week's quest with a friend. The rules refuse a second one for the same pair and week. */
export const startFriendQuest = async (me: string, partnerUid: string, metric: QuestMetric, goal: number, nowMs = Date.now()) => {
  const members = sorted(me, partnerUid);
  const pairId = `${members[0]}_${members[1]}`;
  const weekKey = questWeekKey(nowMs);
  const mine = await measureMyQuestWeek(me, metric, weekKey).catch(() => 0);
  const id = questIdOf(weekKey, pairId);
  await setDoc(doc(db, 'friendQuests', id), {
    members, pairId, weekKey, metric, goal, createdBy: me,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    progress: { [me]: mine },
  });
  return id;
};

/** Report my own progress on a current quest, skipping the write when nothing changed. */
export const publishQuestProgress = async (me: string, q: FriendQuest): Promise<number> => {
  const v = await measureMyQuestWeek(me, q.metric, q.weekKey);
  if (q.progress[me] === v) return v;
  await updateDoc(doc(db, 'friendQuests', q.id), { [`progress.${me}`]: v, updatedAt: serverTimestamp() });
  return v;
};

export interface FriendQuestClaim {
  awarded: number; points: number; level: number; total: number; goal: number; duplicate?: boolean; notDone?: boolean;
}

export const claimFriendQuest = async (questId: string): Promise<FriendQuestClaim> => {
  const { getFunctions, httpsCallable } = await import('firebase/functions');
  const res = await httpsCallable(getFunctions(app), 'claimFriendQuest', { timeout: 20_000 })({ questId });
  return res.data as FriendQuestClaim;
};

/** A message a person can act on, from a Firestore or callable error. */
export const friendSocialErrorMessage = (e: unknown): string => {
  const code = String((e as { code?: string })?.code || '').replace('functions/', '');
  if (code === 'unavailable' || code === 'internal' || code === 'deadline-exceeded') return t("Can't reach FitFlow right now. Try again.");
  if (code === 'permission-denied') return t('Only friends with an active friend streak can do that.');
  if (code === 'failed-precondition') return t('This quest has ended.');
  return t('Something went wrong. Try again.');
};
