/**
 * Friend streaks: the pure rules. Zero imports, so `npm run proof:friendstreaks`
 * loads this file in plain Node, and src/lib/friendStreakUtils.ts (the client
 * copy of the read-side helpers) is checked against it there.
 *
 * A friend streak is two people keeping one shared count alive. It grows by
 * one on each local day on which BOTH of them did something (the same actions
 * that earn XP: a meal, workout, water, wellness check-in or route).
 *
 * Day keys are each member's OWN local day ('YYYY-MM-DD'), the same key the
 * XP ledger uses (functions/src/xp.ts localDay). Two friends can be up to a
 * day apart: someone in UTC+14 is already on day D+1 while a friend in UTC-10
 * is still on D. So a member's last few active days are kept, not just the
 * latest one, and a shared day is any day both lists contain.
 *
 * Missed days follow the app's pause rule (retentionUtils PAUSE_DAYS = 5):
 * up to five days with no shared day PAUSE the count at its number; the next
 * shared day within that window adds one again. Longer than that and the
 * count starts over. The friendship itself is never ended by a miss.
 */

export const FRIEND_STREAK_MAX = 5;
/** Mirrors PAUSE_DAYS in src/services/retentionUtils.ts. */
export const FRIEND_PAUSE_DAYS = 5;
/** How many recent active days are kept per member (covers any two time zones). */
export const RECENT_DAYS_KEPT = 3;

export type FriendStreakStatus = "pending" | "active";

export interface FriendStreakState {
  members: string[];
  status: FriendStreakStatus;
  count: number;
  lastBothDay: string | null;
  /** Latest local day each member acted. */
  todayDone: Record<string, string>;
  /** Up to RECENT_DAYS_KEPT latest local days each member acted, newest first. */
  recentDays: Record<string, string[]>;
}

const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
export const isValidUid = (v: unknown): v is string => typeof v === "string" && UID_RE.test(v);

/** Both members, sorted. null when either id is bad or they are the same person. */
export const membersOf = (a: unknown, b: unknown): [string, string] | null => {
  if (!isValidUid(a) || !isValidUid(b) || a === b) return null;
  return a < b ? [a, b] : [b, a];
};

/**
 * The pair's document id: the sorted uids joined by '_'. The same for (a, b)
 * and (b, a). Uids may themselves contain '_', so never split this to get the
 * members back: read the doc's `members` array.
 */
export const pairIdOf = (a: unknown, b: unknown): string | null => {
  const m = membersOf(a, b);
  return m ? `${m[0]}_${m[1]}` : null;
};

