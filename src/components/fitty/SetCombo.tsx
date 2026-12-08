// "Sets in a row": a quick, non-blocking burst while lifting. It never takes a
// tap, so the next set can be ticked straight through it.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { sfx } from './winSfx';
import { LightningStrike } from './ComboFx';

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
const chunky = (color: string, edge: number, drop = 0): React.CSSProperties => {
  const copies = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return `${(Math.cos(a) * edge).toFixed(1)}px ${(Math.sin(a) * edge).toFixed(1)}px 0 #1A1200`;
  });
  if (drop) copies.push(`0 ${edge + drop}px 0 #8A5A00`);
  return { color, textShadow: copies.join(', ') };
};

export const ComboBurst: React.FC<{ count: number; onDone: () => void }> = ({ count, onDone }) => {
  const [calm] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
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
      {!calm && <LightningStrike delay={STRIKE_AT} />}
      <motion.div className="absolute inset-x-0 top-[30%] flex flex-col items-center px-4 text-center"
        animate={calm ? { opacity: 1 } : { opacity: [1, 1, 0], y: [0, 0, -24] }}
        transition={{ duration: SHOW_MS / 1000, times: [0, 0.82, 1] }}>
        <motion.p
          initial={calm ? false : { scale: 3.2, rotate: -14, opacity: 0 }}
          animate={calm ? { scale: 1, rotate: -5, opacity: 1 } : { scale: [3.2, 0.84, 1.12, 1], rotate: -5, opacity: [0, 1, 1, 1] }}
          transition={{ duration: 0.38, times: [0, 0.42, 0.7, 1], ease: 'easeOut' }}
          className="font-display font-bold uppercase leading-none tabular-nums"
          style={{ ...chunky('#FFB800', 4, 4), fontSize: 'min(15vw, 64px)' }}>
          {t('Combo x{n}', { n: count })}
        </motion.p>
        <motion.p
          initial={calm ? false : { opacity: 0, scaleY: 0.3 }}
          animate={calm ? { opacity: 1, scaleY: 1 } : { opacity: [0, 1, 1], scaleY: [0.3, 1.2, 1] }}
          transition={{ duration: 0.28, delay: 0.26 }}
          className="mt-3 font-display text-lg font-bold" style={chunky('#FFFFFF', 2)}>
          {t('{n} sets in a row!', { n: count })}
        </motion.p>
      </motion.div>
    </div>,
    document.body,
  );
};
