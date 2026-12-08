// One signal for "the user just finished something". Screens call
// celebrateTask(); FittyVictoryWatcher shows Fitty. Kept dependency-free so a
// page can import it without pulling in the character.
//
// Call it from the screen that handled the user's tap, never from dataService:
// offlineService replays queued meals through there, and Fitty would jump on
// reconnect for something done hours ago.

import { useSyncExternalStore } from 'react';
import { setWinStats, type WinStats } from './winStats';

export type FittyTaskKind = 'meal' | 'workout' | 'steps' | 'streak' | 'evolve';

const KINDS: readonly string[] = ['meal', 'workout', 'steps', 'streak', 'evolve'];
export const isFittyTaskKind = (v: unknown): v is FittyTaskKind => typeof v === 'string' && KINDS.includes(v);

export const FITTY_VICTORY_EVENT = 'fitty:victory';

// The watcher is lazy-loaded: a win that arrives before it is kept for it.
let watching = false;
let early: FittyTaskKind[] = [];

export const celebrateTask = (kind: FittyTaskKind, stats?: WinStats): void => {
  if (stats) setWinStats(kind, stats);
  if (!watching) { early.push(kind); return; }
  window.dispatchEvent(new CustomEvent<FittyTaskKind>(FITTY_VICTORY_EVENT, { detail: kind }));
};

export const takeEarlyWins = (): FittyTaskKind[] => {
  watching = true;
  const waiting = early;
  early = [];
  return waiting;
};

export const stopWatching = (): void => { watching = false; };

// ── One celebration at a time ──────────────────────────────────────────────
// A log can also level the user up. Other pop-ups ask whether Fitty has the
// screen and wait their turn instead of stacking on top.
let fullScreenOpen = false;
const listeners = new Set<() => void>();

export const setVictoryOpen = (open: boolean): void => {
  if (open === fullScreenOpen) return;
  fullScreenOpen = open;
  listeners.forEach((l) => l());
};

export const useVictoryOpen = (): boolean =>
  useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => fullScreenOpen,
  );
