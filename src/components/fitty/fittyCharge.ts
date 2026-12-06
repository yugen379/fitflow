// Fitty charge-level engine — pure, read-only, Firebase-free.
//
// Maps real FitFlow readiness / recovery data to Fitty's 4 charge levels so
// Fitty always agrees with the Home screen (`src/pages/Home.tsx` recoveryScore).
// Never invents fake numbers and never modifies any existing service.

import { t } from '../../i18n/i18n';

export type FittyChargeLevel = 'full' | 'good' | 'low' | 'exhausted';

/**
 * Single source of truth for charge-level boundaries (0..100 score).
 *   80..100 -> full       (bright neon lime)
 *   60..79  -> good       (steady original green)
 *   35..59  -> low        (dim warm gold / amber)
 *   0..34   -> exhausted  (very dim desaturated flicker — rest, never red/shame)
 */
export const CHARGE_THRESHOLDS = {
  fullMin: 80,
  goodMin: 60,
  lowMin: 35,
  exhaustedMax: 34,
} as const;

export interface FittyChargeVisualSpec {
  level: FittyChargeLevel;
  /** Semantic FitFlow CSS variable token from DESIGN.md / src/index.css (no red). */
  glowToken: string;
  /** CSS filter applied smoothly (400ms) to shift Fitty's glow colour cleanly. */
  suitFilterDark: string;
  suitFilterLight: string;
  /** Hover animation speed multiplier & amplitude feel. */
  hoverDurationSec: number;
  hoverAmplitudePx: number;
  /** Vertical resting offset in px (exhausted hovers slightly lower). */
  hoverBaseOffsetPx: number;
  /** Show crackling spark particles (full charge only). */
  sparks: boolean;
  /** Gentle low-battery flicker (exhausted only). */
  flicker: boolean;
  /** Default facial reaction paired with this charge level. */
  defaultFace: 'excited' | 'happy' | 'tired' | 'sleepy';
}

export const CHARGE_VISUALS: Record<FittyChargeLevel, FittyChargeVisualSpec> = {
  full: {
    level: 'full',
    glowToken: 'var(--accent)',
    suitFilterDark: 'brightness(1.16) saturate(1.28) drop-shadow(0 0 18px rgba(204,255,0,0.55))',
    suitFilterLight: 'brightness(1.06) saturate(1.22) drop-shadow(0 2px 10px rgba(62,127,0,0.42))',
    hoverDurationSec: 2.1,
    hoverAmplitudePx: 9,
    hoverBaseOffsetPx: -4,
    sparks: true,
    flicker: false,
    defaultFace: 'excited',
  },
  good: {
    level: 'good',
    glowToken: 'var(--color-accent-soft)',
    suitFilterDark: 'brightness(1.0) saturate(1.0) drop-shadow(0 0 10px rgba(198,255,61,0.28))',
    suitFilterLight: 'brightness(1.0) saturate(1.0) drop-shadow(0 2px 6px rgba(11,18,32,0.22))',
    hoverDurationSec: 3.1,
    hoverAmplitudePx: 5,
    hoverBaseOffsetPx: 0,
    sparks: false,
    flicker: false,
    defaultFace: 'happy',
  },
  low: {
    level: 'low',
    glowToken: 'var(--accent-4)',
    // Hue-rotate neon-green (~100deg) down toward FitFlow warm gold/amber (~42deg)
    suitFilterDark: 'hue-rotate(-58deg) brightness(0.84) saturate(0.88) drop-shadow(0 0 10px rgba(255,184,0,0.30))',
    suitFilterLight: 'hue-rotate(-58deg) brightness(0.92) saturate(0.90) drop-shadow(0 2px 6px rgba(163,106,0,0.28))',
    hoverDurationSec: 4.4,
    hoverAmplitudePx: 3,
    hoverBaseOffsetPx: 4,
    sparks: false,
    flicker: false,
    defaultFace: 'tired',
  },
  exhausted: {
    level: 'exhausted',
    glowToken: 'var(--text-dim)',
    // Very dim, desaturated cool-warm tone — never red or scary
    suitFilterDark: 'hue-rotate(-54deg) brightness(0.64) saturate(0.28) drop-shadow(0 0 5px rgba(139,149,168,0.22))',
    suitFilterLight: 'hue-rotate(-54deg) brightness(0.76) saturate(0.32) drop-shadow(0 2px 5px rgba(63,76,96,0.22))',
    hoverDurationSec: 5.8,
    hoverAmplitudePx: 2,
    hoverBaseOffsetPx: 10,
    sparks: false,
    flicker: true,
    defaultFace: 'sleepy',
  },
};

export interface HomeRecoveryInput {
  /** Existing readiness/recovery score from Home.tsx (0..100) when available. */
  recoveryScore?: number | null;
  /** Signals matching src/pages/Home.tsx recoveryScore formula. */
  workoutsToday?: number;
  workoutMinutes?: number;
  streak?: number;
  /** Optional fallback daily signals if Home's recoveryScore is not yet loaded. */
  steps?: number | null;
  sleepHours?: number | null;
  waterMl?: number | null;
  caloriesConsumed?: number | null;
  calorieTarget?: number | null;
}

