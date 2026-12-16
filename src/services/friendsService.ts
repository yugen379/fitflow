/**
 * Friends, client side. Builds on what already exists:
 *  - the follow graph (src/services/followService.ts: users/{uid}/following and
 *    users/{uid}/followers), where a friend = a mutual follow;
 *  - public_profiles/{uid} for a name and photo (server-written mirror);
 *  - friend streaks (friendStreakService) for the shared streak invite.
 *
 * New here, both owner-written and checked by firestore.rules:
 *  - users/{me}/friend_status/current: what my friends may see of me (my
 *    streak and today's mission progress), plus my friend code. Readable by a
 *    user only while we follow each other, neither blocked the other, and
 *    share is true.
 *  - friend_codes/{CODE} -> { uid }: how a typed code or an invite link finds
 *    me. Read by id only; the collection cannot be listed, so codes cannot be
 *    harvested.
 */
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import type { Unsubscribe } from 'firebase/firestore';
import { db } from '../lib/firestore';
import {
  FRIEND_CODE_RE, FriendStatus, buildMyStatus, makeFriendCode, normalizeFriendCode, normalizeFriendStatus,
} from '../lib/friendsUtils';

const statusRef = (uid: string) => doc(db, `users/${uid}/friend_status`, 'current');

export interface PublicCard { uid: string; name: string; photoURL: string }

/** Name and photo of anyone, from the public mirror. Never throws. */
export const getPublicCard = async (uid: string): Promise<PublicCard> => {
  try {
    const s = await getDoc(doc(db, 'public_profiles', uid));
    const d = (s.data() || {}) as Record<string, unknown>;
    return {
      uid,
      name: typeof d.displayName === 'string' && d.displayName ? d.displayName : '',
      photoURL: typeof d.photoURL === 'string' ? d.photoURL : '',
    };
  } catch {
    return { uid, name: '', photoURL: '' };
  }
};

/** My own status doc (owner read), or null when there is none yet. */
export const getMyStatus = async (me: string): Promise<FriendStatus | null> => {
  const s = await getDoc(statusRef(me));
  return s.exists() ? normalizeFriendStatus(s.data()) : null;
};

/**
 * A friend's status, live. `next(null)` when it is not readable: they keep it
 * private, we are not (or no longer) mutual friends, a block, or no doc yet.
 * The rules refuse all of those the same way, which is the point.
 */
export const watchFriendStatus = (uid: string, next: (s: FriendStatus | null) => void): Unsubscribe => {
  // A refused listener never recovers. Right after "Follow back" the friend
  // row appears from the LOCAL write before the server has the edge, so the
  // first listen is refused; listen again a few times before settling on
  // "private" (measured: proof:friends showed "–" for a sharing friend).
  let stopped = false;
  let unsub: Unsubscribe = () => {};
  let timer: number | undefined;
  const listen = (attempt: number) => {
    unsub = onSnapshot(statusRef(uid), (s) => next(s.exists() ? normalizeFriendStatus(s.data()) : null), () => {
      next(null);
      if (!stopped && attempt < 3) timer = window.setTimeout(() => { if (!stopped) listen(attempt + 1); }, 1500 * (attempt + 1));
    });
  };
  listen(0);
  return () => { stopped = true; if (timer) window.clearTimeout(timer); unsub(); };
};

export interface MyNumbers { streak: number; day: string; missionDone?: number | null; missionTotal?: number | null }

const lastKey = (uid: string) => `ff_friend_status_${uid}`;

/**
 * Publish what my friends see. Called by Home when the streak or today's
 * mission changes; writes only when the payload actually differs from the last
 * one written from this device, so a re-render costs nothing.
 */
export const publishMyStatus = async (me: string, share: boolean, n: MyNumbers, code?: string | null): Promise<void> => {
  const payload = buildMyStatus({ share, ...n, code: code ?? undefined });
  const sig = JSON.stringify(payload);
  let prev = '';
  try { prev = localStorage.getItem(lastKey(me)) || ''; } catch { /* private mode */ }
  if (prev === sig) return;
  // merge keeps the code that ensureMyFriendCode wrote; numbers are replaced
  // field by field, and sharing off deletes them (see below).
  const existing = await getDoc(statusRef(me)).catch(() => null);
  const keepCode = existing?.exists() ? (existing.data() as Record<string, unknown>).code : undefined;
  const full = { ...payload, ...(typeof keepCode === 'string' && FRIEND_CODE_RE.test(keepCode) && !payload.code ? { code: keepCode } : {}), updatedAt: serverTimestamp() };
  // A full set, not a merge: turning sharing off must REMOVE the numbers, and
  // a merge would leave yesterday's streak sitting in the document.
  await setDoc(statusRef(me), full);
  try { localStorage.setItem(lastKey(me), sig); } catch { /* private mode */ }
};

/** Today's mission numbers Home last published from this device, if any. */
export const lastPublishedMission = (me: string, day: string): { missionDone: number; missionTotal: number } | null => {
  try {
    const p = JSON.parse(localStorage.getItem(lastKey(me)) || 'null') as Record<string, unknown> | null;
    if (p && p.day === day && typeof p.missionDone === 'number' && typeof p.missionTotal === 'number') {
      return { missionDone: p.missionDone, missionTotal: p.missionTotal };
    }
  } catch { /* private mode or junk */ }
  return null;
};

/** Forget the "already written" marker (after a sharing change). */
const clearPublished = (me: string) => { try { localStorage.removeItem(lastKey(me)); } catch { /* private mode */ } };

/**
 * My friend code; creates one the first time. The code doc and my status doc
 * are written in ONE batch, so a code never exists without me knowing it. A
 * collision (someone already holds the code) is refused by the rules and we
 * try a new one.
 */
export const ensureMyFriendCode = async (me: string, share: boolean, n: MyNumbers): Promise<string> => {
  const mine = await getMyStatus(me).catch(() => null);
  if (mine?.code) return mine.code;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = makeFriendCode();
    const b = writeBatch(db);
    b.set(doc(db, 'friend_codes', code), { uid: me, createdAt: serverTimestamp() });
    b.set(statusRef(me), { ...buildMyStatus({ share, ...n, code }), updatedAt: serverTimestamp() });
    try {
      await b.commit();
      clearPublished(me);
      return code;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr ?? new Error('could not create a friend code');
};

/** A typed code or pasted link -> the person it belongs to, or null. */
export const resolveFriendCode = async (raw: string): Promise<PublicCard | null> => {
  const code = normalizeFriendCode(raw);
  if (!code) return null;
  const s = await getDoc(doc(db, 'friend_codes', code));
  const uid = s.exists() ? (s.data() as Record<string, unknown>).uid : null;
  if (typeof uid !== 'string' || !uid) return null;
  return getPublicCard(uid);
};

/**
 * "Show my streak to friends". Stored on my profile (so the public leaderboard
 * mirror honours it too: functions/src/index.ts publicViewOf) and applied to my
 * friend status at once.
 */
export const setShareStreak = async (me: string, share: boolean, n: MyNumbers): Promise<void> => {
  await updateDoc(doc(db, 'users', me), { shareStreak: share, updatedAt: serverTimestamp() });
  clearPublished(me);
  await publishMyStatus(me, share, n);
};
