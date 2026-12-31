import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { EASE_SPATIAL } from '../lib/motion';

/**
 * A block of a page that settles in once: 12 px up and in, in reading order (`i`), and then stays.
 * Blocks below the first screen do it as they are scrolled to. Reduce Motion: they are simply there.
 */
export const Rise: React.FC<{ i?: number; className?: string; children: React.ReactNode; 'data-testid'?: string }> = ({ i = 0, className, children, 'data-testid': testId }) => {
  const still = !!useReducedMotion();
  return (
    <motion.div className={className} data-testid={testId}
      initial={still ? false : { opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -24px 0px' }}
      transition={{ duration: 0.42, ease: EASE_SPATIAL, delay: Math.min(i, 5) * 0.06 }}>
      {children}
    </motion.div>
  );
};

/** A bar that fills to `pct` (0 to 100) from the left. Only a transform moves. */
export const FillBar: React.FC<{ pct: number; className?: string; label?: string }> = ({ pct, className = 'h-1.5', label }) => {
  const still = !!useReducedMotion();
  const to = Math.min(1, Math.max(0, pct / 100));
  return (
    <div className={`${className} w-full overflow-hidden rounded-full bg-white/[0.08]`} role="progressbar" aria-label={label} aria-valuenow={Math.round(to * 100)} aria-valuemin={0} aria-valuemax={100}>
      <motion.div className="h-full w-full rounded-full bg-accent" style={{ originX: 0 }}
        initial={still ? false : { scaleX: 0 }} animate={{ scaleX: to }} transition={{ duration: still ? 0 : 0.8, ease: EASE_SPATIAL, delay: still ? 0 : 0.15 }} />
    </div>
  );
};