export interface FittyChargeSnapshot {
  score: number;
  level: FittyChargeLevel;
  source: 'home-recovery' | 'derived-today';
  label: string;
  visual: FittyChargeVisualSpec;
}

const cleanNum = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

const clamp = (n: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, n));

/**
 * Pure mirror of the existing `recoveryScore` formula in `src/pages/Home.tsx`
 * (lines 295-306), kept read-only so Fitty's charge always agrees with Home.
 */
export const computeHomeRecoveryScore = (
  streakIn: unknown,
  workoutsTodayIn: unknown,
  workoutMinutesIn: unknown,
): number => {
  const streak = Math.max(0, Math.floor(cleanNum(streakIn) ?? 0));
  const workoutsToday = Math.max(0, Math.floor(cleanNum(workoutsTodayIn) ?? 0));
  const minutesToday = Math.max(0, cleanNum(workoutMinutesIn) ?? 0);

  if (workoutsToday === 0 && minutesToday === 0) {
    return Math.min(96, 74 + Math.min(18, streak * 2));
  }
  const strain = Math.min(46, minutesToday * 0.75 + workoutsToday * 8);
  return Math.max(28, Math.round(88 - strain));
};

/**
 * Fallback deterministic formula when Home's recovery score is unavailable:
 * combines real logged signals for today (sleep, steps, hydration, nutrition,
 * streak, workout load) into a bounded 0..100 readiness/charge score.
 */
export const deriveChargeScoreFromToday = (input: HomeRecoveryInput): number => {
  const sleep = cleanNum(input.sleepHours);
  const steps = cleanNum(input.steps);
  const water = cleanNum(input.waterMl);
  const cals = cleanNum(input.caloriesConsumed);
  const calGoal = cleanNum(input.calorieTarget);
  const streak = Math.max(0, Math.floor(cleanNum(input.streak) ?? 0));
  const workouts = Math.max(0, Math.floor(cleanNum(input.workoutsToday) ?? 0));
  const mins = Math.max(0, cleanNum(input.workoutMinutes) ?? 0);

  let score = 62; // Neutral baseline when minimal signals exist

  if (sleep !== null && sleep > 0) {
    // 7-9h boosts charge (+18), <5h drains charge (-24)
    if (sleep >= 7.5) score += 18;
    else if (sleep >= 6) score += 8;
    else if (sleep >= 5) score -= 10;
    else score -= 24;
  }

  if (steps !== null && steps >= 0) {
    score += Math.min(10, Math.round((steps / 10000) * 10));
  }

  if (water !== null && water > 0) {
    score += Math.min(8, Math.round((water / 3000) * 8));
  }

  if (cals !== null && calGoal !== null && calGoal > 0) {
    const ratio = cals / calGoal;
    if (ratio >= 0.75 && ratio <= 1.15) score += 6;
  }

  score += Math.min(10, streak);

  // Heavy same-day training load reduces remaining battery naturally
  if (workouts > 0 || mins > 0) {
    const load = Math.min(44, mins * 0.5 + workouts * 6);
    score -= Math.round(load);
  }

  return clamp(Math.round(score), 0, 100);
};

/** Map a 0..100 numeric score to one of the 4 charge levels using CHARGE_THRESHOLDS. */
export const chargeLevelFromScore = (scoreIn: unknown): FittyChargeLevel => {
  const raw = cleanNum(scoreIn);
  if (raw === null) return 'good';
  const score = clamp(Math.round(raw), 0, 100);
  if (score >= CHARGE_THRESHOLDS.fullMin) return 'full';
  if (score >= CHARGE_THRESHOLDS.goodMin) return 'good';
  if (score >= CHARGE_THRESHOLDS.lowMin) return 'low';
  return 'exhausted';
};

export const chargeDisplayLabel = (level: FittyChargeLevel): string => {
  switch (level) {
    case 'full': return t('Fully charged');
    case 'good': return t('Good charge');
    case 'low': return t('Low battery');
    case 'exhausted': return t('Recharge day');
  }
};

/**
 * Build Fitty's live charge snapshot.
 * Prefers the exact `recoveryScore` from `Home.tsx`; if absent, computes the
 * same Home recovery score when streak/workout counts exist, or falls back to
 * `deriveChargeScoreFromToday` when richer daily signals are supplied.
 */
export const resolveFittyCharge = (inputIn?: HomeRecoveryInput | null): FittyChargeSnapshot => {
  const input = inputIn || {};
  const direct = cleanNum(input.recoveryScore);

  let score: number;
  let source: FittyChargeSnapshot['source'];

  if (direct !== null) {
    score = clamp(Math.round(direct), 0, 100);
    source = 'home-recovery';
  } else if (
    cleanNum(input.sleepHours) !== null ||
    cleanNum(input.waterMl) !== null ||
    cleanNum(input.steps) !== null ||
    cleanNum(input.caloriesConsumed) !== null
  ) {
    score = deriveChargeScoreFromToday(input);
    source = 'derived-today';
  } else {
    score = computeHomeRecoveryScore(input.streak, input.workoutsToday, input.workoutMinutes);
    source = 'home-recovery';
  }

  const level = chargeLevelFromScore(score);
  return {
    score,
    level,
    source,
    label: chargeDisplayLabel(level),
    visual: CHARGE_VISUALS[level],
  };
};
