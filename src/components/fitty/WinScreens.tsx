import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Snowflake } from 'lucide-react';
import { BoltIcon, FlameIcon, MuscleIcon, PlateIcon, SneakerIcon, TargetCheckIcon } from './celebrate/AnimatedIcons';
import { haptic } from '../../lib/haptics';
import { t } from '../../i18n/i18n';
import { taskCounts, type Mission } from '../../services/missionUtils';
import type { WeekDay } from './winData';
import type { WinStats } from './winStats';
import { FittyVideo } from './FittyVideo';
import { tierForStreak } from './fittyTier';
import { say, sfx } from './winSfx';
import champVoice from '../../assets/fitty/voice/champ.mp3';
import { TIER_CHECK, TIER_INK, TIER_LABEL, TIER_SPARK } from './tierArt';
import { Embers } from './TierFx';
import { IGNITE_AT, IgnitionEmblem, RollingNumber } from './StreakFx';
import { ChestArt } from './ChestArt';
import { XpBurst } from './ChestFx';
import { isPerfectWeek, MERGE_MS, MERGE_STAGGER_MS, PerfectWeekBar, POP_GAP_MS, type WeekPhase } from './PerfectWeekBar';
import { ambient, physOut, popT, sfxOr, SPRING, springAt, STAGGER, useCalm, useSkip } from './celebrate/motionKit';
import { tierSuitFilter } from './fittyTier';
import { fireConfetti } from './celebrate/confettiWorker';
import { RIVE_SCREENS, RiveAsset, useRiveArt, type RiveAssetHandle } from './celebrate/rive/RiveAsset';
import { Odometer } from './celebrate/Odometer';

// avoid-ai-design-ignore: I3 M1 M4 (the app's own icon set; the spring bounce and
// staggered entrances are the owner's brief: Duolingo-grade reward motion)
// The reward screens after a win: flat, black, one idea each. Motion, sound and
// a tap of vibration carry the moment instead of boxes.

const LIME = '#CCFF00';
const GOLD = '#FFB800';
const WHITE = '#FFFFFF';
const DIM = 'rgba(255,255,255,0.62)';
const LINE = 'rgba(255,255,255,0.10)';
// the slanted cut of the emblems' blades, used by the quest bars
const BAR = 'polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%)';
/** Every two-state move here is the one owner spring (motionKit). */
const POP = SPRING;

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
    initial={useCalm() ? false : { opacity: 0, y: 16, scale: 0.9 }}
    animate={{ opacity: 1, y: 0, scale: 1 }}
    transition={POP}
    className="font-display text-3xl font-bold text-center"
    style={{ color }}
  >
    {children}
  </motion.h2>
);

/** Arrives flat and wide, springs tall, settles. The pop lands 100ms after `delay`. */
const squash = (calm: boolean, delay: number) => (calm
  ? { initial: false as const, animate: { opacity: 1, scaleX: 1, scaleY: 1 } }
  : {
    initial: { opacity: 0, scaleX: 1.35, scaleY: 0.3 },
    animate: { opacity: [0, 1, 1, 1, 1], scaleX: [1.35, 1.3, 0.86, 1.05, 1], scaleY: [0.3, 0.5, 1.18, 0.95, 1] },
    transition: { duration: 0.46, times: [0, 0.2, 0.5, 0.75, 1], ease: physOut, delay },
  });

// ── Result ─────────────────────────────────────────────────────────────────
interface Stat { label: string; value: number | null; color: string; decimals?: number; prefix?: string }

