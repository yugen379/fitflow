// The six sticker poses cut from the owner's sheet. Each has one flat edge (and a
// flat bottom): that edge must sit off or flush with the screen, or the sticker
// reads as a pasted picture. `cutInset` is how far, as a share of the width, the
// flat edge sits inside the image.
import peek from '../../assets/fitty/stickers/peek.webp';
import thumbs from '../../assets/fitty/stickers/thumbs.webp';
import point from '../../assets/fitty/stickers/point.webp';
import wave from '../../assets/fitty/stickers/wave.webp';
import bottle from '../../assets/fitty/stickers/bottle.webp';
import flex from '../../assets/fitty/stickers/flex.webp';

export type StickerKind = 'peek' | 'thumbs' | 'point' | 'wave' | 'bottle' | 'flex';

export const STICKERS: Record<StickerKind, { src: string; side: 'left' | 'right'; width: number; height: number; cutInset: number }> = {
  peek: { src: peek, side: 'left', width: 505, height: 584, cutInset: 0.095 },
  thumbs: { src: thumbs, side: 'left', width: 588, height: 605, cutInset: 0.005 },
  point: { src: point, side: 'left', width: 626, height: 610, cutInset: 0.005 },
  wave: { src: wave, side: 'right', width: 588, height: 613, cutInset: 0.005 },
  bottle: { src: bottle, side: 'right', width: 538, height: 616, cutInset: 0.005 },
  flex: { src: flex, side: 'right', width: 584, height: 640, cutInset: 0.005 },
};
