// The category flames of screens 2A/2B/2C: a dumbbell-flame, an apple-flame and a
// sneaker-flame. They sit grey with yesterday's count, then ignite in the streak tier colour.
// Three beats of their own (phone review, 2026-12-13: "the flame looks like a static card"):
//   anticipation  the cold flame shivers, a spark blinks at its wick, and it crouches
//   ignite        it snaps tall out of the crouch as the colour floods in, with a ring and sparks
//   settle        it rocks back to rest and burns: a slow flicker, embers rising
// Transforms and opacity only: the colour change is the lit flame fading in over the grey one.
import React from 'react';
import { motion } from 'motion/react';
import { crestPalette } from './BadgeCrest';
import type { CatKind } from './categoryStreaks';
import { ambient, physOut } from './motionKit';

const GREY = '#3A3F45';
const GREY_HI = '#6E6E73';

const FLAME = 'M100 8 C120 44 162 70 160 122 C158 166 130 192 100 192 C70 192 42 166 40 122 C38 84 66 66 74 30 C86 52 92 62 100 70 C102 50 100 30 100 8 Z';
const INNER = 'M100 62 C112 86 136 104 134 132 C132 158 118 172 100 172 C82 172 68 158 66 132 C64 108 86 92 100 62 Z';

/** How long the cold flame shivers and crouches before it catches (the screen ignites it on this beat). */
export const FLAME_ANTICIPATION_MS = 220;
/** Grey to lit: the colour floods in and the flame stretches tall over this long (review: 350-500 ms). */
export const FLAME_IGNITE_MS = 420;
/** Then the overshoot rocks back to rest (200-300 ms). */
export const FLAME_SETTLE_MS = 260;
const CATCH_S = (FLAME_IGNITE_MS + FLAME_SETTLE_MS) / 1000;
// the crouch the anticipation ends in is the pose the ignition starts from: one continuous move
const CROUCH = { scaleX: 1.14, scaleY: 0.82 };

const Glyph: React.FC<{ kind: CatKind; color: string }> = ({ kind, color }) => {
  if (kind === 'workout') return (
    <g fill={color}>
      <rect x="76" y="132" width="48" height="8" rx="3" />
      <rect x="66" y="118" width="12" height="36" rx="4" />
      <rect x="122" y="118" width="12" height="36" rx="4" />
    </g>
  );
  if (kind === 'meal') return (
    <g fill={color}>
      <path d="M100 116 C84 106 70 118 72 138 C74 156 88 166 100 160 C112 166 126 156 128 138 C130 118 116 106 100 116 Z" />
      <path d="M100 116 C100 106 104 100 110 96" stroke={color} strokeWidth="4" fill="none" strokeLinecap="round" />
    </g>
  );
  return (
    <g fill={color}>
      <path d="M72 120 C80 118 86 124 92 130 L124 138 C134 140 138 146 137 152 H68 C66 142 66 126 72 120 Z" />
      <rect x="66" y="152" width="72" height="7" rx="3" />
    </g>
  );
};

