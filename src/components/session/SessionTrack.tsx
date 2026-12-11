import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { t } from '../../i18n/i18n';
import { overallProgress } from '../../lib/sessionFlow';

/**
 * The workout as one segmented track, like a Duolingo lesson bar: one segment
 * per exercise, each filling on a spring as its sets are ticked, with a shine
 * sweeping across the segment that just grew.
 */
export const SessionTrack: React.FC<{ fill: number[] }> = ({ fill }) => {
  const reduce = useReducedMotion();
  const prev = useRef<number[]>(fill);
  const [shine, setShine] = useState<{ i: number; key: number } | null>(null);
  useEffect(() => {
    const grew = fill.findIndex((f, i) => f > (prev.current[i] ?? 0));
    prev.current = fill;
    if (grew >= 0 && !reduce) setShine((s) => ({ i: grew, key: (s?.key ?? 0) + 1 }));
  }, [fill, reduce]);
  const pct = Math.round(overallProgress(fill) * 100);

  return (
    <div
      role="progressbar"
      aria-label={t('Workout progress')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      data-testid="session-track"
      className="flex flex-1 items-center gap-1"
    >
      {fill.map((f, i) => (
        <div key={i} className="relative h-3 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
          <motion.div
            className="absolute inset-y-0 left-0 rounded-full bg-accent"
            initial={false}
            animate={{ width: `${Math.round(f * 100)}%` }}
            transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 220, damping: 26 }}
          >
            {/* Highlight strip along the top, so the fill reads as a solid bar rather than a line. */}
            <span className="absolute inset-x-1 top-[2px] h-[3px] rounded-full bg-white/40" aria-hidden="true" />
          </motion.div>
          {shine?.i === i && (
            <span
              key={shine.key}
              aria-hidden="true"
              className="ff-shine pointer-events-none absolute inset-y-0 left-0 w-1/2"
              style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.55), transparent)' }}
            />
          )}
        </div>
      ))}
    </div>
  );
};
