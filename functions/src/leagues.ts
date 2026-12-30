/**
 * Weekly leagues (Duolingo-style divisions with promotion and demotion).
 *
 * League points are the XP a user earns in a UTC week. They are written ONLY
 * here, with the Admin SDK; the rules refuse every client write to league data.
 *
 * How points arrive: awardXp (xp.ts) writes one ledger doc per award,
 * users/{uid}/xp_awards/{key} {reason, refId, xp, day, at}. A trigger on that
 * ledger adds the XP to the user's group for the week of `at`. xp.ts itself is
 * untouched, so a league problem can never fail or slow an XP award.
 *
 * Triggers are delivered at least once, so the trigger marks the ledger doc
 * (`league: <groupId>`) in the same transaction that adds the points and skips
 * a ledger doc that is already marked.
 *
 * Data:
 *   league_groups/{week}_{division}_{n}          {week, division, index, size, settled}
 *   league_groups/{gid}/members/{uid}            {uid, name, photoURL, points, reachedAt, joinedAt}
 *   league_status/{uid}                          {division, week, groupId, lastResult}  (owner reads)
 *   league_cursor/{week}_{division}              {index, count}  (server only, no client rule)
 *
 * The Monday race: the rollover runs at 00:05 UTC, but someone in Kuala Lumpur
 * can earn XP at 08:01 local, before it. Joining a new week therefore settles
 * the user's previous group first (settleGroup is idempotent), so their
 * division for the new week is always the settled one.
 */
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { DocumentReference, FieldValue } from "firebase-admin/firestore";
import { SCHEDULED_JOB, USER_TRIGGER } from "./capacity";
import { db, DATABASE_ID } from "./db";
import { cleanDisplayName, cleanPhotoURL } from "./squadCore";
import {
  Division, addWeeks, groupIdFor, isDivision, leaguePointsFor, leagueWeekKey, nextSlot, settle,
} from "./leagueCore";

/**
 * Region of the named Firestore database. A v2 Firestore trigger must run in
 * the database's region; see DATABASE_REGION in index.ts for the full story
 * (not imported from there: index.ts re-exports this file).
 */
const DATABASE_REGION = "asia-southeast1";

/** How many past weeks the rollover sweeps for groups a failed run left open. */
const CATCH_UP_WEEKS = 4;

const statusRef = (uid: string) => db.doc(`league_status/${uid}`);
const groupRef = (gid: string) => db.doc(`league_groups/${gid}`);

/** Name and photo only, from the public mirror (never the private user doc fields). */
const memberCard = async (uid: string): Promise<{ name: string; photoURL: string }> => {
  const pub = await db.doc(`public_profiles/${uid}`).get();
  let d = pub.exists ? pub.data() : undefined;
  if (!d) d = (await db.doc(`users/${uid}`).get()).data();
  return { name: cleanDisplayName(d?.displayName), photoURL: cleanPhotoURL(d?.photoURL) };
};

// ── Settling one group ───────────────────────────────────────────────────────
/**
 * Close a group: rank it, and write each member's result and next division.
 * Idempotent: a settled group is left alone. Returns members settled.
 */
