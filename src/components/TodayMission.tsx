import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useAnimationControls, useInView, useReducedMotion } from 'motion/react';
import { Mission, MissionTask, taskCounts } from '../services/missionUtils';
import { celebrateSession } from '../lib/celebrate';
import { dayKey } from '../services/retentionUtils';
import { haptic } from '../lib/haptics';
import { useUnits } from '../hooks/useUnits';
import { Dumbbell, Utensils, Footprints, Flame, Check } from 'lucide-react';
import { t } from '../i18n/i18n';
import { celebrateTask } from './fitty/fittyVictory';
import { questClaim } from './fitty/winPrefetch';
import { rememberSteps, winStatsFor } from './fitty/winStats';
import { OFFER_AGAIN_MS, mayOfferPrize, notePrizeOffer, wasOffered, type PrizeKind } from '../services/prizeDay';
import { checkAndUpdateStreak } from '../services/dataService';
import { caloriesFor, distanceKmFor } from '../lib/stepFormulas';
import { BadgeCrest } from './fitty/celebrate/BadgeCrest';

/** Each mission row's activity badge (owner spec 2026-12-13: a finished row wears it). */
const CREST_OF = { workout: 'workout', calories: 'meal', steps: 'steps' } as const;

// One icon set: the task data still carries an emoji, the screen draws a line icon.
const TASK_ICON = { workout: Dumbbell, calories: Utensils, steps: Footprints } as const;

// Owner reward spec 2026-12-13 (docs/REWARD_SYSTEM_GOAL.md): one physical spring for all
// motion on this card, a 90 ms cascade, a 0.96 press, odometer numbers.
const SPRING = { type: 'spring', stiffness: 380, damping: 22, mass: 0.8 } as const;
const STAGGER = 0.09;
/** Perfect day: the rings and ticks turn the app gold token. */
const GOLD = '#FFB800';

/** Runs `fn` after `ms`, and only with the app on screen: a prize is never played to a phone in a pocket. */
const whenSeen = (ms: number, fn: () => void): (() => void) => {
  const day = dayKey(new Date());
  let timer = 0;
  // back on screen: the wait starts again, so the counts are fresh; on another day yesterday's row gives nothing
  const arm = () => {
    window.clearTimeout(timer);
    if (document.visibilityState === 'hidden') return;
    timer = window.setTimeout(() => { stop(); if (dayKey(new Date()) === day) fn(); }, ms);
  };
  const stop = () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', arm); };
  document.addEventListener('visibilitychange', arm);
  arm();
  return stop;
};
/** Plays a prize that may be given now. One that was tried before today is claimed first and only plays if it is really paid. */
const give = (uid: string, kind: PrizeKind, play: () => void): void => {
  if (!mayOfferPrize(uid, kind)) return;
  const again = wasOffered(uid, kind);
  notePrizeOffer(uid, kind);
  if (!again) { play(); return; }
  void questClaim(uid, kind).then((r) => { if (r && r.awarded > 0) play(); });
};

/** True while a celebration (victory stage, chest, Grand Finale) covers Home. */
const overlayOpen = (): boolean => !!document.querySelector('[aria-modal="true"]');

/**
 * Slot-machine counter: every digit column rolls to its new digit (transform only),
 * then the whole number pops 1.2 -> 1. A live step count changes often, so the pop is
 * held to once every 1.5 s. The text content stays the plain formatted number.
 */