export const StatsScreen: React.FC<{ title: string; line: string; stats: WinStats; streak: number; cheer?: boolean }> = ({ title, line, stats, streak, cheer = false }) => {
  // His shout as the punch lands (about 1.1s into the clip).
  useEffect(() => (cheer ? say(champVoice, 1050) : undefined), [cheer]);
  const [xp, setXp] = useState<number | null>(null);
  const [xpNote, setXpNote] = useState('');
  const calm = useCalm();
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
  useBeats(calm ? [] : shown.map((_, i) => [450 + i * STAGGER * 1000, () => { sfxOr('cardPop', () => sfx.pop(i), i); void haptic('light'); }] as const));
  const [hero, ...rest] = shown;
  const value = (row: Stat, delay: number) => (row.value === null ? '…' : (
    <Odometer value={row.value} decimals={row.decimals} prefix={row.prefix} delay={delay} calm={calm} />
  ));

  return (
    <div className="flex-1 min-h-0 w-full max-w-sm flex flex-col justify-end pb-6" data-testid="win-stats">
      {cheer && (
        <motion.p initial={{ opacity: 0, scale: 0.4, y: 16 }} animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ ...POP, delay: calm ? 0 : 1.05 }} data-testid="win-shout"
          className="relative z-10 mt-14 self-center rounded-[12px] px-4 py-2.5 text-lg font-bold" style={{ background: '#F4F7EC', color: '#06070A' }}>
          {t('That was legendary!')}
          <span aria-hidden="true" className="absolute -bottom-[6px] left-1/2 h-[13px] w-[13px] -translate-x-1/2 rotate-45" style={{ background: '#F4F7EC' }} />
        </motion.p>
      )}
      <motion.div className="mx-auto min-h-0 flex-1 flex items-center justify-center" style={{ originY: 0.9 }} {...squash(calm, 0)}>
        <div style={{ width: 'min(86vw, 340px, 42dvh)', aspectRatio: '1 / 1' }}>
          <FittyVideo charge="full" tier={tierForStreak(streak)} theme="dark" react="punch" reactKey={1} interactive={false} className="w-full h-full" />
        </div>
      </motion.div>
      <motion.h2 {...squash(calm, 0.14)}
        className="font-display text-4xl font-bold leading-none" style={{ color: WHITE, originX: 0, originY: 1 }}>{title}</motion.h2>
      <p className="mt-2 text-sm" style={{ color: DIM }}>{line}</p>
      <motion.div initial={calm ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={springAt(0.25)}
        className="mt-4 h-1 origin-left" style={{ background: LIME, clipPath: 'polygon(0 0, 100% 0, calc(100% - 6px) 100%, 0 100%)' }} />
      {hero && (
        <div className="mt-4 flex items-end justify-between gap-5">
          <motion.div {...squash(calm, 0.35)} className="relative" style={{ originX: 0, originY: 1 }}>
            {hero.value !== null && stats.xp && !calm && (
              <XpBurst className="pointer-events-none absolute left-1/2 top-1/2 h-60 w-60 -translate-x-1/2 -translate-y-1/2" />
            )}
            <p className="font-display font-bold leading-none tabular-nums" style={{ color: hero.color, fontSize: 76 }}>{value(hero, 0.4)}</p>
            <p className="mt-1 text-sm font-semibold" style={{ color: DIM }}>{hero.label}</p>
          </motion.div>
          <dl className="min-w-0 flex-1 max-w-[160px]">
            {rest.map((row, i) => (
              <motion.div key={row.label} {...squash(calm, 0.45 + (i + 1) * STAGGER)}
                className="flex items-baseline justify-between gap-3 py-1.5" style={{ originY: 1, borderTop: i ? `1px solid ${LINE}` : undefined }}>
                <dt className="text-xs" style={{ color: DIM }}>{row.label}</dt>
                <dd className="font-display text-2xl font-bold tabular-nums" style={{ color: row.color }}>{value(row, 0.5 + (i + 1) * STAGGER)}</dd>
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
// Beats after ignition (ms): the label, the week, today's stamp, the full week.
const LABEL_AT = 1550;
const WEEK_AT = 1850;
const FILL_AT = 2000;
const FILL_GAP = 90;
const STAMP_AT = 2700;
const PERFECT_AT = 3150;
// A perfect week: the discs merge (PERFECT_AT), the bar is whole (BAR_AT), its ticks
// pop one by one, then the Perfect Week line lands (LINE_AT).
const BAR_AT = PERFECT_AT + MERGE_MS + 6 * MERGE_STAGGER_MS;
const LINE_AT = BAR_AT + 7 * POP_GAP_MS + 80;
/** The emblem shrinks to fit short screens (never below this), so text never runs under the buttons. */
const EMBLEM = 250;
const EMBLEM_MIN = 120;

/** "You reached a Perfect Week!" with the two words in the tier colour. */
const PerfectLine: React.FC<{ reward: boolean; ink: string }> = ({ reward, ink }) => {
  const [before, after = ''] = (reward ? t('You reached a {perfect}! Here’s your reward…') : t('You reached a {perfect}!')).split('{perfect}');
  return (
    <>
      {before}
      {/* 20px bold is large text: ruby #C4122F (3.47:1 on black) passes the 3:1 large-text bar */}
      <span className="font-bold" style={{ color: ink }}>{t('Perfect Week')}</span>
      {after}
    </>
  );
};

export const StreakScreen: React.FC<{ streak: number; week: WeekDay[]; revived?: boolean; reward?: boolean }> = ({ streak, week, revived = false, reward = false }) => {
  const calm = useCalm();
  const [lit, setLit] = useState(calm);
  const yesterday = Math.max(0, streak - 1);
  // Crossing 7, 14 or 30: the old emblem shows first, then evolves on the beat.
  const from = tierForStreak(yesterday);
  const to = tierForStreak(streak);
  const tier = lit ? to : from;
  const perfect = isPerfectWeek(week);
  // Owner (2026-12-12): a perfect week's seven discs become one bar (Duolingo's Perfect
  // Week). Reduced motion shows the bar at once.
  const [phase, setPhase] = useState<WeekPhase>(perfect && calm ? 'bar' : 'circles');
  const today = week.length - 1;
  // Owner (2026-12-11): the row counts the streak's own days (Day 1, Day 2...),
  // not weekday names. Days before the streak began show a dash.
  const dayLabel = (i: number): string => {
    const n = streak - (today - i);
    return n >= 1 ? t('Day {n}', { n }) : '–';
  };
  const ignite = () => { setLit(true); sfx.ignite(); void haptic('heavy'); };
  const celebrate = () => { sfxOr('perfectDay', () => sfx.open()); void haptic('success'); };
  useBeats(calm
    ? [[0, () => { ignite(); if (perfect) celebrate(); }]]
    : [
      [IGNITE_AT, ignite],
      [IGNITE_AT + 380, () => { if (from !== to) sfx.open(); }],
      ...week.map((d, i) => [i === today ? STAMP_AT : FILL_AT + i * FILL_GAP, () => {
        if (d.state !== 'missed') { sfx.pop(i); void haptic(i === today ? 'medium' : 'light'); }
      }] as const),
      ...(perfect ? [
        [PERFECT_AT, () => { setPhase('merging'); void haptic('medium'); }] as const,
        [BAR_AT, () => setPhase('bar')] as const,
        ...week.map((_, i) => [BAR_AT + i * POP_GAP_MS, () => { sfx.pop(i); void haptic('light'); }] as const),
        [BAR_AT + 7 * POP_GAP_MS, celebrate] as const,
      ] : []),
    ]);

  // Fit the emblem to the room left over: on a short screen the old fixed 250px emblem
  // pushed the week and its text down under the buttons.
  const root = useRef<HTMLDivElement | null>(null);
  const column = useRef<HTMLDivElement | null>(null);
  const [emblem, setEmblem] = useState(EMBLEM);
  useLayoutEffect(() => {
    const box = root.current;
    const col = column.current;
    if (!box || !col) return;
    const fit = () => setEmblem((e) => {
      // + 16: the last line keeps a gap above the button on a short screen (it sat on it at 622 px tall)
      const rest = col.offsetHeight - e + 16;
      const next = Math.max(EMBLEM_MIN, Math.min(EMBLEM, Math.floor(box.clientHeight - rest)));
      return Math.abs(next - e) < 1 ? e : next;
    });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    ro.observe(col);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={root} className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="win-streak" data-tier={tier} data-perfect={perfect}>
      <motion.div className="pointer-events-none absolute inset-x-0 top-0 h-[48%]" initial={false} animate={{ opacity: lit ? 1 : 0 }} transition={SPRING}>
        <Embers colors={TIER_SPARK[to]} count={30} />
      </motion.div>
      <div ref={column} className="relative flex w-full flex-col items-center">
        {revived && <Title color={TIER_INK[to]}>{t('Streak back!')}</Title>}
        <div className="relative shrink-0" style={{ width: emblem, height: emblem }} data-testid="win-streak-emblem">
          <div className="absolute left-1/2 top-0" style={{ width: EMBLEM, height: EMBLEM, transform: `translateX(-50%) scale(${emblem / EMBLEM})`, transformOrigin: '50% 0' }}>
            <IgnitionEmblem from={from} to={to} lit={lit} calm={calm} />
          </div>
        </div>
        <motion.p
          initial={calm ? false : { opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: !calm && lit ? [1, 1.2, 1] : 1 }}
          transition={!calm && lit ? popT(0.45, 0.34) : springAt(0.2)}
          className="relative font-display font-bold tabular-nums leading-none" style={{ fontSize: 92 }}>
          <RollingNumber value={streak} lit={lit} ink={TIER_INK[to]} />
        </motion.p>
        <motion.p {...squash(calm, LABEL_AT / 1000)} className="relative mt-1 font-display text-2xl font-bold" style={{ color: TIER_INK[to] }}>
          {t('day streak')}
        </motion.p>
        {phase === 'circles' ? (
          <div className="relative mt-7 flex w-full max-w-sm gap-1 px-1" data-testid="week-row">
            {week.map((d, i) => (
              <motion.div key={d.key} className="flex min-w-0 flex-1 flex-col items-center gap-2"
                initial={calm ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }}
                transition={{ ...POP, delay: WEEK_AT / 1000 + i * STAGGER }}>
                <span className="relative mx-auto flex h-10 w-10" data-testid="week-circle">
                  <span className="absolute inset-0 rounded-full" style={{ background: LINE }} />
                  {d.state !== 'missed' && (
                    <motion.span
                      {...(calm ? { initial: false as const }
                        : i === today
                          ? {
                            initial: { scale: 2.4, opacity: 0 },
                            animate: { scale: [2.4, 0.82, 1.14, 1], opacity: [0, 1, 1, 1] },
                            transition: { duration: 0.36, times: [0, 0.45, 0.72, 1], ease: physOut, delay: STAMP_AT / 1000 - 0.12 },
                          }
                          : {
                            initial: { scale: 0 },
                            animate: { scale: 1 },
                            transition: { ...POP, delay: (FILL_AT + i * FILL_GAP) / 1000 },
                          })}
                      className="absolute inset-0 flex items-center justify-center rounded-full"
                      style={{ background: d.state === 'done' ? TIER_INK[to] : '#2B6CB0' }}
                    >
                      {d.state === 'done' ? <Check size={18} strokeWidth={3.5} color={TIER_CHECK[to]} /> : <Snowflake size={16} color={WHITE} />}
                    </motion.span>
                  )}
                  {i === today && d.state !== 'missed' && !calm && (
                    <motion.span className="pointer-events-none absolute left-1/2 top-1/2 h-12 w-12 rounded-full"
                      style={{ border: `3px solid ${TIER_INK[to]}`, x: '-50%', y: '-50%' }}
                      initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: [0.5, 1.9], opacity: [1, 0] }}
                      transition={{ duration: 0.5, delay: STAMP_AT / 1000, ease: physOut }} />
                  )}
                </span>
                <span className="whitespace-nowrap text-[11px] font-semibold tabular-nums" style={{ color: i === today ? TIER_LABEL[tier] : DIM }}>{dayLabel(i)}</span>
              </motion.div>
            ))}
          </div>
        ) : (
          <PerfectWeekBar labels={week.map((_, i) => dayLabel(i))} today={today} tier={to} labelColor={TIER_LABEL[tier]} phase={phase} calm={calm} />
        )}
        {perfect && (
          <motion.p {...squash(calm, LINE_AT / 1000)} data-testid="perfect-week-line"
            className="relative mt-5 max-w-sm px-2 text-center font-semibold leading-snug" style={{ color: 'rgba(255,255,255,0.86)', fontSize: 20 }}>
            <PerfectLine reward={reward} ink={TIER_INK[to]} />
          </motion.p>
        )}
      </div>
    </div>
  );
};

// ── Quests ─────────────────────────────────────────────────────────────────
const FILL_MS = 480;
const OVER = '#FF3366';
/** The meal quest (task id 'calories') counts as done from 85%; the other two at 100%. */
const wasDone = (id: string, pct: number): boolean => pct >= (id === 'calories' ? 85 : 100);

export const QuestScreen: React.FC<{ mission: Mission; before: Record<string, number> }> = ({ mission, before }) => {
  const calm = useCalm();
  const moved = mission.tasks.filter((task) => task.pct > (before[task.id] ?? 0));
  // Finished since this screen was last shown today: only these get the flash.
  // 'over' counts as finished too (taskCounts), so doneShown matches the ticks.
  const fresh = moved.filter((task) => taskCounts(task.state) && !wasDone(task.id, before[task.id] ?? 0)).map((task) => task.id);
  const [filled, setFilled] = useState<string[]>(() => (calm ? moved.map((task) => task.id) : []));
  const [flashed, setFlashed] = useState<string[]>(() => (calm ? fresh : []));
  const [finished, setFinished] = useState(false);

  // One bar at a time: fill, flash if it completed, then the next.
  const beats: Array<readonly [number, () => void]> = [];
  let at = 600;
  moved.forEach((task) => {
    beats.push([at, () => { setFilled((ids) => [...ids, task.id]); sfx.fill(); }]);
    at += FILL_MS;
    const nth = fresh.indexOf(task.id);
    if (nth >= 0) {
      beats.push([at, () => { setFlashed((ids) => [...ids, task.id]); sfx.pop(nth + 2); void haptic('success'); }]);
      at += 340;
    } else at += 100;
  });
  beats.push([at + 120, () => { setFinished(true); if (fresh.length) sfx.chime(); }]);
  useBeats(calm ? [[0, () => { if (fresh.length) { sfx.chime(); void haptic('success'); } }]] : beats);

  const doneShown = mission.done - fresh.length + flashed.length;

  return (
    <div className="flex-1 min-h-0 w-full max-w-sm flex flex-col justify-center" data-testid="win-quests">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <motion.h2 {...squash(calm, 0)}
            className="font-display text-3xl font-bold leading-tight" style={{ color: WHITE, originX: 0, originY: 1 }}>{t('Today’s quests')}</motion.h2>
          <p className="mt-1 flex items-baseline gap-3 font-display text-5xl font-bold leading-none tabular-nums" style={{ color: LIME }}>
            <motion.span key={doneShown} className="inline-block" initial={calm || !flashed.length ? false : { scale: 1.5 }} animate={{ scale: 1 }} transition={POP}>
              {doneShown}<span className="text-2xl" style={{ color: DIM }}> / {mission.total}</span>
            </motion.span>
            {flashed.length > 0 && (
              <motion.span key={`plus${flashed.length}`} className="inline-block text-2xl" style={{ color: GOLD }}
                initial={calm ? false : { scaleY: 0.3, y: 12, opacity: 0 }} animate={{ scaleY: 1, y: 0, opacity: 1 }} transition={POP}>
                +{flashed.length}
              </motion.span>
            )}
          </p>
        </div>
        {/* the one real chest: it hops as each quest lands, and shakes when all are done */}
        <motion.div key={flashed.length} className="shrink-0"
          animate={calm ? { scale: 1 }
            : finished && mission.complete ? { rotate: [0, -7, 7, -4, 0], scale: [1, 1.12, 1] }
              : flashed.length ? { scale: [1, 1.14, 0.96, 1] } : { scale: 1 }}
          transition={{ duration: 0.5, ease: physOut }}>
          <ChestArt size={104} open={false} muted={!(mission.complete && doneShown === mission.total)} />
        </motion.div>
      </div>
      <ul className="mt-7 w-full">
        {mission.tasks.map((task, i) => {
          const isFresh = fresh.includes(task.id);
          const flash = flashed.includes(task.id);
          const done = taskCounts(task.state) && (!isFresh || flash);
          const moving = moved.some((m) => m.id === task.id);
          const pct = !moving || filled.includes(task.id) ? task.pct : Math.min(task.pct, before[task.id] ?? 0);
          return (
            <motion.li
              key={task.id}
              initial={calm ? false : { opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} transition={{ ...POP, delay: 0.1 + i * STAGGER }}
              className="relative py-3.5"
              style={i ? { borderTop: `1px solid ${LINE}` } : undefined}
            >
              {flash && !calm && (
                <span className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
                  <motion.span className="absolute inset-0" style={{ background: GOLD }}
                    initial={{ opacity: 0 }} animate={{ opacity: [0, 0.16, 0.16, 0] }} transition={{ duration: 0.9, times: [0, 0.2, 0.6, 1], ease: physOut }} />
                  <motion.span className="absolute inset-y-0 left-0 w-2/5" style={{ background: GOLD, opacity: 0.34, skewX: -20 }}
                    initial={{ x: '-140%' }} animate={{ x: '330%' }} transition={{ ...SPRING, stiffness: 180 }} />
                </span>
              )}
              <div className="relative flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 flex items-center gap-2 text-base font-bold" style={{ color: task.state === 'over' ? OVER : done ? LIME : WHITE }}>
                      {task.label}
                      {/* Eating past the band still finishes the quest (tick, counted),
                          but the row stays coral and says it is over target. */}
                      {task.state === 'over' && <span className="text-xs font-semibold">{t('Over target')}</span>}
                      {done && (
                        <motion.span initial={calm || !isFresh ? false : { scale: 0 }} animate={{ scale: 1 }} transition={POP} className="inline-flex">
                          <Check size={18} strokeWidth={3.5} aria-hidden="true" />
                        </motion.span>
                      )}
                    </p>
                    <p className="shrink-0 text-xs tabular-nums" style={{ color: DIM }}>
                      {Math.round(task.current).toLocaleString()} / {task.target.toLocaleString()}
                    </p>
                  </div>
                  <div className="mt-2 h-3 overflow-hidden" style={{ background: LINE, clipPath: BAR }}>
                    <motion.div className="h-full w-full"
                      style={{ background: task.state === 'over' ? OVER : done ? LIME : WHITE, clipPath: BAR }}
                      initial={{ x: `${(calm ? task.pct : Math.min(task.pct, before[task.id] ?? 0)) - 100}%` }}
                      animate={{ x: `${pct - 100}%` }}
                      transition={calm ? { duration: 0 } : { ...SPRING, stiffness: 200, damping: 26 }} />
                  </div>
                </div>
              </div>
            </motion.li>
          );
        })}
      </ul>
    </div>
  );
};

// ── Owner spec (2026-12-13): the per-activity summary and quest card ───────────
type CatKind = 'workout' | 'meal' | 'steps';
const CARD = '#12161B';
/** When the first stat card lands (s); the others follow 90 ms apart. */
const CARD_AT = 0.55;

// mascot_celebrate, `celebrate` (144 frames at 60 fps): he crouches, leaves the ground at
// frame 23 (~0.38 s), lands at frame 61 (~1.02 s), hops, and lands in his hero pose at
// frame 82 (~1.37 s). The confetti goes up with him; each landing gets a thud and a tap.
const MASCOT_JUMP_MS = 380;
const MASCOT_LAND_MS = 1015;
const MASCOT_HERO_MS = 1365;
// the rebound hop leaves the floor at f66 of celebrate (1100 ms), 85 ms after the landing
const MASCOT_HOP_MS = MASCOT_LAND_MS + 85;
/** After the hero landing: his follow-through (the arms settle) before the summary may move on. */
const MASCOT_REST_MS = 100;

/**
 * Fitty on the summary: the bendable rig (fitty_rig.riv: bones and skinned meshes over his
 * own sliced layers, the mask sealed) plays `celebrate` once as it appears, with one small
 * confetti burst. He wears the streak tier colour like every other Fitty. With
 * RIVE_SCREENS.summary off, under reduced motion, or when the file cannot load in time,
 * the app-drawn mascot (the mascot_celebrate scene, same beats) plays instead.
 * Reduced motion shows him standing still.
 */
// While the rig loads (a first open, before the idle warm-up), an energy glow charges where he
// will stand, so the screen never shows a black loading gap (CLAUDE.md s5: bridge, never blank).
const SUMMARY_CHARGE = (
  <motion.div aria-hidden="true" className="absolute left-1/2" style={{ bottom: '16%', width: '62%', aspectRatio: '1', x: '-50%', borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(204,255,0,0.30) 0%, rgba(204,255,0,0.10) 38%, rgba(204,255,0,0) 68%)' }}
    initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: [0, 1, 0.7], scale: [0.6, 1.05, 0.95] }} transition={{ duration: 0.5, ease: 'easeOut' }} />
);
const SummaryMascot: React.FC<{ kind: CatKind; streak: number; onLanded?: () => void }> = ({ kind, streak, onLanded }) => {
  const calm = useCalm();
  const skipped = useSkip();
  // Timing hook for the stage (the summary is a self-playing beat): he is back on his feet,
  // in his hero pose. Reported once; at once when he only stands (a skip, reduced motion).
  const landed = useRef(onLanded);
  landed.current = onLanded;
  const told = useRef(false);
  // After the hero landing he keeps breathing (a slow chest rise on the wrapper, transform only,
  // on top of the rig's own idle), so he is never a frozen pose while the summary waits for its button.
  const [rested, setRested] = useState(false);
  const tell = useCallback(() => { if (!told.current) { told.current = true; setRested(true); landed.current?.(); } }, []);
  const art = useRiveArt(!RIVE_SCREENS.summary);
  const fitty = useRef<RiveAssetHandle | null>(null);
  const tier = tierForStreak(streak);
  const look = tierSuitFilter(tier, 'full', 'dark');
  useEffect(() => {
    // a skipped screen is already settled: he just stands there
    if (skipped || calm) { tell(); return; }
    // the app-drawn mascot plays the same beats on its own clock
    if (art.mode === 'fallback') { const id = window.setTimeout(tell, MASCOT_HERO_MS + MASCOT_REST_MS); return () => window.clearTimeout(id); }
    if (art.mode !== 'rive') return;
    // Start him and his cues on the same frame, one frame after the screen's first paint: a slow
    // first frame would otherwise hold his clock back while the timers ran on, and the thud
    // would come before his feet.
    let ids: number[] = [];
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        fitty.current?.fire('celebrate');
        ids = [
          window.setTimeout(() => fireConfetti({ particleCount: 36, angle: 90, spread: 70, startVelocity: 30, gravity: 1.1, ticks: 90, decay: 0.9,
            colors: [LIME, GOLD, WHITE], origin: { x: 0.5, y: 0.36 }, scalar: 0.8, disableForReducedMotion: true }), MASCOT_JUMP_MS),
          window.setTimeout(() => sfxOr('launch', () => {}), MASCOT_JUMP_MS),
          window.setTimeout(() => { sfx.land(); void haptic('medium'); }, MASCOT_LAND_MS),
          window.setTimeout(() => sfxOr('hop', () => {}), MASCOT_HOP_MS),
          window.setTimeout(() => { sfx.land(true); void haptic('light'); }, MASCOT_HERO_MS),
          window.setTimeout(tell, MASCOT_HERO_MS + MASCOT_REST_MS),
        ];
      });
    });
    return () => { cancelAnimationFrame(frame); ids.forEach((id) => window.clearTimeout(id)); };
  }, [art.mode, skipped, calm, tell]);

  if (art.mode === 'fallback') {
    return (
      <motion.div className="mx-auto min-h-0 flex-1 flex items-center justify-center" style={{ originY: 0.9 }} {...squash(calm, 0)}>
        <div style={{ width: 'min(80vw, 320px, 40dvh)', aspectRatio: '1 / 1' }}>
          <FittyVideo charge="full" tier={tier} theme="dark" react={kind === 'meal' ? 'point' : 'punch'} reactKey={1} interactive={false} className="w-full h-full" />
        </div>
      </motion.div>
    );
  }
  return (
    // He is the hero: the 480 x 720 artboard runs from the very top of the screen down to just
    // under the header's top edge (the strip below his feet is empty but for his shadow, so
    // the header sits over it), which stands him at about 40-45% of the screen's height on a
    // phone and a tablet alike. The cap keeps the artboard inside the screen's width.
    <motion.div className="relative mx-auto min-h-0 w-full flex-1" data-testid="win-summary-fitty" data-art={art.mode} data-art-kind={art.kind} data-breathing={rested && !calm && !skipped}
      style={{ originY: 1 }} animate={rested && !calm && !skipped ? { scaleY: [1, 1.014, 1], scaleX: [1, 0.994, 1] } : { scaleX: 1, scaleY: 1 }}
      transition={rested && !calm && !skipped ? ambient(2.2) : { duration: 0 }}>
      <RiveAsset ref={fitty} name={RIVE_SCREENS.summary ? 'fitty_rig' : 'mascot_celebrate'} fallback={null} placeholder={SUMMARY_CHARGE} {...art.props}
        className="pointer-events-none absolute left-1/2" alignBottom
        style={{ position: 'absolute', bottom: '-3%', height: 'min(calc(103% - 12px), 160vw)', aspectRatio: '480 / 780', transform: 'translateX(-50%)', filter: look === 'none' ? undefined : look }} />
    </motion.div>
  );
};

