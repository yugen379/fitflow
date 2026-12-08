// "Sets in a row": a quick, non-blocking burst while lifting. It never takes a
// tap, so the next set can be ticked straight through it.
import React, { useEffect } from 'react';
import { motion } from 'motion/react';
import { haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { sfx } from './winSfx';

let run = { n: 0, at: 0 };
const GAP_MS = 10 * 60 * 1000; // a longer break starts a new run

/** Counts a ticked (+1) or unticked (-1) set; returns the combo to celebrate, if any. */
export const countSet = (delta: 1 | -1): number | null => {
  const now = Date.now();
  const base = now - run.at > GAP_MS ? 0 : run.n;
  run = { n: Math.max(0, base + delta), at: now };
  if (delta < 0) return null;
  sfx.pop(Math.min(run.n - 1, 6));
  return run.n === 3 || (run.n > 0 && run.n % 5 === 0) ? run.n : null;
};

export const ComboBurst: React.FC<{ count: number; onDone: () => void }> = ({ count, onDone }) => {
  useEffect(() => {
    sfx.chime();
    void haptic('success');
    const timer = window.setTimeout(onDone, 1600);
    return () => window.clearTimeout(timer);
  }, [onDone]);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-1/4 z-[100] flex justify-center" role="status" data-testid="set-combo">
      <motion.div
        initial={{ scale: 0.2, rotate: -12, opacity: 0 }}
        animate={{ scale: 1, rotate: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 420, damping: 15 }}
        className="rounded-[10px] px-6 py-3 text-center"
        style={{ background: '#000', border: '2px solid #FFB800' }}
      >
        <p className="font-display text-4xl font-bold tabular-nums" style={{ color: '#FFB800' }}>x{count}</p>
        <p className="text-sm font-semibold" style={{ color: '#fff' }}>{t('{n} sets in a row!', { n: count })}</p>
      </motion.div>
    </div>
  );
};
