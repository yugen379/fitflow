// Fitty charge-level engine — pure, read-only, Firebase-free.
//
// Maps real FitFlow readiness / recovery data to Fitty's 4 charge levels so
// Fitty always agrees with the Home screen (`src/pages/Home.tsx` recoveryScore).
// Never invents fake numbers and never modifies any existing service.

import { t } from '../../i18n/i18n';

export type FittyChargeLevel = 'full' | 'good' | 'low' | 'exhausted';

/**
 * Single source of truth for charge-level boundaries (0..100 score).
 *   80..100 -> full       (bright neon lime/green)
 *   60..79  -> good       (steady original green)
 *   35..59  -> low        (dimmed FitFlow gold token --accent-4)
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
  /** Primary energy colour for radial glow gradients & UI accents (dark / light). */
  energyDark: string;
  energyLight: string;
  /** Soft tight radial-gradient core bloom behind Fitty (zero drop-shadow mud!). */
  bodyBloomDark: string;
  bodyBloomLight: string;
  /** Soft radial-gradient eye & hand bloom colour stops (screen-blended, transparent edges). */
  eyeBloomDark: string;
  eyeBloomLight: string;
  /** Smooth 400ms artwork colour/luminance adjustment (NO whole-box drop-shadow halo!). */
  suitFilterDark: string;
  suitFilterLight: string;
  /** Hover & limb animation speed & amplitude (smooth sine bob 6..10px for active states). */
  hoverDurationSec: number;
  hoverAmplitudePx: number;
  /** Vertical resting offset in px (exhausted hovers slightly lower). */
  hoverBaseOffsetPx: number;
  /** Secondary ribbon & shard drift duration. */
  ribbonDurationSec: number;
  /** Show soft feathered luminous energy motes (full charge only). */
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
    energyDark: '#CCFF00',
    energyLight: '#3E7F00',
    // Crisp tight emerald-neon bloom — strictly green/lime, ZERO yellow-olive mud!
    bodyBloomDark:
      'radial-gradient(ellipse at 50% 46%, rgba(42, 232, 118, 0.24) 0%, rgba(74, 222, 128, 0.08) 38%, rgba(42, 232, 118, 0) 64%)',
    bodyBloomLight:
      'radial-gradient(ellipse at 50% 46%, rgba(46, 125, 50, 0.14) 0%, rgba(74, 222, 128, 0.05) 38%, rgba(46, 125, 50, 0) 64%)',
    eyeBloomDark:
      'radial-gradient(ellipse at center, rgba(220, 255, 210, 0.92) 0%, rgba(74, 222, 128, 0.50) 42%, rgba(42, 232, 118, 0) 70%)',
    eyeBloomLight:
      'radial-gradient(ellipse at center, rgba(220, 255, 210, 0.66) 0%, rgba(74, 222, 128, 0.28) 42%, rgba(42, 232, 118, 0) 70%)',
    suitFilterDark: 'brightness(1.10) saturate(1.16)',
    suitFilterLight: 'brightness(1.03) saturate(1.12)',
    hoverDurationSec: 2.8,
    hoverAmplitudePx: 9,
    hoverBaseOffsetPx: -4,
    ribbonDurationSec: 2.5,
    sparks: true,
    flicker: false,
    defaultFace: 'excited',
  },
  good: {
    level: 'good',
    glowToken: 'var(--color-accent-soft)',
    energyDark: '#4ADE80',
    energyLight: '#2E7D32',
    bodyBloomDark:
      'radial-gradient(ellipse at 50% 46%, rgba(42, 232, 118, 0.15) 0%, rgba(74, 222, 128, 0.05) 36%, rgba(42, 232, 118, 0) 62%)',
    bodyBloomLight:
      'radial-gradient(ellipse at 50% 46%, rgba(46, 125, 50, 0.09) 0%, rgba(46, 125, 50, 0.03) 36%, rgba(46, 125, 50, 0) 62%)',
    eyeBloomDark:
      'radial-gradient(ellipse at center, rgba(210, 255, 220, 0.78) 0%, rgba(74, 222, 128, 0.38) 42%, rgba(42, 232, 118, 0) 70%)',
    eyeBloomLight:
      'radial-gradient(ellipse at center, rgba(210, 255, 220, 0.50) 0%, rgba(74, 222, 128, 0.20) 42%, rgba(42, 232, 118, 0) 70%)',
    suitFilterDark: 'brightness(1.0) saturate(1.0)',
    suitFilterLight: 'brightness(1.0) saturate(1.0)',
    hoverDurationSec: 3.4,
    hoverAmplitudePx: 7,
    hoverBaseOffsetPx: 0,
    ribbonDurationSec: 3.5,
    sparks: false,
    flicker: false,
    defaultFace: 'happy',
  },
  low: {
    level: 'low',
    glowToken: 'var(--accent-4)',
    energyDark: '#FFB800',
    energyLight: '#A36A00',
    bodyBloomDark:
      'radial-gradient(ellipse at 50% 46%, rgba(255, 184, 0, 0.18) 0%, rgba(255, 184, 0, 0.05) 36%, rgba(255, 184, 0, 0) 64%)',
    bodyBloomLight:
      'radial-gradient(ellipse at 50% 46%, rgba(163, 106, 0, 0.11) 0%, rgba(255, 184, 0, 0.04) 38%, rgba(163, 106, 0, 0) 64%)',
    eyeBloomDark:
      'radial-gradient(ellipse at center, rgba(255, 226, 150, 0.56) 0%, rgba(255, 184, 0, 0.28) 42%, rgba(255, 184, 0, 0) 70%)',
    eyeBloomLight:
      'radial-gradient(ellipse at center, rgba(255, 214, 110, 0.42) 0%, rgba(255, 184, 0, 0.18) 42%, rgba(255, 184, 0, 0) 70%)',
    // Dim only, never a hue shift: the suit keeps its tier colour (owner rule: Day 1-6 is #9DFF00; a gold
    // rotate on the green suit read as muddy brown on the phone, 2026-12-11).
    suitFilterDark: 'brightness(0.82) saturate(0.85)',
    suitFilterLight: 'brightness(0.88) saturate(0.85)',
    hoverDurationSec: 4.4,
    hoverAmplitudePx: 4,
    hoverBaseOffsetPx: 5,
    ribbonDurationSec: 5.0,
    sparks: false,
    flicker: false,
    defaultFace: 'tired',
  },
  exhausted: {
    level: 'exhausted',
    glowToken: 'var(--text-dim)',
    energyDark: '#8B95A8',
    energyLight: '#626E80',
    bodyBloomDark:
      'radial-gradient(ellipse at 50% 46%, rgba(139, 149, 168, 0.12) 0%, rgba(139, 149, 168, 0.03) 36%, rgba(139, 149, 168, 0) 65%)',
    bodyBloomLight:
      'radial-gradient(ellipse at 50% 46%, rgba(98, 110, 128, 0.08) 0%, rgba(98, 110, 128, 0) 65%)',
    eyeBloomDark:
      'radial-gradient(ellipse at center, rgba(185, 198, 218, 0.34) 0%, rgba(139, 149, 168, 0.14) 38%, rgba(139, 149, 168, 0) 70%)',
    eyeBloomLight:
      'radial-gradient(ellipse at center, rgba(160, 174, 196, 0.24) 0%, rgba(139, 149, 168, 0.08) 38%, rgba(139, 149, 168, 0) 70%)',
    suitFilterDark: 'brightness(0.68) saturate(0.6)',
    suitFilterLight: 'brightness(0.78) saturate(0.6)',
    hoverDurationSec: 5.8,
    hoverAmplitudePx: 2.5,
    hoverBaseOffsetPx: 11,
    ribbonDurationSec: 7.0,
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
  /** The user's personal daily step goal (useStepGoal); absent → 10,000. */
  stepGoal?: number | null;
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
    if (sleep >= 7.5) score += 18;
    else if (sleep >= 6) score += 8;
    else if (sleep >= 5) score -= 10;
    else score -= 24;
  }

  if (steps !== null && steps >= 0) {
    const goal = cleanNum(input.stepGoal);
    score += Math.min(10, Math.round((steps / (goal !== null && goal > 0 ? goal : 10000)) * 10));
  }

  if (water !== null && water > 0) {
    score += Math.min(8, Math.round((water / 3000) * 8));
  }

  if (cals !== null && calGoal !== null && calGoal > 0) {
    const ratio = cals / calGoal;
    if (ratio >= 0.75 && ratio <= 1.15) score += 6;
  }

  score += Math.min(10, streak);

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
