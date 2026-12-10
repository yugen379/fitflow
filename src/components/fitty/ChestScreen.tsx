import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowUp } from 'lucide-react';
import { AnimatedNumber } from '../AnimatedNumber';
import { haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { sfx } from './winSfx';
import { ChestArt } from './ChestArt';
import { BurstClip } from './BurstClip';
import { tierForStreak, tierSuitFilter } from './fittyTier';
import { ChestTwinkles, XP_FLIGHTS, XpFountain } from './ChestFx';
import { EnergyIcon, EnergyOrb } from './EnergyOrb';
import { XP_ANCHOR } from './xpAnchor';

// avoid-ai-design-ignore: M1 M4 (the spring bounce and staggered entrances are the
// owner's brief: Duolingo-grade reward motion)

const LIME = '#CCFF00';
const WHITE = '#FFFFFF';
const POP = { type: 'spring', stiffness: 420, damping: 17, mass: 0.8 } as const;

const reducedMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ── Rarity ─────────────────────────────────────────────────────────────────
// Not luck: it is how much of today's mission is done (owner, 2026-12-11).
//   Basic     one task done
//   Good Day  two tasks done
//   Epic      the whole mission: the ultimate opening
type Level = 0 | 1 | 2;
const EPIC_RINGS = ['#FFD700', '#A855F7', '#FFD700'];
const RARITY = ['common', 'rare', 'epic'] as const;
/** Flat backdrops for each rarity, and the colour of its name. */
const BACKDROP = ['#141920', '#05281F', '#142E06'];
const INK = ['#C9D1DD', '#5CF2C0', '#FFB800'];

// ── Chest ──────────────────────────────────────────────────────────────────
/** Taps it takes to open. The first two power it up, the last one bursts it. */
export const CHEST_TAPS = 3;
// Milliseconds after the opening tap.
const LID_MS = 150;       // after the shake; the parent plays the opening sound here
const REWARD_MS = 560;    // the screen is all white: swap the scene behind it
const AMOUNT_MS = 1450;   // "+N" pops over the energy orb
const SETTLED_MS = 3900;  // the counter is right even if no frames were drawn

export const ChestScreen: React.FC<{ xpToday: number; total?: number; taps: number; open: boolean; onTap?: () => void; streak?: number; earned?: Level }> = ({ xpToday, total = xpToday, taps, open, onTap, streak = 0, earned = 2 }) => {
  // The burst and the energy orb wear the streak tier colour, like Fitty.
  const tierLook = tierSuitFilter(tierForStreak(streak), 'full', 'dark');
  const [still] = useState(reducedMotion);
  const final = earned;
  // Each tap before the last may lift it one rarity, never past what today earned.
  const level = (open ? final : Math.min(final, taps)) as Level;

  useEffect(() => {
    const id = window.setTimeout(() => { sfx.pop(2); void haptic('medium'); }, 150);
    return () => window.clearTimeout(id);
  }, []);

  const heard = useRef<number>(0);
  useEffect(() => {
    if (level > heard.current && !open) {
      sfx.upgrade(level);
      void haptic(level === 2 ? 'heavy' : 'medium');
    }
    heard.current = level;
  }, [level, open]);

  const [popped, setPopped] = useState(false);   // the lid is off
  const [reward, setReward] = useState(false);   // the clean scene with the energy
  const [amount, setAmount] = useState(false);   // "+N" is up
  const [arrived, setArrived] = useState(0);     // energy balls that reached the counter
  useEffect(() => {
    if (!open) return;
    const ids = [
      window.setTimeout(() => setPopped(true), still ? 0 : LID_MS),
      // Epic: the lid goes with a second, bigger burst and a rising fanfare.
      ...(final === 2 && !still ? [window.setTimeout(() => { sfx.upgrade(2); void haptic('heavy'); }, LID_MS + 260)] : []),
      window.setTimeout(() => setReward(true), still ? 0 : REWARD_MS),
      window.setTimeout(() => { setAmount(true); sfx.chime(); void haptic('medium'); }, still ? 0 : AMOUNT_MS),
      window.setTimeout(() => setArrived(XP_FLIGHTS), still ? 0 : SETTLED_MS),
    ];
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [open, still]);

  const onArrive = (n: number) => {
    setArrived((a) => Math.max(a, n + 1));
    sfx.orb(n);
    void haptic('light');
  };

  const floor = useRef<HTMLDivElement | null>(null);
  const counter = useRef<HTMLDivElement | null>(null);
  const before = Math.max(0, total - xpToday);
  const shown = arrived >= XP_FLIGHTS ? total : before + Math.round(((total - before) * arrived) / XP_FLIGHTS);

  const names = [t('Basic chest'), t('Good Day chest'), t('Epic chest')];
  const hint = taps <= 0 ? t('Tap to power it up!') : taps === 1 ? t('Tap! Tap!') : t('One more!');

  return (
    <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center"
      data-testid="win-chest" data-open={open} data-rarity={RARITY[level]}>
      {/* the whole screen takes the rarity's colour, spreading out from the chest */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true"
        style={{ zIndex: -1, background: reward ? '#000' : BACKDROP[0] }}>
        {!reward && [1, 2].map((n) => level >= n && (
          <motion.span key={n} className="absolute block rounded-full"
            style={{ left: '50%', top: '46%', width: '240vmax', height: '240vmax', marginLeft: '-120vmax', marginTop: '-120vmax', background: BACKDROP[n] }}
            initial={still ? false : { scale: 0 }} animate={{ scale: 1 }} transition={{ duration: 0.4, ease: 'easeOut' }} />
        ))}
      </div>

      {/* Epic only: gold and violet shock rings rolling out of the chest as it opens */}
      {open && final === 2 && !still && !reward && EPIC_RINGS.map((color, i) => (
        <motion.span key={i} aria-hidden="true" className="pointer-events-none fixed block rounded-full"
          style={{ left: '50%', top: '46%', width: 80, height: 80, marginLeft: -40, marginTop: -40, border: `6px solid ${color}`, zIndex: 5 }}
          initial={{ scale: 0.2, opacity: 1 }} animate={{ scale: 14, opacity: 0 }}
          transition={{ duration: 0.9, delay: LID_MS / 1000 + i * 0.12, ease: [0.16, 1, 0.3, 1] }} />
      ))}

      {/* top right, left of the sound button */}
      {reward && (
        <div ref={counter} {...XP_ANCHOR} className="pointer-events-none fixed flex h-11 items-center"
          style={{ right: 68, top: 'max(0.75rem, env(safe-area-inset-top))', zIndex: 10 }}>
          <motion.p key={arrived} className="flex items-center gap-1.5 font-display text-xl font-bold tabular-nums" style={{ color: LIME }}
            initial={still || !arrived ? false : { scale: 1.35 }} animate={{ scale: 1 }} transition={POP}>
            <EnergyIcon size={20} />
            {still ? total : <AnimatedNumber value={shown} duration={250} fromZero={false} />} XP
          </motion.p>
        </div>
      )}

      <motion.h2 initial={still ? false : { opacity: 0, y: 16, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={POP}
        className="font-display text-base font-bold text-center" style={{ color: 'rgba(255,255,255,0.72)' }}>
        {t('Chest unlocked')}
      </motion.h2>
      <motion.p key={level} initial={still || !level ? false : { scale: 2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={POP}
        className="mt-1 font-display text-3xl font-bold leading-none text-center" style={{ color: INK[level] }}>
        {names[level]}
      </motion.p>

      <div className="relative mt-2" style={{ width: 'min(92vw, 360px, 46dvh)', aspectRatio: '6 / 7' }} onClick={open ? undefined : onTap}>
        {!reward && (
          // idle: a little hop now and then
          <motion.div key={open ? 'opening' : `idle${taps}`} className="absolute inset-0" style={{ originY: 0.8 }}
            animate={open || still ? { y: 0, scaleX: 1, scaleY: 1 } : { y: [0, 0, -20, 0, 0], scaleX: [1, 1.07, 0.96, 1.05, 1], scaleY: [1, 0.92, 1.05, 0.95, 1] }}
            transition={open || still ? { duration: 0 } : { duration: 0.7, times: [0, 0.2, 0.5, 0.8, 1], delay: 0.9, repeat: Infinity, repeatDelay: 1.1 }}>
            {/* a tap: squash hard, then jump */}
            <motion.div key={popped ? 'popped' : open ? 'shaking' : taps} className="absolute inset-0 flex items-center justify-center" style={{ originY: 0.8 }}
              initial={still ? false : popped ? { scaleX: 1.2, scaleY: 0.7 } : open ? { x: 0, scaleX: 1, scaleY: 1 } : taps ? { scaleX: 1.35, scaleY: 0.6 } : { y: -260, scaleX: 0.7, scaleY: 0.7 }}
              animate={
                still ? { x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0 }
                  : popped ? { y: [0, -26, 0], scaleX: [1.2, 0.9, 1], scaleY: [0.7, 1.15, 1] }
                    : open ? { x: [0, -8, 8, -8, 8, 0], scaleX: 1.22, scaleY: 0.7 }
                      : taps ? { y: [0, -52, 0, 0], scaleX: [1.35, 0.86, 1.1, 1], scaleY: [0.6, 1.16, 0.9, 1], rotate: [0, taps % 2 ? 7 : -7, 0, 0] }
                        : { y: 0, scaleX: 1, scaleY: 1 }
              }
              transition={popped ? { duration: 0.35 } : open ? { duration: LID_MS / 1000 } : taps ? { duration: 0.55, ease: 'easeOut' } : POP}>
              <ChestArt size={250} open={popped} tier={level} fling={!still} still={still} />
            </motion.div>
          </motion.div>
        )}
        {!open && !still && <ChestTwinkles level={level} />}

        {/* mounted from the start, hidden, so it is decoded before the energy bursts out */}
        {!still && <BurstClip play={reward} left="50%" top="52%" size="135%" filter={tierLook} />}

        {reward && (
          <>
            <div className="pointer-events-none absolute inset-x-0 top-[8%] text-center">
              {amount && (
                <motion.p initial={still ? false : { scale: 0.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={POP}
                  className="font-display text-5xl font-bold leading-none tabular-nums" style={{ color: LIME }}>
                  +{xpToday} XP
                </motion.p>
              )}
            </div>
            {still && (
              <div className="pointer-events-none absolute inset-x-0 bottom-[16%] top-[20%] flex flex-col items-center justify-center">
                <EnergyOrb size={180} filter={tierLook} />
                <div className="-mt-9"><ChestArt size={130} open tier={final} still /></div>
              </div>
            )}
            {/* the open chest the energy bursts out of; its mouth sits on `floor` */}
            {!still && (
              <div className="pointer-events-none absolute left-1/2 top-[74%] -translate-x-1/2 -translate-y-[52%]">
                <ChestArt size={112} open tier={final} still />
              </div>
            )}
            <div ref={floor} className="absolute left-1/2 top-[74%] h-0 w-0" aria-hidden="true" />
            <motion.p initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: (AMOUNT_MS - REWARD_MS) / 1000 }}
              className="pointer-events-none absolute inset-x-0 top-[86%] text-center text-sm font-bold" style={{ color: WHITE }}>
              {t('XP earned today')}
            </motion.p>
          </>
        )}
      </div>

      {/* three arrow pips and the hint; their space stays after opening */}
      <div className="mt-2 flex h-7 items-center gap-4" aria-hidden="true">
        {!open && Array.from({ length: CHEST_TAPS }, (_, n) => (
          <motion.span key={`${n}-${n === taps}`} className="flex items-center justify-center rounded-full"
            style={{
              width: n === taps ? 28 : 22, height: n === taps ? 28 : 22,
              background: n === taps ? WHITE : n < taps ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.14)',
            }}
            animate={n === taps && !still ? { y: [0, -4, 0] } : { y: 0 }}
            transition={n === taps && !still ? { duration: 0.8, repeat: Infinity } : { duration: 0 }}>
            {n >= taps && <ArrowUp size={n === taps ? 18 : 13} strokeWidth={3.5} color={n === taps ? BACKDROP[level] : 'rgba(255,255,255,0.55)'} />}
          </motion.span>
        ))}
      </div>
      <p className="mt-2 h-5 text-sm font-bold text-center" style={{ color: WHITE }}>{open ? '' : hint}</p>

      {/* the lid goes and white light floods the screen, then clears */}
      {open && !still && (
        <motion.div className="pointer-events-none fixed inset-0 overflow-hidden" style={{ zIndex: 30 }} aria-hidden="true"
          initial={{ opacity: 1 }} animate={{ opacity: [1, 1, 0] }} transition={{ duration: 0.95, times: [0, 0.62, 1] }}>
          <motion.span className="absolute block rounded-full"
            style={{ left: '50%', top: '46%', width: '240vmax', height: '240vmax', marginLeft: '-120vmax', marginTop: '-120vmax', background: WHITE }}
            initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.2, duration: (REWARD_MS - 200) / 1000, ease: 'easeIn' }} />
        </motion.div>
      )}
      {reward && !still && <XpFountain floor={floor} counter={counter} onArrive={onArrive} />}
    </div>
  );
};
