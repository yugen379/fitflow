/**
 * Spatial step analytics.
 *
 * Arrived at by tapping the Home widget, which morphs into this page's header
 * via a shared `layoutId` — the number you tapped is the number you land on.
 *
 * Everything here comes from the local pedometer store (IndexedDB, keyed by
 * date) or from Health Connect when it is available, so the page works offline
 * and shows real history rather than a seeded curve. Days with no record read
 * zero, which is the truth; they are not interpolated.
 */

import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Flame, Footprints, Info, MapPin, Timer, TrendingUp } from 'lucide-react';

import { cn } from '../lib/utils';
import { haptic } from '../lib/haptics';
import { useAuth } from '../hooks/useAuth';
import { useUnits } from '../hooks/useUnits';
import { formatDistance as formatDistanceIn } from '../lib/units';
import { useTodayActivity } from '../hooks/useTodayActivity';
import { useSteps } from '../hooks/useSteps';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { KM_PER_STEP, formatActiveTime, localDateKey, readStoredDay } from '../lib/pedometer';
import { explainCalories, explainDistance } from '../lib/stepFormulas';
import { fetchStepHistory } from '../services/stepSyncService';
import { mergeHistory } from '../services/stepSyncPolicy';
import { BackgroundStepsCard } from '../components/BackgroundStepsCard';
import { pedometer } from '../lib/pedometer';
import { lastStepSyncError } from '../services/stepSyncService';
import { readBackgroundHistory } from '../lib/backgroundSteps';
import { SPRING } from '../lib/motion';
import { EMPTY_STATS, nextAchievements } from '../lib/achievements';
import type { AchievementStats } from '../lib/achievements';
import type { DayBar } from '../components/3d/StepBars3D';
import { useStepGoal } from '../hooks/useStepGoal';
import { saveStepGoal } from '../services/stepGoal';
import { StepGoalSheet, StepGoalIcon } from '../components/StepGoalSheet';
import { Rise, FillBar } from '../components/Rise';
import { AddStepsSheet, AddStepsIcon } from '../components/AddStepsSheet';
import { t, msg, tDyn, getLanguage } from '../i18n/i18n';
import { HealthNote } from '../components/HealthNote';

const StepBars3D = lazy(() => import('../components/3d/StepBars3D').then((m) => ({ default: m.StepBars3D })));

type Horizon = 'day' | 'week' | 'month' | 'year';

const HORIZONS: { id: Horizon; label: string; sub: string }[] = [
  { id: 'day', label: msg('Day'), sub: msg('Today') },
  { id: 'week', label: msg('Week'), sub: msg('Sun–Sat') },
  { id: 'month', label: msg('Month'), sub: msg('30 days') },
  { id: 'year', label: msg('Year'), sub: msg('12 months') },
];

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Short weekday name in the app's language ("Sun" in English). */
const weekdayLabel = (date: Date): string => {
  try {
    return new Intl.DateTimeFormat(getLanguage(), { weekday: 'short' }).format(date);
  } catch {
    return DAY_LABELS[date.getDay()];
  }
};

/** The dates of the current Sunday–Saturday week, oldest first. */
const weekDates = (): Date[] => {
  const today = new Date();
  const sunday = new Date(today);
  sunday.setDate(today.getDate() - today.getDay());
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(sunday);
    d.setDate(sunday.getDate() + i);
    return d;
  });
};

const lastNDates = (n: number): Date[] =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (n - 1 - i));
    return d;
  });

const Metric: React.FC<{ icon: React.ReactNode; value: string; label: string }> = ({ icon, value, label }) => (
  <div className="min-w-0 px-3 first:pl-0">
    <p className="num text-xl font-bold text-white tabular-nums leading-none">{value}</p>
    <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-text-dim"><span className="text-text-mute">{icon}</span>{label}</p>
  </div>
);

