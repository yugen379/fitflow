// The category crests (owner spec 2026-12-13, screens 3A/3B/3C and G1): hand-drawn SVG,
// coloured only from the streak tier's own palette (CLAUDE.md s5), so every badge
// "adapts based on the streak color".
import React, { useId } from 'react';
import { motion } from 'motion/react';
import { tierForStreak, type FittyTier } from '../fittyTier';
import type { CatKind } from './categoryStreaks';

export type CrestKind = CatKind | 'trifecta';
export type CrestState = 'idle' | 'drop' | 'crack' | 'pulse';

/** deep (fill), mid (ring), bright (glyph), hi (highlight) — only the tier's approved colours. */
export interface CrestPalette { deep: string; mid: string; bright: string; hi: string }
export const CREST_PALETTE: Record<FittyTier, CrestPalette> = {
  spark: { deep: '#0A0D0C', mid: '#9DFF00', bright: '#9DFF00', hi: '#9DFF00' },
  blaze: { deep: '#2B010B', mid: '#8F001A', bright: '#C4122F', hi: '#C4122F' },
  frost: { deep: '#062C30', mid: '#0B6B6E', bright: '#0FA3A8', hi: '#2ED4C7' },
  legend: { deep: '#0A0D0C', mid: '#A855F7', bright: '#FFD700', hi: '#FFD700' },
};
export const crestPalette = (streak: number): CrestPalette => CREST_PALETTE[tierForStreak(streak)];

// ── Glyphs (viewBox 0 0 200 200, centred on 100,100) ───────────────────────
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
    {/* leaf */}
    <path d="M100 40 C128 48 136 78 112 100 C96 94 86 74 100 40 Z" fill={c.bright} />
    <path d="M100 44 C104 64 108 82 112 98" stroke={c.deep} strokeWidth="3" fill="none" strokeLinecap="round" />
    {/* bowl */}
    <path d="M44 108 H156 C154 142 130 160 100 160 C70 160 46 142 44 108 Z" fill={c.bright} />
    <rect x="38" y="102" width="124" height="10" rx="5" fill={c.mid} />
    <rect x="84" y="160" width="32" height="8" rx="3" fill={c.mid} />
  </g>
);

const WingedSneaker: React.FC<{ c: CrestPalette }> = ({ c }) => (
  <g>
    {/* wing, three feathers */}
    <path d="M70 92 C46 80 30 62 26 46 C44 56 60 62 78 66 Z" fill={c.mid} />
    <path d="M72 104 C44 100 26 88 18 74 C40 80 58 82 78 80 Z" fill={c.mid} />
    <path d="M74 116 C52 118 34 112 24 102 C44 104 60 102 78 96 Z" fill={c.mid} />
    {/* sneaker */}
    <path d="M70 80 C82 78 92 86 100 96 L150 110 C166 114 174 124 172 134 H62 C58 118 60 92 70 80 Z" fill={c.bright} />
    <rect x="60" y="134" width="114" height="12" rx="5" fill={c.mid} />
    <path d="M96 100 L108 92 M108 104 L120 96 M120 108 L132 100" stroke={c.deep} strokeWidth="4" strokeLinecap="round" />
  </g>
);

const CrownShield: React.FC<{ c: CrestPalette }> = ({ c }) => (
  <g>
    <path d="M100 52 L150 70 V108 C150 138 128 156 100 166 C72 156 50 138 50 108 V70 Z" fill={c.bright} />
    <path d="M100 64 L140 78 V108 C140 132 122 146 100 154 C78 146 60 132 60 108 V78 Z" fill={c.deep} />
    {/* crown */}
    <path d="M66 50 L78 26 L92 44 L100 20 L108 44 L122 26 L134 50 Z" fill={c.hi} />
    <rect x="64" y="48" width="72" height="8" rx="3" fill={c.mid} />
    {/* three locked segments of one ring: workout, meal, steps (QA: three dots read as a face) */}
    <path d="M105.0 86.5 A24 24 0 0 1 122.8 117.4" fill="none" stroke={c.bright} strokeWidth="9" strokeLinecap="round" />
    <path d="M117.8 126.1 A24 24 0 0 1 82.2 126.1" fill="none" stroke={c.bright} strokeWidth="9" strokeLinecap="round" />
    <path d="M77.2 117.4 A24 24 0 0 1 95.0 86.5" fill="none" stroke={c.bright} strokeWidth="9" strokeLinecap="round" />
  </g>
);

