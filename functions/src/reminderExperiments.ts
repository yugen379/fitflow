/**
 * Tested reminders: the Firestore side of reminderCore.ts.
 *
 *   pushLog/{logId}      one doc per experiment push, written by the send jobs
 *                        (pushJobs.deliver) after FCM accepts it. Server-only:
 *                        the default-deny rule covers it, nobody reads it from
 *                        the app.
 *   experiments/{id}     per-arm totals, test results and the winner. Server-only.
 *
 *   recordPushOpen               callable: the app reports a tapped push by its
 *                                logId (FCM data payload). Owner-checked, once.
 *   aggregateReminderExperiments daily: marks "acted" (XP earned within 2 h of
 *                                the send), then counts every arm with count()
 *                                queries and picks a winner when the data allows.
 *   reminderExperimentsReport    the same count, on demand, admins only
 *                                (custom claim admin == true).
 *
 * Counting uses count() aggregation queries, never per-send counter increments:
 * a run sends up to 25 pushes at once and a single counter doc cannot take that.
 */
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { DocumentReference, FieldValue, Query, Timestamp } from "firebase-admin/firestore";
import { db } from "./db";
import { INTERACTIVE, SCHEDULED_JOB } from "./capacity";
import {
  ACTED_WINDOW_MS, ArmCounts, EXPERIMENTS, Experiment, PushExperimentTag, Winners, chooseWinner,
} from "./reminderCore";

const LOG = "pushLog";
const EXP = "experiments";
/** Logs delete themselves after this long once a TTL policy is set on expireAt. */
const LOG_TTL_MS = 120 * 86_400_000;
const LOG_ID = /^[A-Za-z0-9]{1,40}$/;

/** experimentId → winner, read once per job run. A failed read means "no winners". */
export const loadWinners = async (): Promise<Winners> => {
  try {
    const snap = await db.collection(EXP).get();
    const out: Record<string, string> = {};
    for (const d of snap.docs) {
      const w = d.data().winner;
      if (typeof w === "string") out[d.id] = w;
    }
    return out;
  } catch (err) {
    console.warn("loadWinners failed; sending split arms", err);
    return {};
  }
};

/** A fresh pushLog id, made before the send so it can travel in the FCM data. */
export const newPushLogRef = (): DocumentReference => db.collection(LOG).doc();

/** The log doc for a push FCM accepted. */
export const writePushLog = async (
  ref: DocumentReference,
  uid: string,
  type: string,
  tag: PushExperimentTag,
  now: number,
): Promise<void> => {
  await ref.set({
    uid,
    type,
    copyExpId: tag.copy.experimentId,
    copyArm: tag.copy.arm,
    copyLocked: tag.copy.locked,
    timeExpId: tag.time?.experimentId ?? null,
    timeArm: tag.time?.arm ?? null,
    timeLocked: tag.time?.locked ?? null,
    dayKey: tag.dayKey,
    sentAt: FieldValue.serverTimestamp(),
    sentAtMs: now,
    opened: false,
    acted: false,
    actedChecked: false,
    expireAt: Timestamp.fromMillis(now + LOG_TTL_MS),
  });
};

// --- Opens --------------------------------------------------------------------