export const CategoryFlame: React.FC<{ kind: CatKind; streak: number; lit: boolean; size: number; calm?: boolean }> = ({ kind, streak, lit, size, calm = false }) => {
  const c = crestPalette(streak);
  const body = calm ? { scaleX: 1, scaleY: 1, rotate: 0 }
    : lit
      // ignite: out of the crouch it stretches tall as the colour floods in, then one overshoot back to rest
      ? { scaleY: [CROUCH.scaleY, 1.24, 0.95, 1], scaleX: [CROUCH.scaleX, 0.86, 1.04, 1], rotate: 0 }
      // anticipation: one quick shiver, ending in the crouch
      : { scaleY: [1, 0.97, 1.03, CROUCH.scaleY], scaleX: [1, 1.02, 0.98, CROUCH.scaleX], rotate: [0, -3, 3, 0] };
  const bodyT = calm ? { duration: 0 }
    : lit ? { duration: CATCH_S, times: [0, FLAME_IGNITE_MS / 1000 / CATCH_S, (FLAME_IGNITE_MS + FLAME_SETTLE_MS * 0.55) / 1000 / CATCH_S, 1], ease: physOut }
      : { duration: FLAME_ANTICIPATION_MS / 1000, times: [0, 0.3, 0.6, 1], ease: physOut };
  return (
    // z 0: its ring, sparks and embers stay behind the count and the line under it
    <motion.div className="relative z-0" style={{ width: size, height: size, originY: 1, willChange: 'transform' }} data-testid={`cat-flame-${kind}`} data-lit={lit}
      initial={false} animate={body} transition={bodyT}>
      {/* it burns from the moment it has caught: a flicker that is seen inside a one-second beat
          (the tip leans and licks; it keeps going while the next beat comes in) */}
      <motion.div style={{ originY: 1, willChange: 'transform' }} data-testid="cat-flame-flicker"
        animate={lit && !calm ? { scaleY: [1, 1.08, 0.96, 1.05, 1], scaleX: [1, 0.96, 1.03, 0.98, 1], skewX: [0, -3, 2.5, -1.5, 0] } : { scaleX: 1, scaleY: 1, skewX: 0 }}
        transition={lit && !calm ? ambient(0.62, FLAME_IGNITE_MS / 1000) : { duration: 0 }}>
        {/* the cold flame, and the lit one fading in over it (opacity only: no repaint per frame) */}
        <svg viewBox="0 0 200 200" width={size} height={size} aria-hidden="true" className="absolute inset-0">
          <path d={FLAME} fill={GREY} />
          <path d={INNER} fill={GREY_HI} />
          <Glyph kind={kind} color="#1E2226" />
        </svg>
        <motion.svg viewBox="0 0 200 200" width={size} height={size} aria-hidden="true" className="relative"
          initial={false} animate={{ opacity: lit ? 1 : 0 }} transition={calm ? { duration: 0 } : { duration: FLAME_IGNITE_MS / 1000, ease: physOut }}>
          <path d={FLAME} fill={c.bright} />
          <path d={INNER} fill={c.mid} />
          <Glyph kind={kind} color={c.deep} />
        </motion.svg>
      </motion.div>
      {/* anticipation: a spark blinks at the wick, twice, before it catches */}
      {!lit && !calm && (
        <motion.span className="pointer-events-none absolute rounded-full" aria-hidden="true"
          style={{ left: '50%', top: '34%', width: size * 0.07, height: size * 0.07, marginLeft: -size * 0.035, background: c.bright }}
          initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: [0, 1, 0.3], scale: [0.4, 1.5, 0.8] }}
          transition={{ duration: FLAME_ANTICIPATION_MS / 1000, times: [0, 0.7, 1], ease: physOut }} />
      )}
      {lit && !calm && (
        <>
          {/* ignition: a ring and a spark burst at the catch, then embers rising while it burns */}
          <motion.span className="pointer-events-none absolute inset-0 rounded-full" style={{ border: `3px solid ${c.bright}`, willChange: 'transform, opacity' }}
            initial={{ scale: 0.4, opacity: 1 }} animate={{ scale: 1.5, opacity: 0 }} transition={{ duration: 0.6, ease: physOut }} />
          {Array.from({ length: 10 }, (_, i) => {
            // an upward fan: nothing is thrown down toward the count
            const ang = -Math.PI / 2 + ((i - 4.5) / 9) * Math.PI * 0.95;
            const d = size * (0.55 + (i % 3) * 0.12);
            return (
              <motion.span key={`s${i}`} className="pointer-events-none absolute rounded-full"
                style={{ left: '50%', top: '55%', width: size * 0.05, height: size * 0.05, marginLeft: -size * 0.025, background: i % 2 ? c.bright : c.mid }}
                initial={{ x: 0, y: 0, scale: 0, opacity: 0 }}
                animate={{ x: Math.cos(ang) * d, y: Math.sin(ang) * d, scale: [0, 1.3, 0], opacity: [0, 1, 0] }}
                transition={{ duration: 0.7, delay: 0.05 + (i % 4) * 0.03, ease: physOut }} />
            );
          })}
          {[0, 1, 2].map((i) => (
            <motion.span key={`e${i}`} className="pointer-events-none absolute rounded-full"
              style={{ left: `${36 + i * 14}%`, top: '30%', width: size * 0.035, height: size * 0.035, background: c.bright }}
              animate={{ y: [0, -size * 0.45], x: [0, (i - 1) * size * 0.08], opacity: [0, 0.9, 0], scale: [0.6, 1, 0.3] }}
              transition={{ duration: 0.9, delay: 0.3 + i * 0.22, repeat: Infinity, repeatDelay: 0.25, ease: physOut }} />
          ))}
        </>
      )}
    </motion.div>
  );
};
