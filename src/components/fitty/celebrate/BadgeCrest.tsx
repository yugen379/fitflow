// The category crests (owner spec 2026-12-13, screens 3A/3B/3C and G1). Badges wear MEDAL
// colours by streak length: bronze 1-2 days, silver 3-6, gold 7-13, emerald 14-29,
// diamond 30+ (a faceted ice gem with a fine gold edge). The palette is the owner's final
// table (2026-12-13); rive/badge_crest/scene.rml wears the same colours and the same icons.
// The flame keeps its own colours: `crestPalette` below is the flame's, unchanged.
import React, { useEffect, useId } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { t } from '../../../i18n/i18n';
import { tierForStreak, type FittyTier } from '../fittyTier';
import type { CatKind } from './categoryStreaks';

export type CrestKind = CatKind | 'trifecta';
export type CrestState = 'idle' | 'drop' | 'crack' | 'pulse';

/** deep (fill), mid (ring), bright (glyph), hi (highlight). FLAME colours: do not change. */
export interface CrestPalette { deep: string; mid: string; bright: string; hi: string }
export const CREST_PALETTE: Record<FittyTier, CrestPalette> = {
  spark: { deep: '#0A0D0C', mid: '#9DFF00', bright: '#9DFF00', hi: '#9DFF00' },
  blaze: { deep: '#2B010B', mid: '#8F001A', bright: '#C4122F', hi: '#C4122F' },
  frost: { deep: '#062C30', mid: '#0B6B6E', bright: '#0FA3A8', hi: '#2ED4C7' },
  legend: { deep: '#0A0D0C', mid: '#A855F7', bright: '#FFD700', hi: '#FFD700' },
};
export const crestPalette = (streak: number): CrestPalette => CREST_PALETTE[tierForStreak(streak)];

// ── Medal tiers (badges only) ──────────────────────────────────────────────
export type MedalName = 'bronze' | 'silver' | 'gold' | 'emerald' | 'diamond';
/**
 * `deep`/`mid`/`bright`/`hi` are the medal's colours for the words and bars around it
 * (bright is readable on black). The rest is the owner's table.
 */