/** Whole-day ordinal for 'YYYY-MM-DD'; null when malformed or impossible. */
export const dayOrdinal = (key: unknown): number | null => {
  if (typeof key !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const ms = Date.UTC(y, mo - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return Math.floor(ms / 86400000);
};

/** The user's local day for an instant, from their UTC offset in hours (as xp.ts). */
export const localDayKey = (nowMs: number, tzOffsetHours: unknown): string => {
  const off = typeof tzOffsetHours === "number" && Number.isFinite(tzOffsetHours) &&
    tzOffsetHours >= -12 && tzOffsetHours <= 14 ? tzOffsetHours : 0;
  return new Date(nowMs + off * 3_600_000).toISOString().slice(0, 10);
};

/** Missed days between two shared days (0 = consecutive). */
const gapBetween = (earlier: string, later: string): number | null => {
  const a = dayOrdinal(earlier), b = dayOrdinal(later);
  return a === null || b === null ? null : b - a - 1;
};

const cleanDays = (v: unknown): string[] =>
  (Array.isArray(v) ? v : []).filter((d): d is string => dayOrdinal(d) !== null);

/** Defensive read of a stored doc into a well-formed state. */
export const normalizeState = (d: Record<string, unknown> | null | undefined): FriendStreakState | null => {
  if (!d) return null;
  const members = Array.isArray(d.members) ? d.members.filter(isValidUid) : [];
  if (members.length !== 2 || members[0] === members[1]) return null;
  const status: FriendStreakStatus = d.status === "active" ? "active" : "pending";
  const count = typeof d.count === "number" && Number.isFinite(d.count) && d.count > 0 ? Math.floor(d.count) : 0;
  const lastBothDay = dayOrdinal(d.lastBothDay) !== null ? (d.lastBothDay as string) : null;
  const todayDone: Record<string, string> = {};
  const recentDays: Record<string, string[]> = {};
  const td = (d.todayDone && typeof d.todayDone === "object" ? d.todayDone : {}) as Record<string, unknown>;
  const rd = (d.recentDays && typeof d.recentDays === "object" ? d.recentDays : {}) as Record<string, unknown>;
  for (const uid of members) {
    if (dayOrdinal(td[uid]) !== null) todayDone[uid] = td[uid] as string;
    recentDays[uid] = cleanDays(rd[uid]);
  }
  return { members, status, count, lastBothDay, todayDone, recentDays };
};

export interface MarkResult {
  state: FriendStreakState;
  /** Something changed and must be written. */
  changed: boolean;
  /** This mark completed a new shared day. */
  bumped: boolean;
}

/**
 * Record that `uid` acted on their local day `day`. Pure: returns a new state.
 * Only an ACTIVE pair counts; a pending invite or a stranger's mark is ignored.
 */
export const markActed = (prev: FriendStreakState, uid: string, day: string): MarkResult => {
  const same = { state: prev, changed: false, bumped: false };
  if (prev.status !== "active" || !prev.members.includes(uid) || dayOrdinal(day) === null) return same;
  const partner = prev.members.find((m) => m !== uid) as string;

  const mine = prev.recentDays[uid] || [];
  const nextMine = Array.from(new Set([day, ...mine]))
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    .slice(0, RECENT_DAYS_KEPT);
  const latest = prev.todayDone[uid] && prev.todayDone[uid] > day ? prev.todayDone[uid] : day;
  const listChanged = nextMine.join() !== mine.join() || latest !== prev.todayDone[uid];
  if (!listChanged) return same;

  const state: FriendStreakState = {
    ...prev,
    todayDone: { ...prev.todayDone, [uid]: latest },
    recentDays: { ...prev.recentDays, [uid]: nextMine },
  };

  // A new shared day: the partner also acted on this exact day key, and it is
  // later than the last one already counted (late marks for an older day never
  // count twice and never move the streak backwards).
  const theirs = prev.recentDays[partner] || [];
  const isShared = theirs.includes(day);
  const isNew = prev.lastBothDay === null || day > prev.lastBothDay;
  if (!isShared || !isNew) return { state, changed: true, bumped: false };

  const gap = prev.lastBothDay === null ? null : gapBetween(prev.lastBothDay, day);
  const keeps = gap !== null && gap >= 0 && gap <= FRIEND_PAUSE_DAYS && prev.count > 0;
  state.count = keeps ? prev.count + 1 : 1;
  state.lastBothDay = day;
  return { state, changed: true, bumped: true };
};

export type FriendDayStatus = "both" | "waitingPartner" | "waitingMe" | "neither";

export interface FriendStreakView {
  /** The number to show (0 once the pause window has run out). */
  count: number;
  /** A live count with missed days: waiting for both of you. */
  paused: boolean;
  /** Days, counting today, left to keep a paused count. */
  daysLeft: number;
  today: FriendDayStatus;
}

/** What one member sees on their own local day `todayKey`. */
export const friendStreakView = (s: FriendStreakState, viewerUid: string, todayKey: string): FriendStreakView => {
  const partner = s.members.find((m) => m !== viewerUid) || "";
  const meDone = (s.recentDays[viewerUid] || []).includes(todayKey);
  // Done on the VIEWER's day key, exactly what markActed counts. A partner who
  // is already on tomorrow (another time zone) is not "done today" unless they
  // also acted on this day: the row must never say "both" for a day that will
  // not count.
  const tOrd = dayOrdinal(todayKey);
  const partnerDone = (s.recentDays[partner] || []).includes(todayKey);
  const today: FriendDayStatus = meDone && partnerDone ? "both" : meDone ? "waitingPartner" : partnerDone ? "waitingMe" : "neither";

  if (s.status !== "active" || !s.lastBothDay || s.count <= 0) return { count: 0, paused: false, daysLeft: 0, today };
  const lastOrd = dayOrdinal(s.lastBothDay);
  if (tOrd === null || lastOrd === null) return { count: s.count, paused: false, daysLeft: 0, today };
  // Today is still open, so it never counts as missed.
  const missed = Math.max(0, tOrd - lastOrd - 1);
  if (missed > FRIEND_PAUSE_DAYS) return { count: 0, paused: false, daysLeft: 0, today };
  const paused = missed > 0 && today !== "both";
  return { count: s.count, paused, daysLeft: paused ? FRIEND_PAUSE_DAYS - missed + 1 : 0, today };
};

// ── Invite / accept checks (the callables run these inside a transaction) ────

export type InviteRefusal =
  | "bad-request" | "not-mutual" | "blocked" | "limit-me" | "limit-them" | "exists";

export interface InviteContext {
  inviter: string;
  invitee: string;
  inviterFollowsInvitee: boolean;
  inviteeFollowsInviter: boolean;
  /** Either has blocked the other. */
  blocked: boolean;
  /** Active streaks plus invites the person has sent that are still pending. */
  inviterUsed: number;
  /** Active streaks only. */
  inviteeActive: number;
  /** A doc for this pair already exists (pending or active). */
  pairExists: boolean;
}

export const canInvite = (c: InviteContext): { ok: true } | { ok: false; reason: InviteRefusal } => {
  if (!membersOf(c.inviter, c.invitee)) return { ok: false, reason: "bad-request" };
  if (c.blocked) return { ok: false, reason: "blocked" };
  if (!c.inviterFollowsInvitee || !c.inviteeFollowsInviter) return { ok: false, reason: "not-mutual" };
  if (c.pairExists) return { ok: false, reason: "exists" };
  if (c.inviterUsed >= FRIEND_STREAK_MAX) return { ok: false, reason: "limit-me" };
  if (c.inviteeActive >= FRIEND_STREAK_MAX) return { ok: false, reason: "limit-them" };
  return { ok: true };
};

export type AcceptRefusal = "not-invitee" | "not-pending" | "not-mutual" | "blocked" | "limit-me" | "limit-them";

export interface AcceptContext {
  actor: string;
  status: FriendStreakStatus;
  invitedBy: string;
  members: string[];
  mutual: boolean;
  blocked: boolean;
  /** Active streaks of the accepting user. */
  actorActive: number;
  /** Active streaks of the inviter. */
  inviterActive: number;
}

export const canAccept = (c: AcceptContext): { ok: true } | { ok: false; reason: AcceptRefusal } => {
  if (!c.members.includes(c.actor) || c.actor === c.invitedBy) return { ok: false, reason: "not-invitee" };
  if (c.status !== "pending") return { ok: false, reason: "not-pending" };
  if (c.blocked) return { ok: false, reason: "blocked" };
  if (!c.mutual) return { ok: false, reason: "not-mutual" };
  if (c.actorActive >= FRIEND_STREAK_MAX) return { ok: false, reason: "limit-me" };
  if (c.inviterActive >= FRIEND_STREAK_MAX) return { ok: false, reason: "limit-them" };
  return { ok: true };
};

/** A fresh active state for an accepted invite. */
export const startedState = (members: string[]): FriendStreakState => ({
  members: [...members].sort(),
  status: "active",
  count: 0,
  lastBothDay: null,
  todayDone: {},
  recentDays: { [members[0]]: [], [members[1]]: [] },
});

/** Display name for a member card: printable, at most 40 chars, never empty. */
export const cleanName = (v: unknown): string => {
  const s = typeof v === "string"
    // eslint-disable-next-line no-control-regex
    ? v.replace(/[\u0000-\u001f\u007f-\u009f<>]/g, "").replace(/\s+/g, " ").trim()
    : "";
  return [...s].slice(0, 40).join("") || "Athlete";
};

/** Only https photo URLs, bounded; anything else becomes "" (initials avatar). */
export const cleanPhoto = (v: unknown): string =>
  typeof v === "string" && /^https:\/\//.test(v) && v.length <= 1024 ? v : "";
