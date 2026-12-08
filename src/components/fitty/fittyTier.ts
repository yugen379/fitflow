// Fitty evolution tiers — pure, Firebase-free. A longer streak evolves Fitty's suit colour:
//   day 1-6 green · day 7-13 red/orange · day 14-29 cyan · day 30+ purple & gold.
// Charge (readiness) still wins when Fitty is drained: low/exhausted never take a tier colour.

import type { FittyChargeLevel } from './fittyCharge';

export type FittyTier = 'spark' | 'blaze' | 'frost' | 'legend';

export const TIER_MIN_DAYS: Record<FittyTier, number> = {
  spark: 0,
  blaze: 7,
  frost: 14,
  legend: 30,
};

export const ALL_TIERS: readonly FittyTier[] = ['spark', 'blaze', 'frost', 'legend'];

export interface FittyTierVisual {
  tier: FittyTier;
  /** Flame badge / UI accent. */
  energyDark: string;
  energyLight: string;
  /** CSS filter hue-shift applied to the green artwork. */
  suitFilterDark: string;
  suitFilterLight: string;
}

export const TIER_VISUALS: Record<FittyTier, FittyTierVisual> = {
  spark: {
    tier: 'spark',
    energyDark: '#4ADE80',
    energyLight: '#2E7D32',
    suitFilterDark: 'none',
    suitFilterLight: 'none',
  },
  blaze: {
    tier: 'blaze',
    energyDark: '#FF5A36',
    energyLight: '#C23B1B',
    suitFilterDark: 'hue-rotate(-128deg) saturate(1.35) brightness(1.05)',
    suitFilterLight: 'hue-rotate(-128deg) saturate(1.25)',
  },
  frost: {
    tier: 'frost',
    energyDark: '#22D3EE',
    energyLight: '#0E7490',
    suitFilterDark: 'hue-rotate(62deg) saturate(1.2) brightness(1.05)',
    suitFilterLight: 'hue-rotate(62deg) saturate(1.15)',
  },
  legend: {
    tier: 'legend',
    energyDark: '#C084FC',
    energyLight: '#7E22CE',
    suitFilterDark: 'hue-rotate(158deg) saturate(1.2) brightness(1.08)',
    suitFilterLight: 'hue-rotate(158deg) saturate(1.15)',
  },
};

export const tierForStreak = (streakDays: number): FittyTier => {
  const d = Number.isFinite(streakDays) ? Math.max(0, Math.floor(streakDays)) : 0;
  if (d >= TIER_MIN_DAYS.legend) return 'legend';
  if (d >= TIER_MIN_DAYS.frost) return 'frost';
  if (d >= TIER_MIN_DAYS.blaze) return 'blaze';
  return 'spark';
};

/** Days until the next evolution, or null at the top tier. */
export const nextEvolution = (
  streakDays: number,
): { tier: FittyTier; daysLeft: number } | null => {
  const cur = tierForStreak(streakDays);
  const idx = ALL_TIERS.indexOf(cur);
  const next = ALL_TIERS[idx + 1];
  if (!next) return null;
  return { tier: next, daysLeft: TIER_MIN_DAYS[next] - Math.max(0, Math.floor(streakDays || 0)) };
};

/** A drained Fitty keeps the charge look; only rested Fitty shows the evolved colour. */
export const tierApplies = (charge: FittyChargeLevel): boolean =>
  charge === 'full' || charge === 'good';

export const tierSuitFilter = (tier: FittyTier, charge: FittyChargeLevel, theme: 'dark' | 'light'): string => {
  if (!tierApplies(charge)) return 'none';
  const v = TIER_VISUALS[tier];
  return theme === 'light' ? v.suitFilterLight : v.suitFilterDark;
};
