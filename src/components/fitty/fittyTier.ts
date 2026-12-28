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
    energyDark: '#9DFF00',
    energyLight: '#3F7F00',
    suitFilterDark: 'none',
    suitFilterLight: 'none',
  },
  blaze: {
    tier: 'blaze',
    energyDark: '#C4122F',
    energyLight: '#8F001A',
    suitFilterDark: 'hue-rotate(-134deg) saturate(2) brightness(0.85)',
    suitFilterLight: 'hue-rotate(-134deg) saturate(1.9) brightness(0.8)',
  },
  frost: {
    tier: 'frost',
    energyDark: '#0FA3A8',
    energyLight: '#0B6B6E',
    suitFilterDark: 'hue-rotate(57deg) saturate(1.2)',
    suitFilterLight: 'hue-rotate(57deg) saturate(1.15) brightness(0.9)',
  },
  legend: {
    tier: 'legend',
    energyDark: '#FFD700',
    energyLight: '#A855F7',
    suitFilterDark: 'hue-rotate(-62deg) saturate(1.6) brightness(1.15)',
    suitFilterLight: 'hue-rotate(-62deg) saturate(1.5)',
  },
};

/**
 * The accent of the celebration screens (owner, 2026-12-22: "the color must match according to the days"): their button, icons and
 * bars take the streak's colour. The rest of the app keeps the lime accent (CLAUDE.md s5). edge: the button's lower edge; ink: its text.
 */
export const TIER_ACCENT: Record<FittyTier, { accent: string; edge: string; ink: string }> = {
  spark: { accent: '#CCFF00', edge: '#6B8F00', ink: '#06070A' },
  blaze: { accent: '#C4122F', edge: '#540012', ink: '#FFFFFF' },
  frost: { accent: '#0FA3A8', edge: '#0B6B6E', ink: '#06070A' },
  legend: { accent: '#FFD700', edge: '#A855F7', ink: '#06070A' },
};

/** Small text in the accent (4.5:1 on black): Ruby is for large text only (CLAUDE.md s5), so Day 7-13 stays white. */
const TIER_SMALL_TEXT: Record<FittyTier, string> = { spark: '#CCFF00', blaze: '#FFFFFF', frost: '#2ED4C7', legend: '#FFD700' };

export const tierForStreak = (streakDays: number): FittyTier => {
  const d = Number.isFinite(streakDays) ? Math.max(0, Math.floor(streakDays)) : 0;
  if (d >= TIER_MIN_DAYS.legend) return 'legend';
  if (d >= TIER_MIN_DAYS.frost) return 'frost';
  if (d >= TIER_MIN_DAYS.blaze) return 'blaze';
  return 'spark';
};

/** The days around a new colour (the last of one tier and the first of the next): it can change while he is on screen. */
export const tierMayChange = (streakDays: number): boolean => tierForStreak(streakDays) !== tierForStreak(streakDays + 1)
  || (streakDays >= 1 && tierForStreak(streakDays) !== tierForStreak(streakDays - 1));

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

/** Owner, 2026-12-10: the streak colour is the same everywhere, so a tired Fitty keeps it too
 * (his tiredness shows in the dim, slow clip, not in losing his colour). */
export const tierApplies = (_charge: FittyChargeLevel): boolean => true;

/** The streak's colour for any flame or number, from the one tier rule. */
export const streakInk = (streakDays: number, theme: 'dark' | 'light' = 'dark'): string => {
  const v = TIER_VISUALS[tierForStreak(streakDays)];
  return theme === 'light' ? v.energyLight : v.energyDark;
};

/**
 * The tier filters for the bendable rig (fitty_rig.riv). Owner, 2026-12-14: "keep the colour that is
 * on the day streak". The rig's own art is the Day 1-6 lime (#9DFF00, hue 84), so Day 1-6 takes no
 * filter; the other three turn that lime into the tier's colour, measured on his glow in the demo
 * (zz-preview/qa/r8-tiers.mjs): Ruby hue ~353, Teal Ocean ~183, gold ~51. The suit filters above
 * were tuned on the older clips' green and land off the palette on this art (magenta 318, green 152).
 * A red as deep as the Ruby needs the lime darkened first: hue-rotate keeps brightness, and lime's is high.
 */
const RIG_FILTER: Record<FittyTier, string> = {
  spark: 'none',
  blaze: 'brightness(0.45) hue-rotate(-98deg) saturate(3.4) brightness(1)',
  frost: 'brightness(0.75) hue-rotate(96deg) saturate(2) brightness(0.8)',
  legend: 'hue-rotate(-30deg) saturate(1.4)',
};
export const tierRigFilter = (tier: FittyTier): string => RIG_FILTER[tier];

/**
 * The rig's lenses (Codex r10/r11: "high-contrast emissive eye layer"). A whole-canvas tier filter dims them with the
 * body (3.8:1 against the visor on the red tier, whose filter starts with brightness(0.45)), so the rig draws its lens
 * cores in a KEY colour and the SVG filter (FittyRigLook.tsx, FittyLensFilter) swaps that key for the light
 * below AFTER the body has taken its tint. Pure white on every tier: the red tier's brightest colour, Ruby #C4122F, is
 * 3.5:1 on black and cannot reach 7:1, and a tinted white (white-pink, white-ice) is off the palettes. The tier shows in
 * the lens rim and glow, which are lime in the rig and take the tint with the body.
 */
export const RIG_LENS_KEY = '#0000FF';
export const RIG_LENS_LIGHT: Record<FittyTier, string> = { spark: '#FFFFFF', blaze: '#FFFFFF', frost: '#FFFFFF', legend: '#FFFFFF' };
/** The rig filter as steps, for the SVG filter that repeats it (same functions, same order). */
export const tierRigFilterSteps = (tier: FittyTier): { fn: 'brightness' | 'hue-rotate' | 'saturate'; value: number }[] =>
  [...RIG_FILTER[tier].matchAll(/(brightness|hue-rotate|saturate)\((-?[\d.]+)(?:deg)?\)/g)].map((m) => ({ fn: m[1] as 'brightness' | 'hue-rotate' | 'saturate', value: Number(m[2]) }));

export const tierSuitFilter = (tier: FittyTier, charge: FittyChargeLevel, theme: 'dark' | 'light'): string => {
  if (!tierApplies(charge)) return 'none';
  const v = TIER_VISUALS[tier];
  return theme === 'light' ? v.suitFilterLight : v.suitFilterDark;
};

/** The celebration screens' colours as CSS variables, set once on the screen's root: --slab (accent), --slab-edge, --slab-ink, --slab-text (small text). */
export const tierVars = (streakDays: number): Record<`--${string}`, string> => {
  const tier = tierForStreak(streakDays);
  const a = TIER_ACCENT[tier];
  return { '--slab': a.accent, '--slab-edge': a.edge, '--slab-ink': a.ink, '--slab-text': TIER_SMALL_TEXT[tier] };
};
