/**
 * Learns each user's usual activity hour for the daily nudge (see nudgeTiming.ts).
 *
 * activity_days/{uid}_{day} is written by the app on every active day
 * (analyticsService.recordActiveDay); `acted: true` appears on the day's first
 * real action (a log, a workout, a mission), `visit: true` on a mere app open.
 * The moment `acted` first turns true is the day's first activity: its local
 * hour goes into users/{uid}.activityHours, and the median of the last 14 days
 * becomes users/{uid}.usualActivityHour. syncPublicProfile then derives the
 * indexed pushNudgeHourUtc from it (pushFieldsFor).
 *
 * One small transaction per user per day. Nothing the app sends is trusted for
 * the hour: it is the server's clock at the write, in the user's stored offset.
 */
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { db, DATABASE_ID } from "./db";
import { USER_TRIGGER } from "./capacity";
import { localHourAt, recordActivityHour, usualHourOf } from "./nudgeTiming";

// Must match the database's region: see DATABASE_REGION in index.ts.
const REGION = "asia-southeast1";

/** The user-doc fields for one new first-activity of the day (pure, for the proof). */
export const activityUpdateFor = (
  user: Record<string, any>, day: string, atMs: number,
): { activityHours: Record<string, number>; usualActivityHour: number | null } => {
  const activityHours = recordActivityHour(user.activityHours, day, localHourAt(atMs, user.tzOffsetHours));
  return { activityHours, usualActivityHour: usualHourOf(activityHours) };
};

export const learnActivityHour = onDocumentWritten(
  { ...USER_TRIGGER, document: "activity_days/{id}", database: DATABASE_ID, region: REGION },
  async (event) => {
    const after = event.data?.after?.exists ? event.data.after.data() : undefined;
    const before = event.data?.before?.exists ? event.data.before.data() : undefined;
    // Only the first action of the day; visits and repeat writes are ignored.
    if (!after || after.acted !== true || before?.acted === true) return;
    const uid = after.userId;
    const day = after.day;
    if (typeof uid !== "string" || typeof day !== "string" || event.params.id !== `${uid}_${day}`) return;
    const at = Date.parse(event.time) || Date.now();
    const ref = db.doc(`users/${uid}`);
    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return;
        const u = snap.data() as Record<string, any>;
        // The first action of a day wins; a re-fired event changes nothing.
        if (u.activityHours && typeof u.activityHours === "object" && day in u.activityHours) return;
        tx.update(ref, activityUpdateFor(u, day, at));
      });
    } catch (err) {
      console.warn("learnActivityHour failed for", uid, err);
    }
  },
);