const RollNumber: React.FC<{ value: number; format?: (n: number) => string; className?: string; style?: React.CSSProperties }> = ({ value, format, className = '', style }) => {
  const still = !!useReducedMotion();
  const text = format ? format(value) : String(value);
  const prev = useRef(value);
  const dir = value >= prev.current ? 1 : -1;
  const controls = useAnimationControls();
  const lastPop = useRef(0);
  useEffect(() => {
    if (value === prev.current) return;
    prev.current = value;
    if (still) return;
    const now = Date.now();
    if (now - lastPop.current < 1500) return;
    lastPop.current = now;
    // the pop lands after the digits have rolled
    const id = window.setTimeout(() => {
      controls.set({ scale: 1.2 });
      void controls.start({ scale: 1, transition: SPRING });
    }, 220);
    return () => window.clearTimeout(id);
  }, [value, still, controls]);
  const chars = text.split('');
  const n = chars.length;
  const col = { position: 'relative', display: 'inline-block', overflow: 'hidden', height: '1.15em', lineHeight: '1.15em', verticalAlign: 'bottom' } as const;
  return (
    <motion.span animate={controls} className={`inline-flex tabular-nums ${className}`} style={{ ...style, transformOrigin: '50% 60%' }}>
      {chars.map((ch, i) => (
        /[0-9]/.test(ch) ? (
          <span key={`c${n - i}`} style={{ ...col, display: 'inline-grid' }}>
            <AnimatePresence initial={false} mode="sync" custom={dir}>
              <motion.span key={ch} custom={dir} style={{ display: 'block', gridArea: '1 / 1' }}
                variants={{ enter: (d: number) => ({ y: d > 0 ? '100%' : '-100%' }), center: { y: '0%' }, exit: (d: number) => ({ y: d > 0 ? '-100%' : '100%' }) }}
                initial={still ? false : 'enter'} animate="center" exit={still ? undefined : 'exit'} transition={SPRING}>
                {ch}
              </motion.span>
            </AnimatePresence>
          </span>
        ) : (
          <span key={`s${n - i}`} style={col}>{ch}</span>
        )
      ))}
    </motion.span>
  );
};

