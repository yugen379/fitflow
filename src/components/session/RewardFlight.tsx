import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'motion/react';
import { Check } from 'lucide-react';

export interface Flight {
  key: number;
  /** "+1", "+40 XP" ... */
  label: string;
  tone: 'set' | 'xp';
  from: DOMRect | null;
  to: DOMRect | null;
}

const center = (r: DOMRect | null, fallback: { x: number; y: number }) =>
  r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : fallback;

/**
 * The set-complete micro-celebration: a check pops where the finger was, and
 * a chip arcs from there to its counter (the track for a set, the XP chip for
 * XP), about 0.8s in all. Never takes a tap, so the next set can be ticked
 * straight through it.
 */
export const RewardFlight: React.FC<{ flight: Flight; onDone: (key: number) => void }> = ({ flight, onDone }) => {
  const reduce = useReducedMotion();
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const a = center(flight.from, { x: vw / 2, y: vh - 80 });
  const b = center(flight.to, { x: vw / 2, y: 40 });
  useEffect(() => {
    const id = window.setTimeout(() => onDone(flight.key), reduce ? 700 : 950);
    return () => window.clearTimeout(id);
  }, [flight.key, onDone, reduce]);

  const chip = flight.tone === 'xp'
    ? 'bg-accent-4 text-[#1A1200]'
    : 'bg-accent text-[#06070A]';

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[95]" aria-hidden="true">
      {!reduce && (
        <motion.span
          className="absolute flex h-12 w-12 items-center justify-center rounded-full bg-accent text-[#06070A]"
          style={{ left: a.x - 24, top: a.y - 24 }}
          initial={{ scale: 0.2, opacity: 0 }}
          animate={{ scale: [0.2, 1.25, 1], opacity: [0, 1, 0] }}
          transition={{ duration: 0.6, times: [0, 0.45, 1], ease: 'easeOut' }}
        >
          <Check size={26} strokeWidth={3.5} />
        </motion.span>
      )}
      <motion.span
        className={`num absolute rounded-full px-2.5 py-1 text-sm font-extrabold tabular-nums ${chip}`}
        style={{ left: 0, top: 0 }}
        initial={reduce ? { x: b.x - 24, y: b.y + 12, opacity: 0 } : { x: a.x - 24, y: a.y - 40, opacity: 0, scale: 0.6 }}
        animate={reduce
          ? { opacity: [0, 1, 0] }
          : { x: [a.x - 24, (a.x + b.x) / 2 - 24, b.x - 24], y: [a.y - 40, Math.min(a.y, b.y) - 40, b.y - 12], opacity: [0, 1, 1, 0], scale: [0.6, 1.15, 0.8] }}
        transition={{ duration: reduce ? 0.6 : 0.85, ease: [0.22, 1, 0.36, 1] }}
      >
        {flight.label}
      </motion.span>
    </div>,
    document.body,
  );
};
