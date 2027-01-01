import React from 'react';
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

// Each is 200 units wide in a glass of 100, so 50 units are a quarter of its width. The back one slides right, from one wave further left.
const WAVES = [
  { left: -50, top: 0, alpha: 0.35, s: 5, go: '25%' },
  { left: -25, top: 2, alpha: 0.85, s: 3.4, go: '-25%' },
] as const;

/**
 * A round gauge that fills like a glass of liquid as the day's intake grows, with a slow wave on
 * the surface. It is the old "spheres" fill-up drawn flat: no WebGL, so it costs almost nothing.
 * Over 100% the glass stays full and the percentage keeps counting.
 */
export const MacroVessel: React.FC<Props> = ({ label, value, target, color, className = '' }) => {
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
          <circle cx="50" cy="50" r="46" fill="rgba(255,255,255,0.035)" />
        </svg>
        {/* Each wave is a layer of its own that the phone slides by itself. Moved inside the SVG, all three glasses were drawn again by
            a script on every frame for as long as Fuel was open (2027-01-01). Same shapes, same speeds. */}
        <div className="absolute inset-[4%] rounded-full overflow-hidden isolate" aria-hidden="true">
          <motion.div className="absolute" style={{ left: '-4.348%', top: '-4.348%', width: '108.696%', height: '108.696%' }}
            initial={{ y: '96%' }} animate={{ y: `${y}%` }} transition={{ type: 'spring', stiffness: 70, damping: 18 }}>
            {WAVES.map((w) => (
              <svg key={w.go} viewBox="0 0 200 130" preserveAspectRatio="none" className={`absolute${calm ? '' : ' ff-vessel-wave'}`}
                style={{ left: `${w.left}%`, top: `${w.top}%`, width: '200%', height: '130%', animationDuration: `${w.s}s`, '--go': w.go } as React.CSSProperties}>
                <path d={WAVE} fill="currentColor" fillOpacity={w.alpha} />
              </svg>
            ))}
          </motion.div>
        </div>
        <svg viewBox="0 0 100 100" className="absolute inset-0" aria-hidden="true">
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
