/**
 * Weekly leagues: client reads only. Every league document is written by the
 * server (functions/src/leagues.ts); the rules refuse all client writes. The
 * one thing the app remembers itself, "I've seen last week's result", lives
 * in localStorage, so it never needs a write the rules would refuse.
 *
 * Loaded only by the League page, never on the boot path.
 */
import { collection, doc, limit, onSnapshot, query } from 'firebase/firestore';
import type { Unsubscribe } from 'firebase/firestore';

import { db } from '../lib/firestore';
import { Division, GROUP_SIZE, LeagueRow, Outcome, isDivision } from '../lib/leagueUtils';

export interface LeagueResult {
  week: string;
  division: Division;
  newDivision: Division;
  rank: number;
  points: number;
  outcome: Outcome;
  groupSize: number;
}

export interface LeagueStatus {
  division: Division;
  week: string | null;
  groupId: string | null;
  lastResult: LeagueResult | null;
}

const OUTCOMES: Outcome[] = ['promoted', 'demoted', 'stayed', 'inactive'];

const toResult = (v: unknown): LeagueResult | null => {
  const r = v as Record<string, unknown> | null | undefined;
  if (!r || typeof r.week !== 'string' || !isDivision(r.division) || !isDivision(r.newDivision)) return null;
  return {
    week: r.week,
    division: r.division,
    newDivision: r.newDivision,
    rank: Number(r.rank) || 0,
    points: Number(r.points) || 0,
    outcome: OUTCOMES.includes(r.outcome as Outcome) ? (r.outcome as Outcome) : 'stayed',
    groupSize: Number(r.groupSize) || 0,
  };
};

/**
 * The user's league status. `null` when they have never earned league points
 * (no document yet): the page shows the "earn XP to join" state.
 */
export const watchLeagueStatus = (
  uid: string, onData: (s: LeagueStatus | null) => void, onError: (e: unknown) => void,
): Unsubscribe =>
  onSnapshot(doc(db, 'league_status', uid), (snap) => {
    if (!snap.exists()) { onData(null); return; }
    const d = snap.data() as Record<string, unknown>;
    onData({
      division: isDivision(d.division) ? d.division : 'bronze',
      week: typeof d.week === 'string' ? d.week : null,
      groupId: typeof d.groupId === 'string' ? d.groupId : null,
      lastResult: toResult(d.lastResult),
    });
  }, onError);

/** Everyone in one group (at most GROUP_SIZE). Ranked on the device. */
export const watchLeagueGroup = (
  groupId: string, onData: (rows: LeagueRow[]) => void, onError: (e: unknown) => void,
): Unsubscribe =>
  onSnapshot(query(collection(db, 'league_groups', groupId, 'members'), limit(GROUP_SIZE + 10)), (snap) => {
    onData(snap.docs.map((d) => {
      const m = d.data() as Record<string, unknown>;
      return {
        uid: d.id,
        name: typeof m.name === 'string' && m.name ? m.name : 'Athlete',
        photoURL: typeof m.photoURL === 'string' ? m.photoURL : '',
        points: Number(m.points) || 0,
        reachedAt: Number(m.reachedAt) || 0,
      };
    }));
  }, onError);

// ── One-time result banner ───────────────────────────────────────────────────
const seenKey = (uid: string) => `ff_league_seen_${uid}`;

export const resultSeen = (uid: string, week: string): boolean => {
  try { return localStorage.getItem(seenKey(uid)) === week; } catch { return false; }
};

export const markResultSeen = (uid: string, week: string): void => {
  try { localStorage.setItem(seenKey(uid), week); } catch { /* private mode: shows again, harmless */ }
};
