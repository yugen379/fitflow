// The owner's colour sticker sheets (2026-12-09): one set per evolved tier, six poses each.
// Day 7-13 ruby (blaze), Day 14-29 teal (frost), Day 30+ gold and violet (legend). Day 1-6
// keeps the green set in stickerMeta.ts. Same edge rules as there: `side` is the flat edge.
import type { FittyTier } from './fittyTier';
import type { StickerKind } from './stickerMeta';
import blaze_thumbs from '../../assets/fitty/stickers/tier/blaze-thumbs.webp';
import blaze_wave from '../../assets/fitty/stickers/tier/blaze-wave.webp';
import blaze_flex from '../../assets/fitty/stickers/tier/blaze-flex.webp';
import blaze_punch from '../../assets/fitty/stickers/tier/blaze-punch.webp';
import blaze_point from '../../assets/fitty/stickers/tier/blaze-point.webp';
import blaze_think from '../../assets/fitty/stickers/tier/blaze-think.webp';
import frost_thumbs from '../../assets/fitty/stickers/tier/frost-thumbs.webp';
import frost_wave from '../../assets/fitty/stickers/tier/frost-wave.webp';
import frost_flex from '../../assets/fitty/stickers/tier/frost-flex.webp';
import frost_punch from '../../assets/fitty/stickers/tier/frost-punch.webp';
import frost_point from '../../assets/fitty/stickers/tier/frost-point.webp';
import frost_think from '../../assets/fitty/stickers/tier/frost-think.webp';
import legend_thumbs from '../../assets/fitty/stickers/tier/legend-thumbs.webp';
import legend_wave from '../../assets/fitty/stickers/tier/legend-wave.webp';
import legend_flex from '../../assets/fitty/stickers/tier/legend-flex.webp';
import legend_punch from '../../assets/fitty/stickers/tier/legend-punch.webp';
import legend_point from '../../assets/fitty/stickers/tier/legend-point.webp';
import legend_think from '../../assets/fitty/stickers/tier/legend-think.webp';

export type TierPose = 'thumbs' | 'wave' | 'flex' | 'punch' | 'point' | 'think';
export type ColourTier = Exclude<FittyTier, 'spark'>;
export interface StickerArt {
  src: string; side: 'left' | 'right'; width: number; height: number; cutInset: number;
  /** A whole sticker with an outline all round (the pack's scene art): it sits fully on screen, unfaded. */
  whole?: boolean;
  /** Art from an earlier tier: recoloured to the user's tier like the green set. */
  tint?: boolean;
}

export const TIER_STICKERS: Record<`${ColourTier}-${TierPose}`, StickerArt> = {
  'blaze-thumbs': { src: blaze_thumbs, side: 'right', width: 522, height: 620, cutInset: 0.01 },
  'blaze-wave': { src: blaze_wave, side: 'left', width: 582, height: 620, cutInset: 0.009 },
  'blaze-flex': { src: blaze_flex, side: 'right', width: 600, height: 620, cutInset: 0.009 },
  'blaze-punch': { src: blaze_punch, side: 'left', width: 575, height: 620, cutInset: 0.009 },
  'blaze-point': { src: blaze_point, side: 'right', width: 481, height: 620, cutInset: 0.011 },
  'blaze-think': { src: blaze_think, side: 'left', width: 431, height: 620, cutInset: 0.16 },
  'frost-thumbs': { src: frost_thumbs, side: 'right', width: 567, height: 620, cutInset: 0.009 },
  'frost-wave': { src: frost_wave, side: 'left', width: 614, height: 620, cutInset: 0.009 },
  'frost-flex': { src: frost_flex, side: 'right', width: 588, height: 620, cutInset: 0.018 },
  'frost-punch': { src: frost_punch, side: 'left', width: 547, height: 620, cutInset: 0.01 },
  'frost-point': { src: frost_point, side: 'right', width: 637, height: 620, cutInset: 0.01 },
  'frost-think': { src: frost_think, side: 'left', width: 473, height: 620, cutInset: 0.011 },
  'legend-thumbs': { src: legend_thumbs, side: 'right', width: 544, height: 620, cutInset: 0.013 },
  'legend-wave': { src: legend_wave, side: 'left', width: 619, height: 620, cutInset: 0.009 },
  'legend-flex': { src: legend_flex, side: 'right', width: 566, height: 620, cutInset: 0.011 },
  'legend-punch': { src: legend_punch, side: 'left', width: 617, height: 620, cutInset: 0.01 },
  'legend-point': { src: legend_point, side: 'right', width: 572, height: 620, cutInset: 0.011 },
  'legend-think': { src: legend_think, side: 'left', width: 434, height: 620, cutInset: 0.015 },
};

/** The colour pose for a sticker moment. Bottle (water) has no colour pose and keeps the green art. */
export const tierPoseFor = (kind: StickerKind, random: () => number = Math.random): TierPose | null => {
  switch (kind) {
    case 'thumbs': return 'thumbs';
    case 'wave': return 'wave';
    case 'flex': return 'flex';
    case 'peek': return 'think';
    case 'point': return random() < 0.5 ? 'point' : 'punch';
    default: return null;
  }
};