/**
 * Screen 1 of every activity flow: Fitty celebrates centre screen, a bold header,
 * then three stat cards pop in from left to right with a small bounce. The three
 * cards are the owner's spec (XP / Completion / kcal; XP / meal kcal / protein;
 * XP / steps / kcal); missing numbers show as a dash, never a made-up value.
 * A tap-to-skip settles the header and cards (they remount in their final pose) while
 * Fitty stays as he is: his canvas is never remounted.
 */
export const SummaryScreen: React.FC<{ kind: CatKind; stats: WinStats | null; streak: number; mission: Mission | null; cheer?: boolean; onLanded?: () => void }> = ({ onLanded, ...props }) => {
  const skipped = useSkip();
  return (
    <div className="flex-1 min-h-0 w-full max-w-sm flex flex-col justify-end pb-6" data-testid="win-summary" data-kind={props.kind}>
      <SummaryMascot kind={props.kind} streak={props.streak} onLanded={onLanded} />
      <SummaryBody key={skipped ? 'skipped' : 'live'} {...props} />
    </div>
  );
};

const SummaryBody: React.FC<{ kind: CatKind; stats: WinStats | null; streak: number; mission: Mission | null; cheer?: boolean }> = ({ kind, stats, cheer = false }) => {
  useEffect(() => (cheer ? say(champVoice, 1050) : undefined), [cheer]);
  const calm = useCalm();
  const [xp, setXp] = useState<number | null>(null);
  const [xpNote, setXpNote] = useState('');
  useEffect(() => {
    let live = true;
    stats?.xp?.then((r) => {
      if (!live) return;
      if (!r) setXpNote(t('Energy syncs when you are online'));
      else if (r.capped && !r.awarded) setXpNote(t('Daily Energy limit reached'));
      setXp(r?.awarded ?? 0);
    }).catch(() => { if (live) setXp(0); });
    return () => { live = false; };
  }, [stats]);
  const completion = stats?.completion ?? (kind === 'workout' ? 100 : undefined);
  const title = kind === 'workout'
    ? (completion === 100 ? t('Perfect Workout!') : t('Workout Complete!'))
    : kind === 'meal'
      // owner spec header: the meal flow is the 3 of 3 meals mission, never a macro target
      ? t('Meal Logged!')
      : t('Step Goal Smashed!');
  const n = (v: number | undefined) => (v === undefined ? null : v);
  const cards: Array<{ key: string; icon: (delay: number) => React.ReactNode; value: number | null; suffix?: string; prefix?: string; label: string; gold?: boolean }> = [
    // the server's award for this log, in the one reward currency: the Energy the chest screens count up
    { key: 'xp', icon: (d) => <BoltIcon size={22} color={GOLD} delay={d} />, value: xp, prefix: '+', label: t('Energy'), gold: true },
    ...(kind === 'workout' ? [
      { key: 'done', icon: (d) => <TargetCheckIcon size={22} color={LIME} delay={d} />, value: n(completion), suffix: '%', label: t('Completed') },
      { key: 'kcal', icon: (d) => <FlameIcon size={22} color={LIME} delay={d} />, value: n(stats?.kcal), label: t('kcal burned') },
    ] : kind === 'meal' ? [
      { key: 'kcal', icon: (d) => <PlateIcon size={22} color={LIME} delay={d} />, value: n(stats?.kcal), label: t('Meal kcal') },
      { key: 'protein', icon: (d) => <MuscleIcon size={22} color={LIME} delay={d} />, value: n(stats?.protein), suffix: 'g', label: t('Protein') },
    ] : [
      { key: 'steps', icon: (d) => <SneakerIcon size={22} color={LIME} delay={d} />, value: n(stats?.steps), label: t('Steps') },
      { key: 'kcal', icon: (d) => <FlameIcon size={22} color={LIME} delay={d} />, value: n(stats?.kcal), label: t('kcal burned') },
    ]),
  ];
  // each card's pop sound and tap land on its own impact frame (CARD_AT + i * 90 ms + the spring's first peak)
  useBeats(calm ? [] : cards.map((_, i) => [(CARD_AT + i * STAGGER + 0.12) * 1000, () => { sfxOr('cardPop', () => sfx.pop(i), i); void haptic('light'); }] as const));
  useEffect(() => { if (xp && !calm) { sfx.chime(); void haptic('medium'); } }, [xp, calm]);

  return (
    <>
      <motion.h2 {...squash(calm, 0.14)} className="font-display text-4xl font-bold leading-none text-center" style={{ color: WHITE, originY: 1 }}>{title}</motion.h2>
      <div className="mt-6 grid grid-cols-3 gap-2" data-testid="win-summary-cards">
        {cards.map((card, i) => (
          <motion.div key={card.key}
            initial={calm ? false : { opacity: 0, x: -24, scale: 0.8 }} animate={{ opacity: 1, x: 0, scale: calm ? 1 : [0.8, 1.12, 1] }}
            transition={calm ? { duration: 0 } : { x: springAt(CARD_AT + i * STAGGER), opacity: springAt(CARD_AT + i * STAGGER), scale: popT(CARD_AT + i * STAGGER) }}
            className="rounded-[10px] px-3 py-3"
            style={{ background: CARD, border: `1px solid ${card.gold && xp ? GOLD : LINE}` }}>
            {/* the icon hits just after its card lands */}
            {card.icon(calm ? 0 : CARD_AT + 0.17 + i * STAGGER)}
            <p className="mt-2 font-display text-2xl font-bold leading-none tabular-nums" style={{ color: card.gold ? GOLD : WHITE }}>
              <Odometer value={card.value} prefix={card.prefix} suffix={card.suffix} delay={CARD_AT + 0.2 + i * STAGGER} calm={calm} />
            </p>
            <p className="mt-1 text-xs font-semibold" style={{ color: DIM }}>{card.label}</p>
          </motion.div>
        ))}
      </div>
      {xpNote && <p className="mt-3 text-xs text-center" style={{ color: DIM }}>{xpNote}</p>}
    </>
  );
};

