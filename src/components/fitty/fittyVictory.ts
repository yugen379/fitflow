// One signal for "the user just finished something". Screens call
// celebrateTask(); FittyVictoryWatcher shows Fitty. Kept dependency-free so a
// page can import it without pulling in the character.
//
// Call it from the screen that handled the user's tap, never from dataService:
// offlineService replays queued meals through there, and Fitty would jump on
// reconnect for something done hours ago.

import { useSyncExternalStore } from 'react';
import { setWinStats, type WinStats } from './winStats';
import { armMealVoice } from './voice/voiceCues';

export type FittyTaskKind = 'meal' | 'workout' | 'steps' | 'streak' | 'evolve';

const KINDS: readonly string[] = ['meal', 'workout', 'steps', 'streak', 'evolve'];
export const isFittyTaskKind = (v: unknown): v is FittyTaskKind => typeof v === 'string' && KINDS.includes(v);

export const FITTY_VICTORY_EVENT = 'fitty:victory';
/** A small log (water) that has no win screen: the Home Fitty still reacts. */
export const FITTY_REACT_EVENT = 'fitty:react';
/** `what` says which log it answers: only a meal's nod may carry his meal line (voice/voiceCues). */
export const fittyReact = (what?: 'meal'): void => { window.dispatchEvent(new CustomEvent(FITTY_REACT_EVENT, { detail: what ?? null })); };

// The watcher is lazy-loaded: a win that arrives before it is kept for it.
let watching = false;
let early: FittyTaskKind[] = [];

export const celebrateTask = (kind: FittyTaskKind, stats?: WinStats): void => {
  // A meal plays its flow once the server has paid it: LogChestHost sends it with
  // its XP. The bare calls from the log screens (no stats) only mark the moment:
  // one call per log action, so Home's Fitty says one meal line with his nod.
  if (kind === 'meal' && !stats) { armMealVoice(); return; }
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
const holders = new Set<string>();
const listeners = new Set<() => void>();

/** `who` keeps two Fitty moments from releasing each other's claim. */
export const setVictoryOpen = (open: boolean, who = 'win'): void => {
  if (open) holders.add(who); else holders.delete(who);
  if ((holders.size > 0) === fullScreenOpen) return;
  fullScreenOpen = holders.size > 0;
  listeners.forEach((l) => l());
};

/** The same, read once (no subscription). */
export const isVictoryOpen = (): boolean => fullScreenOpen;

export const useVictoryOpen = (): boolean =>
  useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => fullScreenOpen,
  );

// ── The app-open intro ─────────────────────────────────────────────────────
// Screens that would open at launch (re-entry) wait until the intro has gone,
// so its sound and focus never start underneath it.
let introOpen = false;
const introListeners = new Set<() => void>();
export const setIntroOpen = (open: boolean): void => {
  if (open === introOpen) return;
  introOpen = open;
  introListeners.forEach((l) => l());
};
export const useIntroOpen = (): boolean =>
  useSyncExternalStore(
    (l) => { introListeners.add(l); return () => { introListeners.delete(l); }; },
    () => introOpen,
  );
