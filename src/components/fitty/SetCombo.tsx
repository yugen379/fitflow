// "Sets in a row": a quick, non-blocking burst while lifting. It never takes a
// tap, so the next set can be ticked straight through it.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { sfx } from './winSfx';
import { LightningStrike, type BoltColours } from './ComboFx';

// Owner (2026-12-11): each combo step has its own palette, climbing through
// Fitty's four tier palettes (CLAUDE.md s5), so a bigger combo looks bigger.
interface ComboLook { bolt: BoltColours; word: string; edge: string; drop: string }
const LOOKS: ComboLook[] = [
  // x3: the app's lime
  { bolt: { outer: '#CCFF00', core: '#FFFFFF', sparks: ['#CCFF00', '#9DFF00', '#FFFFFF'] }, word: '#CCFF00', edge: '#0B1400', drop: '#3D5200' },
  // x5: Fitty green
  { bolt: { outer: '#9DFF00', core: '#FFFFFF', sparks: ['#9DFF00', '#CCFF00', '#FFFFFF'] }, word: '#9DFF00', edge: '#0B1400', drop: '#2F5A00' },
  // x10: Cherry Cola ruby
  { bolt: { outer: '#C4122F', core: '#FFFFFF', sparks: ['#C4122F', '#8F001A', '#FFFFFF'] }, word: '#C4122F', edge: '#2B010B', drop: '#540012' },
  // x15: Teal Ocean
  { bolt: { outer: '#0FA3A8', core: '#2ED4C7', sparks: ['#2ED4C7', '#0FA3A8', '#0B6B6E'] }, word: '#2ED4C7', edge: '#062C30', drop: '#0B6B6E' },
  // x20 and up: Apex gold and cosmic violet
  { bolt: { outer: '#FFD700', core: '#FFFFFF', sparks: ['#FFD700', '#A855F7', '#FFFFFF'] }, word: '#FFD700', edge: '#1A1200', drop: '#A855F7' },
];
const lookFor = (count: number): ComboLook =>
  LOOKS[count >= 20 ? 4 : count >= 15 ? 3 : count >= 10 ? 2 : count >= 5 ? 1 : 0];

let run = { n: 0, at: 0 };
const GAP_MS = 10 * 60 * 1000; // a longer break starts a new run
const STRIKE_AT = 140; // the word has landed
const SHOW_MS = 1400;

/** Counts a ticked (+1) or unticked (-1) set; returns the combo to celebrate, if any. */
export const countSet = (delta: 1 | -1): number | null => {
  const now = Date.now();
  const base = now - run.at > GAP_MS ? 0 : run.n;
  run = { n: Math.max(0, base + delta), at: now };
  if (delta < 0) return null;
  sfx.pop(Math.min(run.n - 1, 6));
  return run.n === 3 || (run.n > 0 && run.n % 5 === 0) ? run.n : null;
};

/**
 * Chunky lettering, readable over either theme: a hard dark outline (offset
 * copies, so older Android WebViews draw it too) and an optional solid drop.
 */
const chunky = (color: string, edge: number, drop = 0, ink = '#1A1200', dropInk = '#8A5A00'): React.CSSProperties => {
  const copies = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return `${(Math.cos(a) * edge).toFixed(1)}px ${(Math.sin(a) * edge).toFixed(1)}px 0 ${ink}`;
  });
  if (drop) copies.push(`0 ${edge + drop}px 0 ${dropInk}`);
  return { color, textShadow: copies.join(', ') };
};

export const ComboBurst: React.FC<{ count: number; onDone: () => void }> = ({ count, onDone }) => {
  const [calm] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const look = lookFor(count);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const strike = window.setTimeout(() => { sfx.zap(); void haptic('heavy'); }, calm ? 0 : STRIKE_AT);
    const end = window.setTimeout(() => done.current(), SHOW_MS);
    return () => { window.clearTimeout(strike); window.clearTimeout(end); };
  }, [calm]);

  // On the body, so a transformed parent cannot trap the full-screen strike.
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[200] overflow-hidden" role="status" data-testid="set-combo">
      {!calm && <LightningStrike delay={STRIKE_AT} colours={look.bolt} />}
      {/* Smoother (owner, 2026-12-11): springs instead of hard keyframes, and a soft
          glide out, all on transform and opacity so the phone keeps 60fps. */}
      <motion.div className="absolute inset-x-0 top-[30%] flex flex-col items-center px-4 text-center"
        style={{ willChange: 'transform, opacity' }}
        animate={calm ? { opacity: 1 } : { opacity: [1, 1, 0], y: [0, 0, -32], scale: [1, 1, 0.96] }}
        transition={{ duration: SHOW_MS / 1000, times: [0, 0.78, 1], ease: [0.33, 1, 0.68, 1] }}>
        <motion.p
          initial={calm ? false : { scale: 2.6, rotate: -14, opacity: 0, y: -20 }}
          animate={{ scale: 1, rotate: -5, opacity: 1, y: 0 }}
          transition={calm ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 19, mass: 0.7, opacity: { duration: 0.12 } }}
          className="font-display font-bold uppercase leading-none tabular-nums"
          style={{ ...chunky(look.word, 4, 4, look.edge, look.drop), fontSize: 'min(15vw, 64px)', willChange: 'transform' }}>
          {t('Combo x{n}', { n: count })}
        </motion.p>
        <motion.p
          initial={calm ? false : { opacity: 0, y: 14, scale: 0.8 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={calm ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 22, delay: 0.18 }}
          className="mt-3 font-display text-lg font-bold" style={chunky('#FFFFFF', 2, 0, look.edge)}>
          {t('{n} sets in a row!', { n: count })}
        </motion.p>
      </motion.div>
    </div>,
    document.body,
  );
};
