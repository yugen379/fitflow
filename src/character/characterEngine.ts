// FitFlow Character ("Flow Companion") — pure, deterministic engine.
//
// Zero React, DOM, or Firebase imports so `npm run proof:character` can test
// every tier threshold, energy rule, flow state, and fuzz case directly in Node.

import { t } from '../i18n/i18n';

export type StreakTierId = 'spark' | 'blaze' | 'volt' | 'apex';
export type FlowStateId = 'full' | 'standby' | 'low' | 'broken';
export type CompanionMode = 'active' | 'rest-recharge' | 'easy-reentry';
export type CharacterTheme = 'dark' | 'light';

export interface StreakTierSpec {
  id: StreakTierId;
  minDays: number;
  maxDays: number | null; // null for 30+
  dayRangeCode: string;   // e.g. "DAY 1-6" (non-prose badge code)
  flameAsset: string;
  armorAsset: string;
  /** Semantic FitFlow CSS variable token for UI accents (never raw AI purple). */
  accentVar: string;
}

export const STREAK_TIERS: readonly StreakTierSpec[] = [
  {
    id: 'spark',
    minDays: 0,
    maxDays: 6,
    dayRangeCode: '1–6',
    flameAsset: '/character/flame-day1.webp',
    armorAsset: '/character/tier-day1.webp',
    accentVar: 'var(--accent)',
  },
  {
    id: 'blaze',
    minDays: 7,
    maxDays: 13,
    dayRangeCode: '7+',
    flameAsset: '/character/flame-day7.webp',
    armorAsset: '/character/tier-day7.webp',
    accentVar: 'var(--accent-2)',
  },
  {
    id: 'volt',
    minDays: 14,
    maxDays: 29,
    dayRangeCode: '14+',
    flameAsset: '/character/flame-day14.webp',
    armorAsset: '/character/tier-day14.webp',
    accentVar: 'var(--accent-3)',
  },
  {
    id: 'apex',
    minDays: 30,
    maxDays: null,
    dayRangeCode: '30+',
    flameAsset: '/character/flame-day30.webp',
    armorAsset: '/character/tier-day30.webp',
    accentVar: 'var(--accent-4)',
  },
] as const;

export const ENERGY_ORB_ASSET = '/character/energy-orb.webp';
export const HERO_LIGHT_ASSET = '/character/hero-light.webp';

export const FLOW_STATE_ASSETS: Record<FlowStateId, string> = {
  standby: '/character/state-standby.webp',
  full: '/character/state-full.webp',
  low: '/character/state-low.webp',
  broken: '/character/state-broken.webp',
};

export interface TierProgress {
  tier: StreakTierSpec;
  tierName: string;
  nextTier: StreakTierSpec | null;
  nextTierName: string | null;
  daysToNext: number;
  progressPct: number;
}

export interface EnergyInput {
  workoutsToday?: number;
  workoutMinutes?: number;
  mealsLogged?: number;
  steps?: number | null;
  waterMl?: number;
  recoveryLogged?: boolean;
  sleepHours?: number;
}

export interface EnergyBreakdownItem {
  id: 'workout' | 'nutrition' | 'steps' | 'hydration' | 'recovery';
  name: string;
  earned: number;
  max: number;
  done: boolean;
}

export interface DailyEnergyResult {
  score: number; // 0..100
  band: 'empty' | 'charging' | 'high' | 'full';
  items: EnergyBreakdownItem[];
}

export interface CharacterInput extends EnergyInput {
  streakDays?: number;
  previousStreakDays?: number;
  daysSinceWorkout?: number | null;
  weeklyWorkoutsDone?: number;
  weeklyWorkoutsGoal?: number;
  streakSaversRemaining?: number;
  streakSavedToday?: boolean;
  isRestDay?: boolean;
  missionComplete?: boolean;
  streakAtRisk?: boolean;
  hour?: number;
  theme?: CharacterTheme;
  /** Optional explicit preview overrides (used by the standalone simulator). */
  forceFlowState?: FlowStateId | null;
  forceMode?: CompanionMode | null;
}

export interface CharacterVisual {
  asset: string;
  flameAsset: string;
  orbAsset: string;
  avatarAsset: string;
  dimmed: boolean;
  elevated: boolean;
  usesTransparentHero: boolean;
}

export interface CharacterSnapshot {
  streakDays: number;
  tierProgress: TierProgress;
  energy: DailyEnergyResult;
  flowState: FlowStateId;
  flowStateName: string;
  mode: CompanionMode;
  headline: string;
  speech: string;
  weeklyDone: number;
  weeklyGoal: number;
  weeklyPct: number;
  streakSafe: boolean;
  streakSaversRemaining: number;
  canUseStreakSaver: boolean;
  visual: CharacterVisual;
}

