// The category crests (owner spec 2026-12-13, screens 3A/3B/3C and G1). Badges wear MEDAL
// colours by streak length (owner decision 2026-12-13): bronze 1-2 days, silver 3-6,
// gold 7-13, emerald 14-29 (Fitty's teal), diamond 30+ (gold rim, violet sparkle).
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
export interface MedalPalette extends CrestPalette {
  name: MedalName;
  /** bevelled rim, light to dark (top-left lit) */
  rim: [string, string, string];
  /** disc radial: centre, edge */
  disc: [string, string];
  /** glyph vertical gradient: top, bottom */
  glyph: [string, string];
  /** sparkle colour (diamond only) */
  spark?: string;
}
export const MEDAL_TIERS: readonly { min: number; palette: MedalPalette }[] = [
  { min: 0, palette: { name: 'bronze', deep: '#2E1806', mid: '#9A5B2A', bright: '#CD7F32', hi: '#F7C48E',
    rim: ['#F7C48E', '#B56F31', '#4A260C'], disc: ['#5A3214', '#241205'], glyph: ['#FFD6A8', '#C2742C'] } },
  { min: 3, palette: { name: 'silver', deep: '#1B1F24', mid: '#7D8791', bright: '#C8D0D8', hi: '#FFFFFF',
    rim: ['#FFFFFF', '#9BA5AF', '#3A4148'], disc: ['#3E464F', '#15181C'], glyph: ['#FFFFFF', '#A9B3BD'] } },
  { min: 7, palette: { name: 'gold', deep: '#2E2200', mid: '#B8860B', bright: '#FFD700', hi: '#FFF4B0',
    rim: ['#FFF4B0', '#E0B000', '#6B4E00'], disc: ['#5C4500', '#201800'], glyph: ['#FFF7C2', '#F0B800'] } },
  { min: 14, palette: { name: 'emerald', deep: '#062C30', mid: '#0B6B6E', bright: '#0FA3A8', hi: '#2ED4C7',
    rim: ['#2ED4C7', '#0FA3A8', '#062C30'], disc: ['#0B4F52', '#03181A'], glyph: ['#7FF0E4', '#0FA3A8'] } },
  { min: 30, palette: { name: 'diamond', deep: '#0A1620', mid: '#FFD700', bright: '#DDF3FF', hi: '#FFFFFF',
    rim: ['#FFF4B0', '#FFD700', '#7A5C00'], disc: ['#23415A', '#08121B'], glyph: ['#FFFFFF', '#9FD8F5'], spark: '#A855F7' } },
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

// ── Glyphs (viewBox 0 0 200 200, centred on 100,100) ───────────────────────
// `c.bright`/`c.mid` may be gradient urls; `c.deep` is a solid shade for engraved lines.
const Dumbbell: React.FC<{ c: CrestPalette }> = ({ c }) => (
  <g>
    <rect x="52" y="94" width="96" height="12" rx="4" fill={c.bright} />
    <rect x="40" y="70" width="18" height="60" rx="5" fill={c.bright} />
    <rect x="142" y="70" width="18" height="60" rx="5" fill={c.bright} />
    <rect x="26" y="80" width="14" height="40" rx="4" fill={c.mid} />
    <rect x="160" y="80" width="14" height="40" rx="4" fill={c.mid} />
  </g>
);

const LeafBowl: React.FC<{ c: CrestPalette }> = ({ c }) => (
  <g>
    <path d="M100 40 C128 48 136 78 112 100 C96 94 86 74 100 40 Z" fill={c.bright} />
    <path d="M100 44 C104 64 108 82 112 98" stroke={c.deep} strokeWidth="3" fill="none" strokeLinecap="round" />
    <path d="M44 108 H156 C154 142 130 160 100 160 C70 160 46 142 44 108 Z" fill={c.bright} />
    <rect x="38" y="102" width="124" height="10" rx="5" fill={c.mid} />
    <rect x="84" y="160" width="32" height="8" rx="3" fill={c.mid} />
  </g>
);

const WingedSneaker: React.FC<{ c: CrestPalette }> = ({ c }) => (
  <g>
    <path d="M70 92 C46 80 30 62 26 46 C44 56 60 62 78 66 Z" fill={c.mid} />
    <path d="M72 104 C44 100 26 88 18 74 C40 80 58 82 78 80 Z" fill={c.mid} />
    <path d="M74 116 C52 118 34 112 24 102 C44 104 60 102 78 96 Z" fill={c.mid} />
    <path d="M70 80 C82 78 92 86 100 96 L150 110 C166 114 174 124 172 134 H62 C58 118 60 92 70 80 Z" fill={c.bright} />
    <rect x="60" y="134" width="114" height="12" rx="5" fill={c.mid} />
    <path d="M96 100 L108 92 M108 104 L120 96 M120 108 L132 100" stroke={c.deep} strokeWidth="4" strokeLinecap="round" />
  </g>
);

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

const GLYPH: Record<CrestKind, React.FC<{ c: CrestPalette }>> = {
  workout: Dumbbell, meal: LeafBowl, steps: WingedSneaker, trifecta: CrownShield,
};

/** Diamond facets: alternating light wedges from the centre to the disc edge. */
const Facets: React.FC = () => (
  <g opacity="0.9">
    {Array.from({ length: 12 }, (_, i) => {
      const a0 = (i / 12) * Math.PI * 2;
      const a1 = ((i + 1) / 12) * Math.PI * 2;
      const p = (a: number, r: number) => `${(100 + Math.cos(a) * r).toFixed(1)} ${(100 + Math.sin(a) * r).toFixed(1)}`;
      return <path key={i} d={`M ${p(a0, 30)} L ${p(a0, 82)} L ${p(a1, 82)} L ${p(a1, 30)} Z`} fill="#FFFFFF" opacity={i % 2 ? 0.05 : 0.13} />;
    })}
    <circle cx="100" cy="100" r="30" fill="none" stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="1.5" />
  </g>
);

/** A four-point sparkle star centred on 0,0 with radius r. */
const starPath = (r: number): string => {
  const k = r * 0.22;
  return `M0 ${-r} C${k} ${-k} ${k} ${-k} ${r} 0 C${k} ${k} ${k} ${k} 0 ${r} C${-k} ${k} ${-k} ${k} ${-r} 0 C${-k} ${-k} ${-k} ${-k} 0 ${-r} Z`;
};

const reducedMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The medal crest itself. `state` picks its motion; reduced motion holds it still. */
export const BadgeCrest: React.FC<{ kind: CrestKind; streak: number; size: number; state?: CrestState; grey?: boolean }> = ({ kind, streak, size, state = 'idle', grey = false }) => {
  const m = medalPalette(streak);
  const Glyph = GLYPH[kind];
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

  const glyphFace: CrestPalette = { deep: m.deep, mid: u('gmid'), bright: u('glyph'), hi: m.name === 'diamond' ? m.mid : m.hi };
  const glyphShadow: CrestPalette = { deep: 'rgba(0,0,0,0)', mid: m.rim[2], bright: m.rim[2], hi: m.rim[2] };

  return (
    <motion.div animate={controls} className="relative shrink-0" style={{ width: size, height: size, filter: grey ? 'grayscale(1) brightness(0.55)' : undefined }}
      data-testid={`crest-${kind}`} data-state={state} data-medal={m.name}>
      <motion.div animate={alive ? { y: [0, -size * 0.025, 0] } : { y: 0 }}
        transition={alive ? { duration: 2.8, repeat: Infinity, ease: [0.37, 0, 0.63, 1], delay: 0.8 } : { duration: 0 }}>
        <svg viewBox="0 0 200 200" width={size} height={size} aria-hidden="true" style={{ overflow: 'visible' }}>
          <defs>
            <linearGradient id={`${id}-rim`} x1="0.15" y1="0.05" x2="0.85" y2="0.95">
              <stop offset="0" stopColor={m.rim[0]} /><stop offset="0.45" stopColor={m.rim[1]} /><stop offset="1" stopColor={m.rim[2]} />
            </linearGradient>
            <linearGradient id={`${id}-bevel`} x1="0.85" y1="0.95" x2="0.15" y2="0.05">
              <stop offset="0" stopColor={m.rim[0]} /><stop offset="0.5" stopColor={m.rim[1]} /><stop offset="1" stopColor={m.rim[2]} />
            </linearGradient>
            <radialGradient id={`${id}-disc`} cx="0.42" cy="0.36" r="0.7">
              <stop offset="0" stopColor={m.disc[0]} /><stop offset="1" stopColor={m.disc[1]} />
            </radialGradient>
            <linearGradient id={`${id}-glyph`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={m.glyph[0]} /><stop offset="1" stopColor={m.glyph[1]} />
            </linearGradient>
            <linearGradient id={`${id}-gmid`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={m.rim[1]} /><stop offset="1" stopColor={m.rim[2]} />
            </linearGradient>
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
          {/* bevelled metal rim: lit outer ring, inverted inner bevel */}
          <circle cx="100" cy="100" r="96" fill={u('rim')} />
          <circle cx="100" cy="100" r="88" fill={u('bevel')} />
          <circle cx="100" cy="100" r="83" fill={u('disc')} />
          {m.name === 'diamond' && <Facets />}
          <circle cx="100" cy="100" r="76" fill="none" stroke={m.hi} strokeOpacity="0.28" strokeWidth="1.5" />
          {/* glyph: engraved shadow, gradient face */}
          <g transform="translate(0 4)" opacity="0.75"><Glyph c={glyphShadow} /></g>
          <Glyph c={glyphFace} />
          {/* glossy specular highlight on the upper left */}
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
          {/* diamond: violet sparkles twinkling on the rim */}
          {m.spark && size >= 48 && [[156, 40, 20, 0], [36, 152, 14, 0.9], [168, 142, 11, 1.6]].map(([x, y, r, d]) => (
            <g key={`${x}`} transform={`translate(${x} ${y})`}>
              <motion.path d={starPath(r)} fill={m.spark}
                initial={false} animate={alive ? { scale: [0.7, 1.15, 0.7], opacity: [0.65, 1, 0.65] } : { scale: 1, opacity: 1 }}
                transition={alive ? { duration: 1.8, repeat: Infinity, delay: d, ease: [0.37, 0, 0.63, 1] } : { duration: 0 }} />
              <circle r={r * 0.18} fill="#FFFFFF" />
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
