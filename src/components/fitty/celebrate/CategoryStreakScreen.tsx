// Screens 2A/2B/2C (owner spec 2026-12-13): the category's grey flame sits over
// yesterday's count, ignites in the streak colour, the number rolls up like an odometer
// and today's circle on the M..S bar checks. On the day's first mission the master
// streak ignites with it.
import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Flame } from 'lucide-react';
import { haptic } from '../../../lib/haptics';
import { t } from '../../../i18n/i18n';
import { sfx } from '../winSfx';
import { CategoryFlame, FLAME_ANTICIPATION_MS, FLAME_IGNITE_MS, FLAME_SETTLE_MS } from './CategoryFlame';
import { crestPalette } from './BadgeCrest';
import { RollingNumber } from '../StreakFx';
import { TIER_CHECK } from '../tierArt';
import { TIER_ACCENT, tierForStreak } from '../fittyTier';
import { PeekFitty } from './PeekFitty';
import { markCatSeen, type CatKind, type CatStreak } from './categoryStreaks';
import { useAuth } from '../../../hooks/useAuth';
import { physOut, popT, sfxOr, SPRING, STAGGER, useCalm } from './motionKit';
import { VOICE_AFTER_HIT_MS } from '../voice/voiceCues';

// avoid-ai-design-ignore: M1 M4 (spring pops and staggered entrances are the owner's brief)

const WHITE = '#FFFFFF';
const DIM = 'rgba(255,255,255,0.62)';
const LINE = 'rgba(255,255,255,0.10)';
const POP = SPRING;
// the flame shivers and crouches first (its anticipation), then catches on this beat
const IGNITE_MS = FLAME_ANTICIPATION_MS;
const MASTER_MS = IGNITE_MS + 150;
/** Today's circle stamps as the flame reaches full height. */
const STAMP_MS = IGNITE_MS + FLAME_IGNITE_MS - 40;
/** The stamp's scale [2.4, 0.82, 1.14, 1] over 360 ms bottoms out (it hits the page) 45% in, plus a frame:
 *  its sound and tap wait for that, not for the stamp's start (proof:sfxsync). */
const STAMP_HIT_MS = 175;
/** Fitty's streak line on this screen (said by the stage, which a skip does not remount): just after today's stamp hits. */
export const CAT_STREAK_VOICE_MS = STAMP_MS + STAMP_HIT_MS + VOICE_AFTER_HIT_MS;
/** The flame's stretch shows a frame or two after it is lit: its tap waits for it (proof:sfxsync). */
const IGNITE_TAP_MS = 10;
/** The flame has caught and rocked back to rest, today's circle has stamped: the beat has landed
 * (the stage moves on while it keeps flickering). ~0.9 s from the first frame (review: 0.8-1.0 s). */
export const STREAK_LANDED_MS = IGNITE_MS + FLAME_IGNITE_MS + FLAME_SETTLE_MS;
const LANDED_MS = STREAK_LANDED_MS;


// one formatter for the week (toLocaleDateString makes a new one for every letter). Same output.
let weekdays: Intl.DateTimeFormat | null = null;
const weekday = (d: Date): string => (weekdays ??= new Intl.DateTimeFormat(undefined, { weekday: 'narrow' })).format(d);
/** Makes the formatter before the first streak screen. */
export const warmWeekdays = (): void => { weekday(new Date()); };

export const catStreakLine = (kind: CatKind, n: number): string => (
  kind === 'workout' ? t("You're on a {n}-day workout streak!", { n })
    : kind === 'meal' ? t('{n} days of healthy tracking!', { n })
      : t('{n}-day step streak!', { n })
);

/** Yesterday's count in grey; on ignition the changed digits flip up, one value per frame (StreakFx). */
const Odometer: React.FC<{ from: number; to: number; lit: boolean; ink: string }> = ({ from, to, lit, ink }) => (
  <RollingNumber value={to} from={from} lit={lit} ink={ink} delay={0.08} />
);

