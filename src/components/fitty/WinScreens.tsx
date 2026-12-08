import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Snowflake } from 'lucide-react';
import { AnimatedNumber } from '../AnimatedNumber';
import { haptic } from '../../lib/haptics';
import { celebratePR } from '../../lib/celebrate';
import { getLanguage, t } from '../../i18n/i18n';
import type { Mission } from '../../services/missionUtils';
import type { WeekDay } from './winData';
import type { WinStats } from './winStats';
import { FittyVideo } from './FittyVideo';
import { tierForStreak } from './fittyTier';
import { say, sfx } from './winSfx';
import wellDoneVoice from '../../assets/fitty/voice/welldone.mp3';
import { TIER_EMBLEM, TIER_INK, TIER_SPARK } from './tierArt';
import { Embers, LivingEmblem } from './TierFx';

// avoid-ai-design-ignore: I3 M1 M4 (the app's own icon set; the spring bounce and
// staggered entrances are the owner's brief: Duolingo-grade reward motion)
// The reward screens after a win: flat, black, one idea each. Motion, sound and
// a tap of vibration carry the moment instead of boxes.

const LIME = '#CCFF00';
const GOLD = '#FFB800';
const WHITE = '#FFFFFF';
const DIM = 'rgba(255,255,255,0.62)';
const LINE = 'rgba(255,255,255,0.10)';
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
  // "Well done, buddy!" as the punch lands.
  useEffect(() => (cheer ? say(wellDoneVoice, 350) : undefined), [cheer]);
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

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="win-stats">
      <motion.div initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={POP}
        style={{ width: 'min(62vw, 240px, 32dvh)', aspectRatio: '1 / 1' }}>
        <FittyVideo charge="full" tier={tierForStreak(streak)} theme="dark" react="punch" reactKey={1} interactive={false} className="w-full h-full" />
      </motion.div>
      <div className="mt-6"><Title color={LIME}>{title}</Title></div>
      <p className="mt-2 text-sm text-center" style={{ color: DIM }}>{line}</p>
      <div className="mt-8 flex w-full max-w-sm justify-center">
        {shown.map((s, i) => (
          <motion.div
            key={s.label}
            initial={{ opacity: 0, y: 28, scale: 0.6 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ ...POP, delay: 0.45 + i * 0.22 }}
            className="flex-1 min-w-0 px-2 text-center"
            style={i ? { borderLeft: `1px solid ${LINE}` } : undefined}
          >
            <p className="font-display text-3xl font-bold tabular-nums" style={{ color: s.color }}>
              {s.value === null ? '…' : (
                <>{s.prefix}<AnimatedNumber value={s.value} decimals={s.decimals} duration={1100} /></>
              )}
            </p>
            <p className="mt-1 text-xs" style={{ color: DIM }}>{s.label}</p>
          </motion.div>
        ))}
      </div>
      {xpNote && <p className="mt-4 text-xs text-center" style={{ color: DIM }}>{xpNote}</p>}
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
    [2350, () => { if (perfect) { celebratePR(); sfx.open(); } }],
  ]);

  return (
    <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="win-streak" data-tier={tier}>
      <Embers colors={TIER_SPARK[tier]} />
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
      <div className="relative mt-7 flex w-full max-w-sm justify-between">
        {week.map((d, i) => (
          <div key={d.key} className="flex flex-col items-center gap-2">
            <span className="text-xs font-semibold" style={{ color: i === 6 ? ink : DIM }}>{weekday.format(d.date)}</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-full" style={{ background: LINE }}>
              {d.state !== 'missed' && (
                <motion.span
                  initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ ...POP, delay: 1.3 + i * 0.13 }}
                  className="flex h-9 w-9 items-center justify-center rounded-full"
                  style={{ background: d.state === 'done' ? ink : '#2B6CB0' }}
                >
                  {d.state === 'done' ? <Check size={20} strokeWidth={3.5} color="#000" /> : <Snowflake size={18} color={WHITE} />}
                </motion.span>
              )}
            </span>
          </div>
        ))}
      </div>
      {perfect && (
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 2.35 }}
          className="relative mt-5 text-sm font-semibold" style={{ color: LIME }}>{t('Perfect week!')}</motion.p>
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
    <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="win-quests">
      <Title color={LIME}>{t('Today’s quests')}</Title>
      <p className="mt-2 text-sm tabular-nums" style={{ color: DIM }}>{mission.done} / {mission.total}</p>
      <ul className="mt-6 w-full max-w-sm">
        {mission.tasks.map((task, i) => {
          const done = task.state === 'done';
          const pct = filled ? task.pct : Math.min(task.pct, before[task.id] ?? 0);
          return (
            <motion.li
              key={task.id}
              initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} transition={{ ...POP, delay: 0.1 + i * 0.12 }}
              className="flex items-center gap-3 py-4"
              style={i ? { borderTop: `1px solid ${LINE}` } : undefined}
            >
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold" style={{ color: WHITE }}>{task.label}</p>
                <div className="mt-2 h-4 overflow-hidden rounded-full" style={{ background: LINE }}>
                  <div className="h-full rounded-full" style={{
                    width: `${pct}%`,
                    background: task.state === 'over' ? '#FF3366' : LIME,
                    transition: 'width 800ms cubic-bezier(0.34, 1.4, 0.64, 1)',
                  }} />
                </div>
                <p className="mt-1 text-xs tabular-nums" style={{ color: DIM }}>
                  {Math.round(task.current).toLocaleString()} / {task.target.toLocaleString()}
                </p>
              </div>
              <motion.span
                animate={filled && done ? { scale: [1, 1.45, 1], rotate: [0, -12, 10, 0] } : { scale: 1 }}
                transition={{ delay: 0.8, duration: 0.55 }}
                className="shrink-0"
              >
                <ChestArt size={44} open={false} muted={!done} />
              </motion.span>
            </motion.li>
          );
        })}
      </ul>
    </div>
  );
};

