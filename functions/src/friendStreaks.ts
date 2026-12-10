/**
 * Friend streaks: two mutual follows keep one shared count alive. It grows on
 * each local day on which both of them did something (see friendStreakCore.ts
 * for the day and pause rules).
 *
 * Every write goes through this file; the rules refuse ALL client writes to
 * friendStreaks/{pairId}. Same reasoning as squads.ts:
 *   - "at most 5 active streaks" is a count, and rules cannot count;
 *   - two accepts racing past the cap need a transaction;
 *   - "not blocked either way AND following each other" needs four documents,
 *     two of them in the OTHER user's private subcollections;
 *   - count / lastBothDay / todayDone must only move when the server has seen
 *     a real action (the awardXp path, which checks the record is the caller's).
 *
 * Data: friendStreaks/{pairId}   pairId = sorted uids joined by '_'
 *   members [a, b] (sorted), status 'pending' | 'active', invitedBy, invitedAt,
 *   cards {uid: {name, photoURL}}, count, lastBothDay, todayDone {uid: day},
 *   recentDays {uid: [day, ...]}, startedAt, updatedAt
 * Declining, cancelling or ending deletes the doc, so the pair can start again.
 */
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { FieldValue, Transaction } from "firebase-admin/firestore";
import { INTERACTIVE } from "./capacity";
import { db } from "./db";
import {
  FRIEND_STREAK_MAX, canAccept, canInvite, cleanName, cleanPhoto, isValidUid, localDayKey,
  markActed, membersOf, normalizeState, pairIdOf, startedState,
} from "./friendStreakCore";

const COL = "friendStreaks";

const requireUid = (request: { auth?: { uid: string } }): string => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required");
  return uid;
};

const pairIdArg = (v: unknown): string => {
  if (typeof v !== "string" || v.length > 260 || !/^[A-Za-z0-9_-]+$/.test(v)) {
    throw new HttpsError("invalid-argument", "Unknown friend streak");
  }
  return v;
};

/** Name + photo only; the rest of the profile never leaves the server. */
const card = async (uid: string) => {
  const pub = await db.doc(`public_profiles/${uid}`).get();
  let d = pub.exists ? pub.data() : undefined;
  if (!d) d = (await db.doc(`users/${uid}`).get()).data();
  return { name: cleanName(d?.displayName), photoURL: cleanPhoto(d?.photoURL) };
};

const mineQuery = (uid: string) =>
  db.collection(COL).where("members", "array-contains", uid).limit(FRIEND_STREAK_MAX * 4);

/** Active streaks, and active + pending-sent, for one user, inside a transaction. */
const usage = async (tx: Transaction, uid: string) => {
  const snap = await tx.get(mineQuery(uid));
  let active = 0, used = 0;
  for (const d of snap.docs) {
    const x = d.data();
    if (x.status === "active") { active++; used++; } else if (x.invitedBy === uid) used++;
  }
  return { active, used };
};

const relation = async (tx: Transaction, a: string, b: string) => {
  const [ab, ba, blockAB, blockBA] = await Promise.all([
    tx.get(db.doc(`users/${a}/following/${b}`)),
    tx.get(db.doc(`users/${b}/following/${a}`)),
    tx.get(db.doc(`users/${a}/blocks/${b}`)),
    tx.get(db.doc(`users/${b}/blocks/${a}`)),
  ]);
  return { aFollowsB: ab.exists, bFollowsA: ba.exists, blocked: blockAB.exists || blockBA.exists };
};

const REFUSAL_TEXT: Record<string, [string, string]> = {
  "bad-request": ["invalid-argument", "Pick a friend to invite"],
  "not-mutual": ["failed-precondition", "You both need to follow each other first"],
  "blocked": ["failed-precondition", "You can't start a streak with this person"],
  "limit-me": ["failed-precondition", `You can have at most ${FRIEND_STREAK_MAX} friend streaks`],
  "limit-them": ["failed-precondition", `Your friend already has ${FRIEND_STREAK_MAX} friend streaks`],
  "exists": ["already-exists", "You already have a streak or invite with this friend"],
  "not-invitee": ["permission-denied", "Only the invited friend can accept"],
  "not-pending": ["failed-precondition", "This invite is no longer open"],
};
const refuse = (reason: string): never => {
  const [code, text] = REFUSAL_TEXT[reason] || ["failed-precondition", "Not possible right now"];
  throw new HttpsError(code as "failed-precondition", text);
};