export const Steps: React.FC = () => {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const units = useUnits();
  const { metrics, status } = useTodayActivity(profile?.uid, profile?.height);
  const deviceSteps = status === 'connected' && metrics ? metrics.steps : null;
  const live = useSteps({
    deviceSteps,
    uid: profile?.uid,
    weightKg: profile?.weight,
    heightCm: profile?.height,
  });

  // The user's own daily goal (owner, 2026-12-12), edited from the header button.
  const stepGoal = useStepGoal();
  const [goalSheet, setGoalSheet] = useState(false);
  const [addSheet, setAddSheet] = useState(false);

  const [horizon, setHorizon] = useState<Horizon>('week');
  const [history, setHistory] = useState<Record<string, number>>({});

  const todayKey = localDateKey();
  const horizonDates = useMemo(
    () => (horizon === 'day' ? [new Date()] : horizon === 'week' ? weekDates() : lastNDates(horizon === 'month' ? 30 : 365)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [horizon, todayKey],
  );

  // Pull stored days for whichever horizon is selected. Reads are cheap and
  // local; nothing here touches the network.
  useEffect(() => {
    let cancelled = false;
    // The week chart is on screen for every choice, so its days are always read too.
    const byKey = new Map([...horizonDates, ...weekDates()].map((d) => [localDateKey(d), d]));
    const dates = [...byKey.values()];

    void (async () => {
      // Local first (instant, offline), then the Firestore mirror folded in on
      // top with a max — that is what makes a reinstall or a second device show
      // real history instead of an empty chart.
      const entries = await Promise.all(
        dates.map(async (date) => {
          const key = localDateKey(date);
          const snapshot = await readStoredDay(key, {
            weightKg: profile?.weight,
            heightCm: profile?.height,
          });
          return [key, snapshot.steps] as const;
        }),
      );
      if (cancelled) return;
      const merged: Record<string, number> = Object.fromEntries(entries);
      setHistory(merged);

      // Three sources, folded newest-wins-by-max: local IndexedDB, the native
      // background store (which holds days the WebView was never open for), and
      // the Firestore mirror (which survives a reinstall).
      const [native, remote] = await Promise.all([
        readBackgroundHistory(),
        fetchStepHistory(profile?.uid, dates.length),
      ]);
      if (cancelled) return;
      setHistory((current) => mergeHistory(mergeHistory(current, native), remote));
    })();

    return () => {
      cancelled = true;
    };
    // Not live.steps: today's count is added on screen below, and every step taken re-read up to a year of days from the server.
  }, [horizonDates, profile?.uid, profile?.weight, profile?.height]);

  // Polled, not subscribed: these are diagnostics, and a 1s refresh is both
  // cheap and enough to watch the numbers move while walking.
  const [diag, setDiag] = useState(() => pedometer.getDiagnostics());
  const [syncError, setSyncError] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => {
      setDiag(pedometer.getDiagnostics());
      setSyncError(lastStepSyncError() ?? pedometer.getSyncError());
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  const bars = useMemo<DayBar[]>(() => {
    return weekDates().map((date) => {
      const key = localDateKey(date);
      const stored = history[key] ?? 0;
      // Today always shows the live count, which is ahead of the last flush.
      const steps = key === todayKey ? Math.max(stored, live.steps) : stored;
      return { label: weekdayLabel(date), steps, isToday: key === todayKey };
    });
  }, [history, live.steps, todayKey]);

  const totalsOf = (keys: string[]) => {
    const values = keys.map((key) => (key === todayKey ? Math.max(history[key] ?? 0, live.steps) : history[key] ?? 0));
    const total = values.reduce((a, b) => a + b, 0);
    const activeDays = values.filter((v) => v > 0).length;
    return {
      total,
      average: activeDays > 0 ? Math.round(total / activeDays) : 0,
      best: values.length > 0 ? Math.max(...values) : 0,
      activeDays,
    };
  };
  // What is shown counts only the chosen days; the phone's own store hands over up to 400 of them.
  const horizonTotals = useMemo(
    () => totalsOf(horizonDates.map((d) => localDateKey(d))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [horizonDates, history, live.steps, todayKey],
  );
  // Achievements look at everything known.
  const allTotals = useMemo(
    () => totalsOf([...new Set([...Object.keys(history), todayKey])]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [history, live.steps, todayKey],
  );

  // Achievement queue is driven by the same numbers shown above it.
  const stats: AchievementStats = useMemo(
    () => ({
      ...EMPTY_STATS,
      todaySteps: live.steps,
      bestDaySteps: Math.max(allTotals.best, live.steps),
      totalSteps: allTotals.total,
      totalDistanceKm: allTotals.total * KM_PER_STEP,
      stepStreak: profile?.streak ?? 0,
      activityStreak: profile?.streak ?? 0,
      activeDays: allTotals.activeDays,
      activeMinutes: Math.round(live.activeMs / 60000),
    }),
    [live.steps, live.activeMs, allTotals, profile?.streak],
  );

  const upcoming = useMemo(() => nextAchievements(stats, 3), [stats]);

  return (
    <div className="pb-32 pt-4 px-4 space-y-5">
      {/* Header — the morph target for the Home widget. */}
      <div className="flex items-start gap-2 pt-1">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label={t('Go back')}
          className="w-11 h-11 -ml-2 rounded-xl flex items-center justify-center text-text-dim active:scale-95 transition-transform shrink-0"
        >
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-eyebrow text-accent">{t('Step analytics')}</p>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight leading-tight mt-0.5">
            {t('Every step today')}
          </h1>
        </div>
        {/* Steps from a watch, beside the goal (owner, 2027-01-01). */}
        <button
          type="button"
          onClick={() => { void haptic('light'); setAddSheet(true); }}
          aria-label={t('Add steps')}
          title={t('Add steps')}
          data-testid="add-steps-button"
          className="w-12 h-12 rounded-xl border border-white/[0.08] bg-white/[0.03] flex items-center justify-center text-white active:scale-95 transition-transform shrink-0"
        >
          <AddStepsIcon size={20} />
        </button>
        {/* Top-right, where a settings gear would sit: set your own step goal. */}
        <button
          type="button"
          onClick={() => { void haptic('light'); setGoalSheet(true); }}
          aria-label={t('Set your step goal')}
          title={t('Set your step goal')}
          data-testid="step-goal-button"
          className="w-12 h-12 -mr-1 rounded-xl border border-white/[0.08] bg-white/[0.03] flex items-center justify-center text-white active:scale-95 transition-transform shrink-0"
        >
          <StepGoalIcon size={20} />
        </button>
        <AddStepsSheet open={addSheet} today={Math.round(live.steps)} onClose={() => setAddSheet(false)} onAdd={live.addManualSteps} />
        {/* Inside the header row, not the page stack: space-y would put a margin on the fixed overlay. */}
        <StepGoalSheet
          open={goalSheet}
          goal={stepGoal}
          heightCm={profile?.height}
          weightKg={profile?.weight}
          onClose={() => setGoalSheet(false)}
          onSave={(g) => saveStepGoal(profile?.uid, g)}
        />
      </div>

      <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={SPRING.weighty} className="px-1 pt-3">
        <p className="text-sm text-text-dim inline-flex items-center gap-1.5">
          <Footprints size={12} aria-hidden="true" />
          {live.source === 'background-service'
            ? t('Counting in the background')
            : live.source === 'health-connect'
              ? t('From Health Connect')
              : live.source === 'hardware-counter'
                ? t('From this phone’s step counter, while open')
                : live.source === 'device-sensor'
                  ? t('Estimated from motion on this device')
                  : t('Not counting yet')}
        </p>
        <p className="num font-display text-[64px] font-bold text-white tabular-nums leading-none mt-3 tracking-tight" data-testid="steps-hero">
          <AnimatedNumber value={Math.round(live.steps)} format={(n) => Math.round(n).toLocaleString()} />
        </p>
        <FillBar pct={(live.steps / Math.max(1, stepGoal)) * 100} className="mt-5 h-2" label={t('Step goal')} />
        <p className="num text-sm text-text-dim tabular-nums mt-3">
          {t('of {n}', { n: stepGoal.toLocaleString() })} · {live.cadence > 0 ? t('{n} steps/min', { n: live.cadence }) : t('stopped')}
        </p>

        {live.manual > 0 ? (
          <p className="num text-xs text-text-dim tabular-nums mt-1" data-testid="steps-typed">
            {t('{n} of them added by you', { n: live.manual.toLocaleString() })}
          </p>
        ) : null}

        <div className="grid grid-cols-3 divide-x divide-white/[0.08] mt-6 py-5 border-y border-white/[0.08]">
          <Metric icon={<MapPin size={14} />} value={units.formatDistance(live.distanceKm)} label={t('Distance')} />
          <Metric icon={<Flame size={14} />} value={units.formatEnergyNumber(Math.round(live.calories))} label={units.energyUnit} />
          <Metric icon={<Timer size={14} />} value={formatActiveTime(live.activeMs)} label={t('Active')} />
        </div>

        {live.needsPermission && !live.permissionDenied ? (
          <button
            type="button"
            onClick={() => {
              void haptic('selection');
              void live.requestPermission();
            }}
            className="mt-4 w-full h-12 rounded-2xl bg-accent text-[#04060A] font-semibold text-sm active:scale-[0.98] transition-transform"
          >
            {t('Allow physical activity access')}
          </button>
        ) : null}

        {live.permissionDenied ? (
          // Android will not re-prompt after a hard denial, so offering a
          // button here would be offering something that cannot work.
          <p className="text-[11px] text-text-mute mt-3 leading-relaxed">
            {t('Physical activity access is turned off, so this phone is not counting. Turn it on for FitFlow in Settings › Apps › FitFlow › Permissions, or connect Health Connect instead.')}
          </p>
        ) : null}

        {!live.supported && live.source === 'none' ? (
          <p className="text-[11px] text-text-mute mt-3 leading-relaxed">
            {t('This browser has no motion sensor. Install FitFlow to your home screen on a phone, or connect Health Connect, to count steps.')}
          </p>
        ) : null}

        {/* What the app genuinely can and cannot do, stated where the number is. */}
        {live.source !== 'none' ? (
          <p className="text-[11px] text-text-mute mt-3 leading-relaxed">{live.limitsNote}</p>
        ) : null}

        {live.needsBatteryExemption ? (
          <button
            type="button"
            onClick={() => {
              void haptic('selection');
              void live.openBatterySettings();
            }}
            className="mt-3 w-full h-11 rounded-2xl bg-accent-4/10 border border-accent-4/30 text-accent-4 text-xs font-semibold active:scale-[0.98] transition-transform"
          >
            {t('Some phones stop background apps overnight — set FitFlow to Unrestricted')}
          </button>
        ) : null}
      </motion.section>

      {/* GPS walk / run / ride recorder (lazy route). */}
      <button
        type="button"
        onClick={() => { void haptic('light'); navigate('/track-activity'); }}
        className="w-full px-1 py-4 flex items-center gap-4 text-left border-b border-white/[0.08] active:scale-[0.985] active:bg-white/[0.04] transition-[background-color,transform] duration-150"
      >
        <div className="w-11 h-11 rounded-xl bg-accent/12 border border-accent/25 flex items-center justify-center shrink-0">
          <MapPin size={20} className="text-accent" aria-hidden="true" />
        </div>
        <div className="flex-1">
          <p className="text-white font-semibold text-base">{t('Record a walk / run')}</p>
          <p className="text-xs text-text-dim mt-0.5">{t('GPS route, pace, splits — walk, run or ride.')}</p>
        </div>
      </button>

      <BackgroundStepsCard
        status={live.background}
        countsInBackground={live.countsInBackground}
        onEnable={() => void live.enableBackgroundCounting()}
        onDisable={() => void live.disableBackgroundCounting()}
        onRequestNotifications={() => void live.requestNotifications()}
        onOpenBatterySettings={() => void live.openBatterySettings()}
      />

      {/* Horizon tabs */}
      <div className="flex rounded-xl bg-white/[0.05] p-1" role="tablist" aria-label={t('Time range')}>
        {HORIZONS.map((item) => {
          const selected = horizon === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => {
                void haptic('selection');
                setHorizon(item.id);
              }}
              className={cn(
                'relative flex-1 h-12 rounded-lg text-sm font-semibold transition-colors duration-200',
                selected ? 'text-bg' : 'text-text-dim',
              )}
            >
              {selected && <motion.span layoutId="steps-range" className="absolute inset-0 rounded-lg bg-accent" transition={SPRING.snap} />}
              <span className="relative block leading-none">{tDyn(item.label)}</span>
              <span className={cn('relative block text-[11px] mt-1 font-medium', selected ? 'text-bg/80' : 'text-text-mute')}>{tDyn(item.sub)}</span>
            </button>
          );
        })}
      </div>

      {/* Weekly 3D columns */}
      <section className="px-1 pt-2" aria-labelledby="week-heading">
        <div className="flex items-baseline justify-between gap-3 mb-1">
          <h2 id="week-heading" className="font-display text-base font-semibold text-white">
            {t('This week')}
          </h2>
          <span className="num text-[11px] text-text-dim tabular-nums">
            {t('avg {n}', { n: horizonTotals.average.toLocaleString() })}
          </span>
        </div>
        <Suspense fallback={<div className="h-44 liquid-skeleton rounded-[24px]" />}>
          <StepBars3D bars={bars} goal={stepGoal} />
        </Suspense>
        <p className="text-[11px] text-text-mute mt-2 leading-relaxed">
          {t('Gold line marks {n} steps. Lime bars cleared it.', { n: stepGoal.toLocaleString() })}
        </p>
      </section>

      {/* Horizon summary */}
      <section className="grid grid-cols-3 divide-x divide-white/[0.08] py-5 border-y border-white/[0.08]">
        <Metric icon={<Footprints size={14} />} value={horizonTotals.total.toLocaleString()} label={t('Total')} />
        <Metric icon={<TrendingUp size={14} />} value={horizonTotals.best.toLocaleString()} label={t('Best day')} />
        <Metric
          icon={<MapPin size={14} />}
          value={units.formatDistance(horizonTotals.total * KM_PER_STEP)}
          label={t('Distance')}
        />
      </section>

      {/* How the derived numbers are derived.
          Distance and calories are MODELLED from a step count, not measured.
          Stating the formula, the substituted numbers and the assumption is the
          difference between an estimate and a claim — and it is also the only
          way a user can tell why adding their weight changed the calories. */}
      <section className="border-t border-white/[0.08] px-1 pt-6 space-y-2" aria-labelledby="formula-heading">
        <div className="flex items-start gap-2">
          <Info size={14} className="text-accent shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-eyebrow text-accent">{t('Method')}</p>
            <h2 id="formula-heading" className="font-display text-base font-semibold text-white mt-0.5">
              {t('How these numbers are worked out')}
            </h2>
          </div>
        </div>

        {[
          explainDistance(live.steps, { heightCm: profile?.height, weightKg: profile?.weight }, units),
          explainCalories(live.steps, { heightCm: profile?.height, weightKg: profile?.weight }, units),
        ].map((item) => (
          <div key={item.label} className="border-b border-white/[0.08] py-4 last:border-b-0">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm font-semibold text-white">{item.label}</p>
              <span
                className={cn(
                  'text-[10px] uppercase tracking-[0.12em] shrink-0',
                  item.personalised ? 'text-accent' : 'text-text-mute',
                )}
              >
                {item.personalised ? t('Personalised') : t('Default')}
              </span>
            </div>
            <p className="num text-[11px] text-text-dim mt-2 leading-relaxed break-words">{item.formula}</p>
            <p className="num text-[11px] text-white mt-1.5 leading-relaxed break-words">{item.substituted}</p>
            <p className="text-[11px] text-text-mute mt-2 leading-relaxed">{item.assumption}</p>
          </div>
        ))}

        <p className="text-[11px] text-text-mute leading-relaxed">
          {t('Both are estimates derived from your step count.')}{' '}
          {live.source === 'health-connect'
            ? t('Your step count itself is measured by Health Connect.')
            : live.source === 'hardware-counter'
              ? t('Your step count itself is measured by this phone’s step-counter sensor.')
              : t('Your step count itself is measured.')}{' '}
          {t('Today: {distance} is {other}.', {
            distance: units.formatDistance(live.distanceKm),
            other: formatDistanceIn(live.distanceKm, { system: units.prefs.system === 'imperial' ? 'metric' : 'imperial' }),
          })}
        </p>
      </section>

      {/* Sensor diagnostic.
          "It isn't counting" and "it forgot my steps" have several distinct
          causes that look identical from outside: the listener never attached,
          the browser is not delivering devicemotion, events arrive but never
          clear the threshold, or they count fine and the Firestore mirror
          silently fails. `step_days` was empty on the server for an entire
          release without anything surfacing. These are the numbers that tell
          the difference. */}
      <section className="border-t border-white/[0.08] px-1 pt-6" aria-labelledby="diag-heading">
        <p className="text-eyebrow text-accent">{t('Sensor')}</p>
        <h2 id="diag-heading" className="font-display text-base font-semibold text-white mt-0.5">
          {t('What the sensor is doing')}
        </h2>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 mt-3">
          {[
            [t('Listening'), diag.listening ? t('yes') : t('NO')],
            [t('Motion events'), `${diag.samples}`],
            [t('Rate'), diag.hz > 0 ? `${diag.hz} Hz` : t('none')],
            [t('Last event'), diag.lastSampleAgoMs === null ? t('never') : t('{n}s ago', { n: Math.round(diag.lastSampleAgoMs / 1000) })],
            [t('Steps counted'), `${diag.steps}`],
            [t('Saving to cloud'), diag.syncing ? t('on') : t('OFF')],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-[10px] uppercase tracking-[0.12em] text-text-mute">{k}</dt>
              <dd className="num text-sm text-white tabular-nums truncate">{v}</dd>
            </div>
          ))}
        </dl>
        {syncError ? (
          <p className="num text-[10px] text-accent-2 mt-3 leading-relaxed break-words">
            {t('Save failed: {error}', { error: syncError })}
          </p>
        ) : null}
        {diag.samples === 0 ? (
          <p className="text-[11px] text-text-mute mt-3 leading-relaxed">
            {t('No motion events at all. This browser is not delivering them — a phone with the screen on and this tab open is required, and a desktop browser has no motion sensor.')}
          </p>
        ) : null}
      </section>

      <HealthNote about="steps" />

      {/* Next achievements */}
      <section className="border-t border-white/[0.08] px-1 pt-6 space-y-3" aria-labelledby="next-heading">
        <div>
          <p className="text-eyebrow text-accent">{t('Next up')}</p>
          <h2 id="next-heading" className="font-display text-base font-semibold text-white mt-0.5">
            {t('Closest unlocks')}
          </h2>
        </div>
        {upcoming.length === 0 ? (
          <p className="text-sm text-text-dim">{t('Start moving to line up your first badge.')}</p>
        ) : (
          <ul className="space-y-3">
            {upcoming.map(({ achievement, ratio, remaining }) => (
              <li key={achievement.id}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-medium text-white truncate">{tDyn(achievement.name)}</span>
                  <span className="num text-[11px] text-text-dim tabular-nums shrink-0">
                    {Math.round(ratio * 100)}%
                  </span>
                </div>
                <span className="mt-1.5 block h-1.5 rounded-full bg-white/[0.05] overflow-hidden">
                  <span
                    className="block h-full rounded-full bg-accent origin-left transition-transform duration-500"
                    style={{ transform: `scaleX(${Math.max(0.02, ratio)})` }}
                  />
                </span>
                <p className="text-[11px] text-text-mute mt-1">
                  {/* Distance goals are defined in km; shown in the person's units. */}
                  {achievement.unit === 'km'
                    ? t('{n} to go', { n: units.formatDistance(remaining) })
                    : t('{n} {unit} to go', { n: Math.round(remaining).toLocaleString(), unit: tDyn(achievement.unit) })}
                </p>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={() => {
            void haptic('light');
            navigate('/achievements');
          }}
          className="w-full h-11 rounded-2xl bg-white/[0.04] border border-white/[0.07] text-text-dim text-xs font-medium active:scale-[0.98] transition-transform"
        >
          {t('See all 52 achievements')}
        </button>
      </section>
    </div>
  );
};

export default Steps;
