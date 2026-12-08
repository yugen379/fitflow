import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Snowflake } from 'lucide-react';
import { AnimatedNumber } from '../AnimatedNumber';
import { haptic } from '../../lib/haptics';
import { getLanguage, t } from '../../i18n/i18n';
import type { Mission } from '../../services/missionUtils';
import type { WeekDay } from './winData';
import type { WinStats } from './winStats';
import { FittyVideo } from './FittyVideo';
import { tierForStreak } from './fittyTier';
import { say, sfx } from './winSfx';
import thanksVoice from '../../assets/fitty/voice/thanks.mp3';
import { TIER_EMBLEM, TIER_INK, TIER_SPARK } from './tierArt';
import { Embers, LivingEmblem } from './TierFx';
import { ChestArt } from './ChestArt';

// avoid-ai-design-ignore: I3 M1 M4 (the app's own icon set; the spring bounce and
// staggered entrances are the owner's brief: Duolingo-grade reward motion)
// The reward screens after a win: flat, black, one idea each. Motion, sound and
// a tap of vibration carry the moment instead of boxes.

const LIME = '#CCFF00';
const GOLD = '#FFB800';
const WHITE = '#FFFFFF';
const DIM = 'rgba(255,255,255,0.62)';
const LINE = 'rgba(255,255,255,0.10)';
// the slanted cut of the emblems' blades, shared by the week and the quest bars
const BLADE = 'polygon(18% 0, 100% 0, 82% 100%, 0 100%)';
const BAR = 'polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%)';
const CHEST_SPARK = ['#CCFF00', '#FFB800', '#FFF1B8'] as const;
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

const Title: React.FC<{ children: React.ReactNode; color?: string }> = ({ children, color = WHITE }) => (
  <motion.h2
    initial={{ opacity: 0, y: 16, scale: 0.9 }}
    animate={{ opacity: 1, y: 0, scale: 1 }}
    transition={POP}
    className="font-display text-3xl font-bold text-center"
    style={{ color }}
  >
    {children}
  </motion.h2>
);

// ── Result ─────────────────────────────────────────────────────────────────
interface Stat { label: string; value: number | null; color: string; decimals?: number; prefix?: string }

export const StatsScreen: React.FC<{ title: string; line: string; stats: WinStats; streak: number; cheer?: boolean }> = ({ title, line, stats, streak, cheer = false }) => {
  // "Thank you, buddy, for your effort" as the punch lands.
  useEffect(() => (cheer ? say(thanksVoice, 350) : undefined), [cheer]);
  const [xp, setXp] = useState<number | null>(null);
  const [xpNote, setXpNote] = useState('');
  useEffect(() => {
    let live = true;
    stats.xp?.then((r) => {
      if (!live) return;
      if (!r) setXpNote(t('XP syncs when you are online'));
      else if (r.capped && !r.awarded) setXpNote(t('Daily XP limit reached'));
      setXp(r?.awarded ?? null);
      if (r?.awarded) { sfx.chime(); void haptic('medium'); }
    });
    return () => { live = false; };
  }, [stats]);

  const rows: Stat[] = [];
  if (stats.xp) rows.push({ label: t('XP earned'), value: xp, color: GOLD, prefix: '+' });
  if (stats.minutes !== undefined) rows.push({ label: t('Minutes'), value: stats.minutes, color: LIME });
  if (stats.sets) rows.push({ label: t('Sets'), value: stats.sets, color: LIME });
  if (stats.steps !== undefined) rows.push({ label: t('Steps'), value: stats.steps, color: LIME });
  if (stats.km !== undefined) rows.push({ label: 'km', value: stats.km, color: WHITE, decimals: 1 });
  if (stats.kcal !== undefined) rows.push({ label: 'kcal', value: stats.kcal, color: WHITE });
  const shown = rows.slice(0, 4);
  useBeats(shown.map((_, i) => [450 + i * 220, () => { sfx.pop(i); void haptic('light'); }] as const));
  const [hero, ...rest] = shown;
  const value = (row: Stat) => (row.value === null ? '…' : (
    <>{row.prefix}<AnimatedNumber value={row.value} decimals={row.decimals} duration={1100} /></>
  ));

  return (
    <div className="flex-1 min-h-0 w-full max-w-sm flex flex-col justify-end pb-6" data-testid="win-stats">
      <motion.div className="mx-auto min-h-0 flex-1 flex items-center justify-center" initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={POP}>
        <div style={{ width: 'min(86vw, 340px, 42dvh)', aspectRatio: '1 / 1' }}>
          <FittyVideo charge="full" tier={tierForStreak(streak)} theme="dark" react="punch" reactKey={1} interactive={false} className="w-full h-full" />
        </div>
      </motion.div>
      <motion.h2 initial={{ x: -36, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={POP}
        className="font-display text-4xl font-bold leading-none" style={{ color: WHITE }}>{title}</motion.h2>
      <p className="mt-2 text-sm" style={{ color: DIM }}>{line}</p>
      <motion.div initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.45, delay: 0.25, ease: 'easeOut' }}
        className="mt-4 h-1 origin-left" style={{ background: LIME, clipPath: 'polygon(0 0, 100% 0, calc(100% - 6px) 100%, 0 100%)' }} />
      {hero && (
        <div className="mt-4 flex items-end justify-between gap-5">
          <motion.div initial={{ opacity: 0, scale: 1.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ ...POP, delay: 0.45 }} className="origin-left">
            <p className="font-display font-bold leading-none tabular-nums" style={{ color: hero.color, fontSize: 76 }}>{value(hero)}</p>
            <p className="mt-1 text-sm font-semibold" style={{ color: DIM }}>{hero.label}</p>
          </motion.div>
          <dl className="min-w-0 flex-1 max-w-[160px]">
            {rest.map((row, i) => (
              <motion.div key={row.label} initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} transition={{ ...POP, delay: 0.67 + i * 0.22 }}
                className="flex items-baseline justify-between gap-3 py-1.5" style={i ? { borderTop: `1px solid ${LINE}` } : undefined}>
                <dt className="text-xs" style={{ color: DIM }}>{row.label}</dt>
                <dd className="font-display text-2xl font-bold tabular-nums" style={{ color: row.color }}>{value(row)}</dd>
              </motion.div>
            ))}
          </dl>
        </div>
      )}
      {xpNote && <p className="mt-3 text-xs" style={{ color: DIM }}>{xpNote}</p>}
    </div>
  );
};