// ── invite ───────────────────────────────────────────────────────────────────
export const inviteFriendStreak = onCall(INTERACTIVE, async (request) => {
  const uid = requireUid(request);
  const friend = (request.data as Record<string, unknown> | null)?.friendUid;
  const members = membersOf(uid, friend);
  if (!members || !isValidUid(friend)) return refuse("bad-request");
  const pairId = pairIdOf(uid, friend) as string;
  const ref = db.doc(`${COL}/${pairId}`);
  const cards = { [uid]: await card(uid), [friend]: await card(friend) };

  await db.runTransaction(async (tx) => {
    const [pair, rel, me, them] = await Promise.all([
      tx.get(ref), relation(tx, uid, friend), usage(tx, uid), usage(tx, friend),
    ]);
    const verdict = canInvite({
      inviter: uid, invitee: friend,
      inviterFollowsInvitee: rel.aFollowsB, inviteeFollowsInviter: rel.bFollowsA,
      blocked: rel.blocked, inviterUsed: me.used, inviteeActive: them.active, pairExists: pair.exists,
    });
    if (!verdict.ok) refuse(verdict.reason);
    tx.create(ref, {
      members, status: "pending", invitedBy: uid, invitedAt: FieldValue.serverTimestamp(),
      cards, count: 0, lastBothDay: null, todayDone: {}, recentDays: {},
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return { pairId };
});

// ── accept / decline ─────────────────────────────────────────────────────────
export const respondFriendStreak = onCall(INTERACTIVE, async (request) => {
  const uid = requireUid(request);
  const data = (request.data || {}) as Record<string, unknown>;
  const pairId = pairIdArg(data.pairId);
  const ref = db.doc(`${COL}/${pairId}`);

  if (data.accept !== true) {
    // Decline (the invitee) or cancel (the inviter): only while pending.
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const x = s.data();
      if (!s.exists || !Array.isArray(x?.members) || !x!.members.includes(uid)) refuse("not-invitee");
      if (x!.status !== "pending") refuse("not-pending");
      tx.delete(ref);
    });
    return { result: "declined" };
  }

  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const x = s.data();
    if (!s.exists || !Array.isArray(x?.members) || !x!.members.includes(uid)) return refuse("not-invitee");
    const inviter = String(x!.invitedBy || "");
    if (!x!.members.includes(inviter)) return refuse("not-invitee");
    const [rel, me, them] = await Promise.all([relation(tx, uid, inviter), usage(tx, uid), usage(tx, inviter)]);
    const verdict = canAccept({
      actor: uid, status: x!.status === "active" ? "active" : "pending", invitedBy: inviter, members: x!.members,
      mutual: rel.aFollowsB && rel.bFollowsA, blocked: rel.blocked,
      actorActive: me.active, inviterActive: them.active,
    });
    if (!verdict.ok) return refuse(verdict.reason);
    const fresh = startedState(x!.members);
    tx.update(ref, {
      status: "active", count: fresh.count, lastBothDay: fresh.lastBothDay,
      todayDone: fresh.todayDone, recentDays: fresh.recentDays,
      startedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
    return { result: "accepted", pairId };
  });
});

// ── end ──────────────────────────────────────────────────────────────────────
export const endFriendStreak = onCall(INTERACTIVE, async (request) => {
  const uid = requireUid(request);
  const pairId = pairIdArg((request.data as Record<string, unknown> | null)?.pairId);
  const ref = db.doc(`${COL}/${pairId}`);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || !Array.isArray(s.data()?.members) || !s.data()!.members.includes(uid)) {
      throw new HttpsError("not-found", "Unknown friend streak");
    }
    tx.delete(ref);
  });
  return { result: "ended" };
});

// ── activity marks (server only) ─────────────────────────────────────────────
/**
 * `uid` just did something that earns XP. Mark today (their local day) on
 * every active friend streak they are in. Idempotent per day: a second meal
 * the same day finds the day already marked and writes nothing.
 * Called from the awardXp callable after the award; never throws there.
 */
export const markFriendStreaksActed = async (uid: string, nowMs = Date.now()): Promise<number> => {
  const snap = await mineQuery(uid).get();
  const active = snap.docs.filter((d) => d.data().status === "active");
  if (!active.length) return 0;
  const user = await db.doc(`users/${uid}`).get();
  const day = localDayKey(nowMs, user.data()?.tzOffsetHours);
  let bumped = 0;
  for (const d of active) {
    const pre = normalizeState(d.data());
    if (!pre || (pre.recentDays[uid] || []).includes(day)) continue;
    try {
      await db.runTransaction(async (tx) => {
        const s = await tx.get(d.ref);
        const state = normalizeState(s.data());
        if (!state) return;
        const r = markActed(state, uid, day);
        if (!r.changed) return;
        tx.update(d.ref, {
          count: r.state.count,
          lastBothDay: r.state.lastBothDay,
          [`todayDone.${uid}`]: r.state.todayDone[uid],
          [`recentDays.${uid}`]: r.state.recentDays[uid],
          updatedAt: FieldValue.serverTimestamp(),
        });
        if (r.bumped) bumped++;
      });
    } catch (e) {
      // One pair failing must not stop the others.
      console.error("friend streak mark failed", d.id, e);
    }
  }
  return bumped;
};

/** Account deletion: every friend streak and invite the user is in goes. */
export const removeUserFromAllFriendStreaks = async (uid: string): Promise<void> => {
  const snap = await db.collection(COL).where("members", "array-contains", uid).get();
  for (let i = 0; i < snap.docs.length; i += 450) {
    const b = db.batch();
    snap.docs.slice(i, i + 450).forEach((d) => b.delete(d.ref));
    await b.commit();
  }
};
