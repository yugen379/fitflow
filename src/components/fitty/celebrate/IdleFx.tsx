// The idle life of a reward screen that waits for its button (Codex r9, 2026-12-14: "no static
// tableau over 900 ms after a beat resolves"). Once its count or reveal has settled, the screen keeps
// breathing on one shared ~1.2 s cycle, each part a beat apart so something always moves:
//   hop     the chest (or the reward) gives a small hop and squash
//   gleam   a light sweeps through a total's own glyphs (clipped to the text, never a box)
//   pulse   a soft ring leaves the reward, the energy it holds
// Transform, opacity and a text-clipped background only; nothing here runs under reduced motion.
import React, { createContext, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { physOut, reducedMotion, SINE } from './motionKit';

/** One idle cycle (s). */
export const IDLE_CYCLE_S = 1.2;
/** The parts of a screen start this far apart in the cycle, so the screen is never still for long. */
export const IDLE_PHASE_S = 0.4;

const live = (): boolean => !reducedMotion();

/** A small hop and squash, once a cycle (spread on a motion element whose own animate is free). */
export const idleHop = (on: boolean, phase = 0, lift = 8) => (on && live()
  ? {
    animate: { y: [0, -lift, 0, 0], scaleX: [1, 0.97, 1.03, 1], scaleY: [1, 1.04, 0.97, 1] },
    transition: { duration: 0.56, times: [0, 0.4, 0.75, 1], ease: physOut, repeat: Infinity, repeatDelay: IDLE_CYCLE_S - 0.56, delay: phase },
  }
  : { animate: { y: 0, scaleX: 1, scaleY: 1 }, transition: { duration: 0.2 } });

/** A gentle swell of a settled number, once a cycle. */
export const idleSwell = (on: boolean, phase = 0, peak = 1.07) => (on && live()
  ? { animate: { scale: [1, peak, 1] }, transition: { duration: 0.5, ease: SINE, repeat: Infinity, repeatDelay: IDLE_CYCLE_S - 0.5, delay: phase } }
  : { animate: { scale: 1 }, transition: { duration: 0.2 } });

/** The gleam's look and clock, for text that draws itself (Odometer's live value: a text-clipped
 *  background does not reach through its transformed box, so it wears the gleam on its own text). */
export interface GleamLook { color: string; phase: number; /** Seconds between two sweeps (default: one idle cycle). */ every?: number;
  /** A child that wears the gleam on its own text (Odometer) claims it, and the wrapper stops clipping. */
  claim?: () => void }
export const GleamCtx = createContext<GleamLook | null>(null);
/** The style and motion that make a piece of text gleam. */
export const gleamProps = ({ color, phase, every = IDLE_CYCLE_S }: GleamLook) => ({
  style: {
    color: 'transparent',
    backgroundImage: `linear-gradient(100deg, ${color} 0%, ${color} 38%, #FFFFFF 50%, ${color} 62%, ${color} 100%)`,
    backgroundSize: '300% 100%',
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
  } as React.CSSProperties,
  initial: { backgroundPosition: '100% 0%' },
  animate: { backgroundPosition: ['100% 0%', '0% 0%'] },
  transition: { duration: 0.6, ease: SINE, repeat: Infinity, repeatDelay: Math.max(0, every - 0.6), delay: phase },
});

/**
 * A light that sweeps through the glyphs of a total (the text itself takes the gradient, so the sweep
 * never draws a box over the black). `color` is the text's own colour; the light is white.
 */
export const Gleam: React.FC<{ on: boolean; color: string; phase?: number; every?: number; className?: string; style?: React.CSSProperties; children: React.ReactNode }> = ({ on, color, phase = 0, every, className, style, children }) => {
  // One element tree whether it gleams or not: switching trees remounted the children, and a count inside
  // (the chest's "+N", the Grand Chest's +100) started over from 0 when the idle life began (Codex r10 evidence).
  const lit = on && live();
  // Phone evidence (r10 recording, OPPO Chrome): with the wrapper ALSO text-clipped, the counter inside
  // rewrote its own text but the wrapper's clip mask was not repainted, so "+20" showed over ghost
  // "+16"/"+17"/"+19" glyphs from the count. A counter that gleams itself claims the gleam, and then the
  // wrapper only sets the colour: one clip, on the element whose text it is.
  const [claimed, setClaimed] = useState(false);
  const look = useMemo(() => ({ color, phase, every, claim: () => setClaimed(true) }), [color, phase, every]);
  const g = gleamProps(look);
  const clip = lit && !claimed;
  // One tree whether it is lit or not: the number inside is never remounted when the gleam starts or
  // stops. (It used to be: a "+25" that had finished counting went back to "+0" and counted again the
  // moment the screen went idle, and once more when the idle ended.)
  return (
    <GleamCtx.Provider value={lit ? look : null}>
      <motion.span data-gleam={lit ? 'on' : undefined} className={className} style={clip ? { ...style, ...g.style } : { ...style, color }}
        initial={false} animate={clip ? g.animate : { backgroundPosition: '100% 0%' }} transition={clip ? g.transition : { duration: 0 }}>
        {children}
      </motion.span>
    </GleamCtx.Provider>
  );
};

/** A soft ring that leaves the reward once a cycle: the energy it holds, still live. */
export const IdlePulse: React.FC<{ on: boolean; color: string; size: number; phase?: number; className?: string; style?: React.CSSProperties }> = ({ on, color, size, phase = 0, className, style }) => {
  if (!on || !live()) return null;
  return (
    <motion.span aria-hidden="true" data-idle-pulse="on" className={`pointer-events-none absolute block rounded-full ${className ?? ''}`}
      style={{ width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2, border: `2px solid ${color}`, ...style }}
      initial={{ scale: 0.6, opacity: 0 }}
      animate={{ scale: [0.6, 1.6], opacity: [0.7, 0] }}
      transition={{ duration: 0.8, ease: physOut, repeat: Infinity, repeatDelay: IDLE_CYCLE_S - 0.8, delay: phase }} />
  );
};