// ── Streak ─────────────────────────────────────────────────────────────────
export const StreakScreen: React.FC<{ streak: number; week: WeekDay[]; revived?: boolean }> = ({ streak, week, revived = false }) => {
  const [count, setCount] = useState(Math.max(0, streak - 1));
  // Crossing 7, 14 or 30: the old emblem shows first, then evolves on the beat.
  const tier = tierForStreak(count);
  const evolved = tier !== tierForStreak(Math.max(0, streak - 1)) && count === streak;
  const ink = TIER_INK[tier];
  const perfect = week.length === 7 && week.every((d) => d.state === 'done');
  const weekday = new Intl.DateTimeFormat(getLanguage(), { weekday: 'narrow' });
  useBeats([
    [850, () => { setCount(streak); sfx.chime(); void haptic('heavy'); if (tier !== tierForStreak(streak)) sfx.open(); }],
    ...week.map((d, i) => [1300 + i * 130, () => { if (d.state !== 'missed') { sfx.pop(i); void haptic('light'); } }] as const),
    [2350, () => { if (perfect) { sfx.open(); void haptic('success'); } }],
  ]);

  return (
    <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="win-streak" data-tier={tier}>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[48%]"><Embers colors={TIER_SPARK[tier]} count={30} /></div>
      {revived && <Title color={ink}>{t('Streak back!')}</Title>}
      <div className="relative" style={{ width: 250, height: 250 }}>
        {evolved && (
          <motion.span key="flash" initial={{ scale: 0.2, opacity: 0.9 }} animate={{ scale: 2.2, opacity: 0 }} transition={{ duration: 0.7, ease: 'easeOut' }}
            className="absolute inset-0 rounded-full" style={{ border: `6px solid ${ink}` }} />
        )}
        <motion.div key={tier} className="absolute inset-0 flex items-center justify-center"
          initial={{ scale: 0, opacity: 0, y: 40 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 13 }}>
          <LivingEmblem src={TIER_EMBLEM[tier]} size={250} />
        </motion.div>
      </div>
      <motion.p key={count} initial={{ scale: 1.6 }} animate={{ scale: 1 }} transition={POP}
        className="relative font-display font-bold tabular-nums leading-none" style={{ color: ink, fontSize: 92 }}>
        {count}
      </motion.p>
      <p className="relative mt-1 font-display text-2xl font-bold" style={{ color: ink }}>{t('day streak')}</p>
      <div className="relative mt-7 flex w-full max-w-sm gap-1 px-1">
        {week.map((d, i) => (
          <div key={d.key} className="flex min-w-0 flex-1 flex-col items-center gap-2">
            <span className="relative flex h-11 w-full items-center justify-center" style={{ background: LINE, clipPath: BLADE }}>
              {d.state !== 'missed' && (
                <motion.span
                  initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ ...POP, delay: 1.3 + i * 0.13 }}
                  className="absolute inset-0 flex origin-bottom items-center justify-center"
                  style={{ background: d.state === 'done' ? ink : '#2B6CB0' }}
                >
                  {d.state === 'done' ? <Check size={18} strokeWidth={3.5} color="#000" /> : <Snowflake size={16} color={WHITE} />}
                </motion.span>
              )}
            </span>
            <span className="text-xs font-semibold" style={{ color: i === 6 ? ink : DIM }}>{weekday.format(d.date)}</span>
          </div>
        ))}
      </div>
      {perfect && (
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 2.35 }}
          className="relative mt-5 font-display text-xl font-bold" style={{ color: ink }}>{t('Perfect week!')}</motion.p>
      )}
    </div>
  );
};