export const settleGroup = async (gid: string): Promise<number> =>
  db.runTransaction(async (tx) => {
    const gRef = groupRef(gid);
    const g = await tx.get(gRef);
    if (!g.exists || g.data()?.settled === true) return 0;
    const gd = g.data() as Record<string, unknown>;
    const division: Division = isDivision(gd.division) ? gd.division : "bronze";
    const week = String(gd.week || "");
    const members = await tx.get(gRef.collection("members"));
    const { activeCount, results } = settle(division, members.docs.map((d) => ({
      uid: d.id, points: Number(d.data().points) || 0, reachedAt: Number(d.data().reachedAt) || 0,
    })));
    for (const r of results) {
      tx.set(statusRef(r.uid), {
        division: r.newDivision,
        lastResult: {
          week, groupId: gid, division: r.division, newDivision: r.newDivision,
          rank: r.rank, points: r.points, outcome: r.outcome, groupSize: activeCount,
        },
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }
    tx.update(gRef, { settled: true, activeCount, settledAt: FieldValue.serverTimestamp() });
    return results.length;
  });

// ── Adding points ────────────────────────────────────────────────────────────
export type AddResult = "added" | "joined" | "duplicate" | "late" | "skipped";

/**
 * Add one ledger entry's XP to the user's league group for the week of `atMs`.
 * Shared by the trigger and the proof harness.
 */
export const addLeaguePoints = async (
  uid: string, ledgerRef: DocumentReference, xpRaw: unknown, atMs: number, now: number = Date.now(),
): Promise<AddResult> => {
  const xp = leaguePointsFor(xpRaw);
  if (xp <= 0) return "skipped";
  const week = leagueWeekKey(atMs);

  // Settle last week's group first if the rollover has not got to it yet.
  const before = (await statusRef(uid).get()).data();
  if (before?.groupId && typeof before.week === "string" && before.week < week) {
    await settleGroup(String(before.groupId));
  }
  const card = await memberCard(uid);

  return db.runTransaction(async (tx): Promise<AddResult> => {
    // ── reads ──
    const ledger = await tx.get(ledgerRef);
    if (!ledger.exists || ledger.data()?.league) return "duplicate";
    const st = (await tx.get(statusRef(uid))).data() || {};
    const stWeek = typeof st.week === "string" ? st.week : "";

    // An award from a week this user has already moved past (a very late
    // trigger): the ledger keeps it, the league does not.
    if (stWeek && stWeek > week) {
      tx.update(ledgerRef, { league: "late" });
      return "late";
    }

    if (stWeek === week && st.groupId) {
      const gid = String(st.groupId);
      const g = await tx.get(groupRef(gid));
      const mRef = groupRef(gid).collection("members").doc(uid);
      const m = await tx.get(mRef);
      if (!g.exists || g.data()?.settled === true) {
        tx.update(ledgerRef, { league: "late" });
        return "late";
      }
      const prev = m.data() || {};
      tx.set(mRef, {
        uid, name: card.name, photoURL: card.photoURL,
        points: (Number(prev.points) || 0) + xp,
        // Out-of-order triggers: "reached" is the latest award time, never earlier.
        reachedAt: Math.max(Number(prev.reachedAt) || 0, atMs),
        joinedAt: Number(prev.joinedAt) || now,
      });
      tx.update(ledgerRef, { league: gid });
      return "added";
    }

    // First XP of this week: the previous group must be settled by now (done
    // above). If it still is not, fail (logged, ledger left unmarked) rather
    // than place the user in last week's division.
    if (st.groupId && stWeek && stWeek < week) {
      const prevGroup = await tx.get(groupRef(String(st.groupId)));
      if (prevGroup.exists && prevGroup.data()?.settled !== true) {
        throw new Error(`league: previous group ${st.groupId} not settled`);
      }
    }
    const division: Division = isDivision(st.division) ? st.division : "bronze";
    const cursorRef = db.doc(`league_cursor/${week}_${division}`);
    const slot = nextSlot((await tx.get(cursorRef)).data());
    const gid = groupIdFor(week, division, slot.index);

    // ── writes ──
    tx.set(cursorRef, { index: slot.index, count: slot.count, updatedAt: FieldValue.serverTimestamp() });
    tx.set(groupRef(gid), {
      week, division, index: slot.index, settled: false,
      size: FieldValue.increment(1),
      ...(slot.isNew ? { createdAt: FieldValue.serverTimestamp() } : {}),
    }, { merge: true });
    tx.set(groupRef(gid).collection("members").doc(uid), {
      uid, name: card.name, photoURL: card.photoURL, points: xp, reachedAt: atMs, joinedAt: now,
    });
    tx.set(statusRef(uid), {
      division, week, groupId: gid, updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    tx.update(ledgerRef, { league: gid });
    return "joined";
  });
};

/** A failed award is retried by the platform until it is this old. */
export const LEAGUE_RETRY_MS = 60 * 60_000;

export const onXpAwardedLeague = onDocumentCreated(
  {
    ...USER_TRIGGER,
    document: "users/{uid}/xp_awards/{key}",
    database: DATABASE_ID,
    region: DATABASE_REGION,
    // Everyone's first XP of a week takes a seat from one shared counter, so on
    // a busy Monday some lose that race. Without a retry their points were lost.
    // Safe to repeat: the ledger entry is marked when it has been counted.
    retry: true,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const d = snap.data() as Record<string, any>;
    if (leaguePointsFor(d.xp) <= 0) return;
    const atMs = typeof d.at?.toMillis === "function" ? d.at.toMillis() : (Date.parse(event.time) || Date.now());
    try {
      await addLeaguePoints(event.params.uid, snap.ref, d.xp, atMs);
    } catch (e) {
      // Never surfaces to the user: the XP itself is already awarded.
      console.error("league points failed for", event.params.uid, snap.id, e);
      if (Date.now() - (Date.parse(event.time) || 0) < LEAGUE_RETRY_MS) throw e;
    }
  },
);

// ── Weekly rollover ──────────────────────────────────────────────────────────
/** Settle every group of the weeks before the current one. Shared with the proof. */
export const runLeagueRollover = async (now: number = Date.now()) => {
  const current = leagueWeekKey(now);
  let groups = 0, members = 0, failed = 0;
  for (let back = 1; back <= CATCH_UP_WEEKS; back++) {
    const week = addWeeks(current, -back);
    // Single-field equality: no composite index needed.
    const snap = await db.collection("league_groups").where("week", "==", week).get();
    const open = snap.docs.filter((d) => d.data().settled !== true).map((d) => d.id);
    for (let i = 0; i < open.length; i += 10) {
      const done = await Promise.allSettled(open.slice(i, i + 10).map((gid) => settleGroup(gid)));
      for (const r of done) {
        if (r.status === "fulfilled") { if (r.value > 0) groups++; members += r.value; } else { failed++; console.error("league settle failed", r.reason); }
      }
    }
  }
  return { week: current, groups, members, failed };
};

export const rolloverLeagues = onSchedule(
  { ...SCHEDULED_JOB, schedule: "5 0 * * 1", timeZone: "UTC" },
  async () => {
    console.log("league rollover", JSON.stringify(await runLeagueRollover()));
  },
);

// ── Account deletion ─────────────────────────────────────────────────────────
/** Remove the user from their current group and drop their league status. */
export const removeUserFromLeagues = async (uid: string): Promise<void> => {
  const st = (await statusRef(uid).get()).data();
  if (st?.groupId) {
    await groupRef(String(st.groupId)).collection("members").doc(uid).delete().catch(() => {});
  }
  if (st?.lastResult?.groupId && st.lastResult.groupId !== st.groupId) {
    await groupRef(String(st.lastResult.groupId)).collection("members").doc(uid).delete().catch(() => {});
  }
  await statusRef(uid).delete();
};
