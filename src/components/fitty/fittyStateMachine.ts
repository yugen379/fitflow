// Fitty finite state machine & session/launch timing rules — pure & testable.

import type { FittyChargeLevel } from './fittyCharge';
import { isMilestoneStreak } from './fittyLines';

export type FittyState =
  | 'enter'
  | 'wave'
  | 'talk'
  | 'celebrate'
  | 'comeback'
  | 'idle'
  | 'tapped'
  | 'exit';

export type FittyMove =
  | 'fly-in'
  | 'hover'
  | 'tumble'
  | 'wave'
  | 'thumbs-up'
  | 'victory'
  | 'jump'
  | 'tilt'
  | 'fly-off'
  | 'idle';

export type FittyFace =
  | 'happy'
  | 'excited'
  | 'tired'
  | 'sleepy'
  | 'wink'
  | 'surprised'
  | 'proud'
  | 'worried-but-kind';

export const ALL_FITTY_STATES: readonly FittyState[] = [
  'enter', 'wave', 'talk', 'celebrate', 'comeback', 'idle', 'tapped', 'exit',
] as const;

export const ALL_FITTY_MOVES: readonly FittyMove[] = [
  'fly-in', 'hover', 'tumble', 'wave', 'thumbs-up', 'victory', 'jump', 'tilt', 'fly-off', 'idle',
] as const;

export const ALL_FITTY_FACES: readonly FittyFace[] = [
  'happy', 'excited', 'tired', 'sleepy', 'wink', 'surprised', 'proud', 'worried-but-kind',
] as const;

export type IntroVariant = 'full' | 'short' | 'reduced' | 'skip';

export interface IntroTimings {
  enterMs: number;
  waveMs: number;
  talkMs: number;
  exitMs: number;
  /** Hard ceiling: whatever happens, the app opens after this. A tap opens it at any time. */
  hardLimitMs: number;
}

/** The film lasts 6.1 s at its real speed (owner, 2027-01-01: never speed it up). */
export const INTRO_HARD_LIMIT_MS = 10000;
/** A film that has not started by now is skipped. */
export const INTRO_START_LIMIT_MS = 2500;

export const getIntroTimings = (variant: IntroVariant): IntroTimings => {
  if (variant === 'reduced') {
    return { enterMs: 0, waveMs: 0, talkMs: 500, exitMs: 180, hardLimitMs: 800 };
  }
  if (variant === 'short') {
    // Later launches the same day: under 0.8s total
    return { enterMs: 200, waveMs: 160, talkMs: 260, exitMs: 140, hardLimitMs: 780 };
  }
  if (variant === 'skip') {
    return { enterMs: 0, waveMs: 0, talkMs: 0, exitMs: 0, hardLimitMs: 0 };
  }
  // He has landed after `enter`; his line stays for `talk` (the end of the film and a short hold); `exit` is the fade.
  return { enterMs: 5000, waveMs: 0, talkMs: 1800, exitMs: 350, hardLimitMs: INTRO_HARD_LIMIT_MS };
};

export interface StatePresentation {
  move: FittyMove;
  face: FittyFace;
  showBubble: boolean;
  shardBurst: boolean;
}