// ── Quests ─────────────────────────────────────────────────────────────────
export const QuestScreen: React.FC<{ mission: Mission; before: Record<string, number> }> = ({ mission, before }) => {
  const [filled, setFilled] = useState(false);
  const moved = mission.tasks.filter((task) => task.pct > (before[task.id] ?? 0));
  useBeats([
    [500, () => { setFilled(true); if (moved.length) sfx.fill(); }],
    [1350, () => { if (moved.some((task) => task.state === 'done')) { sfx.chime(); void haptic('success'); } }],
  ]);

  return (
    <div className="flex-1 min-h-0 w-full max-w-sm flex flex-col justify-center" data-testid="win-quests">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <motion.h2 initial={{ x: -36, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={POP}
            className="font-display text-3xl font-bold leading-tight" style={{ color: WHITE }}>{t('Today’s quests')}</motion.h2>
          <p className="mt-1 font-display text-5xl font-bold leading-none tabular-nums" style={{ color: LIME }}>
            {mission.done}<span className="text-2xl" style={{ color: DIM }}> / {mission.total}</span>
          </p>
        </div>
        <motion.div className="shrink-0"
          animate={filled && mission.complete && !reducedMotion() ? { rotate: [0, -7, 7, -4, 0], scale: [1, 1.12, 1] } : { scale: 1 }}
          transition={{ delay: 0.9, duration: 0.6 }}>
          <ChestArt size={104} open={false} muted={!mission.complete} />
        </motion.div>
      </div>
      <ul className="mt-7 w-full">
        {mission.tasks.map((task, i) => {
          const done = task.state === 'done';
          const pct = filled ? task.pct : Math.min(task.pct, before[task.id] ?? 0);
          return (
            <motion.li
              key={task.id}
              initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} transition={{ ...POP, delay: 0.1 + i * 0.12 }}
              className="py-3.5"
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 flex items-center gap-2 text-base font-bold" style={{ color: done ? LIME : WHITE }}>
                  {task.label}
                  {done && (
                    <motion.span initial={{ scale: 0 }} animate={filled ? { scale: 1 } : { scale: 0 }} transition={{ ...POP, delay: 0.8 }} className="inline-flex">
                      <Check size={18} strokeWidth={3.5} aria-hidden="true" />
                    </motion.span>
                  )}
                </p>
                <p className="shrink-0 text-xs tabular-nums" style={{ color: DIM }}>
                  {Math.round(task.current).toLocaleString()} / {task.target.toLocaleString()}
                </p>
              </div>
              <div className="mt-2 h-3 overflow-hidden" style={{ background: LINE, clipPath: BAR }}>
                <div className="h-full" style={{
                  width: `${pct}%`,
                  background: task.state === 'over' ? '#FF3366' : done ? LIME : WHITE,
                  clipPath: BAR,
                  transition: 'width 800ms cubic-bezier(0.34, 1.4, 0.64, 1)',
                }} />
              </div>
            </motion.li>
          );
        })}
      </ul>
    </div>
  );
};

// ── Chest ──────────────────────────────────────────────────────────────────
export const ChestScreen: React.FC<{ xpToday: number; open: boolean }> = ({ xpToday, open }) => {
  useBeats([[150, () => { sfx.pop(2); void haptic('medium'); }]]);
  return (
    <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="win-chest" data-open={open}>
      {open && <div className="pointer-events-none absolute inset-x-0 top-0 h-[62%]"><Embers colors={CHEST_SPARK} count={44} speed={3} /></div>}
      <Title color={GOLD}>{t('Chest unlocked')}</Title>
      <motion.div
        className="mt-10"
        initial={{ y: -240, scale: 0.6 }}
        animate={open ? { y: 0, scale: [1, 1.18, 1] } : reducedMotion() ? { y: 0, scale: 1 } : { y: 0, scale: 1, rotate: [0, 0, -5, 5, -3, 0] }}
        transition={open ? { duration: 0.45 } : { y: POP, scale: POP, rotate: { duration: 1.5, repeat: Infinity } }}
      >
        <ChestArt size={250} open={open} />
      </motion.div>
      <div className="mt-8 h-20 text-center">
        {open && (
          <motion.div initial={{ opacity: 0, scale: 0.3 }} animate={{ opacity: 1, scale: 1 }} transition={{ ...POP, delay: 0.2 }}>
            <p className="font-display text-5xl font-bold tabular-nums" style={{ color: LIME }}>
              +<AnimatedNumber value={xpToday} duration={1200} />
            </p>
            <p className="mt-1 text-sm" style={{ color: DIM }}>{t('XP earned today')}</p>
          </motion.div>
        )}
      </div>
    </div>
  );
};