/** Meals the meal mission needs (owner file: Meals 3/3). */
const MEAL_GOAL = 3;

/** Screen 4's quest card: the day's quest for this activity, its bar filling to where it now is. */
export const QuestStrip: React.FC<{ kind: CatKind; mission: Mission | null; meals?: number; still: boolean }> = ({ kind, mission, meals = 0, still }) => {
  const task = mission?.tasks.find((x) => x.id === kind);
  // The meal quest is the meal mission (owner file, 2026-12-13): 3 of 3 meals logged.
  const target = kind === 'meal' ? MEAL_GOAL : task?.target ?? 1;
  const met = kind === 'meal' ? meals >= MEAL_GOAL : task?.state === 'done' || task?.state === 'over';
  const current = met ? target : Math.min(kind === 'meal' ? meals : task?.current ?? 0, target);
  const pct = target ? Math.round((current / target) * 100) : 0;
  const label = kind === 'workout' ? t('Complete 1 workout') : kind === 'meal' ? t('Log 3 meals') : t('Walk {n} steps', { n: target.toLocaleString() });
  return (
    <div className="w-full max-w-sm pt-14" data-testid="win-quest-strip">
      <p className="text-xs font-bold uppercase tracking-wide" style={{ color: DIM }}>{t('Daily Quest')}</p>
      <div className="mt-1 flex items-baseline justify-between gap-3">
        <p className="font-display text-xl font-bold" style={{ color: WHITE }}>{label}</p>
        <p className="text-sm tabular-nums" style={{ color: DIM }}>{current.toLocaleString()} / {target.toLocaleString()}</p>
      </div>
      <div className="mt-2 h-3 overflow-hidden" style={{ background: LINE, clipPath: BAR }}>
        <motion.div className="h-full w-full" style={{ background: pct >= 100 ? LIME : WHITE, clipPath: BAR }}
          initial={{ x: still ? `${pct - 100}%` : '-100%' }} animate={{ x: `${pct - 100}%` }}
          transition={still ? { duration: 0 } : { ...SPRING, stiffness: 260, damping: 26, delay: 0.05 }} />
      </div>
    </div>
  );
};