const cleanNonNeg = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;

const clamp = (n: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, n));

export const tierDisplayName = (id: StreakTierId): string => {
  switch (id) {
    case 'spark': return t('Spark');
    case 'blaze': return t('Blaze');
    case 'volt': return t('Volt');
    case 'apex': return t('Apex');
  }
};

export const flowStateDisplayName = (id: FlowStateId): string => {
  switch (id) {
    case 'full': return t('Full Flow');
    case 'standby': return t('Standby');
    case 'low': return t('Low Flow');
    case 'broken': return t('Broken Flow');
  }
};

/** Resolve the active streak evolution tier and progress toward the next tier. */
export const getStreakTier = (streakDaysIn: unknown): TierProgress => {
  const days = Math.floor(cleanNonNeg(streakDaysIn));
  let idx = 0;
  for (let i = STREAK_TIERS.length - 1; i >= 0; i--) {
    if (days >= STREAK_TIERS[i].minDays) {
      idx = i;
      break;
    }
  }
  const tier = STREAK_TIERS[idx];
  const nextTier = idx < STREAK_TIERS.length - 1 ? STREAK_TIERS[idx + 1] : null;
  const daysToNext = nextTier ? Math.max(0, nextTier.minDays - days) : 0;
  const span = nextTier ? Math.max(1, nextTier.minDays - tier.minDays) : 1;
  const progressPct = nextTier
    ? clamp(Math.round(((days - tier.minDays) / span) * 100), 0, 100)
    : 100;

  return {
    tier,
    tierName: tierDisplayName(tier.id),
    nextTier,
    nextTierName: nextTier ? tierDisplayName(nextTier.id) : null,
    daysToNext,
    progressPct,
  };
};

/**
 * Compute today's daily Energy Orb score (0..100).
 * Workouts contribute the largest boost (40, or 50 for >= 30 min), while fuel,
 * steps, water, and recovery (+10) top up the remaining energy.
 */
export const computeDailyEnergy = (inputIn?: EnergyInput | null): DailyEnergyResult => {
  const input = inputIn || {};
  const workouts = Math.floor(cleanNonNeg(input.workoutsToday));
  const workoutMins = cleanNonNeg(input.workoutMinutes);
  const meals = Math.floor(cleanNonNeg(input.mealsLogged));
  const steps = cleanNonNeg(input.steps);
  const waterMl = cleanNonNeg(input.waterMl);
  const sleepHours = cleanNonNeg(input.sleepHours);
  const recoveryDone = Boolean(input.recoveryLogged) || sleepHours >= 6;

  const workoutEarned = workouts > 0 ? (workoutMins >= 30 ? 50 : 40) : 0;
  const nutritionEarned = clamp(meals * 10, 0, 20);
  const stepsEarned = clamp(Math.round((steps / 10000) * 20), 0, 20);
  const hydrationEarned = clamp(Math.round((waterMl / 3000) * 10), 0, 10);
  const recoveryEarned = recoveryDone ? 10 : 0;

  const score = clamp(
    workoutEarned + nutritionEarned + stepsEarned + hydrationEarned + recoveryEarned,
    0,
    100,
  );

  const band: DailyEnergyResult['band'] =
    score >= 85 ? 'full' : score >= 55 ? 'high' : score > 0 ? 'charging' : 'empty';

  const items: EnergyBreakdownItem[] = [
    { id: 'workout', name: t('Workout'), earned: workoutEarned, max: 50, done: workouts > 0 },
    { id: 'nutrition', name: t('Nutrition'), earned: nutritionEarned, max: 20, done: nutritionEarned >= 20 },
    { id: 'steps', name: t('Steps'), earned: stepsEarned, max: 20, done: stepsEarned >= 20 },
    { id: 'hydration', name: t('Hydration'), earned: hydrationEarned, max: 10, done: hydrationEarned >= 10 },
    { id: 'recovery', name: t('Recovery'), earned: recoveryEarned, max: 10, done: recoveryDone },
  ];

  return { score, band, items };
};

