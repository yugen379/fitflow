import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useInView, useReducedMotion } from 'motion/react';
import { ProgressRing } from './ProgressRing';
import { AnimatedNumber } from './AnimatedNumber';
import { Mission, MissionTask } from '../services/missionUtils';
import { celebrateSession } from '../lib/celebrate';
import { dayKey } from '../services/retentionUtils';
import { haptic } from '../lib/haptics';
import { useUnits } from '../hooks/useUnits';
import { Dumbbell, Utensils, Footprints, Flame, Check } from 'lucide-react';
import { t } from '../i18n/i18n';
import { celebrateTask } from './fitty/fittyVictory';
import { rememberSteps } from './fitty/winStats';
import { checkAndUpdateStreak } from '../services/dataService';
import { caloriesFor, distanceKmFor } from '../lib/stepFormulas';
import { BadgeCrest } from './fitty/celebrate/BadgeCrest';

/** Each mission row's activity badge (owner spec 2026-12-13: a finished row wears it). */
const CREST_OF = { workout: 'workout', calories: 'meal', steps: 'steps' } as const;

// One icon set: the task data still carries an emoji, the screen draws a line icon.
const TASK_ICON = { workout: Dumbbell, calories: Utensils, steps: Footprints } as const;

// Home's hero widget — the answer to "what should I do RIGHT NOW?".
//
// Renders the deterministic Mission from missionUtils.buildMission: three rows
// (workout / calories / steps), each a DIRECT action — tap goes straight to the
// thing, never to a menu. The engine's `next` row is visually promoted with its
// action label; 'over' calories flips the row to coral with corrective copy
// but still counts toward the mission (coral tick);
// streak-risk tints the whole card. Completing all three fires one celebration
// per day (localStorage-guarded so re-opening the app doesn't re-confetti).
interface Props {
  mission: Mission;
  loading: boolean;
  uid?: string;
  caloriesBurned: number;
  activeMinutes: number;
  onAction: (task: MissionTask) => void;
  /** The master streak: the badges take its tier colour. */
  streak?: number;
}