/** Map a state machine state + charge level + milestone/goal flags to move & face. */
export const presentationForState = (
  state: FittyState,
  charge: FittyChargeLevel,
  opts?: { goalDoneToday?: boolean; streak?: number; isFirstEverLaunch?: boolean },
): StatePresentation => {
  const goalDone = Boolean(opts?.goalDoneToday);
  const milestone = isMilestoneStreak(opts?.streak);

  const chargeFace: FittyFace =
    charge === 'full'
      ? 'excited'
      : charge === 'good'
        ? 'happy'
        : charge === 'low'
          ? 'tired'
          : 'sleepy';

  switch (state) {
    case 'enter':
      return { move: 'fly-in', face: 'excited', showBubble: false, shardBurst: false };
    case 'wave':
      return {
        move: 'wave',
        face: opts?.isFirstEverLaunch ? 'excited' : charge === 'exhausted' ? 'tired' : 'happy',
        showBubble: false,
        shardBurst: false,
      };
    case 'celebrate':
      return {
        move: goalDone ? 'victory' : 'thumbs-up',
        face: 'proud',
        showBubble: true,
        shardBurst: milestone || goalDone,
      };
    case 'comeback':
      return {
        move: 'wave',
        face: 'worried-but-kind',
        showBubble: true,
        shardBurst: false,
      };
    case 'talk':
      return {
        move: goalDone ? 'victory' : 'hover',
        face: goalDone ? 'proud' : chargeFace,
        showBubble: true,
        shardBurst: milestone,
      };
    case 'tapped':
      return {
        move: 'jump',
        face: 'wink',
        showBubble: true,
        shardBurst: false,
      };
    case 'exit':
      return {
        move: 'fly-off',
        face: 'happy',
        showBubble: false,
        shardBurst: true,
      };
    case 'idle':
    default:
      return {
        move: 'idle',
        face: chargeFace,
        showBubble: false,
        shardBurst: false,
      };
  }
};

/** Resolve which state follows `wave` during the intro sequence. */
export const nextGreetingState = (opts: {
  daysSinceLastActive?: number | null;
  goalDoneToday?: boolean;
  streak?: number;
}): FittyState => {
  if ((opts.daysSinceLastActive ?? 0) >= 2) return 'comeback';
  if (opts.goalDoneToday || isMilestoneStreak(opts.streak)) return 'celebrate';
  return 'talk';
};

// ─── Storage helpers (localStorage + sessionStorage, always try/catch safe) ──

export const FITTY_KEYS = {
  seenEver: 'ff_fitty_seen_ever',
  lastDay: 'ff_fitty_last_day',
  lastLine: 'ff_fitty_last_line',
  sessionPlayed: 'ff_fitty_session_played',
} as const;

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export interface LaunchDecision {
  variant: IntroVariant;
  isFirstEverLaunch: boolean;
  lastLine: string | null;
}

/**
 * Decide whether to play the full intro, the short (<0.8s) same-day intro,
 * the reduced-motion still greeting, or skip (already played this session).
 */
export const decideLaunchIntro = (
  todayKey: string,
  reducedMotion: boolean,
  localStore?: StorageLike | null,
  sessionStore?: StorageLike | null,
): LaunchDecision => {
  try {
    if (sessionStore?.getItem(FITTY_KEYS.sessionPlayed) === '1') {
      return {
        variant: 'skip',
        isFirstEverLaunch: false,
        lastLine: localStore?.getItem(FITTY_KEYS.lastLine) ?? null,
      };
    }
    const isFirstEverLaunch = localStore?.getItem(FITTY_KEYS.seenEver) !== '1';
    const lastDay = localStore?.getItem(FITTY_KEYS.lastDay);
    const lastLine = localStore?.getItem(FITTY_KEYS.lastLine) ?? null;

    if (reducedMotion) {
      return { variant: 'reduced', isFirstEverLaunch, lastLine };
    }
    const variant: IntroVariant =
      isFirstEverLaunch || lastDay !== todayKey ? 'full' : 'short';
    return { variant, isFirstEverLaunch, lastLine };
  } catch {
    return { variant: reducedMotion ? 'reduced' : 'short', isFirstEverLaunch: false, lastLine: null };
  }
};

export const markLaunchPlayed = (
  todayKey: string,
  spokenLine: string,
  localStore?: StorageLike | null,
  sessionStore?: StorageLike | null,
): void => {
  try {
    sessionStore?.setItem(FITTY_KEYS.sessionPlayed, '1');
    localStore?.setItem(FITTY_KEYS.seenEver, '1');
    localStore?.setItem(FITTY_KEYS.lastDay, todayKey);
    if (spokenLine) localStore?.setItem(FITTY_KEYS.lastLine, spokenLine);
  } catch {
    // Storage disabled/quota exceeded — never throw
  }
};