const CategoryStreakScreenImpl: React.FC<{ data: CatStreak; masterIgnite?: boolean; /** The daily streak: its flame takes that streak's colour, not this activity's. */ masterStreak: number; onLanded?: () => void }> = ({ data, masterIgnite = false, masterStreak, onLanded }) => {
  const { profile } = useAuth();
  const calm = useCalm();
  const [lit, setLit] = useState(calm);
  const [master, setMaster] = useState(calm && masterIgnite);
  const daily = TIER_ACCENT[tierForStreak(masterStreak)].accent;
  const [stamped, setStamped] = useState(calm);
  const c = crestPalette(data.count);
  const today = data.week.length - 1;

  // shown once per kind per day
  const uid = profile?.uid;
  useEffect(() => { if (uid) markCatSeen(uid, data.kind); }, [uid, data.kind]);

  const landed = useRef(onLanded);
  landed.current = onLanded;
  const timers = useRef<number[]>([]);
  useEffect(() => {
    // a still screen (reduced motion, or settled by a tap) has landed as it appears
    if (calm) { void haptic('success'); landed.current?.(); return; }
    const at = (ms: number, run: () => void) => timers.current.push(window.setTimeout(run, ms));
    at(IGNITE_MS, () => setLit(true));
    if (masterIgnite) at(MASTER_MS, () => setMaster(true));
    at(STAMP_MS, () => setStamped(true));
    at(STAMP_MS + STAMP_HIT_MS, () => { sfx.pop(6); void haptic('medium'); });
    at(LANDED_MS, () => landed.current?.());
    const ids = timers.current;
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [calm, masterIgnite]);

  // The ignite's sound and tap go with the render that lights the flame, not with the timer that asks
  // for it: a slow frame there (the screen is still settling in) would leave the sound ~60 ms early.
  const ignited = useRef(calm);
  useEffect(() => {
    if (!lit || ignited.current) return;
    ignited.current = true;
    sfxOr('flameIgnite', () => sfx.ignite());
    // medium on every ignite; heavy only when the count crosses into a new tier (7, 14, 30)
    const crossed = tierForStreak(data.prev) !== tierForStreak(data.count);
    const id = window.setTimeout(() => { void haptic(crossed ? 'heavy' : 'medium'); }, IGNITE_TAP_MS);
    return () => window.clearTimeout(id);
  }, [lit, data.prev, data.count]);
  // the daily streak flame's pop, the same way: with the render that starts it
  const popped = useRef(calm);
  useEffect(() => {
    if (!master || popped.current) return;
    popped.current = true;
    sfx.pop(3); void haptic('medium');
  }, [master]);

  const letter = weekday;

  return (
    <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center pt-[7dvh]" data-testid="cat-streak" data-kind={data.kind} data-lit={lit}>
      {masterIgnite && (
        <motion.div className="absolute left-0 flex items-center gap-1.5" style={{ top: 'max(0.75rem, env(safe-area-inset-top))' }}
          initial={false} animate={{ opacity: master ? 1 : 0.35, scale: master && !calm ? [1, 1.2, 1] : 1 }} transition={master && !calm ? popT(0, 0.36) : SPRING}
          data-testid="master-ignite">
          <Flame size={22} color={master ? daily : '#6E6E73'} fill={master ? daily : 'none'} aria-hidden="true" />
          <span className="text-sm font-bold tabular-nums" style={{ color: master ? WHITE : DIM }}>{t('Daily streak')}</span>
        </motion.div>
      )}
      <CategoryFlame kind={data.kind} streak={data.count} lit={lit} size={180} calm={calm} />
      {/* the count, the line and the week sit above the flame's sparks and embers */}
      <motion.p className="relative z-10 mt-1 font-display font-bold tabular-nums leading-none" style={{ fontSize: 84 }}
        initial={calm ? false : { opacity: 0, scale: 0.8 }}
        animate={{ opacity: 1, scale: !calm && lit ? [1, 1.12, 1] : 1 }}
        transition={!calm && lit ? popT(0.24, 0.3) : SPRING}>
        <Odometer from={data.prev} to={data.count} lit={lit} ink={c.bright} />
      </motion.p>
      <motion.h2 className="relative z-10 mt-3 max-w-sm px-2 text-center font-display text-2xl font-bold" style={{ color: WHITE }}
        initial={calm ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ ...POP, delay: calm ? 0 : 0.08 }}>
        {catStreakLine(data.kind, data.count)}
      </motion.h2>
      <div className="relative z-10 mt-7 flex w-full max-w-sm gap-1 px-1" data-testid="cat-week">
        {data.week.map((d, i) => {
          const on = d.state === 'done' && (i !== today || stamped);
          return (
            <motion.div key={d.key} className="flex min-w-0 flex-1 flex-col items-center gap-2"
              initial={calm ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
              transition={{ ...POP, delay: calm ? 0 : 0.06 + i * STAGGER * 0.4 }}>
              <span className="relative flex h-10 w-10">
                <span className="absolute inset-0 rounded-full" style={{ background: LINE }} />
                {on && (
                  <motion.span className="absolute inset-0 flex items-center justify-center rounded-full" style={{ background: c.bright }}
                    initial={calm ? false : i === today ? { scale: 2.4, opacity: 0 } : { scale: 0 }}
                    animate={i === today && !calm ? { scale: [2.4, 0.82, 1.14, 1], opacity: [0, 1, 1, 1] } : { scale: 1, opacity: 1 }}
                    transition={i === today ? { duration: 0.36, times: [0, 0.45, 0.72, 1], ease: physOut } : POP}>
                    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3.5 9.5 L7.5 13.5 L14.5 5" stroke={TIER_CHECK[tierForStreak(data.count)]} strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </motion.span>
                )}
              </span>
              <span className="text-[12px] font-semibold" style={{ color: i === today ? WHITE : DIM }}>{letter(d.date)}</span>
            </motion.div>
          );
        })}
      </div>
      <PeekFitty streak={masterStreak} beat={stamped ? 'after' : lit ? 'land' : 'wait'} />
    </div>
  );
};

/** Memoised (Codex r10 evidence): the stage re-renders on its own clocks (the button, the beat); this screen's props do not change then. */
export const CategoryStreakScreen = React.memo(CategoryStreakScreenImpl);
