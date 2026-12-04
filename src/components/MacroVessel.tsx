import React, { useId } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { AnimatedNumber } from './AnimatedNumber';

interface Props {
  label: string;
  value: number;
  target?: number;
  /** Tailwind colour pair, e.g. { text: 'text-accent', stroke: 'var(--accent)' }. */
  color: string;
  className?: string;
}

// One wave is 50 units long, so sliding the path by exactly 50 loops without a visible jump.
const WAVE = 'M0 6 Q12.5 0 25 6 T50 6 T75 6 T100 6 T125 6 T150 6 T175 6 T200 6 V130 H0 Z';

/**
 * A round gauge that fills like a glass of liquid as the day's intake grows, with a slow wave on
 * the surface. It is the old "spheres" fill-up drawn flat: no WebGL, so it costs almost nothing.
 * Over 100% the glass stays full and the percentage keeps counting.
 */
export const MacroVessel: React.FC<Props> = ({ label, value, target, color, className = '' }) => {
  const id = useId();
  const calm = useReducedMotion();
  const ratio = target && target > 0 ? Math.max(0, value / target) : 0;
  const level = Math.min(ratio, 1);
  // The glass is a circle from y = 4 (top) to y = 96 (bottom), and the wave crest sits 6 units below
  // the group's origin. So crest = 96 - level * 92: the liquid reaches exactly `level` of the glass's
  // height (98% looks almost full, 40% looks 40%), instead of the old mapping that under-read.
  const y = 90 - level * 92;

  return (
    <div className={`flex flex-col items-center ${className}`}>
      <div className={`relative w-[88px] h-[88px] ${color}`}>
        <svg viewBox="0 0 100 100" className="absolute inset-0" role="img" aria-label={`${label} ${Math.round(ratio * 100)}%`}>
          <defs>
            <clipPath id={id}><circle cx="50" cy="50" r="46" /></clipPath>
          </defs>
          <circle cx="50" cy="50" r="46" fill="rgba(255,255,255,0.035)" />
          <g clipPath={`url(#${id})`}>
            <motion.g initial={{ y: 96 }} animate={{ y }} transition={{ type: 'spring', stiffness: 70, damping: 18 }}>
              <motion.path d={WAVE} fill="currentColor" fillOpacity={0.35}
                animate={calm ? undefined : { x: [0, 50] }} transition={{ duration: 5, repeat: Infinity, ease: 'linear' }} />
              <motion.path d={WAVE} fill="currentColor" fillOpacity={0.85} transform="translate(-25 2)"
                animate={calm ? undefined : { x: [0, -50] }} transition={{ duration: 3.4, repeat: Infinity, ease: 'linear' }} />
            </motion.g>
          </g>
          <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2" />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="num font-display text-lg font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
            <AnimatedNumber value={Math.round(ratio * 100)} />%
          </span>
        </div>
      </div>
      <p className="text-xs text-text-dim mt-2">{label}</p>
      <p className={`num text-sm font-semibold ${color}`}>
        <AnimatedNumber value={Math.round(value)} />
        <span className="text-[11px] text-text-dim font-medium">{target ? `/${target}g` : 'g'}</span>
      </p>
    </div>
  );
};
