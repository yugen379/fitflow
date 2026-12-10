/**
 * Friend streaks, client side. Every write goes through the callables in
 * functions/src/friendStreaks.ts (the rules refuse all client writes to
 * friendStreaks/{pairId}); the client only reads the pairs it is a member of.
 * The count, lastBothDay and per-day marks are written by the server when it
 * awards XP for a real action (functions/src/xp.ts).
 */
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import type { Unsubscribe } from 'firebase/firestore';

import { app } from '../lib/firebase';
import { db } from '../lib/firestore';
import { dayKey } from './retentionUtils';
import {
  FRIEND_STREAK_MAX, FriendStreakState, FriendStreakView, friendStreakView, normalizeState,
} from '../lib/friendStreakUtils';
import { t } from '../i18n/i18n';

export interface FriendCard { name: string; photoURL: string }

export interface FriendStreak {
  id: string;
  state: FriendStreakState;
  invitedBy: string;
  partnerUid: string;
  partner: FriendCard;
  /** What I see today on my own local day. */
  view: FriendStreakView;
}

const toFriendStreak = (id: string, d: Record<string, unknown>, me: string, today: string): FriendStreak | null => {
  const state = normalizeState(d);
  if (!state || !state.members.includes(me)) return null;
  const partnerUid = state.members.find((m) => m !== me) as string;
  const cards = (d.cards && typeof d.cards === 'object' ? d.cards : {}) as Record<string, Partial<FriendCard>>;
  const c = cards[partnerUid] || {};
  return {
    id,
    state,
    invitedBy: typeof d.invitedBy === 'string' ? d.invitedBy : '',
    partnerUid,
    partner: { name: typeof c.name === 'string' && c.name ? c.name : t('Athlete'), photoURL: typeof c.photoURL === 'string' ? c.photoURL : '' },
    view: friendStreakView(state, me, today),
  };
};

/**
 * Every pair I am in (active and pending), live. Filtered by status on the
 * client, so the query is a single array-contains and needs no composite index.
 */
export const watchFriendStreaks = (
  me: string,
  next: (list: FriendStreak[]) => void,
  onError?: (e: unknown) => void,
): Unsubscribe =>
  onSnapshot(
    query(collection(db, 'friendStreaks'), where('members', 'array-contains', me), limit(FRIEND_STREAK_MAX * 4)),
    (snap) => {
      const today = dayKey(new Date());
      next(snap.docs
        .map((d) => toFriendStreak(d.id, d.data(), me, today))
        .filter((x): x is FriendStreak => x !== null));
    },
    onError,
  );

// ── Callables ────────────────────────────────────────────────────────────────
const call = async <T>(name: string, data: unknown): Promise<T> => {
  const { getFunctions, httpsCallable } = await import('firebase/functions');
  const res = await httpsCallable(getFunctions(app), name, { timeout: 20_000 })(data);
  return res.data as T;
};

/** A message a person can act on, from a callable error. */
export const friendStreakErrorMessage = (e: unknown): string => {
  const err = e as { code?: string; message?: string };
  const code = String(err?.code || '').replace('functions/', '');
  if (code === 'unavailable' || code === 'internal' || code === 'deadline-exceeded') return t("Can't reach FitFlow right now. Try again.");
  if (code === 'unauthenticated') return t('Sign in again to use friend streaks.');
  if (code === 'already-exists') return t('You already have a streak or invite with this friend.');
  if (code === 'failed-precondition' && /follow/.test(String(err?.message))) return t('You both need to follow each other first.');
  if (code === 'failed-precondition' && /at most/.test(String(err?.message))) return t('You can have up to {n} friend streaks.', { n: FRIEND_STREAK_MAX });
  if (code === 'failed-precondition' && /already has/.test(String(err?.message))) return t('Your friend already has {n} friend streaks.', { n: FRIEND_STREAK_MAX });
  return t('Something went wrong. Try again.');
};

export const inviteFriendStreak = (friendUid: string) => call<{ pairId: string }>('inviteFriendStreak', { friendUid });
export const acceptFriendStreak = (pairId: string) => call<{ result: string }>('respondFriendStreak', { pairId, accept: true });
/** Decline an invite sent to me, or cancel one I sent. */
export const declineFriendStreak = (pairId: string) => call<{ result: string }>('respondFriendStreak', { pairId, accept: false });
export const endFriendStreak = (pairId: string) => call<{ result: string }>('endFriendStreak', { pairId });
