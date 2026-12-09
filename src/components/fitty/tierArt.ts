// The owner's artwork for the four streak tiers.
import emblemSpark from '../../assets/fitty/tier/streak-spark.webp';
import emblemBlaze from '../../assets/fitty/tier/streak-blaze.webp';
import emblemFrost from '../../assets/fitty/tier/streak-frost.webp';
import emblemLegend from '../../assets/fitty/tier/streak-legend.webp';
import type { FittyTier } from './fittyTier';

export const TIER_EMBLEM: Record<FittyTier, string> = { spark: emblemSpark, blaze: emblemBlaze, frost: emblemFrost, legend: emblemLegend };

/** The owner's strict tier palette (CLAUDE.md section 5; Day 7 Ruby #C4122F chosen 2026-12-09). */
export const TIER_INK: Record<FittyTier, string> = { spark: '#9DFF00', blaze: '#C4122F', frost: '#0FA3A8', legend: '#FFD700' };
export const TIER_SPARK: Record<FittyTier, readonly string[]> = {
  spark: ['#9DFF00', '#9DFF00'],
  blaze: ['#C4122F', '#8F001A'],
  frost: ['#0FA3A8', '#2ED4C7'],
  legend: ['#FFD700', '#A855F7'],
};
/** Ruby is 3.47:1 on black: big numbers only. Small labels on it stay white. */
export const TIER_LABEL: Record<FittyTier, string> = { spark: '#9DFF00', blaze: '#FFFFFF', frost: '#0FA3A8', legend: '#FFD700' };
/** The tick drawn on a filled day disc. */
export const TIER_CHECK: Record<FittyTier, string> = { spark: '#000000', blaze: '#FFFFFF', frost: '#000000', legend: '#000000' };
