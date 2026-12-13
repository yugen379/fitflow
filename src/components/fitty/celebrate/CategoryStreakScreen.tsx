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
import { TIER_CHECK } from '../tierArt';
import { tierForStreak } from '../fittyTier';
import { markCatSeen, type CatKind, type CatStreak } from './categoryStreaks';
import { useAuth } from '../../../hooks/useAuth';
import { physOut, popT, sfxOr, SPRING, springAt, STAGGER, useCalm } from './motionKit';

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
/** The flame has caught and rocked back to rest, today's circle has stamped: the beat has landed
 * (the stage moves on while it keeps flickering). ~0.9 s from the first frame (review: 0.8-1.0 s). */
export const STREAK_LANDED_MS = IGNITE_MS + FLAME_IGNITE_MS + FLAME_SETTLE_MS;
const LANDED_MS = STREAK_LANDED_MS;


export const catStreakLine = (kind: CatKind, n: number): string => (
  kind === 'workout' ? t("You're on a {n}-day workout streak!", { n })
    : kind === 'meal' ? t('{n} days of healthy tracking!', { n })
      : t('{n}-day step streak!', { n })
);

/** Yesterday's count in grey; on ignition the changed digits slide up. */
const Odometer: React.FC<{ from: number; to: number; lit: boolean; ink: string }> = ({ from, to, lit, ink }) => {
  const next = String(to);
  const prev = String(from).padStart(next.length, ' ');
  const grey = '#A1A1A6';
  return (
    <>
      <span className="sr-only">{lit ? to : from}</span>
      <span aria-hidden="true" className="flex justify-center overflow-hidden" style={{ height: '1.08em', lineHeight: '1.08em' }}>
        {next.split('').map((digit, i) => (prev[i] === digit ? (
          <span key={i} style={{ color: lit ? ink : grey }}>{digit}</span>
        ) : (
          <motion.span key={i} className="flex flex-col items-center" style={{ height: '2.16em' }}
            initial={{ y: lit ? '-50%' : '0%' }} animate={{ y: lit ? '-50%' : '0%' }}
            transition={springAt(0.08 + i * 0.045)}>
            <span style={{ height: '1.08em', color: grey }}>{prev[i].trim()}</span>
            <span style={{ height: '1.08em', color: ink }}>{digit}</span>
          </motion.span>
        )))}
      </span>
    </>
  );
};

export const CategoryStreakScreen: React.FC<{ data: CatStreak; masterIgnite?: boolean; onLanded?: () => void }> = ({ data, masterIgnite = false, onLanded }) => {
  const { profile } = useAuth();
  const calm = useCalm();
  const [lit, setLit] = useState(calm);
  const [master, setMaster] = useState(calm && masterIgnite);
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
    at(IGNITE_MS, () => { setLit(true); sfxOr('flameIgnite', () => sfx.ignite()); void haptic('heavy'); });
    if (masterIgnite) at(MASTER_MS, () => { setMaster(true); sfx.pop(3); void haptic('medium'); });
    at(STAMP_MS, () => { setStamped(true); sfx.pop(6); void haptic('medium'); });
    at(LANDED_MS, () => landed.current?.());
    const ids = timers.current;
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [calm, masterIgnite]);

  const letter = (d: Date): string => d.toLocaleDateString(undefined, { weekday: 'narrow' });

  return (
    <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="cat-streak" data-kind={data.kind} data-lit={lit}>
      {masterIgnite && (
        <motion.div className="absolute left-0 flex items-center gap-1.5" style={{ top: 'max(0.75rem, env(safe-area-inset-top))' }}
          initial={false} animate={{ opacity: master ? 1 : 0.35, scale: master && !calm ? [1, 1.2, 1] : 1 }} transition={master && !calm ? popT(0, 0.36) : SPRING}
          data-testid="master-ignite">
          <Flame size={22} color={master ? c.bright : '#6E6E73'} fill={master ? c.bright : 'none'} aria-hidden="true" />
          <span className="text-sm font-bold tabular-nums" style={{ color: master ? WHITE : DIM }}>{t('Daily streak')}</span>
        </motion.div>
      )}
      <CategoryFlame kind={data.kind} streak={data.count} lit={lit} size={180} calm={calm} />
      {/* the count, the line and the week sit above the flame's sparks and embers */}
      <motion.p className="relative z-10 mt-1 font-display font-bold tabular-nums leading-none" style={{ fontSize: 84 }}
        initial={calm ? false : { opacity: 0, scale: 0.8 }}
        animate={{ opacity: 1, scale: !calm && lit ? [1, 1.2, 1] : 1 }}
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
    </div>
  );
};
