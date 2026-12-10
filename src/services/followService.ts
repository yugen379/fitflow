/**
 * Follow graph, client side. The rules and account deletion have supported
 * users/{uid}/following/{other} and users/{other}/followers/{uid} for a long
 * time, but nothing in the app wrote them. Friend streaks need a MUTUAL follow,
 * so this is the minimal writer: one edge on each side, same shape both ways.
 *
 * Rules (firestore.rules): `following` is created/deleted by its owner;
 * `followers/{me}` under the other user is written by me (the follower).
 */
import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, writeBatch } from 'firebase/firestore';
import type { Unsubscribe } from 'firebase/firestore';
import { db } from '../lib/firestore';

export const followUser = async (me: string, other: string): Promise<void> => {
  if (!me || !other || me === other) return;
  const b = writeBatch(db);
  b.set(doc(db, `users/${me}/following`, other), { userId: other, createdAt: serverTimestamp() });
  b.set(doc(db, `users/${other}/followers`, me), { userId: me, createdAt: serverTimestamp() });
  await b.commit();
};

export const unfollowUser = async (me: string, other: string): Promise<void> => {
  if (!me || !other || me === other) return;
  await Promise.all([
    deleteDoc(doc(db, `users/${me}/following`, other)),
    deleteDoc(doc(db, `users/${other}/followers`, me)),
  ]);
};

export interface FollowGraph { following: Set<string>; followers: Set<string> }

/** Who I follow and who follows me, live. Mutual = in both. */
export const watchFollowGraph = (
  me: string,
  next: (g: FollowGraph) => void,
  onError?: (e: unknown) => void,
): Unsubscribe => {
  let following = new Set<string>();
  let followers = new Set<string>();
  const emit = () => next({ following, followers });
  const a = onSnapshot(collection(db, `users/${me}/following`), (s) => {
    following = new Set(s.docs.map((d) => d.id)); emit();
  }, onError);
  const b = onSnapshot(collection(db, `users/${me}/followers`), (s) => {
    followers = new Set(s.docs.map((d) => d.id)); emit();
  }, onError);
  return () => { a(); b(); };
};
