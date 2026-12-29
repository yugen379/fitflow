/**
 * Fitty's streak colour, put into his pictures and paints once instead of over every frame (2026-12-29). The tier's look was an SVG
 * filter over his moving canvas (FittyRigLook, FittyLensFilter): the OPPO worked it out again for every frame, and the win summary ran
 * at 45 frames a second with it, 90 without. On his own thread each picture of the file is tinted as it is decoded and each paint as it
 * is set, with the same sums as the filter, step for step (as shareCard.ts does for the shared picture).
 */
import { RIG_LENS_LIGHT, tierRigFilterSteps, type FittyTier } from '../../fittyTier';

/** 9 factors: the new red, green and blue from the old ones, then clamped. */
type Step = number[];
const stepsOf = (tier: FittyTier): Step[] => tierRigFilterSteps(tier).map(({ fn, value }) => {
  if (fn === 'brightness') return [value, 0, 0, 0, value, 0, 0, 0, value];
  if (fn === 'saturate') {
    const s = value;
    return [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s];
  }
  const c = Math.cos((value * Math.PI) / 180);
  const n = Math.sin((value * Math.PI) / 180);
  return [0.213 + c * 0.787 - n * 0.213, 0.715 - c * 0.715 - n * 0.715, 0.072 - c * 0.072 + n * 0.928,
    0.213 - c * 0.213 + n * 0.143, 0.715 + c * 0.285 + n * 0.14, 0.072 - c * 0.072 - n * 0.283,
    0.213 - c * 0.213 - n * 0.787, 0.715 - c * 0.715 + n * 0.715, 0.072 + c * 0.928 + n * 0.072];
});
const unit = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export interface Tint {
  /** Tints RGBA bytes (not premultiplied) in place. */
  pixels: (d: Uint8ClampedArray) => void;
  /** A CSS colour as the runtime writes it, tinted. Anything it cannot read comes back as it was. */
  paint: (css: string) => string;
  /** The same for a colour as a number (alpha, red, green, blue: 8 bits each). */
  ink: (argb: number) => number;
}

export const makeTint = (tier: FittyTier): Tint | null => {
  const steps = stepsOf(tier);
  if (!steps.length) return null;
  const light = [1, 3, 5].map((i) => parseInt(RIG_LENS_LIGHT[tier].slice(i, i + 2), 16) / 255);
  const out = [0, 0, 0];
  const mix = (r0: number, g0: number, b0: number): void => {
    let r = r0, g = g0, b = b0;
    for (const m of steps) {
      const x = unit(m[0] * r + m[1] * g + m[2] * b), y = unit(m[3] * r + m[4] * g + m[5] * b), z = unit(m[6] * r + m[7] * g + m[8] * b);
      r = x; g = y; b = z;
    }
    // the eye key: black over any colour bluer than it is green, then the lens light over the key itself
    const blue = b0 - g0;
    const rim = 1 - unit(4 * blue - 0.2), lens = unit(1.667 * blue - 0.667);
    out[0] = r * rim * (1 - lens) + light[0] * lens;
    out[1] = g * rim * (1 - lens) + light[1] * lens;
    out[2] = b * rim * (1 - lens) + light[2] * lens;
  };
  const known = new Map<string, string>();
  const keys = new Uint32Array(65536);
  const vals = new Uint32Array(65536);
  const bytes = new Uint8ClampedArray(3);
  return {
    ink: (argb) => {
      mix(((argb >>> 16) & 255) / 255, ((argb >>> 8) & 255) / 255, (argb & 255) / 255);
      const [r, g, b] = out.map((c) => Math.round(c * 255));
      return ((argb & 0xff000000) | (r << 16) | (g << 8) | b) >>> 0;
    },
    // His 62 pictures hold some millions of pixels but far fewer colours: each colour is worked out once and looked up afterwards. Worked out per
    // pixel this took 0.8-1.4 s of every start on the owner's phone (2026-12-29). A slot keeps the last colour that fell on it, so it is always exact.
    pixels: (d) => {
      const px = new Uint32Array(d.buffer, d.byteOffset, d.length >> 2);
      for (let i = 0; i < px.length; i += 1) {
        const v = px[i];
        if (v >>> 24 === 0) continue;
        const rgb = v & 0xffffff;
        const slot = Math.imul(rgb, 0x9e3779b1) >>> 16;
        if (keys[slot] !== rgb + 1) {
          mix((rgb & 255) / 255, ((rgb >>> 8) & 255) / 255, (rgb >>> 16) / 255);
          bytes[0] = out[0] * 255; bytes[1] = out[1] * 255; bytes[2] = out[2] * 255;
          keys[slot] = rgb + 1;
          vals[slot] = bytes[0] | (bytes[1] << 8) | (bytes[2] << 16);
        }
        px[i] = vals[slot] | (v & 0xff000000);
      }
    },
    paint: (css) => {
      const had = known.get(css);
      if (had) return had;
      const m = /^rgba?\(([^)]+)\)$/.exec(css);
      const v = m?.[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      if (!v || v.length < 3 || v.some((n) => !Number.isFinite(n))) return css;
      mix(v[0] / 255, v[1] / 255, v[2] / 255);
      const made = `rgba(${out.map((c) => Math.round(c * 255)).join(',')},${v[3] ?? 1})`;
      if (known.size > 4000) known.clear(); // fading paints make new ones all the time
      known.set(css, made);
      return made;
    },
  };
};
