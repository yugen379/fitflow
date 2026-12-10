/**
 * Weekly leagues: the pure rules. No imports at all, so `npm run proof:leagues`
 * loads this file in plain Node (tsx) and src/lib/leagueUtils.ts is checked
 * against it.
 *
 * A league week runs Monday 00:00 UTC to the next Monday 00:00 UTC. Everyone
 * who earns XP in a week is placed in a group of up to GROUP_SIZE people of
 * the same division. When the week closes:
 *   - the top PROMOTE_COUNT go up a division (Apex stays Apex),
 *   - the bottom DEMOTE_COUNT go down (Bronze stays Bronze), but only in a
 *     group with at least DEMOTE_MIN_ACTIVE active members,
 *   - a member who ended on 0 points is "inactive": not ranked, not counted,
 *     division unchanged.
 * Ties: more points first, then whoever reached that total first, then uid
 * (so the order is total and the same on every run).
 */

export type Division = "bronze" | "silver" | "gold" | "sapphire" | "apex";
export const DIVISIONS: Division[] = ["bronze", "silver", "gold", "sapphire", "apex"];

export const GROUP_SIZE = 30;
export const PROMOTE_COUNT = 7;
export const DEMOTE_COUNT = 5;
export const DEMOTE_MIN_ACTIVE = 10;

export type Outcome = "promoted" | "demoted" | "stayed" | "inactive";
export type Zone = "promote" | "demote" | "safe";

export const isDivision = (v: unknown): v is Division =>
  typeof v === "string" && (DIVISIONS as string[]).includes(v);

export const divisionIndex = (d: Division): number => DIVISIONS.indexOf(d);
export const divisionUp = (d: Division): Division => DIVISIONS[Math.min(DIVISIONS.length - 1, divisionIndex(d) + 1)];
export const divisionDown = (d: Division): Division => DIVISIONS[Math.max(0, divisionIndex(d) - 1)];

// ── Weeks (UTC) ──────────────────────────────────────────────────────────────
const DAY_MS = 86_400_000;
export const WEEK_MS = 7 * DAY_MS;

/** 'YYYY-MM-DD' of the Monday (UTC) of the week containing `ms`. */
export const leagueWeekKey = (ms: number): string => {
  const d = new Date(Math.floor(ms / DAY_MS) * DAY_MS);
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - sinceMonday * DAY_MS).toISOString().slice(0, 10);
};

/** Start of a league week (Monday 00:00 UTC) in ms. */
export const weekStartMs = (weekKey: string): number => Date.parse(`${weekKey}T00:00:00.000Z`);
export const weekEndMs = (weekKey: string): number => weekStartMs(weekKey) + WEEK_MS;
export const addWeeks = (weekKey: string, n: number): string =>
  new Date(weekStartMs(weekKey) + n * WEEK_MS).toISOString().slice(0, 10);

export const isLeagueWeekKey = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(weekStartMs(v)) &&
  new Date(weekStartMs(v)).toISOString().slice(0, 10) === v && new Date(weekStartMs(v)).getUTCDay() === 1;

/** Whole days left in the week, counting today: Monday morning is 7, Sunday is 1. */
export const daysLeft = (nowMs: number, weekKey: string): number =>
  Math.max(0, Math.ceil((weekEndMs(weekKey) - nowMs) / DAY_MS));

// ── Ranking ──────────────────────────────────────────────────────────────────
export interface LeagueEntry { uid: string; points: number; reachedAt: number }
export interface RankedEntry extends LeagueEntry { rank: number; active: boolean }

const cleanNum = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/**
 * Active members (points > 0) ranked 1..n with no shared ranks; inactive
 * members follow with rank 0. Input is not modified.
 */
export const rankGroup = (entries: LeagueEntry[]): RankedEntry[] => {
  const clean = entries.map((e) => ({
    uid: String(e.uid),
    points: cleanNum(e.points),
    reachedAt: Number.isFinite(Number(e.reachedAt)) ? Number(e.reachedAt) : Number.MAX_SAFE_INTEGER,
  }));
  const active = clean.filter((e) => e.points > 0).sort((a, b) =>
    (b.points - a.points) || (a.reachedAt - b.reachedAt) || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  const inactive = clean.filter((e) => e.points <= 0).sort((a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  return [
    ...active.map((e, i) => ({ ...e, rank: i + 1, active: true })),
    ...inactive.map((e) => ({ ...e, rank: 0, active: false })),
  ];
};

/**
 * Where a rank sits. With 10 or 11 active members the top 7 and bottom 5
 * would overlap; promotion wins, so demotion starts below max(7, n - 5).
 */
export const zoneFor = (rank: number, activeCount: number): Zone => {
  if (rank < 1 || rank > activeCount) return "safe";
  if (rank <= PROMOTE_COUNT) return "promote";
  if (activeCount >= DEMOTE_MIN_ACTIVE && rank > Math.max(PROMOTE_COUNT, activeCount - DEMOTE_COUNT)) return "demote";
  return "safe";
};

export interface SettledEntry {
  uid: string;
  rank: number;
  points: number;
  outcome: Outcome;
  division: Division;
  newDivision: Division;
}

/** The end-of-week result for every member of one group. */
export const settle = (division: Division, entries: LeagueEntry[]): { activeCount: number; results: SettledEntry[] } => {
  const ranked = rankGroup(entries);
  const activeCount = ranked.filter((r) => r.active).length;
  const results = ranked.map((r): SettledEntry => {
    if (!r.active) return { uid: r.uid, rank: 0, points: 0, outcome: "inactive", division, newDivision: division };
    const zone = zoneFor(r.rank, activeCount);
    const target = zone === "promote" ? divisionUp(division) : zone === "demote" ? divisionDown(division) : division;
    const outcome: Outcome = target === division ? "stayed" : zone === "promote" ? "promoted" : "demoted";
    return { uid: r.uid, rank: r.rank, points: r.points, outcome, division, newDivision: target };
  });
  return { activeCount, results };
};

// ── Group assignment ─────────────────────────────────────────────────────────
export interface Cursor { index: number; count: number }

/**
 * Next seat for a (week, division): fill group `index` to GROUP_SIZE, then
 * open the next one. A missing or tampered cursor starts at group 0.
 */
export const nextSlot = (cursor: unknown): Cursor & { isNew: boolean } => {
  const c = cursor as Partial<Cursor> | null | undefined;
  const index = c && Number.isInteger(c.index) && (c.index as number) >= 0 ? (c.index as number) : -1;
  const count = c && Number.isInteger(c.count) && (c.count as number) >= 0 ? (c.count as number) : 0;
  if (index < 0) return { index: 0, count: 1, isNew: true };
  if (count >= GROUP_SIZE) return { index: index + 1, count: 1, isNew: true };
  return { index, count: count + 1, isNew: count === 0 };
};

export const groupIdFor = (weekKey: string, division: Division, index: number): string =>
  `${weekKey}_${division}_${index}`;

/** League points to add for one ledger entry: whole, positive, bounded. */
export const leaguePointsFor = (xp: unknown): number => Math.min(cleanNum(xp), 10_000);
