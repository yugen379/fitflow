/**
 * Friend workouts: what a friend can give kudos on.
 *
 * Workouts are owner-only documents, so a friend cannot list them. When the
 * awardXp callable has checked that a workout is real and the caller's, this
 * copies a small public face of it (id, type, minutes, time) onto every ACTIVE
 * friend streak pair the caller is in: friendStreaks/{pairId}.workouts.{uid},
 * newest three. Both members already read that doc; nobody else can. Server
 * only, like the rest of the pair doc (firestore.rules refuses client writes).
 *
 * Kudos themselves are client writes, one doc per giver:
 * workouts/{workoutId}/kudos/{giverUid}, checked by the rules (a friend of the
 * workout's owner, never the owner, one per giver, undo = delete).
 */
import { FieldPath, FieldValue } from "firebase-admin/firestore";
import { db } from "./db";
import { FriendWorkout, pushFriendWorkout } from "./friendQuestCore";

const cleanType = (v: unknown): string => {
  // eslint-disable-next-line no-control-regex
  const s = typeof v === "string" ? v.replace(/[<>\u0000-\u001f]/g, "").trim() : "";
  return (s || "Workout").slice(0, 40);
};

/** Copy one checked workout onto the caller's active pairs. Never throws for one pair. */
export const noteFriendWorkout = async (uid: string, workoutId: string): Promise<number> => {
  const w = await db.doc(`workouts/${workoutId}`).get();
  const d = w.data();
  if (!w.exists || d?.userId !== uid) return 0;
  const at = typeof d?.timestamp?.toMillis === "function" ? d.timestamp.toMillis() : Date.now();
  const entry: FriendWorkout = {
    id: workoutId,
    type: cleanType(d?.type),
    minutes: Math.max(0, Math.min(600, Math.round(Number(d?.duration) || 0))),
    at,
  };
  const pairs = await db.collection("friendStreaks").where("members", "array-contains", uid).limit(20).get();
  let n = 0;
  for (const p of pairs.docs) {
    if (p.data().status !== "active") continue;
    try {
      await db.runTransaction(async (tx) => {
        const s = await tx.get(p.ref);
        if (!s.exists || s.data()?.status !== "active") return;
        const list = (s.data()?.workouts || {})[uid];
        tx.update(p.ref, new FieldPath("workouts", uid), pushFriendWorkout(list, entry), "updatedAt", FieldValue.serverTimestamp());
      });
      n++;
    } catch (e) {
      console.error("friend workout note failed", p.id, e);
    }
  }
  return n;
};
