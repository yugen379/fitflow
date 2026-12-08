// The owner's artwork for the four streak tiers.
import emblemSpark from '../../assets/fitty/tier/streak-spark.webp';
import emblemBlaze from '../../assets/fitty/tier/streak-blaze.webp';
import emblemFrost from '../../assets/fitty/tier/streak-frost.webp';
import emblemLegend from '../../assets/fitty/tier/streak-legend.webp';
import fittySpark from '../../assets/fitty/tier/fitty-spark.webp';
import fittyBlaze from '../../assets/fitty/tier/fitty-blaze.webp';
import fittyFrost from '../../assets/fitty/tier/fitty-frost.webp';
import fittyLegend from '../../assets/fitty/tier/fitty-legend.webp';
import type { FittyTier } from './fittyTier';

export const TIER_EMBLEM: Record<FittyTier, string> = { spark: emblemSpark, blaze: emblemBlaze, frost: emblemFrost, legend: emblemLegend };
export const TIER_FITTY: Record<FittyTier, string> = { spark: fittySpark, blaze: fittyBlaze, frost: fittyFrost, legend: fittyLegend };

/** Sampled from the artwork, for the number, checks and embers on black. */
export const TIER_INK: Record<FittyTier, string> = { spark: '#9CFF2E', blaze: '#FF6A1F', frost: '#2FE0FF', legend: '#FFD257' };
export const TIER_SPARK: Record<FittyTier, readonly string[]> = {
  spark: ['#9CFF2E', '#E3FF9A'],
  blaze: ['#FF4A1C', '#FFB347'],
  frost: ['#2FE0FF', '#BDF6FF'],
  legend: ['#FFD257', '#B56CFF'],
};