export interface MedalPalette extends CrestPalette {
  name: MedalName;
  /** face gradient, top to bottom */
  base: [string, string];
  /** specular highlight */
  spec: string;
  /** bevel shadow */
  shadow: string;
  /** rim */
  rim: string;
  /** the recessed centre the icon sits in, top to bottom */
  well: [string, string];
  /** aura colour and its peak opacity (a soft falloff to nothing, never a ring) */
  aura: string;
  auraA: number;
  /** particle opacity (dimmer than the rim) */
  bitsA: number;
  /** diamond only: the fine gold edge, the facet colours (lit, shaded) and the glints */
  edge?: string;
  facets?: [string, string];
  glints?: [string, string];
}
export const MEDAL_TIERS: readonly { min: number; palette: MedalPalette }[] = [
  { min: 0, palette: { name: 'bronze', deep: '#48230E', mid: '#713713', bright: '#B86A32', hi: '#FFD1A6',
    base: ['#B86A32', '#713713'], spec: '#FFD1A6', shadow: '#48230E', rim: '#6E340B', well: ['#48230E', '#713713'],
    aura: '#FF9E44', auraA: 0.10, bitsA: 0.08 } },
  { min: 3, palette: { name: 'silver', deep: '#465163', mid: '#9AA6B8', bright: '#E8EEF5', hi: '#FFFFFF',
    base: ['#E8EEF5', '#9AA6B8'], spec: '#FFFFFF', shadow: '#465163', rim: '#5A6578', well: ['#465163', '#9AA6B8'],
    aura: '#C8D8F0', auraA: 0.10, bitsA: 0.08 } },
  { min: 7, palette: { name: 'gold', deep: '#744800', mid: '#D99A00', bright: '#FFE047', hi: '#FFF9C4',
    base: ['#FFE047', '#D99A00'], spec: '#FFF9C4', shadow: '#744800', rim: '#995C00', well: ['#744800', '#D99A00'],
    aura: '#FFC800', auraA: 0.12, bitsA: 0.09 } },
  { min: 14, palette: { name: 'emerald', deep: '#022C29', mid: '#087B70', bright: '#A7E9D8', hi: '#A7E9D8',
    base: ['#087B70', '#03463F'], spec: '#A7E9D8', shadow: '#022C29', rim: '#01443C', well: ['#022C29', '#03463F'],
    aura: '#00A889', auraA: 0.10, bitsA: 0.08 } },
  { min: 30, palette: { name: 'diamond', deep: '#778B9A', mid: '#C7D8E5', bright: '#F8FCFF', hi: '#FFFFFF',
    base: ['#F8FCFF', '#C7D8E5'], spec: '#FFFFFF', shadow: '#778B9A', rim: '#9EADAA', well: ['#C7D8E5', '#AFC7D8'],
    aura: '#D6E8F2', auraA: 0.08, bitsA: 0.06, edge: '#C6A75E', facets: ['#FFFFFF', '#AFC7D8'], glints: ['#B8E6DF', '#EAD9C1'] } },
];
/** 0 bronze, 1 silver, 2 gold, 3 emerald, 4 diamond (the badge_crest.riv tierColorIndex). */
export const medalTier = (streak: number): number => {
  let i = 0;
  MEDAL_TIERS.forEach((m, k) => { if (streak >= m.min) i = k; });
  return i;
};
export const medalPalette = (streak: number): MedalPalette => MEDAL_TIERS[medalTier(streak)].palette;
/** The next medal and how many days until it, or null at diamond. */
export const nextMedal = (streak: number): { name: MedalName; daysLeft: number } | null => {
  const next = MEDAL_TIERS[medalTier(streak) + 1];
  return next ? { name: next.palette.name, daysLeft: next.min - streak } : null;
};
/** Days on which the badge cracks into a new medal. */
export const MEDAL_MILESTONES: ReadonlySet<number> = new Set(MEDAL_TIERS.slice(1).map((m) => m.min));
export const medalLabel = (name: MedalName): string =>
  name === 'bronze' ? t('Bronze') : name === 'silver' ? t('Silver') : name === 'gold' ? t('Gold') : name === 'emerald' ? t('Emerald') : t('Diamond');

/** Owner motion standard: one spring for everything. */
export const SPRING = { type: 'spring', stiffness: 380, damping: 22, mass: 0.8 } as const;
const SNAP = { type: 'spring', stiffness: 900, damping: 30, mass: 0.6 } as const;
/** the action beat: reaches 1.14x in ~350 ms, then hands over to SPRING to settle */
const BURST = { type: 'spring', stiffness: 600, damping: 24, mass: 0.8, restDelta: 0.01, restSpeed: 0.6 } as const;