/** Determine the character's current Flow State from daily energy and streak continuity. */
export const computeFlowState = (
  inputIn?: CharacterInput | null,
  energyIn?: DailyEnergyResult,
): FlowStateId => {
  const input = inputIn || {};
  if (input.forceFlowState) return input.forceFlowState;

  const energy = energyIn ?? computeDailyEnergy(input);
  const streak = Math.floor(cleanNonNeg(input.streakDays));
  const workouts = Math.floor(cleanNonNeg(input.workoutsToday));
  const daysSince =
    typeof input.daysSinceWorkout === 'number' && Number.isFinite(input.daysSinceWorkout)
      ? Math.max(0, Math.floor(input.daysSinceWorkout))
      : null;
  const hour =
    typeof input.hour === 'number' && Number.isFinite(input.hour)
      ? clamp(Math.floor(input.hour), 0, 23)
      : 12;

  if (streak === 0 && daysSince !== null && daysSince >= 2 && !input.streakSavedToday && workouts === 0) {
    return 'broken';
  }
  if (input.missionComplete || energy.score >= 85 || (workouts > 0 && energy.score >= 70)) {
    return 'full';
  }
  if (input.isRestDay && (streak > 0 || input.streakSavedToday)) {
    return 'standby';
  }
  if (input.streakAtRisk || (workouts === 0 && energy.score < 30 && hour >= 16)) {
    return 'low';
  }
  if (workouts === 0 && energy.score === 0 && streak === 0) {
    return 'low';
  }
  return 'standby';
};

/**
 * Choose which artwork file renders on stage.
 * - Broken Flow always uses the kneeling unlit armor pose.
 * - Low Flow always uses the dimmed slouched pose.
 * - Evolved tiers (Day 7+, 14+, 30+) show their evolved armor color in Standby / Full Flow.
 * - Day 1-6 uses the dedicated Full Flow / Standby poses (and transparent hero-light in light Standby).
 */
export const resolveCharacterVisual = (
  flowState: FlowStateId,
  tier: StreakTierSpec,
  theme: CharacterTheme = 'dark',
): CharacterVisual => {
  let asset: string;
  let usesTransparentHero = false;

  if (flowState === 'broken') {
    asset = FLOW_STATE_ASSETS.broken;
  } else if (flowState === 'low') {
    asset = FLOW_STATE_ASSETS.low;
  } else if (tier.id !== 'spark') {
    asset = tier.armorAsset;
  } else if (flowState === 'full') {
    asset = FLOW_STATE_ASSETS.full;
  } else if (theme === 'light') {
    asset = HERO_LIGHT_ASSET;
    usesTransparentHero = true;
  } else {
    asset = FLOW_STATE_ASSETS.standby;
  }

  return {
    asset,
    flameAsset: tier.flameAsset,
    orbAsset: ENERGY_ORB_ASSET,
    avatarAsset: tier.armorAsset,
    dimmed: flowState === 'low' || flowState === 'broken',
    elevated: flowState === 'full',
    usesTransparentHero,
  };
};

/** Pure Streak Saver transition: protects a missed run and restores the previous streak. */
export const applyStreakSaver = (
  currentStreak: number,
  previousStreak: number,
  saversRemaining: number,
): { ok: boolean; nextStreak: number; nextSavers: number } => {
  const savers = Math.floor(cleanNonNeg(saversRemaining));
  const cur = Math.floor(cleanNonNeg(currentStreak));
  const prev = Math.floor(cleanNonNeg(previousStreak));
  if (savers <= 0) {
    return { ok: false, nextStreak: cur, nextSavers: 0 };
  }
  const restored = Math.max(cur, prev, 1);
  return { ok: true, nextStreak: restored, nextSavers: savers - 1 };
};

