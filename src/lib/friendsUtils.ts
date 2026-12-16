/**
 * Friends (follow graph + what a friend shares), pure logic. Zero imports, so a
 * proof can load it in plain Node.
 *
 * A FRIEND is a mutual follow: I follow them and they follow me. That is the
 * same definition friend streaks already use (functions/src/friendStreaks.ts),
 * so the two features can never disagree about who is a friend.
 *
 * What a friend can see of me lives in users/{me}/friend_status/current, which
 * I write myself (src/services/friendsService.ts). firestore.rules lets a user
 * read it only when the follow is mutual, neither has blocked the other, and
 * `share` is true.
 */

/** Friend codes: 8 characters, no 0/O/1/I so they survive being read aloud. */
export const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const FRIEND_CODE_LENGTH = 8;
/** Mirrors the rules regex in firestore.rules (friend_codes and friend_status.code). */
export const FRIEND_CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;

/** A fresh random code. `rand` returns 0..1 (injectable for tests). */
export const makeFriendCode = (rand: () => number = Math.random): string => {
  let s = '';
  for (let i = 0; i < FRIEND_CODE_LENGTH; i++) {
    s += FRIEND_CODE_ALPHABET[Math.floor(rand() * FRIEND_CODE_ALPHABET.length) % FRIEND_CODE_ALPHABET.length];
  }
  return s;
};

/**
 * What a person typed or pasted -> a code, or null. Accepts lower case, spaces
 * and dashes, and a whole pasted invite link (?add=CODE).
 */
export const normalizeFriendCode = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  let s = raw.trim();
  const m = /[?&]add=([^&#\s]+)/i.exec(s);
  if (m) s = decodeURIComponent(m[1]);
  s = s.toUpperCase().replace(/[\s-]/g, '');
  return FRIEND_CODE_RE.test(s) ? s : null;
};

/** The link a friend opens to add me. */
export const inviteLinkFor = (origin: string, code: string): string =>
  `${origin.replace(/\/+$/, '')}/friends?add=${encodeURIComponent(code)}`;

export interface FriendStatus {
  share: boolean;
  streak?: number;
  missionDone?: number;
  missionTotal?: number;
  /** The friend's local day (YYYY-MM-DD) the numbers are for. */
  day?: string;
  code?: string;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : undefined;

/** Defensive read of a stored status doc. Anything malformed is dropped. */
export const normalizeFriendStatus = (d: Record<string, unknown> | null | undefined): FriendStatus | null => {
  if (!d || typeof d !== 'object') return null;
  const share = d.share === true;
  const out: FriendStatus = { share };
  if (typeof d.code === 'string' && FRIEND_CODE_RE.test(d.code)) out.code = d.code;
  if (!share) return out;
  const streak = int(d.streak, 0, 100000);
  if (streak !== undefined) out.streak = streak;
  const total = int(d.missionTotal, 1, 3);
  const done = int(d.missionDone, 0, 3);
  if (total !== undefined && done !== undefined && done <= total) { out.missionTotal = total; out.missionDone = done; }
  if (typeof d.day === 'string' && DAY_RE.test(d.day)) out.day = d.day;
  return out;
};

/**
 * The status doc I write. Sharing off writes NO numbers at all (the rules
 * refuse numbers next to share:false), so turning it off really removes them.
 */
export const buildMyStatus = (input: {
  share: boolean; streak: number; day: string; missionDone?: number | null; missionTotal?: number | null; code?: string | null;
}): Record<string, unknown> => {
  const out: Record<string, unknown> = { share: input.share };
  if (input.code && FRIEND_CODE_RE.test(input.code)) out.code = input.code;
  if (!input.share) return out;
  out.streak = Math.max(0, Math.min(100000, Math.floor(Number(input.streak) || 0)));
  out.day = DAY_RE.test(input.day) ? input.day : '1970-01-01';
  const total = input.missionTotal, done = input.missionDone;
  if (typeof total === 'number' && typeof done === 'number' && total >= 1 && total <= 3) {
    out.missionTotal = Math.floor(total);
    out.missionDone = Math.max(0, Math.min(Math.floor(total), Math.floor(done)));
  }
  return out;
};

/** Whole days from `a` to `b` (YYYY-MM-DD); null if either is malformed. */
export const daysBetween = (a: string, b: string): number | null => {
  if (!DAY_RE.test(a) || !DAY_RE.test(b)) return null;
  const pa = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const pb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((pb - pa) / 86400000);
};

export type FriendLine =
  | { kind: 'hidden' }                                   // not sharing, or not readable
  | { kind: 'loading' }
  | { kind: 'today'; done: number; total: number }      // mission progress for today
  | { kind: 'idle'; daysAgo: number };                   // last seen N days ago

/**
 * What one friend row says under the name, on MY local day. A status dated
 * today or later (a friend ahead of me in time zone) is today's progress; an
 * older one says when they were last active, never a stale "2/3 today".
 */
export const friendLine = (s: FriendStatus | null | undefined, myToday: string): FriendLine => {
  if (s === undefined) return { kind: 'loading' };
  if (!s || !s.share) return { kind: 'hidden' };
  if (!s.day) return { kind: 'hidden' };
  const gap = daysBetween(s.day, myToday);
  if (gap === null) return { kind: 'hidden' };
  if (gap <= 0) {
    // Numbers without a mission (shared from the Friends screen before Home
    // has run today) say "active today", never an invented 0/3.
    return s.missionTotal ? { kind: 'today', done: s.missionDone ?? 0, total: s.missionTotal } : { kind: 'idle', daysAgo: 0 };
  }
  return { kind: 'idle', daysAgo: gap };
};

export type Relation = 'friend' | 'following' | 'follower';

export interface PersonRow { uid: string; relation: Relation }

/**
 * The three lists of the Friends screen from the follow graph. Blocked people
 * and myself never appear. Order is stable (by uid) so rows do not jump; the
 * page sorts friends by streak once their status arrives.
 */
export const splitGraph = (
  me: string,
  following: Iterable<string>,
  followers: Iterable<string>,
  blocked: Iterable<string> = [],
): { friends: string[]; following: string[]; followers: string[] } => {
  const out = new Set(blocked);
  out.add(me);
  const fo = new Set([...following].filter((u) => !out.has(u)));
  const fr = new Set([...followers].filter((u) => !out.has(u)));
  const friends = [...fo].filter((u) => fr.has(u)).sort();
  return {
    friends,
    following: [...fo].filter((u) => !fr.has(u)).sort(),
    followers: [...fr].filter((u) => !fo.has(u)).sort(),
  };
};

/** Friends with the longest visible streak first; hidden or unknown last. */
export const sortFriends = (uids: string[], statuses: Record<string, FriendStatus | null | undefined>): string[] =>
  [...uids].sort((a, b) => {
    const sa = statuses[a], sb = statuses[b];
    const va = sa && sa.share && typeof sa.streak === 'number' ? sa.streak : -1;
    const vb = sb && sb.share && typeof sb.streak === 'number' ? sb.streak : -1;
    return vb - va || (a < b ? -1 : a > b ? 1 : 0);
  });