export const TodayMission: React.FC<Props> = ({
  mission, loading, uid, caloriesBurned, activeMinutes, onAction, streak = 0,
}) => {
  const units = useUnits();
  const risk = mission.urgency === 'streak-risk';

  useEffect(() => {
    if (loading || !uid || !mission.complete) return;
    // LOCAL day: on a UTC key the celebration fires a second time when the UTC
    // date rolls over mid-morning, and a mission completed before that rollover
    // is filed under yesterday.
    const key = `ff_mission_complete_${uid}_${dayKey(new Date())}`;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
    celebrateSession();
    // A genuine win: the day's mission is done. The policy decides if it asks.
    void import('../services/reviewService').then((m) => m.maybeAskForReview('daily_goal')).catch(() => {});
  }, [mission.complete, loading, uid]);

  // Fitty jumps once per local day, the first time the step goal is seen as
  // reached (usually on opening the app: the walking happens with it closed).
  const steps = mission.tasks.find((task) => task.id === 'steps');
  const stepsReached = !!steps && steps.target > 0 && steps.current >= steps.target;
  const stepCount = steps?.current ?? 0;
  useEffect(() => {
    if (!loading && uid && stepCount > 0) rememberSteps(uid, dayKey(new Date()), stepCount);
  }, [loading, uid, stepCount]);
  const stepCountRef = React.useRef(stepCount);
  stepCountRef.current = stepCount;
  useEffect(() => {
    if (loading || !uid || !stepsReached) return;
    // The delay lets the step source refresh after a tab is revealed; a stale
    // total drops back to zero and this timer is cancelled.
    const timer = window.setTimeout(() => {
      const key = `ff_steps_victory_${uid}_${dayKey(new Date())}`;
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
      const count = stepCountRef.current;
      void checkAndUpdateStreak(uid).catch(() => {}); // the step goal keeps the streak
      celebrateTask('steps', { steps: count, km: Math.round(distanceKmFor(count) * 10) / 10, kcal: Math.round(caloriesFor(count)) });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [stepsReached, loading, uid]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="relative px-1"
    >

      {loading ? (
        <div className="h-40 flex items-center justify-center">
          <span className="text-sm text-text-dim pulse-soft">{t('Loading your day…')}</span>
        </div>
      ) : (
        <div className="relative space-y-5">
          <div className="flex items-start justify-between gap-3">
            <h2 className="font-display text-[28px] font-bold text-white tracking-tight leading-[1.1]">
              {mission.headline}
            </h2>
            {risk ? (
              <span className="shrink-0 mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-accent-2 bg-accent-2/12 border border-accent-2/30 rounded-full px-2.5 py-1 whitespace-nowrap">
                <Flame size={12} aria-hidden="true" /> {t('Streak at risk')}
              </span>
            ) : mission.complete ? (
              <motion.span
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 300, damping: 16 }}
                className="shrink-0 mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-accent bg-accent/12 border border-accent/30 rounded-full px-2.5 py-1 whitespace-nowrap"
              >
                <Check size={12} strokeWidth={3} aria-hidden="true" /> {t('Complete')}
              </motion.span>
            ) : null}
          </div>

          <div className="flex items-center gap-4">
            <div className="relative w-24 h-24 shrink-0">
              <ProgressRing
                progress={Math.round((mission.done / mission.total) * 100)}
                size={96}
                strokeWidth={9}
                color={risk ? 'var(--accent-2)' : 'var(--accent)'}
              />
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-display num text-2xl font-bold text-white leading-none">
                  {mission.done}
                  <span className="text-base text-text-dim">/{mission.total}</span>
                </span>
                <span className="text-[9px] text-accent font-semibold uppercase tracking-wider mt-1">
                  {t('mission')}
                </span>
              </div>
            </div>

            <div className="flex-1 min-w-0">
              {mission.tasks.map((task, i) => (
                <MissionRow key={task.id} task={task} index={i} onAction={onAction} streak={streak} />
              ))}
            </div>
          </div>

          {/* A perfect day: the banner settles under the rings (owner spec, Grand Screen 5). */}
          {mission.complete && (
            <motion.p data-testid="perfect-trifecta" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.3 }}
              className="text-sm leading-snug text-text-dim">
              <span className="font-display font-bold text-accent">{t('Perfect Trifecta Day!')}</span>{' '}
              {t('Come back tomorrow to keep your streak alive and evolve your badges.')}
            </motion.p>
          )}

          <div className="flex items-center gap-4 pt-4 border-t border-white/[0.08]">
            <p className="text-xs text-text-dim">
              {t('Burned')}{' '}
              <span className="num text-white font-semibold">
                <AnimatedNumber value={Math.round(units.energyValue(caloriesBurned))} />
              </span>{' '}
              {units.energyUnit}
            </p>
            <div className="w-px h-3 bg-white/[0.08]" />
            <p className="text-xs text-text-dim">
              {t('Active')}{' '}
              <span className="num text-white font-semibold">
                <AnimatedNumber value={activeMinutes} />
              </span>{' '}
              min
            </p>
          </div>
        </div>
      )}
    </motion.div>
  );
};

