// The category flames of screens 2A/2B/2C: a dumbbell-flame, an apple-flame and a
// sneaker-flame. They sit grey with yesterday's count, then ignite in the streak tier colour.
import React from 'react';
import { motion } from 'motion/react';
import { crestPalette } from './BadgeCrest';
import type { CatKind } from './categoryStreaks';

const GREY = '#3A3F45';
const GREY_HI = '#6E6E73';

const FLAME = 'M100 8 C120 44 162 70 160 122 C158 166 130 192 100 192 C70 192 42 166 40 122 C38 84 66 66 74 30 C86 52 92 62 100 70 C102 50 100 30 100 8 Z';
const INNER = 'M100 62 C112 86 136 104 134 132 C132 158 118 172 100 172 C82 172 68 158 66 132 C64 108 86 92 100 62 Z';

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
  const outer = lit ? c.bright : GREY;
  const inner = lit ? c.mid : GREY_HI;
  const glyph = lit ? c.deep : '#1E2226';
  return (
    <motion.div className="relative" style={{ width: size, height: size, originY: 1 }} data-testid={`cat-flame-${kind}`} data-lit={lit}
      animate={lit && !calm ? { scaleY: [0.82, 1.22, 0.94, 1.05, 1], scaleX: [1.14, 0.86, 1.05, 0.98, 1] } : { scaleX: 1, scaleY: 1 }}
      transition={lit && !calm ? { duration: 0.7, times: [0, 0.25, 0.5, 0.75, 1], ease: 'easeOut' } : { duration: 0 }}>
      {/* after the one-shot catch, a steady flicker (stops when the screen moves on) */}
      <motion.div style={{ originY: 1 }}
        animate={lit && !calm ? { scaleY: [1, 1.05, 0.98, 1.03, 1], scaleX: [1, 0.98, 1.02, 0.99, 1] } : { scaleX: 1, scaleY: 1 }}
        transition={lit && !calm ? { duration: 1.6, delay: 0.7, repeat: Infinity, ease: 'easeInOut' } : { duration: 0 }}>
      <svg viewBox="0 0 200 200" width={size} height={size} aria-hidden="true">
        <motion.path d={FLAME} initial={false} animate={{ fill: outer }} transition={{ duration: calm ? 0 : 0.35 }} />
        <motion.path d={INNER} initial={false} animate={{ fill: inner }} transition={{ duration: calm ? 0 : 0.35, delay: calm ? 0 : 0.1 }} />
        <Glyph kind={kind} color={glyph} />
      </svg>
      </motion.div>
      {lit && !calm && (
        <>
          {/* ignition: a ring and a spark burst at the catch, then embers rising while it burns */}
          <motion.span className="pointer-events-none absolute inset-0 rounded-full" style={{ border: `3px solid ${c.bright}` }}
            initial={{ scale: 0.4, opacity: 1 }} animate={{ scale: 1.5, opacity: 0 }} transition={{ duration: 0.6, ease: 'easeOut' }} />
          {Array.from({ length: 10 }, (_, i) => {
            const ang = -Math.PI / 2 + ((i - 4.5) / 9) * Math.PI * 1.4;
            const d = size * (0.55 + (i % 3) * 0.12);
            return (
              <motion.span key={`s${i}`} className="pointer-events-none absolute rounded-full"
                style={{ left: '50%', top: '55%', width: size * 0.05, height: size * 0.05, marginLeft: -size * 0.025, background: i % 2 ? c.bright : c.mid }}
                initial={{ x: 0, y: 0, scale: 0, opacity: 0 }}
                animate={{ x: Math.cos(ang) * d, y: Math.sin(ang) * d, scale: [0, 1.3, 0], opacity: [0, 1, 0] }}
                transition={{ duration: 0.7, delay: 0.05 + (i % 4) * 0.03, ease: 'easeOut' }} />
            );
          })}
          {[0, 1, 2].map((i) => (
            <motion.span key={`e${i}`} className="pointer-events-none absolute rounded-full"
              style={{ left: `${36 + i * 14}%`, top: '30%', width: size * 0.035, height: size * 0.035, background: c.bright }}
              animate={{ y: [0, -size * 0.45], x: [0, (i - 1) * size * 0.08], opacity: [0, 0.9, 0], scale: [0.6, 1, 0.3] }}
              transition={{ duration: 1.4, delay: 0.6 + i * 0.45, repeat: Infinity, repeatDelay: 0.5, ease: 'easeOut' }} />
          ))}
        </>
      )}
    </motion.div>
  );
};
