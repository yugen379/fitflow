/**
 * Friend quests: the reward. Server-authoritative and idempotent, the same
 * claim/ledger pattern as the daily quest chests (xp.ts claimQuestChestFor):
 *
 *   - the client names only WHICH quest; never an amount;
 *   - only one of the quest's two members may claim, and only for themselves;
 *   - the goal is re-checked from both members' real workouts in the quest
 *     week (the progress numbers on the quest doc are display only);
 *   - one ledger doc per member per quest, users/{uid}/xp_awards/friendquest_<questId>,
 *     so a second claim pays nothing and the league trigger counts it once.
 *
 * Creating a quest and reporting progress are client writes, checked field by
 * field in firestore.rules (match /friendQuests/{questId}).
 */
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { FieldPath, FieldValue } from "firebase-admin/firestore";
import { INTERACTIVE } from "./capacity";
import { db } from "./db";
import { levelFor } from "./xp";
import {
  FRIEND_QUEST_XP, isQuestMetric, questClaimOpen, questValueOf, questWeekRange,
} from "./friendQuestCore";

export interface FriendQuestClaim {
  awarded: number;
  points: number;
  level: number;
  /** Combined value the server counted. */
  total: number;
  goal: number;
  duplicate?: boolean;
  notDone?: boolean;
}

const QUEST_ID_RE = /^\d{4}-\d{2}-\d{2}_[A-Za-z0-9_-]{3,260}$/;

export const claimFriendQuestFor = async (uid: string, questId: string, nowMs = Date.now()): Promise<FriendQuestClaim> => {
  if (!QUEST_ID_RE.test(questId)) throw new HttpsError("invalid-argument", "Unknown quest");
  const questRef = db.doc(`friendQuests/${questId}`);
  const userRef = db.doc(`users/${uid}`);
  const ledgerRef = userRef.collection("xp_awards").doc(`friendquest_${questId}`);

  return db.runTransaction(async (tx) => {
    const [qs, us, ledger] = await Promise.all([tx.get(questRef), tx.get(userRef), tx.get(ledgerRef)]);
    const q = qs.data();
    if (!qs.exists || !q) throw new HttpsError("not-found", "Unknown quest");
    const members: string[] = Array.isArray(q.members) ? q.members.filter((m: unknown) => typeof m === "string") : [];
    if (members.length !== 2 || !members.includes(uid)) throw new HttpsError("permission-denied", "Not your quest");
    if (!us.exists) throw new HttpsError("not-found", "Profile not found");
    const points = Number(us.data()?.points) || 0;
    const goal = Number(q.goal) || 0;
    const range = questWeekRange(q.weekKey);
    if (!range || !isQuestMetric(q.metric) || goal <= 0) throw new HttpsError("failed-precondition", "Broken quest");

    if (ledger.exists) {
      return { awarded: 0, points, level: levelFor(points), total: goal, goal, duplicate: true };
    }
    if (!questClaimOpen(q.weekKey, nowMs)) throw new HttpsError("failed-precondition", "This quest has ended");

    // Both members' real workouts in the quest week (same query as the day facts in xp.ts).
    const snaps = await Promise.all(members.map((m) => tx.get(
      db.collection("workouts").where("userId", "==", m)
        .where("timestamp", ">=", new Date(range.start)).where("timestamp", "<", new Date(range.end)),
    )));
    const total = snaps.reduce((s, snap) =>
      s + questValueOf(q.metric, snap.docs.map((d) => Number(d.data().duration) || 0)), 0);
    if (total < goal) return { awarded: 0, points, level: levelFor(points), total, goal, notDone: true };

    const xp = FRIEND_QUEST_XP;
    tx.set(ledgerRef, { reason: "friendquest", refId: questId, xp, at: FieldValue.serverTimestamp() });
    const next = points + xp;
    tx.update(userRef, { points: next, level: levelFor(next) });
    tx.update(questRef, new FieldPath("claimed", uid), true);
    return { awarded: xp, points: next, level: levelFor(next), total, goal };
  });
};

export const claimFriendQuest = onCall(INTERACTIVE, async (request): Promise<FriendQuestClaim> => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required");
  const questId = (request.data || {}).questId;
  if (typeof questId !== "string") throw new HttpsError("invalid-argument", "Unknown quest");
  return claimFriendQuestFor(uid, questId);
});