/** The mission ring: fill springs along the stroke; a perfect day turns it gold with one soft pulse. */
const MissionRing: React.FC<{ pct: number; color: string; perfect: boolean }> = ({ pct, color, perfect }) => {
  const still = !!useReducedMotion();
  const size = 96;
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = perfect ? GOLD : color;
  return (
    <div className="relative" style={{ width: size, height: size }} data-testid="mission-ring" data-perfect={perfect ? '1' : '0'}>
      {perfect && !still && (
        <motion.span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full" style={{ border: `2px solid ${GOLD}` }}
          initial={{ scale: 1, opacity: 0.8 }} animate={{ scale: 1.32, opacity: 0 }} transition={{ ...SPRING, delay: 0.25 }} />
      )}
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true"
        style={perfect ? { filter: 'drop-shadow(0 0 6px rgba(255,184,0,0.45))' } : undefined}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={stroke} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={c} strokeWidth={stroke} strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          // at 0% the round cap alone would draw a dot: hide the stroke until there is progress
          initial={still ? false : { pathLength: 0, opacity: 0 }}
          animate={{ pathLength: Math.max(0.001, Math.min(1, pct / 100)), opacity: pct > 0 ? 1 : 0 }}
          transition={still ? { duration: 0 } : { ...SPRING, delay: 0.1 }} />
      </svg>
    </div>
  );
};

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

  // A prize that could not be paid (offline) is asked for again: back online, back in the app, and every OFFER_AGAIN_MS.
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const again = () => { if (document.visibilityState !== 'hidden') setRetry((n) => n + 1); };
    const id = window.setInterval(again, OFFER_AGAIN_MS + 5000);
    window.addEventListener('online', again); document.addEventListener('visibilitychange', again);
    return () => { window.clearInterval(id); window.removeEventListener('online', again); document.removeEventListener('visibilitychange', again); };
  }, []);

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
    return whenSeen(1500, () => give(uid, 'steps', () => {
      const count = stepCountRef.current;
      void checkAndUpdateStreak(uid).catch(() => {}); // the step goal keeps the streak
      // The summary's Energy card (owner 2026-12-18, option A): the steps quest chest is this win's Energy. The claim is
      // started here and shared (winPrefetch.questClaim), so the watcher's prefetch and the stage's chest reuse this one
      // promise: one server call. 0 paid is "already collected" (duplicate) or "steps not on the server yet" (notDone).
      const xp = questClaim(uid, 'steps').then((r) => (r ? { awarded: r.awarded, capped: r.awarded <= 0, duplicate: !!r.duplicate, notDone: !!r.notDone } : null));
      celebrateTask('steps', { steps: count, km: Math.round(distanceKmFor(count) * 10) / 10, kcal: Math.round(caloriesFor(count)), xp });
    }));
  }, [stepsReached, loading, uid, retry]);

  // The workout and calories prizes start where they are logged. If one never reached the screen (the app closed, the
  // log was sent later), Home sees the finished row and gives it here, so every finished row gets its prize.
  const workoutDone = mission.tasks.some((task) => task.id === 'workout' && taskCounts(task.state));
  const caloriesDone = mission.tasks.some((task) => task.id === 'calories' && taskCounts(task.state));
  useEffect(() => {
    if (loading || !uid || (!workoutDone && !caloriesDone)) return;
    return whenSeen(5000, () => {
      for (const [done, kind] of [[workoutDone, 'workout'], [caloriesDone, 'meal']] as const) {
        if (done) give(uid, kind, () => { const s = winStatsFor(kind); celebrateTask(kind, { ...s, xp: s?.xp ?? questClaim(uid, kind) }); });
      }
    });
  }, [workoutDone, caloriesDone, loading, uid, retry]);

  const perfect = !loading && mission.complete;
  const still = !!useReducedMotion();

  return (
    <motion.div
      initial={still ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING}
      className="relative px-1"
      data-testid="today-mission"
      data-perfect={perfect ? '1' : '0'}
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
                initial={still ? false : { scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={SPRING}
                className="shrink-0 mt-1 inline-flex items-center gap-1 text-[11px] font-bold rounded-full px-2.5 py-1 whitespace-nowrap"
                style={{ color: GOLD, background: 'rgba(255,184,0,0.12)', border: '1px solid rgba(255,184,0,0.3)' }}
              >
                <Check size={12} strokeWidth={3} aria-hidden="true" /> {t('Complete')}
              </motion.span>
            ) : null}
          </div>

          <div className="flex items-center gap-4">
            <div className="relative w-24 h-24 shrink-0">
              <MissionRing
                pct={Math.round((mission.done / mission.total) * 100)}
                color={risk ? 'var(--accent-2)' : 'var(--accent)'}
                perfect={perfect}
              />
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-display num text-2xl font-bold text-white leading-none inline-flex items-baseline">
                  <RollNumber value={mission.done} />
                  <span className="text-base text-text-dim">/{mission.total}</span>
                </span>
                <span className="text-[9px] font-semibold uppercase tracking-wider mt-1" style={{ color: perfect ? GOLD : 'var(--accent)' }}>
                  {t('mission')}
                </span>
              </div>
            </div>

            <div className="flex-1 min-w-0">
              {mission.tasks.map((task, i) => (
                <MissionRow key={task.id} task={task} index={i} onAction={onAction} streak={streak} uid={uid} perfect={perfect} />
              ))}
            </div>
          </div>

          {/* A perfect day: the banner settles under the rings (owner spec, Grand Screen 5). */}
          {perfect && (
            <motion.p data-testid="perfect-trifecta" initial={still ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
              transition={{ ...SPRING, delay: STAGGER * 4 }}
              className="text-sm leading-snug text-text-dim">
              <span className="font-display font-bold" style={{ color: GOLD }}>{t('Perfect Trifecta Day!')}</span>{' '}
              {t('Come back tomorrow to evolve your badges.')}
            </motion.p>
          )}

          <div className="flex items-center gap-4 pt-4 border-t border-white/[0.08]">
            <p className="text-xs text-text-dim">
              {t('Burned')}{' '}
              <RollNumber className="num text-white font-semibold" value={Math.round(units.energyValue(caloriesBurned))} format={(v) => v.toLocaleString()} />{' '}
              {units.energyUnit}
            </p>
            <div className="w-px h-3 bg-white/[0.08]" />
            <p className="text-xs text-text-dim">
              {t('Active')}{' '}
              <RollNumber className="num text-white font-semibold" value={activeMinutes} />{' '}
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
  uid?: string;
  /** All three missions done today: ticks and bars wear the gold token (Grand Screen 5). */
  perfect: boolean;
}> = ({ task, index, onAction, streak, uid, perfect }) => {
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
  // A task that turns done gets its moment: the crest pops in, a ring bursts off the
  // tick and the phone answers. Screen 5 of the owner's reward spec: when the user comes
  // BACK from that mission's celebration, the row pops then, once per task per day, so the
  // pop is not spent behind the overlay. Rows already popped today stay quiet.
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
    const turned = counts && !was.current;
    was.current = counts;
    if (!counts) return;
    const key = `ff_row_pop_${uid ?? 'anon'}_${task.id}_${dayKey(new Date())}`;
    let fresh = false;
    try { fresh = !localStorage.getItem(key); } catch { fresh = turned; }
    if (!turned && !fresh) return;
    // wait until the celebration overlay has closed and Home is back in front
    let tries = 0;
    let id = 0;
    const fire = () => {
      if (overlayOpen() && tries++ < 150) { id = window.setTimeout(fire, 400); return; }
      try { localStorage.setItem(key, '1'); } catch { /* private mode */ }
      setBurst((n) => n + 1);
      void haptic('success');
    };
    id = window.setTimeout(fire, 250);
    return () => window.clearTimeout(id);
  }, [counts, uid, task.id]);

  const tickBg = perfect ? GOLD : isOver ? 'var(--accent-2)' : 'var(--accent)';
  const barBg = perfect ? GOLD : isOver ? 'var(--accent-2)' : isDone ? 'var(--accent)' : undefined;

  return (
    <motion.button
      whileTap={{ scale: 0.96 }}
      // rows cascade in, 90 ms apart, on one spring (owner reward spec)
      initial={still ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay: STAGGER * index }}
      onClick={() => { haptic('light'); onAction(task); }}
      className="w-full text-left py-3 min-h-[48px] border-t border-white/[0.08] first:border-t-0 transition-colors"
      aria-label={`${task.label}: ${task.action.label}`}
      data-testid={`mission-row-${task.id}`}
      data-state={task.state}
    >
      {/* The label is never cut short. On a 360 px phone "Calories" beside
          "1341/1,800" does not fit this column, and truncating turned the label
          into "C…". The row wraps instead: the numbers drop to a second line. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        {isDone || isOver
          ? (
            // Completed: the icon pops into its medal crest (0.8 -> overshoot -> settle on the
            // spring, a twist back, a spark ring). Already popped today: it just sits there.
            <motion.span key={burst} className="relative shrink-0 inline-flex" data-testid="mission-badge"
              initial={burst && !still ? { scale: 0.4, rotate: -35 } : false}
              animate={{ scale: 1, rotate: 0 }}
              transition={burst && !still ? { ...SPRING, stiffness: 520, damping: 14 } : { duration: 0 }}>
              <BadgeCrest kind={CREST_OF[task.id]} streak={streak} size={18} />
              {burst > 0 && !still && Array.from({ length: 6 }, (_, i) => {
                const ang = (i / 6) * Math.PI * 2;
                return (
                  <motion.span key={i} aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 h-[3px] w-[3px] -ml-[1.5px] -mt-[1.5px] rounded-full"
                    style={{ background: perfect ? GOLD : 'var(--accent)' }}
                    initial={{ x: 0, y: 0, opacity: 0 }} animate={{ x: Math.cos(ang) * 16, y: Math.sin(ang) * 16, opacity: [0, 1, 0] }}
                    transition={{ ...SPRING, delay: 0.18, opacity: { duration: 0.5, delay: 0.18, times: [0, 0.3, 1] } }} />
                );
              })}
            </motion.span>
          )
          : (
            // The next task's icon gives a small nudge now and then: "this one".
            <motion.span ref={nudgeRef} className="shrink-0 inline-flex text-accent"
              animate={isNext && !still && seen ? { y: [0, -3, 0, -1.5, 0], rotate: [0, -8, 0, 4, 0] } : { y: 0, rotate: 0 }}
              transition={isNext && !still && seen ? { duration: 0.7, repeat: Infinity, repeatDelay: 3.2, delay: 1.2 } : { duration: 0 }}>
              <TaskIcon size={16} aria-hidden="true" />
            </motion.span>
          )}
        <span className={`text-sm font-semibold flex-1 min-w-max ${isNext ? 'text-accent' : 'text-white/85'}`}>{task.label}</span>
        {/* Numbers and status mark travel together, so a wrap never strands the arrow alone. */}
        <span className="ml-auto flex items-center gap-2 shrink-0">
        <span className={`relative num text-[11px] font-semibold inline-flex items-baseline ${isOver ? 'text-accent-2' : 'text-text-dim'}`}>
          {gain && (
            <motion.span key={gain.k} aria-hidden="true" className="pointer-events-none absolute -top-1 left-0 text-[11px] font-bold text-accent tabular-nums"
              initial={{ y: 0, opacity: 0 }} animate={{ y: -18, opacity: [0, 1, 1, 0] }} transition={{ ...SPRING, opacity: { duration: 1.1, times: [0, 0.15, 0.7, 1] } }}>
              +{shown(gain.n).toLocaleString()}
            </motion.span>
          )}
          {/* Partial progress updates quietly: the count rolls like an odometer, no modal. */}
          <RollNumber value={shown(task.current)} format={(n) => n.toLocaleString()} />
          <span className="text-text-dim font-medium">/{shown(task.target).toLocaleString()}{task.unit === 'kcal' ? ` ${units.energyUnit}` : ''}</span>
        </span>
        <span className="relative w-5 h-5 flex items-center justify-center shrink-0">
          {burst > 0 && !still && (
            <motion.span key={burst} aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full border-2"
              style={{ borderColor: tickBg }}
              initial={{ scale: 1, opacity: 0.9 }} animate={{ scale: 2.2, opacity: 0 }} transition={{ ...SPRING, delay: 0.12 }} />
          )}
          <AnimatePresence mode="wait" initial={false}>
            {isDone || isOver ? (
              // Over target still COUNTS toward the mission (owner, 2026-12-12):
              // a tick like 'done', in coral so the review-meals warning stays (gold on a perfect day).
              <motion.span
                key={isOver ? 'over' : 'done'}
                initial={still ? false : { scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ ...SPRING, stiffness: 520, damping: 14 }}
                className="w-[18px] h-[18px] rounded-full text-bg text-[10px] font-bold flex items-center justify-center"
                style={{ background: tickBg, boxShadow: perfect ? `0 0 0 2px rgba(255,184,0,0.28)` : undefined }}
                data-testid={isOver ? 'mission-over-counted' : undefined}
                data-perfect={perfect ? '1' : undefined}
              >
                ✓
              </motion.span>
            ) : (
              <motion.span key="chev" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={SPRING} className={`text-xs ${isNext ? 'text-accent' : 'text-text-dim'}`}>
                ›
              </motion.span>
            )}
          </AnimatePresence>
        </span>
        </span>
      </div>

      <div className="mt-1.5 h-1 bg-white/[0.05] rounded-full overflow-hidden">
        {/* The fill grows by transform (scaleX from the left edge), on the spring, so it
            lands with a little overshoot instead of stopping. */}
        <motion.div
          initial={still ? false : { scaleX: 0 }}
          animate={{ scaleX: Math.max(0, Math.min(1, task.pct / 100)) }}
          transition={still ? { duration: 0 } : { ...SPRING, delay: STAGGER * index }}
          className={`h-full w-full rounded-full ${barBg ? '' : 'bg-gradient-to-r from-accent-soft to-accent'}`}
          style={{ originX: 0, background: barBg }}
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