/** Build the complete, UI-ready character snapshot from daily activity and streak signals. */
export const buildCharacterSnapshot = (inputIn?: CharacterInput | null): CharacterSnapshot => {
  const input = inputIn || {};
  const streakDays = Math.floor(cleanNonNeg(input.streakDays));
  const tierProgress = getStreakTier(streakDays);
  const energy = computeDailyEnergy(input);
  const flowState = computeFlowState(input, energy);
  const weeklyGoal = Math.max(1, Math.floor(cleanNonNeg(input.weeklyWorkoutsGoal) || 3));
  const weeklyDone = clamp(Math.floor(cleanNonNeg(input.weeklyWorkoutsDone)), 0, weeklyGoal);
  const weeklyPct = clamp(Math.round((weeklyDone / weeklyGoal) * 100), 0, 100);
  const savers = Math.floor(cleanNonNeg(input.streakSaversRemaining));
  const theme: CharacterTheme = input.theme === 'light' ? 'light' : 'dark';

  let mode: CompanionMode;
  if (input.forceMode) {
    mode = input.forceMode;
  } else if (flowState === 'broken' || (flowState === 'low' && (input.daysSinceWorkout ?? 0) >= 2)) {
    mode = 'easy-reentry';
  } else if (input.isRestDay && flowState !== 'full') {
    mode = 'rest-recharge';
  } else {
    mode = 'active';
  }

  const streakSafe =
    Boolean(input.streakSavedToday) ||
    flowState === 'full' ||
    (streakDays > 0 && flowState === 'standby');

  const canUseStreakSaver = savers > 0 && !input.streakSavedToday && (flowState === 'broken' || flowState === 'low');

  let headline: string;
  let speech: string;

  if (mode === 'rest-recharge') {
    headline = t('Rest Day Recharge');
    speech = t('Recharging armor today. Muscles grow when you rest.');
  } else if (mode === 'easy-reentry') {
    headline = t('Easy Re-Entry');
    speech = t('Busy couple of days? No stress. One quick session restores your Flow.');
  } else if (flowState === 'full') {
    headline = t('Full Flow Active');
    speech = t('Energy maxed out. Your armor is glowing at peak output today.');
  } else if (flowState === 'low') {
    headline = t('Low Flow');
    speech = t('Armor is running dim. Log a workout or recovery to bring your Flow back.');
  } else {
    headline = t('Flow Standby');
    speech =
      streakDays === 0
        ? t('Ready for Day 1. Complete a workout to charge your Energy orb.')
        : t('Armor online. Fill your Energy orb today to hit Full Flow.');
  }

  return {
    streakDays,
    tierProgress,
    energy,
    flowState,
    flowStateName: flowStateDisplayName(flowState),
    mode,
    headline,
    speech,
    weeklyDone,
    weeklyGoal,
    weeklyPct,
    streakSafe,
    streakSaversRemaining: savers,
    canUseStreakSaver,
    visual: resolveCharacterVisual(flowState, tierProgress.tier, theme),
  };
};

export interface WeekDaySlot {
  index: number;
  shortCode: string;
  status: 'done' | 'saved' | 'today' | 'upcoming';
}

/**
 * 7-day Duolingo-style streak progress row showing how close the user is to
 * completing their current 7-day evolution cycle.
 */
export const buildWeekStreakStrip = (
  streakDaysIn: unknown,
  streakSavedToday = false,
): WeekDaySlot[] => {
  const days = Math.floor(cleanNonNeg(streakDaysIn));
  const codes = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  // Progress inside the current 7-day block (1..7 when streak > 0, 0 when broken)
  const completedInCycle = days === 0 ? 0 : ((days - 1) % 7) + 1;
  return codes.map((shortCode, index) => {
    const slotNum = index + 1;
    if (slotNum < completedInCycle) {
      return { index, shortCode, status: 'done' };
    }
    if (slotNum === completedInCycle && completedInCycle > 0) {
      return { index, shortCode, status: streakSavedToday ? 'saved' : 'done' };
    }
    if (slotNum === completedInCycle + 1) {
      return { index, shortCode, status: 'today' };
    }
    return { index, shortCode, status: 'upcoming' };
  });
};

/**
 * Duolingo-style interactive tap reactions: tapping the character makes it
 * respond with a short, expressive line tailored to its Flow State & Tier.
 */
export const getTapReaction = (
  flowState: FlowStateId,
  tierId: StreakTierId,
  tapCount: number,
): string => {
  const idx = Math.abs(Math.floor(tapCount)) % 3;
  if (flowState === 'broken') {
    const lines = [
      t('Hey—no guilt. One 15-min session brings my armor right back.'),
      t('Use a Streak Saver or tap Express Workout. Let’s bounce back.'),
      t('I’m still in your corner. Ready whenever you are.'),
    ];
    return lines[idx];
  }
  if (flowState === 'low') {
    const lines = [
      t('My armor’s getting dim over here. Let’s move for 10 minutes!'),
      t('Feed the Energy orb—even a quick walk wakes me up.'),
      t('Don’t let our fire go cold today. Tap a task below!'),
    ];
    return lines[idx];
  }
  if (flowState === 'full') {
    if (tierId === 'apex') {
      const lines = [
        t('Day 30+ Apex armor! You built an unstoppable habit.'),
        t('Full Flow at legendary tier. Nothing slows us down.'),
        t('Peak energy locked in. Rest well tonight, champion.'),
      ];
      return lines[idx];
    }
    const lines = [
      t('FULL FLOW! Armor is blazing at maximum power today.'),
      t('You crushed it—our streak flame is burning brighter already.'),
      t('Energy orb is charged! Keep this streak rolling tomorrow.'),
    ];
    return lines[idx];
  }
  const lines = [
    t('Armor online! Let’s charge that green Energy orb today.'),
    t('Tap a workout or recovery below and watch me power up.'),
    t('Every 7 days our armor and flame evolve—keep going!'),
  ];
  return lines[idx];
};
