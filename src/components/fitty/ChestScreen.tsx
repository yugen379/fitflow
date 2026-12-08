import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { AnimatedNumber } from '../AnimatedNumber';
import { haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { sfx } from './winSfx';
import { ChestArt } from './ChestArt';
import { ChestBurst, ChestRays } from './ChestFx';

// avoid-ai-design-ignore: M1 M4 (the spring bounce and staggered entrances are the
// owner's brief: Duolingo-grade reward motion)

const LIME = '#CCFF00';
const GOLD = '#FFB800';
const LINE = 'rgba(255,255,255,0.10)';
const BLADE = 'polygon(18% 0, 100% 0, 82% 100%, 0 100%)';
const BAR = 'polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%)';
const POP = { type: 'spring', stiffness: 420, damping: 17, mass: 0.8 } as const;

const reducedMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Runs each beat at its time, once, and cancels them if the screen closes. */
const useBeats = (beats: ReadonlyArray<readonly [number, () => void]>): void => {
  const saved = useRef(beats);
  useEffect(() => {
    const ids = saved.current.map(([at, run]) => window.setTimeout(run, at));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, []);
};

const Title: React.FC<{ children: React.ReactNode; color?: string }> = ({ children, color = '#FFFFFF' }) => (
  <motion.h2 initial={{ opacity: 0, y: 16, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={POP}
    className="font-display text-3xl font-bold text-center" style={{ color }}>
    {children}
  </motion.h2>
);

// ── Chest ──────────────────────────────────────────────────────────────────
/** Taps it takes to open. The first two squash it, the last one bursts it. */
export const CHEST_TAPS = 3;
// Timings that match the opening in ChestFx.
const REWARD_AT = 0.35;
const COUNTER_AT = 1.7;
const CRYSTALS_LAND_MS = 2230;

/** XP total in the corner; it counts up as the crystals fly into it. */
const XpCounter: React.FC<{ total: number; gained: number }> = ({ total, gained }) => {
  const [value, setValue] = useState(Math.max(0, total - gained));
  const [hits, setHits] = useState(0);
  useBeats([0, 1, 2, 3, 4].map((n) => [CRYSTALS_LAND_MS + n * 90, () => {
    setValue(total); setHits(n + 1); sfx.pop(n + 2); void haptic('light');
  }] as const));
  return (
    <motion.p initial={{ x: -90, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...POP, delay: COUNTER_AT }}
      className="absolute left-0 top-[3%] font-display text-xl font-bold tabular-nums" style={{ color: GOLD }}>
      <motion.span key={hits} className="inline-block origin-left" initial={{ scale: hits ? 1.15 : 1 }} animate={{ scale: 1 }}>
        <AnimatedNumber value={value} duration={600} fromZero={false} /> XP
      </motion.span>
    </motion.p>
  );
};

export const ChestScreen: React.FC<{ xpToday: number; total?: number; taps: number; open: boolean; onTap?: () => void }> = ({ xpToday, total = xpToday, taps, open, onTap }) => {
  useBeats([[150, () => { sfx.pop(2); void haptic('medium'); }]]);

  // The lid goes after a short shake.
  const [popped, setPopped] = useState(false);
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => setPopped(true), reducedMotion() ? 0 : 150);
    return () => window.clearTimeout(id);
  }, [open]);

  const scene = (
    <>
      {open && !reducedMotion() && <ChestRays />}
      <motion.div className="absolute inset-0 flex items-end justify-center pb-[8%]"
        key={popped ? 'popped' : open ? 'shaking' : taps}
        initial={reducedMotion() ? false : popped ? { scale: 1.3 } : taps && !open ? { scaleX: 1.25, scaleY: 0.75 } : open ? false : { y: -240, scale: 0.6 }}
        animate={open && !popped && !reducedMotion() ? { x: [0, -6, 6, -6, 6, 0], scaleY: 0.7, scaleX: 1.2 } : { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1 }}
        transition={open && !popped ? { duration: 0.15 } : POP} style={{ originY: 1 }}>
        <ChestArt size={250} open={popped} />
      </motion.div>
      {open && !reducedMotion() && <ChestBurst />}
    </>
  );

  return (
    <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="win-chest" data-open={open}>
      <Title color={GOLD}>{t('Chest unlocked')}</Title>
      <div className="relative mt-2" style={{ width: 'min(92vw, 360px, 50dvh)', aspectRatio: '6 / 7' }} onClick={open ? undefined : onTap}>
        {scene}
        {open && <XpCounter total={total} gained={xpToday} />}
        {open && (
          <motion.div initial={{ opacity: 0, y: 140, scale: 0.2, rotateY: 180 }} animate={{ opacity: 1, y: 0, scale: 1, rotateY: 0 }}
            transition={{ ...POP, delay: REWARD_AT }} className="pointer-events-none absolute inset-x-0 top-[11%] flex justify-center">
            <div className="relative overflow-hidden px-8 py-2 text-center" style={{ background: LIME, clipPath: BAR, color: '#06070A' }}>
              <p className="font-display text-5xl font-bold leading-none tabular-nums">+<AnimatedNumber value={xpToday} duration={1200} /></p>
              <p className="mt-1 text-xs font-bold">{t('XP earned today')}</p>
              {!reducedMotion() && (
                <motion.span className="absolute -inset-y-2 w-6 -skew-x-12" style={{ background: 'rgba(255,255,255,0.75)', left: 0 }}
                  initial={{ x: -60 }} animate={{ x: 320 }} transition={{ duration: 0.7, delay: 1, repeat: Infinity, repeatDelay: 1.8 }} />
              )}
            </div>
          </motion.div>
        )}
      </div>
      <div className="mt-3 flex h-2 gap-1.5" aria-hidden="true">
        {!open && Array.from({ length: CHEST_TAPS }, (_, n) => (
          <span key={n} className="block h-2 w-7" style={{ background: n < taps ? GOLD : LINE, clipPath: BLADE }} />
        ))}
      </div>
    </div>
  );
};
