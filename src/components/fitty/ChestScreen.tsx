import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowUp } from 'lucide-react';
import { AnimatedNumber } from '../AnimatedNumber';
import { buzz, haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { sfx } from './winSfx';
import { ChestArt } from './ChestArt';
import { tierForStreak, tierSuitFilter } from './fittyTier';
import { ChestTwinkles, XP_FLIGHTS, XpFountain } from './ChestFx';
import { EnergyIcon, EnergyOrb } from './EnergyOrb';
import { XP_ANCHOR } from './xpAnchor';

// avoid-ai-design-ignore: M1 M4 (the spring bounce and staggered entrances are the
// owner's brief: Duolingo-grade reward motion)

const LIME = '#CCFF00';
const WHITE = '#FFFFFF';
const POP = { type: 'spring', stiffness: 420, damping: 17, mass: 0.8 } as const;
const SLAM = { type: 'spring', stiffness: 700, damping: 22, mass: 0.7 } as const;

const reducedMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ── Rarity (owner, 2026-12-12; replaces 1 task Basic / 2 Good Day / all Epic) ──
//   Basic     any log today
//   Good Day  today's calories on target
// No Epic chest any more: the full day is the x10 combo instead.
export type ChestLevel = 0 | 1;
export type Combo = 1 | 5 | 10;
export type ChestTier = 'bronze' | 'silver' | 'gold' | 'grand';
const TIER_ART: Record<ChestTier, 0 | 1 | 2> = { bronze: 0, silver: 1, gold: 2, grand: 2 };
const RARITY = ['common', 'rare'] as const;
/** Flat backdrops for each rarity, and the colour of its name. */
const BACKDROP = ['#000000', '#000000'];
/** One soft light behind the chest, in the rarity colour (no flat colour wash). */
const GLOW = ['rgba(201,209,221,0.10)', 'rgba(92,242,192,0.16)'];
const INK = ['#C9D1DD', '#5CF2C0'];
/** A quest chest's name in its own metal. */
const METAL = { bronze: '#CD7F32', silver: '#C9D1DD', gold: '#FFB800', grand: '#FFB800' } as const;
/** The combo stamp: x5 in the app lime, x10 in chest gold. */
const STAMP: Record<Combo, string> = { 1: LIME, 5: LIME, 10: '#FFB800' };

// ── Chest ──────────────────────────────────────────────────────────────────
/** Taps it takes to open: the first powers it up, the second bursts it. */
export const CHEST_TAPS = 2;
// Milliseconds after the opening tap. The motion AND the vibration read these,
// so every buzz lands on the frame it belongs to.
const LID_MS = 150;       // after the shake; the parent plays the opening sound here
const REWARD_MS = 560;    // the screen is all white: swap the scene behind it
const AMOUNT_MS = 1450;   // "+N" pops over the energy orb
const X5_MS = AMOUNT_MS + 450;  // the x5 stamp slams onto "+N" while the orbs hover
const X10_MS = X5_MS + 500;     // "Full day!" cracks it to x10
const ROLL_MS = 520;      // "+N" rolls up to the multiplied amount
export const SETTLED_MS = 3900;  // the counter is right even if no frames were drawn
/** A tap on an opened chest leaves only once its reveal (x10 stamp and roll included) has played. */
export const CHEST_CLOSE_MS = 3400;

export const ChestScreen: React.FC<{
  /** XP paid today, the combo included: exactly what the counter gains. */
  xpToday: number; total?: number; taps: number; open: boolean; onTap?: () => void;
  streak?: number; earned?: ChestLevel;
  /** The multiplier the server paid today. */
  combo?: Combo;
  /** A quest chest (owner spec 2026-12-13): the Energy this chest itself paid, shown as "+N". */
  reward?: number;
  /** A quest chest: its metal, which also names it. */
  tier?: ChestTier;
  /** Given: the balls hover after the lid until this turns true, then fly to the counter. */
  flyNow?: boolean;
  /** Every ball has reached the counter (after flyNow). */
  onFlown?: () => void;
}> = ({ xpToday, total = xpToday, taps, open, onTap, streak = 0, earned = 0, combo = 1, reward: paid, tier, flyNow, onFlown }) => {
  const hold = flyNow === false;
  // The burst and the energy orb wear the streak tier colour, like Fitty.
  const tierLook = tierSuitFilter(tierForStreak(streak), 'full', 'dark');
  const [still] = useState(reducedMotion);
  const final = earned;
  // The first tap may lift it to Good Day, never past what today earned.
  const level = (open ? final : Math.min(final, taps)) as ChestLevel;
  // The server pays one multiplier for the whole day, so today's XP over it is today's base.
  const base = Math.max(0, Math.round(xpToday / combo));

  useEffect(() => {
    const id = window.setTimeout(() => sfx.pop(2), 150);
    const stop = buzz([[150, 'medium']]);
    return () => { window.clearTimeout(id); stop(); };
  }, []);

  // A tap that lifts the rarity hits harder than one that does not.
  const heard = useRef<number>(0);
  useEffect(() => {
    if (!open && taps > 0) {
      if (level > heard.current) { sfx.upgrade(level); void haptic('heavy'); }
      else void haptic('medium');
    }
    heard.current = level;
  }, [taps, level, open]);

  const root = useRef<HTMLDivElement | null>(null);
  // A screen kick on each stamp, on the root via Web Animations: nothing
  // remounts, so the orbs and the burst keep flying.
  const kick = () => {
    root.current?.animate?.([
      { transform: 'translate(0,0)' }, { transform: 'translate(-7px,3px)' }, { transform: 'translate(6px,-2px)' },
      { transform: 'translate(-4px,1px)' }, { transform: 'translate(0,0)' },
    ], { duration: 280, easing: 'ease-out' });
  };

  const [popped, setPopped] = useState(false);   // the lid is off
  const [reward, setReward] = useState(false);   // the clean scene with the energy
  const [amount, setAmount] = useState(false);   // "+N" is up
  const [stamp, setStamp] = useState<Combo>(1);  // the combo stamp showing
  const [rolled, setRolled] = useState(false);   // "+N" shows the multiplied amount
  const [arrived, setArrived] = useState(0);     // energy balls that reached the counter
  useEffect(() => {
    if (!open) return;
    if (still) { setPopped(true); setReward(true); setAmount(true); setStamp(combo); setRolled(true); setArrived(XP_FLIGHTS); return; }
    const at = (ms: number, f: () => void) => window.setTimeout(f, ms);
    const ids = [
      at(LID_MS, () => setPopped(true)),
      at(REWARD_MS, () => setReward(true)),
      at(AMOUNT_MS, () => { setAmount(true); sfx.chime(); }),
      ...(combo >= 5 ? [at(X5_MS, () => { setStamp(5); kick(); sfx.upgrade(1); })] : []),
      ...(combo === 10 ? [at(X10_MS, () => { setStamp(10); kick(); sfx.upgrade(2); })] : []),
      at((combo === 10 ? X10_MS : combo === 5 ? X5_MS : AMOUNT_MS) + (combo > 1 ? 160 : 0), () => setRolled(true)),
      ...(hold ? [] : [at(SETTLED_MS, () => setArrived(XP_FLIGHTS))]),
    ];
    // The vibration score, on the same clock as the motion above.
    const stop = buzz([
      [LID_MS, 'heavy'],              // the lid flies (the shake's buzz comes from the tap)
      [REWARD_MS - 80, 'success'],    // the white flash peaks
      [AMOUNT_MS, 'medium'],          // "+N" pops
      ...(combo >= 5 ? [[X5_MS, 'heavy'] as const] : []),
      ...(combo === 10 ? [[X10_MS, 'heavy'] as const, [X10_MS + 90, 'heavy'] as const] : []),
    ]);
    return () => { ids.forEach((id) => window.clearTimeout(id)); stop(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, still, combo]);
  // Continue pressed: the balls go now; the counter is right shortly after even with no frames.
  const flownOnce = useRef(false);
  const flown = useRef(onFlown);
  flown.current = onFlown;
  useEffect(() => {
    if (!open || flyNow !== true) return;
    if (still) { setArrived(XP_FLIGHTS); if (!flownOnce.current) { flownOnce.current = true; flown.current?.(); } return; }
    const id = window.setTimeout(() => setArrived(XP_FLIGHTS), 1600);
    return () => window.clearTimeout(id);
  }, [open, flyNow, still]);
  useEffect(() => {
    if (flyNow === true && arrived >= XP_FLIGHTS && !flownOnce.current) { flownOnce.current = true; flown.current?.(); }
  }, [arrived, flyNow]);

  const onArrive = (n: number) => {
    setArrived((a) => Math.max(a, n + 1));
    sfx.orb(n);
    // each orb landing ticks; the last one lands with a clean double tap
    void haptic(n === XP_FLIGHTS - 1 ? 'success' : 'selection');
  };

  const floor = useRef<HTMLDivElement | null>(null);
  const counter = useRef<HTMLDivElement | null>(null);
  const gain = paid ?? xpToday;
  const before = Math.max(0, total - gain);
  const shown = arrived >= XP_FLIGHTS ? total : before + Math.round(((total - before) * arrived) / XP_FLIGHTS);
  const label = paid !== undefined ? paid : rolled ? xpToday : base;

  const names = [t('Basic chest'), t('Good Day chest')];
  const tierName: Record<ChestTier, string> = { bronze: t('Bronze Chest'), silver: t('Silver Chest'), gold: t('Gold Chest'), grand: t('Grand Chest') };
  const art = tier ? TIER_ART[tier] : level;
  const artOpen = tier ? TIER_ART[tier] : final;
  const hint = taps <= 0 ? t('Tap to power it up!') : t('One more!');

  return (
    <div ref={root} className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center"
      data-testid="win-chest" data-open={open} data-rarity={RARITY[level]} data-combo={stamp}>
      {/* the whole screen takes the rarity's colour, spreading out from the chest */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true"
        style={{ zIndex: -1, background: reward ? '#000' : BACKDROP[0] }}>
        {!reward && level >= 1 && (
          <motion.span className="absolute block rounded-full"
            style={{ left: '50%', top: '46%', width: '240vmax', height: '240vmax', marginLeft: '-120vmax', marginTop: '-120vmax', background: `radial-gradient(circle at 50% 50%, ${GLOW[1]} 0%, transparent 14%)` }}
            initial={still ? false : { scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.3, ease: 'easeOut' }} />
        )}
      </div>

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
        className="text-[13px] font-semibold uppercase tracking-[0.14em] text-center" style={{ color: 'rgba(255,255,255,0.6)' }}>
        {t('Chest unlocked')}
      </motion.h2>
      <motion.p key={level} initial={still || !level ? false : { scale: 2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={POP}
        className="mt-1 font-display text-3xl font-bold leading-none text-center" style={{ color: tier ? METAL[tier] : INK[level] }}>
        {tier ? tierName[tier] : names[level]}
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
                      : taps ? { y: [0, -52, 0, 0], scaleX: [1.35, 0.86, 1.1, 1], scaleY: [0.6, 1.16, 0.9, 1], rotate: [0, 7, 0, 0] }
                        : { y: 0, scaleX: 1, scaleY: 1 }
              }
              transition={popped ? { duration: 0.35 } : open ? { duration: LID_MS / 1000 } : taps ? { duration: 0.55, ease: 'easeOut' } : POP}>
              <ChestArt size={250} open={popped} tier={art} fling={!still} still={still} />
            </motion.div>
          </motion.div>
        )}
        {!open && !still && <ChestTwinkles level={level} />}

        {/* mounted from the start, hidden, so it is decoded before the energy bursts out */}
        {/* the pop: one ring and twelve sparks from the chest mouth, once */}
        {reward && !still && (
          <div className="pointer-events-none absolute left-1/2 top-[66%] h-0 w-0" aria-hidden="true">
            <motion.span className="absolute block rounded-full" style={{ left: -40, top: -40, width: 80, height: 80, border: `3px solid ${LIME}` }}
              initial={{ scale: 0.3, opacity: 0.9 }} animate={{ scale: 3.2, opacity: 0 }} transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }} />
            {Array.from({ length: 12 }, (_, i) => {
              const a = (i / 12) * Math.PI * 2 + 0.26;
              const d = 96 + (i % 3) * 22;
              return (
                <motion.span key={i} className="absolute block rounded-full"
                  style={{ left: -3, top: -3, width: 6, height: 6, background: i % 4 === 0 ? (tier ? METAL[tier] : WHITE) : LIME }}
                  initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                  animate={{ x: Math.cos(a) * d, y: Math.sin(a) * d, opacity: 0, scale: 0.4 }}
                  transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }} />
              );
            })}
          </div>
        )}

        {reward && (
          <>
            <div className="pointer-events-none absolute inset-x-0 top-[6%] flex flex-col items-center">
              {amount && (
                <motion.p initial={still ? false : { scale: 0.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={POP}
                  className="font-display text-5xl font-bold leading-none tabular-nums" style={{ color: stamp === 10 ? STAMP[10] : LIME }}>
                  +{still ? label : <AnimatedNumber value={label} duration={ROLL_MS} fromZero={false} />} XP
                </motion.p>
              )}
              {/* the combo stamp: drops from above, slams, the screen kicks */}
              {stamp > 1 && (
                <motion.div key={stamp} className="mt-2 flex items-center gap-2" data-testid="chest-combo"
                  initial={still ? false : { scale: 3.2, opacity: 0, rotate: -14, y: -40 }}
                  animate={{ scale: 1, opacity: 1, rotate: -6, y: 0 }} transition={SLAM}>
                  <span className="rounded-[10px] px-3 py-1 font-display text-3xl font-extrabold leading-none tabular-nums"
                    style={{ background: STAMP[stamp], color: '#000' }}>
                    ×{stamp}
                  </span>
                  <span className="font-display text-sm font-bold uppercase tracking-wide" style={{ color: WHITE }}>
                    {stamp === 10 ? t('Full day!') : t('{n}-day combo', { n: Math.max(5, streak) })}
                  </span>
                </motion.div>
              )}
              {/* a ring snaps out of the stamp as it lands */}
              {stamp > 1 && !still && (
                <motion.span key={`ring${stamp}`} aria-hidden="true" className="pointer-events-none absolute block rounded-full"
                  style={{ top: 70, width: 60, height: 60, border: `5px solid ${STAMP[stamp]}` }}
                  initial={{ scale: 0.4, opacity: 1 }} animate={{ scale: 5, opacity: 0 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }} />
              )}
            </div>
            {still && (
              <div className="pointer-events-none absolute inset-x-0 bottom-[16%] top-[28%] flex flex-col items-center justify-center">
                <EnergyOrb size={180} filter={tierLook} />
                <div className="-mt-9"><ChestArt size={130} open tier={artOpen} still /></div>
              </div>
            )}
            {/* the open chest the energy bursts out of; its mouth sits on `floor` */}
            {!still && (
              <div className="pointer-events-none absolute left-1/2 top-[74%] -translate-x-1/2 -translate-y-[52%]">
                <ChestArt size={112} open tier={artOpen} still />
              </div>
            )}
            <div ref={floor} className="absolute left-1/2 top-[74%] h-0 w-0" aria-hidden="true" />
            <motion.p initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: (AMOUNT_MS - REWARD_MS) / 1000 }}
              className="pointer-events-none absolute inset-x-0 top-[86%] text-center text-sm font-bold" style={{ color: WHITE }}>
              {paid !== undefined ? t('Energy earned') : t('XP earned today')}
            </motion.p>
          </>
        )}
      </div>

      {/* the tap pips and the hint; their space stays after opening */}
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
        // a soft warm light swells from the chest, peaks for ~100ms while the scene swaps, then clears
        <motion.div className="pointer-events-none fixed inset-0 overflow-hidden" style={{ zIndex: 30 }} aria-hidden="true"
          initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }}
          transition={{ duration: (REWARD_MS + 260) / 1000, times: [0, (REWARD_MS - 60) / (REWARD_MS + 260), (REWARD_MS + 40) / (REWARD_MS + 260), 1], ease: 'easeOut' }}>
          <span className="absolute block"
            style={{ left: '50%', top: '52%', width: '150vmin', height: '150vmin', marginLeft: '-75vmin', marginTop: '-75vmin',
              background: 'radial-gradient(circle, #FFFFFF 0%, rgba(255,250,225,0.96) 34%, rgba(255,240,190,0.4) 52%, transparent 70%)' }} />
        </motion.div>
      )}
      {reward && !still && <XpFountain floor={floor} counter={counter} onArrive={onArrive} hold={hold} />}
    </div>
  );
};
