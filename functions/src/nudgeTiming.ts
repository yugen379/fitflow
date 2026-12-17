/**
 * Personal nudge timing: learn the hour each user usually starts their day's
 * activity, and send the one engagement push of the day shortly before it.
 *
 * Pure, no imports, so `npm run proof:nudges` loads it with tsx.
 *
 * Data (all server-written by learnActivityHour in index.ts, never by the app):
 *   users/{uid}.activityHours       { "YYYY-MM-DD": localHour } — the local hour
 *                                   of the FIRST real action (log, workout,
 *                                   mission: activity_days.acted) on each of the
 *                                   last ACTIVITY_WINDOW_DAYS days.
 *   users/{uid}.usualActivityHour   median of those hours once there are at
 *                                   least MIN_LEARN_DAYS of them, else null.
 *   users/{uid}.pushNudgeHourUtc    the UTC hour the nudge slot falls in
 *                                   (pushFieldsFor keeps it, like
 *                                   pushReminderHourUtc), so one indexed query
 *                                   per run finds everyone whose slot is now.
 *
 * Without enough data the jobs keep the fixed hours they always used.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** Days of first-activity hours kept (the owner asked for "the last 14 days"). */
export const ACTIVITY_WINDOW_DAYS = 14;
/** Fewer days than this is not a habit yet: fall back to the fixed hours. */
export const MIN_LEARN_DAYS = 3;
/** Send this many hours before the usual hour starts. */
export const LEAD_HOURS = 1;
/** Quiet hours: nothing is sent from 22:00 to 07:59 local. */
export const QUIET_START = 22;
export const QUIET_END = 8;

export const isDaytimeHour = (h: number): boolean => Number.isInteger(h) && h >= QUIET_END && h < QUIET_START;

const dayOrd = (key: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
  if (!m) return null;
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS);
};

/** The stored offset (localHour - utcHour), read the way decideNudge always has: a number, else UTC. */
export const tzOf = (raw: unknown): number =>
  typeof raw === "number" && Number.isFinite(raw) ? raw : 0;

/** The user's local wall-clock hour (0-23) at `now`. */
export const localHourAt = (now: number, tzOffsetHours: unknown): number =>
  new Date(now + tzOf(tzOffsetHours) * HOUR_MS).getUTCHours();

/** The user's local day key at `now`. */
export const localDayAt = (now: number, tzOffsetHours: unknown): string =>
  new Date(now + tzOf(tzOffsetHours) * HOUR_MS).toISOString().slice(0, 10);

/** Only well-formed entries: a day key and a whole hour 0-23. */
const cleanHours = (raw: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (dayOrd(k) !== null && typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 23) out[k] = v;
  }
  return out;
};

/**
 * Adds today's first-activity hour (the first one of a day wins) and drops
 * days older than the window, counted back from `day`.
 */
export const recordActivityHour = (raw: unknown, day: string, hour: number): Record<string, number> => {
  const map = cleanHours(raw);
  const today = dayOrd(day);
  if (today === null || !Number.isInteger(hour) || hour < 0 || hour > 23) return map;
  if (!(day in map)) map[day] = hour;
  for (const k of Object.keys(map)) {
    const o = dayOrd(k)!;
    if (o <= today - ACTIVITY_WINDOW_DAYS || o > today) delete map[k];
  }
  return map;
};

/** Median first-activity hour (lower median on an even count), or null. */
export const usualHourOf = (raw: unknown): number | null => {
  const hours = Object.values(cleanHours(raw)).sort((a, b) => a - b);
  if (hours.length < MIN_LEARN_DAYS) return null;
  return hours[Math.floor((hours.length - 1) / 2)];
};

/** The local hour to send in: LEAD_HOURS before the usual hour, kept out of quiet hours. */
export const nudgeSlotHour = (usualHour: unknown): number | null => {
  if (typeof usualHour !== "number" || !Number.isInteger(usualHour) || usualHour < 0 || usualHour > 23) return null;
  return Math.min(QUIET_START - 1, Math.max(QUIET_END, usualHour - LEAD_HOURS));
};

/**
 * The UTC hour of the first half-hourly run (:00 / :30 UTC) inside the slot.
 * A +5:30 user's 17:00 slot starts at 11:30 UTC: the 11:30 run, UTC hour 11.
 * A +5:45 user's 17:00 slot starts at 11:15 UTC: the 11:30 run (17:15 local).
 * A slot that starts at hh:45 UTC is first reached by the (hh+1):00 run, so a
 * plain floor would pick a UTC hour whose runs both fall before the slot.
 */
export const nudgeSlotHourUtc = (usualHour: unknown, tzOffsetHours: unknown): number | null => {
  const slot = nudgeSlotHour(usualHour);
  if (slot === null) return null;
  const tz = Math.round(tzOf(tzOffsetHours) * 4) / 4;
  const start = (((slot - tz) % 24) + 24) % 24;
  const firstRun = Math.ceil(start * 2) / 2;
  return Math.floor(firstRun) % 24;
};