// ── Icons (the same shapes as rive/badge_crest/scene.rml, in its units, centred on 0,0) ──
// Near-white with a dark keyline on every medal. Each part is painted keyline first, fill
// second, so a part in front is separated from the one behind it by its keyline.
const KEYLINE = '#141A20';
interface IconPart { t?: string; g: 'a' | 'b'; d: string }
const ICONS: Record<CatKind, { t?: string; parts: IconPart[] }> = {
  steps: { parts: [
    { t: 'translate(-27 16) rotate(-11.5)', g: 'a', d: 'M-14.9 -35.7C-12 -43.4 -8.2 -46 0 -46L0 -46C7.2 -46 11.8 -42.2 13.3 -35.2L14.2 -30.9C17 -18 17 -18 15 -5L13.9 2.1C13.3 5.7 10.7 8 7 8L-6 8C-10.3 8 -12.5 6.3 -13.8 2.3L-16.7 -6.7C-21 -20 -21 -20 -16 -33L-14.9 -35.7ZM-11 24C-11 21.2 -8.8 19 -6 19L7 19C9.8 19 12 21.2 12 24L12 34.5C12 40.9 6.9 46 0.5 46L0.5 46C-5.9 46 -11 40.9 -11 34.5L-11 24Z' },
    { t: 'translate(27 -16) rotate(11.5)', g: 'a', d: 'M-13.3 -35.2C-11.8 -42.2 -7.2 -46 0 -46L0 -46C8.2 -46 12 -43.4 14.9 -35.7L16 -33C21 -20 21 -20 16.7 -6.7L13.8 2.3C12.5 6.3 10.3 8 6 8L-7 8C-10.7 8 -13.3 5.7 -13.9 2.1L-15 -5C-17 -18 -17 -18 -14.2 -30.9L-13.3 -35.2ZM-12 24C-12 21.2 -9.8 19 -7 19L6 19C8.8 19 11 21.2 11 24L11 34.5C11 40.9 5.9 46 -0.5 46L-0.5 46C-6.9 46 -12 40.9 -12 34.5L-12 24Z' },
  ] },
  workout: { t: 'rotate(-20.1)', parts: [
    { g: 'b', d: 'M-74 -2C-74 -5.3 -71.3 -8 -68 -8L68 -8C71.3 -8 74 -5.3 74 -2L74 2C74 5.3 71.3 8 68 8L-68 8C-71.3 8 -74 5.3 -74 2L-74 -2Z' },
    { g: 'b', d: 'M-63 -18C-63 -21.3 -60.3 -24 -57 -24L-50 -24C-46.7 -24 -44 -21.3 -44 -18L-44 18C-44 21.3 -46.7 24 -50 24L-57 24C-60.3 24 -63 21.3 -63 18L-63 -18ZM44 -18C44 -21.3 46.7 -24 50 -24L57 -24C60.3 -24 63 -21.3 63 -18L63 18C63 21.3 60.3 24 57 24L50 24C46.7 24 44 21.3 44 18L44 -18Z' },
    { g: 'a', d: 'M-47 -28C-47 -31.9 -43.9 -35 -40 -35L-35 -35C-31.1 -35 -28 -31.9 -28 -28L-28 28C-28 31.9 -31.1 35 -35 35L-40 35C-43.9 35 -47 31.9 -47 28L-47 -28ZM28 -28C28 -31.9 31.1 -35 35 -35L40 -35C43.9 -35 47 -31.9 47 -28L47 28C47 31.9 43.9 35 40 35L35 35C31.1 35 28 31.9 28 28L28 -28Z' },
  ] },
  meal: { t: 'translate(0 -2)', parts: [
    { t: 'translate(-32 -4) rotate(-29.8)', g: 'a', d: 'M0 -52L9 -35C16.5 -20.9 16.5 -19.1 9 -5L2.8 6.7C1.4 9.4 -1.4 9.4 -2.8 6.7L-9 -5C-16.5 -19.1 -16.5 -20.9 -9 -35L0 -52Z' },
    { t: 'translate(-5 -6) rotate(6.9)', g: 'a', d: 'M0 -54L8.8 -36.3C16 -22 16 -22 9.2 -7.5L2.6 6.6C1.3 9.2 -1.3 9.2 -2.6 6.6L-9.2 -7.5C-16 -22 -16 -22 -8.8 -36.3L0 -54Z' },
    { t: 'translate(27 -15)', g: 'a', d: 'M0 -23C12.7 -23 23 -12.7 23 0C23 12.7 12.7 23 0 23C-12.7 23 -23 12.7 -23 0C-23 -12.7 -12.7 -23 0 -23ZM-1 -21L1 -31.1C1.7 -34.5 3.6 -36.1 7 -36.4L15 -37L12.6 -29.7C11 -25.1 10.9 -25 6.3 -23.4L-1 -21Z' },
    { g: 'b', d: 'M-55 12L55 12L46 34C39.1 50.8 31.4 56 13.2 56L-13.2 56C-31.4 56 -39.1 50.8 -46 34L-55 12ZM-19 55C-19 53.3 -17.7 52 -16 52L16 52C17.7 52 19 53.3 19 55L19 60C19 61.7 17.7 63 16 63L-16 63C-17.7 63 -19 61.7 -19 60L-19 55Z' },
    { g: 'a', d: 'M-64 10C-64 6.7 -61.3 4 -58 4L58 4C61.3 4 64 6.7 64 10L64 11C64 14.3 61.3 17 58 17L-58 17C-61.3 17 -64 14.3 -64 11L-64 10Z' },
  ] },
};
/** scene.rml's Icon node is 1.1x on a 300 disc; the crest's disc is 192 of the 200 viewBox. */
const ICON_SCALE = 0.704;

