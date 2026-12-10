/**
 * Weekly leagues: pure logic for the app, no Firebase. The server copy is
 * functions/src/leagueCore.ts; scripts/leagues-proof.mjs fails if the two
 * disagree on divisions, zones, ranking or the week boundary.
 *
 * A league week is Monday 00:00 UTC to the next Monday 00:00 UTC (the same for
 * everyone in a group, wherever their phone is).
 */
import { msg } from '../i18n/i18n';

export type Division = 'bronze' | 'silver' | 'gold' | 'sapphire' | 'apex';
export const DIVISIONS: Division[] = ['bronze', 'silver', 'gold', 'sapphire', 'apex'];

export const GROUP_SIZE = 30;
export const PROMOTE_COUNT = 7;
export const DEMOTE_COUNT = 5;
export const DEMOTE_MIN_ACTIVE = 10;

export type Outcome = 'promoted' | 'demoted' | 'stayed' | 'inactive';
export type Zone = 'promote' | 'demote' | 'safe';

export const isDivision = (v: unknown): v is Division =>
  typeof v === 'string' && (DIVISIONS as string[]).includes(v);

/** English names, shown with tDyn(). */
export const DIVISION_NAME: Record<Division, string> = {
  bronze: msg('Bronze'),
  silver: msg('Silver'),
  gold: msg('Gold'),
  sapphire: msg('Sapphire'),
  apex: msg('Apex'),
};

/**
 * Division colours, only from existing tokens and the owner's tier palettes
 * (CLAUDE.md s5): no brown for Bronze, no new blue for Sapphire.
 *   Bronze   muted text token      Silver  primary text token
 *   Gold     gold token (#FFB800)   Sapphire Teal Ocean #2ED4C7
 *   Apex     Apex Overdrive gold #FFD700, violet #A855F7 as its second colour
 */
export const DIVISION_COLOR: Record<Division, string> = {
  bronze: 'var(--text-dim, #8B95A8)',
  silver: 'var(--text, #F8FAFC)',
  gold: 'var(--accent-4, #FFB800)',
  sapphire: '#2ED4C7',
  apex: '#FFD700',
};
export const APEX_SECOND = '#A855F7';

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

/** 'YYYY-MM-DD' of the Monday (UTC) of the week containing `ms`. */
export const leagueWeekKey = (ms: number): string => {
  const d = new Date(Math.floor(ms / DAY_MS) * DAY_MS);
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - sinceMonday * DAY_MS).toISOString().slice(0, 10);
};

export const weekEndMs = (weekKey: string): number => Date.parse(`${weekKey}T00:00:00.000Z`) + WEEK_MS;

/** Whole days left in the week, counting today: Monday morning is 7, Sunday is 1. */
export const daysLeft = (nowMs: number, weekKey: string): number =>
  Math.max(0, Math.ceil((weekEndMs(weekKey) - nowMs) / DAY_MS));

export const zoneFor = (rank: number, activeCount: number): Zone => {
  if (rank < 1 || rank > activeCount) return 'safe';
  if (rank <= PROMOTE_COUNT) return 'promote';
  if (activeCount >= DEMOTE_MIN_ACTIVE && rank > Math.max(PROMOTE_COUNT, activeCount - DEMOTE_COUNT)) return 'demote';
  return 'safe';
};

export interface LeagueRow { uid: string; name: string; photoURL: string; points: number; reachedAt: number }
export interface RankedRow extends LeagueRow { rank: number; active: boolean }

const cleanNum = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/** Same order as the server: points, then earliest to reach them, then uid. */
export const rankRows = (rows: LeagueRow[]): RankedRow[] => {
  const clean = rows.map((r) => ({
    ...r,
    points: cleanNum(r.points),
    reachedAt: Number.isFinite(Number(r.reachedAt)) ? Number(r.reachedAt) : Number.MAX_SAFE_INTEGER,
  }));
  const active = clean.filter((r) => r.points > 0).sort((a, b) =>
    (b.points - a.points) || (a.reachedAt - b.reachedAt) || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  const inactive = clean.filter((r) => r.points <= 0).sort((a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  return [
    ...active.map((r, i) => ({ ...r, rank: i + 1, active: true })),
    ...inactive.map((r) => ({ ...r, rank: 0, active: false })),
  ];
};