// ── Chest ──────────────────────────────────────────────────────────────────
const ChestArt: React.FC<{ size: number; open: boolean; muted?: boolean }> = ({ size, open, muted }) => {
  const body = muted ? '#2A2F3A' : '#6B8F00';
  const trim = muted ? '#454B58' : GOLD;
  const lid = muted ? '#353B48' : LIME;
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
      <rect x="18" y="58" width="84" height="46" rx="8" fill={body} />
      <rect x="18" y="58" width="84" height="10" fill={trim} />
      <rect x="30" y="58" width="10" height="46" fill={trim} />
      <rect x="80" y="58" width="10" height="46" fill={trim} />
      {open && <ellipse cx="60" cy="58" rx="38" ry="8" fill="#FFF6C2" />}
      <motion.g animate={open ? { y: -26, rotate: -14 } : { y: 0, rotate: 0 }} transition={POP} style={{ originX: '18px', originY: '58px' }}>
        <path d="M14 58 V44 C14 26 34 18 60 18 C86 18 106 26 106 44 V58 Z" fill={lid} />
        <rect x="14" y="48" width="92" height="10" fill={trim} />
        <rect x="52" y="44" width="16" height="22" rx="5" fill={muted ? '#5A6070' : '#FFF6C2'} />
      </motion.g>
    </svg>
  );
};

export const ChestScreen: React.FC<{ xpToday: number; open: boolean }> = ({ xpToday, open }) => {
  useBeats([[150, () => { sfx.pop(2); void haptic('medium'); }]]);
  useEffect(() => {
    if (!open) return;
    celebratePR();
  }, [open]);

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="win-chest" data-open={open}>
      <Title color={GOLD}>{t('Chest unlocked')}</Title>
      <motion.div
        className="mt-10"
        initial={{ y: -240, scale: 0.6 }}
        animate={open ? { y: 0, scale: [1, 1.18, 1] } : reducedMotion() ? { y: 0, scale: 1 } : { y: 0, scale: 1, rotate: [0, 0, -5, 5, -3, 0] }}
        transition={open ? { duration: 0.45 } : { y: POP, scale: POP, rotate: { duration: 1.5, repeat: Infinity } }}
      >
        <ChestArt size={210} open={open} />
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