const MissionRow: React.FC<{
  task: MissionTask;
  index: number;
  onAction: (task: MissionTask) => void;
  streak: number;
}> = ({ task, index, onAction, streak }) => {
  // The calories task is built in kcal (missionUtils); kJ users read kJ.
  const units = useUnits();
  const shown = (n: number) => (task.unit === 'kcal' ? Math.round(units.energyValue(n)) : n);
  const isNext = task.state === 'next';
  const isDone = task.state === 'done';
  const isOver = task.state === 'over';
  const TaskIcon = TASK_ICON[task.id];
  const still = !!useReducedMotion();
  // the nudge only runs while the row is on screen (kept-alive tabs stay in the DOM)
  const nudgeRef = useRef<HTMLSpanElement | null>(null);
  const seen = useInView(nudgeRef);
  // A task that turns done while the user watches gets its moment: a lime ring
  // bursts off the tick and the phone answers (motion board, owner 2026-12-12).
  // Already-done tasks on first paint stay quiet.
  const counts = isDone || isOver;
  const was = useRef(counts);
  // Calories rising while the user watches: a "+N" chip floats up off the number.
  const lastCurrent = useRef(task.current);
  const [gain, setGain] = useState<{ n: number; k: number } | null>(null);
  useEffect(() => {
    const d = Math.round(task.current - lastCurrent.current);
    lastCurrent.current = task.current;
    if (task.id === 'calories' && d > 0) setGain((g) => ({ n: d, k: (g?.k ?? 0) + 1 }));
  }, [task.current, task.id]);
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (counts && !was.current) { setBurst((n) => n + 1); void haptic('success'); }
    was.current = counts;
  }, [counts]);

  return (
    <motion.button
      whileTap={{ scale: 0.97 }}
      // rows rise in one after another on first paint (motion board: list stagger)
      initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: 'easeOut', delay: 0.05 * index }}
      onClick={() => { haptic('light'); onAction(task); }}
      className="w-full text-left py-3 min-h-[48px] border-t border-white/[0.08] first:border-t-0 transition-colors"
      aria-label={`${task.label}: ${task.action.label}`}
    >
      {/* The label is never cut short. On a 360 px phone "Calories" beside
          "1341/1,800" does not fit this column, and truncating turned the label
          into "C…". The row wraps instead: the numbers drop to a second line. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        {isDone || isOver
          ? (
            // Completed while watched: the icon pops into its crest (overshoot, a twist back,
            // a spark ring), then settles. On first paint it just sits there.
            <motion.span key={burst} className="relative shrink-0 inline-flex" data-testid="mission-badge"
              initial={burst && !still ? { scale: 0, rotate: -35 } : false}
              animate={burst && !still ? { scale: [0, 1.55, 0.82, 1.12, 1], rotate: [-35, 14, -5, 0, 0] } : { scale: 1, rotate: 0 }}
              transition={burst && !still ? { duration: 0.6, times: [0, 0.35, 0.6, 0.8, 1], ease: 'easeOut' } : { duration: 0 }}>
              <BadgeCrest kind={CREST_OF[task.id]} streak={streak} size={18} />
              {burst > 0 && !still && Array.from({ length: 6 }, (_, i) => {
                const ang = (i / 6) * Math.PI * 2;
                return (
                  <motion.span key={i} aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 h-[3px] w-[3px] -ml-[1.5px] -mt-[1.5px] rounded-full bg-accent"
                    initial={{ x: 0, y: 0, opacity: 0 }} animate={{ x: Math.cos(ang) * 16, y: Math.sin(ang) * 16, opacity: [0, 1, 0] }}
                    transition={{ duration: 0.5, delay: 0.18, ease: 'easeOut' }} />
                );
              })}
            </motion.span>
          )
          : (
            // The next task's icon gives a small nudge now and then: "this one".
            <motion.span ref={nudgeRef} className="shrink-0 inline-flex text-accent"
              animate={isNext && !still && seen ? { y: [0, -3, 0, -1.5, 0], rotate: [0, -8, 0, 4, 0] } : { y: 0, rotate: 0 }}
              transition={isNext && !still && seen ? { duration: 0.7, repeat: Infinity, repeatDelay: 3.2, delay: 1.2, ease: 'easeOut' } : { duration: 0 }}>
              <TaskIcon size={16} aria-hidden="true" />
            </motion.span>
          )}
        <span className={`text-sm font-semibold flex-1 min-w-max ${isNext ? 'text-accent' : 'text-white/85'}`}>{task.label}</span>
        {/* Numbers and status mark travel together, so a wrap never strands the arrow alone. */}
        <span className="ml-auto flex items-center gap-2 shrink-0">
        <span className={`relative num text-[11px] font-semibold ${isOver ? 'text-accent-2' : 'text-text-dim'}`}>
          {gain && (
            <motion.span key={gain.k} aria-hidden="true" className="pointer-events-none absolute -top-1 left-0 text-[11px] font-bold text-accent tabular-nums"
              initial={{ y: 0, opacity: 0 }} animate={{ y: -18, opacity: [0, 1, 1, 0] }} transition={{ duration: 1.1, ease: 'easeOut', times: [0, 0.15, 0.7, 1] }}>
              +{shown(gain.n).toLocaleString()}
            </motion.span>
          )}
          {task.id === 'calories' || task.id === 'steps' ? (
            <>
              <AnimatedNumber value={shown(task.current)} format={(n) => n.toLocaleString()} />
              <span className="text-text-dim font-medium">/{shown(task.target).toLocaleString()}</span>
            </>
          ) : (
            `${task.current}/${task.target}`
          )}
        </span>
        <span className="relative w-5 h-5 flex items-center justify-center shrink-0">
          {burst > 0 && (
            <motion.span key={burst} aria-hidden="true" className={`pointer-events-none absolute inset-0 rounded-full border-2 ${isOver ? 'border-accent-2' : 'border-accent'}`}
              initial={{ scale: 1, opacity: 0.9 }} animate={{ scale: 2.2, opacity: 0 }} transition={{ duration: 0.5, ease: 'easeOut', delay: 0.12 }} />
          )}
          <AnimatePresence mode="wait" initial={false}>
            {isDone ? (
              <motion.span
                key="done"
                initial={{ scale: 0.3, opacity: 0 }}
                animate={{ scale: [0.3, 1.25, 1], opacity: 1 }}
                transition={{ duration: 0.35, ease: 'easeOut' }}
                className="w-[18px] h-[18px] rounded-full bg-accent text-bg text-[10px] font-bold flex items-center justify-center"
              >
                ✓
              </motion.span>
            ) : isOver ? (
              // Over target still COUNTS toward the mission (owner, 2026-12-12):
              // a tick like 'done', in coral so the review-meals warning stays.
              <motion.span
                key="over"
                initial={{ scale: 0.3, opacity: 0 }}
                animate={{ scale: [0.3, 1.25, 1], opacity: 1 }}
                transition={{ duration: 0.35, ease: 'easeOut' }}
                className="w-[18px] h-[18px] rounded-full bg-accent-2 text-bg text-[10px] font-bold flex items-center justify-center"
                data-testid="mission-over-counted"
              >
                ✓
              </motion.span>
            ) : (
              <motion.span key="chev" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className={`text-xs ${isNext ? 'text-accent' : 'text-text-dim'}`}>
                ›
              </motion.span>
            )}
          </AnimatePresence>
        </span>
        </span>
      </div>

      <div className="mt-1.5 h-1 bg-white/[0.05] rounded-full overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${task.pct}%` }}
          // a spring with a little overshoot, so the bar lands instead of stopping
          transition={{ type: 'spring', stiffness: 300, damping: 22, delay: 0.08 * index }}
          className={`h-full rounded-full ${
            isOver
              ? 'bg-accent-2'
              : isDone
                ? 'bg-accent'
                : 'bg-gradient-to-r from-accent-soft to-accent'
          }`}
        />
      </div>

      {(isNext || isOver) && (
        <p className={`mt-1 text-[10px] font-semibold ${isOver ? 'text-accent-2' : 'text-accent'}`}>
          {isOver
            ? <>{t('Over target — {action}', { action: task.action.label.toLowerCase() })}<span className="text-text-dim font-medium"> · {t('counted')}</span></>
            : `${task.action.label} →`}
        </p>
      )}
    </motion.button>
  );
};