const GLYPH: Record<CrestKind, React.FC<{ c: CrestPalette }>> = {
  workout: Dumbbell, meal: LeafBowl, steps: WingedSneaker, trifecta: CrownShield,
};

const reducedMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The crest itself: ring, disc, glyph. `state` picks its motion; reduced motion holds it still. */
export const BadgeCrest: React.FC<{ kind: CrestKind; streak: number; size: number; state?: CrestState; grey?: boolean }> = ({ kind, streak, size, state = 'idle', grey = false }) => {
  const c = crestPalette(streak);
  const Glyph = GLYPH[kind];
  const calm = reducedMotion();
  // Big crests (badge screens, finale) are alive: a light sweep and a slow float. Small
  // ones (mission rows) stay still and cheap.
  const alive = !calm && !grey && size >= 48 && state !== 'crack';
  const clip = `ff-crest-${useId().replace(/:/g, '')}`;
  const motionFor = (): React.ComponentProps<typeof motion.div> => {
    if (calm) return { initial: false, animate: { opacity: 1, y: 0, scale: 1 } };
    switch (state) {
      case 'drop':
        return {
          initial: { y: -size * 1.4, opacity: 0, scale: 0.9 },
          animate: { y: [-size * 1.4, 0, -size * 0.08, 0], opacity: 1, scale: [0.9, 1.08, 0.97, 1] },
          transition: { duration: 0.7, times: [0, 0.55, 0.78, 1], ease: 'easeOut' },
        };
      case 'pulse':
        return { initial: false, animate: { scale: [1, 1.06, 1] }, transition: { duration: 1.4, repeat: Infinity, ease: 'easeInOut' } };
      case 'crack':
        return {
          initial: false,
          animate: { scale: [1, 1.04, 0.96, 1.18], opacity: [1, 1, 1, 0], rotate: [0, -3, 3, 0] },
          transition: { duration: 0.75, times: [0, 0.3, 0.6, 1] },
        };
      default:
        return { initial: false, animate: { opacity: 1 } };
    }
  };
  return (
    <motion.div {...motionFor()} className="relative shrink-0" style={{ width: size, height: size, filter: grey ? 'grayscale(1) brightness(0.55)' : undefined }}
      data-testid={`crest-${kind}`} data-state={state}>
      <motion.div animate={alive ? { y: [0, -size * 0.025, 0] } : { y: 0 }}
        transition={alive ? { duration: 2.8, repeat: Infinity, ease: 'easeInOut', delay: 0.8 } : { duration: 0 }}>
      <svg viewBox="0 0 200 200" width={size} height={size} aria-hidden="true">
        <defs><clipPath id={clip}><circle cx="100" cy="100" r="96" /></clipPath></defs>
        <circle cx="100" cy="100" r="96" fill={c.mid} />
        <circle cx="100" cy="100" r="86" fill={c.deep} />
        <circle cx="100" cy="100" r="78" fill="none" stroke={c.bright} strokeWidth="3" strokeDasharray="6 8" opacity="0.6" />
        <Glyph c={c} />
        {alive && (
          <g clipPath={`url(#${clip})`}>
            <motion.rect x="-60" y="-20" width="34" height="240" fill="#FFFFFF" opacity="0.22" style={{ skewX: -18 }}
              initial={{ x: -60 }} animate={{ x: [-60, 260] }}
              transition={{ duration: 0.9, delay: 1.1, repeat: Infinity, repeatDelay: 2.8, ease: 'easeInOut' }} />
          </g>
        )}
        {state === 'crack' && !calm && (
          <motion.path d="M100 6 L92 60 L112 92 L88 128 L106 194 M92 60 L56 40 M112 92 L160 80 M88 128 L40 150"
            stroke="#FFFFFF" strokeWidth="4" fill="none" strokeLinecap="round"
            initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, ease: 'easeOut' }} />
        )}
      </svg>
      </motion.div>
    </motion.div>
  );
};