const Icon: React.FC<{ kind: CatKind; id: string; scale: number; keyline: number }> = ({ kind, id, scale, keyline }) => {
  const icon = ICONS[kind];
  return (
    <g transform={`translate(100 100) scale(${scale})${icon.t ? ` ${icon.t}` : ''}`}>
      {icon.parts.map((p, i) => (
        <g key={i} transform={p.t}>
          <path d={p.d} fill="none" stroke={KEYLINE} strokeWidth={keyline} strokeLinejoin="round" />
          <path d={p.d} fill={`url(#${id}-ico${p.g})`} />
        </g>
      ))}
    </g>
  );
};

const CrownShield: React.FC<{ c: CrestPalette }> = ({ c }) => (
  <g>
    <path d="M100 52 L150 70 V108 C150 138 128 156 100 166 C72 156 50 138 50 108 V70 Z" fill={c.bright} />
    <path d="M100 64 L140 78 V108 C140 132 122 146 100 154 C78 146 60 132 60 108 V78 Z" fill={c.deep} />
    <path d="M66 50 L78 26 L92 44 L100 20 L108 44 L122 26 L134 50 Z" fill={c.hi} />
    <rect x="64" y="48" width="72" height="8" rx="3" fill={c.mid} />
    {/* three locked segments of one ring: workout, meal, steps */}
    <path d="M105.0 86.5 A24 24 0 0 1 122.8 117.4" fill="none" stroke={c.bright} strokeWidth="9" strokeLinecap="round" />
    <path d="M117.8 126.1 A24 24 0 0 1 82.2 126.1" fill="none" stroke={c.bright} strokeWidth="9" strokeLinecap="round" />
    <path d="M77.2 117.4 A24 24 0 0 1 95.0 86.5" fill="none" stroke={c.bright} strokeWidth="9" strokeLinecap="round" />
  </g>
);

/** An octagon (flat top) of circumradius r around the crest's centre: the gem cut of emerald and diamond. */
const octagon = (r: number): string => Array.from({ length: 8 }, (_, i) => {
  const a = ((22.5 + i * 45) * Math.PI) / 180;
  return `${i ? 'L' : 'M'}${(100 + Math.cos(a) * r).toFixed(1)} ${(100 + Math.sin(a) * r).toFixed(1)}`;
}).join('') + 'Z';

/** Diamond: eight crown facets between the table and the girdle, lit from the top left. */
const Facets: React.FC<{ lit: string; shade: string; pale: string; mid: string; r0: number; r1: number }> = ({ lit, shade, pale, mid, r0, r1 }) => {
  const p = (deg: number, r: number) => `${(100 + Math.cos((deg * Math.PI) / 180) * r).toFixed(1)} ${(100 + Math.sin((deg * Math.PI) / 180) * r).toFixed(1)}`;
  // facet i spans 22.5 + 45i to 67.5 + 45i degrees (0 = right, 90 = down)
  const fills = [shade, shade, mid, pale, lit, pale, mid, shade];
  return (
    <g>
      {fills.map((fill, i) => {
        const a0 = 22.5 + i * 45, a1 = a0 + 45;
        return <path key={i} d={`M${p(a0, r0)}L${p(a0, r1)}L${p(a1, r1)}L${p(a1, r0)}Z`} fill={fill} />;
      })}
      {fills.map((_, i) => <path key={`r${i}`} d={`M${p(22.5 + i * 45, r0)}L${p(22.5 + i * 45, r1)}`} stroke="#FFFFFF" strokeOpacity="0.8" strokeWidth="1" />)}
    </g>
  );
};