export const recordPushOpenFor = async (uid: string, logId: string): Promise<{ ok: boolean }> => {
  const ref = db.doc(`${LOG}/${logId}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    // Unknown id or someone else's push: say nothing about which.
    if (!snap.exists || snap.data()?.uid !== uid) return { ok: false };
    if (snap.data()?.opened === true) return { ok: true };
    const sentAtMs = Number(snap.data()?.sentAtMs);
    tx.update(ref, {
      opened: true,
      openedAt: FieldValue.serverTimestamp(),
      ...(Number.isFinite(sentAtMs) ? { openedAfterMs: Math.max(0, Date.now() - sentAtMs) } : {}),
    });
    return { ok: true };
  });
};

export const recordPushOpen = onCall(INTERACTIVE, async (request): Promise<{ ok: boolean }> => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required");
  const logId = (request.data || {}).logId;
  if (typeof logId !== "string" || !LOG_ID.test(logId)) throw new HttpsError("invalid-argument", "Bad log id");
  return recordPushOpenFor(uid, logId);
});

// --- Acted within 2 h -----------------------------------------------------------

/**
 * For logs older than the 2-hour window and not yet checked: did the user earn
 * any XP (meal, workout, water, wellness, run) in the 2 hours after the send?
 * One small query per log, each log checked once.
 */
export const evaluateActed = async (opts: { now?: number; budgetMs?: number; pageSize?: number } = {}) => {
  const now = opts.now ?? Date.now();
  const deadline = Date.now() + (opts.budgetMs ?? 5 * 60_000);
  const pageSize = opts.pageSize ?? 200;
  let checked = 0;
  let acted = 0;
  let stoppedEarly = false;
  // Each page is marked checked, so the same query returns the next page.
  for (let guard = 0; guard < 10_000; guard++) {
    if (Date.now() > deadline) { stoppedEarly = true; break; }
    const snap = await db.collection(LOG)
      .where("actedChecked", "==", false)
      .where("sentAtMs", "<=", now - ACTED_WINDOW_MS)
      .orderBy("sentAtMs")
      .limit(pageSize)
      .get();
    if (snap.empty) break;
    const before = checked;
    await Promise.all(snap.docs.map(async (d) => {
      try {
        const { uid, sentAtMs } = d.data();
        let did = false;
        if (typeof uid === "string" && typeof sentAtMs === "number") {
          const xp = await db.collection(`users/${uid}/xp_awards`)
            .where("at", ">=", Timestamp.fromMillis(sentAtMs))
            .where("at", "<", Timestamp.fromMillis(sentAtMs + ACTED_WINDOW_MS))
            .limit(1)
            .get();
          did = !xp.empty;
        }
        await d.ref.update({ actedChecked: true, acted: did });
        checked++;
        if (did) acted++;
      } catch (err) {
        console.warn("evaluateActed failed for", d.id, err);
      }
    }));
    // A page where nothing could be marked would come back forever: stop.
    if (snap.size < pageSize || checked === before) break;
  }
  return { checked, acted, stoppedEarly };
};

// --- Aggregation ------------------------------------------------------------------

interface ArmStats extends ArmCounts {
  openRate: number;
  checked: number;
  acted: number;
  actedRate: number;
}

const count = async (q: Query) => (await q.count().get()).data().count;

const armQuery = (exp: Experiment, arm: string): Query => exp.kind === "copy"
  ? db.collection(LOG).where("copyExpId", "==", exp.id).where("copyArm", "==", arm)
  : db.collection(LOG).where("timeExpId", "==", exp.id).where("timeArm", "==", arm);

const statsFor = async (exp: Experiment, arm: string): Promise<ArmStats> => {
  const q = armQuery(exp, arm);
  const [sent, opened, checked, acted] = await Promise.all([
    count(q),
    count(q.where("opened", "==", true)),
    count(q.where("actedChecked", "==", true)),
    count(q.where("acted", "==", true)),
  ]);
  return {
    sent, opened, checked, acted,
    openRate: sent ? opened / sent : 0,
    actedRate: checked ? acted / checked : 0,
  };
};

export interface ExperimentResult {
  id: string;
  winner: string | null;
  reason: string;
  arms: Record<string, ArmStats>;
}

/**
 * Counts every arm and writes experiments/{id}. A winner, once set, stays: the
 * experiment is no longer re-tested (that would keep peeking at a split that
 * no longer exists, since everyone now gets the winner).
 */
export const aggregateExperiments = async (opts: { write?: boolean } = {}): Promise<ExperimentResult[]> => {
  const out: ExperimentResult[] = [];
  for (const exp of EXPERIMENTS) {
    const ref = db.doc(`${EXP}/${exp.id}`);
    const prev = (await ref.get()).data();
    const arms: Record<string, ArmStats> = {};
    for (const arm of exp.arms) arms[arm] = await statsFor(exp, arm);
    if (typeof prev?.winner === "string") {
      out.push({ id: exp.id, winner: prev.winner, reason: "decided earlier", arms });
      if (opts.write !== false) await ref.set({ arms, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      continue;
    }
    const decision = chooseWinner(arms);
    out.push({ id: exp.id, winner: decision.winner, reason: decision.reason, arms });
    if (opts.write === false) continue;
    await ref.set({
      id: exp.id,
      type: exp.type,
      kind: exp.kind,
      control: exp.arms[0],
      arms,
      winner: decision.winner,
      reason: decision.reason,
      tests: decision.tests,
      metric: "openRate",
      updatedAt: FieldValue.serverTimestamp(),
      ...(decision.winner ? { decidedAt: FieldValue.serverTimestamp() } : {}),
    }, { merge: true });
  }
  return out;
};

export const aggregateReminderExperiments = onSchedule(
  { ...SCHEDULED_JOB, schedule: "every day 03:00", timeZone: "UTC" },
  async () => {
    const acted = await evaluateActed({ budgetMs: 6 * 60_000 });
    const results = await aggregateExperiments();
    console.log("reminder experiments", JSON.stringify({ acted, results: results.map((r) => ({ id: r.id, winner: r.winner, reason: r.reason })) }));
  });

export const reminderExperimentsReport = onCall(INTERACTIVE, async (request) => {
  if (request.auth?.token?.admin !== true) throw new HttpsError("permission-denied", "Admins only");
  // Read-only by default: an admin looking must not be what decides a winner.
  const write = (request.data || {}).write === true;
  return { results: await aggregateExperiments({ write }) };
});