/** A four-point sparkle star centred on 0,0 with radius r. */
const starPath = (r: number): string => {
  const k = r * 0.22;
  return `M0 ${-r} C${k} ${-k} ${k} ${-k} ${r} 0 C${k} ${k} ${k} ${k} 0 ${r} C${-k} ${k} ${-k} ${k} ${-r} 0 C${-k} ${-k} ${-k} ${-k} 0 ${-r} Z`;
};

const reducedMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The medal crest itself. `state` picks its motion; reduced motion holds it still. */
export const BadgeCrest: React.FC<{ kind: CrestKind; streak: number; size: number; state?: CrestState; grey?: boolean }> = ({ kind, streak, size, state = 'idle', grey = false }) => {
  const m = medalPalette(streak);
  const calm = reducedMotion();
  // Big crests (badge screens, finale) are alive: a sheen sweep, a slow float, sparkles.
  // Small ones (mission rows) stay still and cheap.
  const alive = !calm && !grey && size >= 48 && state !== 'crack';
  const id = `ff-crest-${useId().replace(/:/g, '')}`;
  const u = (k: string) => `url(#${id}-${k})`;
  // The badge screen's big crest plays badge_crest.riv (BadgeScreen's RiveCrest) and keeps
  // this SVG as its fallback. Small crests (mission rows) and the finale lockup stay SVG.
  const controls = useAnimationControls();

  useEffect(() => {
    let live = true;
    const run = async () => {
      if (calm) { controls.set({ y: 0, opacity: 1, scaleX: 1, scaleY: 1, rotate: 0 }); return; }
      if (state === 'drop') {
        controls.set({ y: -size * 1.4, opacity: 0, scaleX: 0.9, scaleY: 0.9, rotate: 0 });
        await controls.start({ y: 0, opacity: 1, scaleX: 1, scaleY: 1 }, SPRING);
        if (!live) return;
        // land: squash, burst past size, settle
        await controls.start({ scaleX: 1.1, scaleY: 0.88 }, SNAP);
        if (!live) return;
        await controls.start({ scaleX: 1.14, scaleY: 1.14 }, BURST);
        if (!live) return;
        await controls.start({ scaleX: 1, scaleY: 1 }, SPRING);
      } else if (state === 'pulse') {
        // evolve on a regular day: anticipation squash, burst, settle
        controls.set({ y: 0, opacity: 1, rotate: 0 });
        await controls.start({ scaleX: 1.08, scaleY: 0.9 }, { ...SNAP, delay: 0.15 });
        if (!live) return;
        await controls.start({ scaleX: 1.14, scaleY: 1.14 }, BURST);
        if (!live) return;
        await controls.start({ scaleX: 1, scaleY: 1 }, SPRING);
      } else if (state === 'crack') {
        // the old shell rattles harder and harder, then bursts away
        controls.set({ y: 0, opacity: 1, scaleX: 1, scaleY: 1 });
        for (const r of [-4, 4, -6, 6, -8, 8]) {
          if (!live) return;
          await controls.start({ rotate: r }, SNAP);
        }
        if (!live) return;
        await controls.start({ rotate: 0, scaleX: 1.18, scaleY: 1.18, opacity: 0 }, SPRING);
      } else {
        controls.set({ y: 0, opacity: 1, scaleX: 1, scaleY: 1, rotate: 0 });
      }
    };
    void run();
    return () => { live = false; controls.stop(); };
  }, [state, calm, size, controls]);

  // Small crests (mission rows, 40px and under): a bigger icon, a keyline that stays 1.5px, no beads.
  const small = size < 64;
  const iconScale = small ? 0.78 : ICON_SCALE;
  const keyline = Math.min(20, Math.max(7, 600 / (iconScale * size)));
  const gem = m.name === 'emerald' || m.name === 'diamond';

  return (
    <motion.div animate={controls} className="relative shrink-0" style={{ width: size, height: size, filter: grey ? 'grayscale(1) brightness(0.55)' : undefined }}
      data-testid={`crest-${kind}`} data-state={state} data-medal={m.name}>
      <motion.div animate={alive ? { y: [0, -size * 0.025, 0] } : { y: 0 }}
        transition={alive ? { duration: 2.8, repeat: Infinity, ease: [0.37, 0, 0.63, 1], delay: 0.8 } : { duration: 0 }}>
        <svg viewBox="0 0 200 200" width={size} height={size} aria-hidden="true" style={{ overflow: 'visible' }}>
          <defs>
            {/* rim: specular (top left) to bevel shadow */}
            <linearGradient id={`${id}-rim`} x1="0.15" y1="0" x2="0.85" y2="1">
              <stop offset="0" stopColor={m.spec} /><stop offset="0.35" stopColor={m.base[0]} /><stop offset="0.75" stopColor={m.rim} /><stop offset="1" stopColor={m.shadow} />
            </linearGradient>
            <linearGradient id={`${id}-bevel`} x1="0.15" y1="0" x2="0.85" y2="1">
              <stop offset="0" stopColor={m.shadow} /><stop offset="0.5" stopColor={m.rim} /><stop offset="0.85" stopColor={m.base[0]} /><stop offset="1" stopColor={m.spec} />
            </linearGradient>
            <linearGradient id={`${id}-face`} x1="0.32" y1="0" x2="0.68" y2="1">
              <stop offset="0" stopColor={m.base[0]} /><stop offset="1" stopColor={m.base[1]} />
            </linearGradient>
            <linearGradient id={`${id}-wellbevel`} x1="0.15" y1="0.15" x2="0.85" y2="0.85">
              <stop offset="0" stopColor={m.shadow} /><stop offset="0.5" stopColor={m.rim} /><stop offset="1" stopColor={m.spec} />
            </linearGradient>
            <linearGradient id={`${id}-well`} x1="0.34" y1="0" x2="0.66" y2="1">
              <stop offset="0" stopColor={m.well[0]} /><stop offset="1" stopColor={m.well[1]} />
            </linearGradient>
            <linearGradient id={`${id}-icoa`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FFFFFF" /><stop offset="1" stopColor="#E3EAF1" />
            </linearGradient>
            <linearGradient id={`${id}-icob`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#F4F7FA" /><stop offset="1" stopColor="#D3DCE6" />
            </linearGradient>
            <radialGradient id={`${id}-icoshadow`} cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#000000" stopOpacity="0.3" /><stop offset="0.6" stopColor="#000000" stopOpacity="0.22" /><stop offset="1" stopColor="#000000" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`${id}-spec`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.34" /><stop offset="0.7" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
            <radialGradient id={`${id}-shadow`} cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#000000" stopOpacity="0.6" /><stop offset="1" stopColor="#000000" stopOpacity="0" />
            </radialGradient>
            <clipPath id={`${id}-clip`}><circle cx="100" cy="100" r="96" /></clipPath>
          </defs>
          {/* soft drop shadow */}
          {size >= 48 && <ellipse cx="100" cy="196" rx="70" ry="10" fill={u('shadow')} />}
          {/* rim, inner bevel, face */}
          <circle cx="100" cy="100" r="96" fill={u('rim')} />
          {m.edge && <circle cx="100" cy="100" r={small ? 93.5 : 94.7} fill="none" stroke={m.edge} strokeWidth={small ? 5 : 2.6} />}
          <circle cx="100" cy="100" r="87.7" fill={u('bevel')} />
          <circle cx="100" cy="100" r="82" fill={u('face')} />
          {/* the recessed centre the icon sits in: round on the metals, gem-cut on emerald and diamond */}
          {m.facets ? (
            <>
              <Facets lit={m.facets[0]} pale={m.base[0]} mid={m.base[1]} shade={m.facets[1]} r0={58.9} r1={81.3} />
              <path d={octagon(58.9)} fill={u('well')} stroke="#FFFFFF" strokeOpacity="0.8" strokeWidth="1" />
            </>
          ) : (
            <>
              {!small && <circle cx="100" cy="100" r="73" fill="none" stroke={m.spec} strokeOpacity="0.5" strokeWidth="1.6" strokeDasharray="1.9 5.8" />}
              {gem ? <path d={octagon(64)} fill={u('wellbevel')} /> : <circle cx="100" cy="100" r="63.4" fill={u('wellbevel')} />}
              {gem ? <path d={octagon(58.9)} fill={u('well')} /> : <circle cx="100" cy="100" r="58.9" fill={u('well')} />}
            </>
          )}
          {/* the icon: near-white, dark keyline, over a soft contact shadow */}
          <circle cx="100" cy="103" r="56" fill={u('icoshadow')} />
          {kind === 'trifecta' ? (
            <g transform="translate(100 100) scale(0.72) translate(-100 -96)" stroke={KEYLINE} strokeWidth="7" strokeLinejoin="round" style={{ paintOrder: 'stroke' }}>
              <CrownShield c={{ deep: m.shadow, mid: u('icob'), bright: u('icoa'), hi: '#FFFFFF' }} />
            </g>
          ) : (
            <Icon kind={kind} id={id} scale={iconScale} keyline={keyline} />
          )}
          {/* glossy specular highlight on the upper left, clear of the icon */}
          <g clipPath={u('clip')}>
            <path d="M34 92 C38 56 64 30 100 26 C82 36 62 56 54 90 Z" fill={u('spec')} />
            {alive && (
              <motion.rect x="-60" y="-20" width="30" height="240" fill="#FFFFFF" opacity="0.2" style={{ skewX: -18 }}
                initial={{ x: -60 }} animate={{ x: [-60, 260] }}
                transition={{ duration: 0.9, delay: 1.1, repeat: Infinity, repeatDelay: 2.8, ease: [0.65, 0, 0.35, 1] }} />
            )}
          </g>
          {/* rim light along the top edge */}
          <path d="M30 70 A76 76 0 0 1 170 70" fill="none" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />
          {/* diamond: small glints on the facets */}
          {m.glints && size >= 48 && ([[149, 41, 7, 0, '#FFFFFF'], [164, 152, 8, 0.9, m.glints[0]], [39, 147, 9, 1.6, m.glints[1]]] as const).map(([x, y, r, d, fill]) => (
            <g key={`${x}`} transform={`translate(${x} ${y})`}>
              <motion.path d={starPath(r)} fill={fill}
                initial={false} animate={alive ? { scale: [0.7, 1.15, 0.7], opacity: [0.65, 1, 0.65] } : { scale: 1, opacity: 1 }}
                transition={alive ? { duration: 1.8, repeat: Infinity, delay: d, ease: [0.37, 0, 0.63, 1] } : { duration: 0 }} />
            </g>
          ))}
          {state === 'crack' && !calm && (
            <motion.path d="M100 6 L92 60 L112 92 L88 128 L106 194 M92 60 L56 40 M112 92 L160 80 M88 128 L40 150"
              stroke="#FFFFFF" strokeWidth="4" fill="none" strokeLinecap="round"
              initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={SPRING} />
          )}
        </svg>
      </motion.div>
    </motion.div>
  );
};
