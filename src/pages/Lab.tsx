/**
 * Biomechanics Lab.
 *
 * The screen that ties the RTK session state, the RTK Query cache and the 3D
 * viewport together. It is deep-linkable (`/lab?clip=deadlift`, or
 * `/lab?exercise=<library id>` for any of the 137 library exercises) so a push
 * notification, a coach message or a library entry can drop the athlete
 * straight into the movement being discussed.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, Dumbbell, Home as HomeIcon, Info, Loader2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { haptic } from '../lib/haptics';
import { t, tDyn } from '../i18n/i18n';
import { cn } from '../lib/utils';
import { Provider as ReduxProvider } from 'react-redux';

import { useAuth } from '../hooks/useAuth';
import { useUnits } from '../hooks/useUnits';
import { useToast } from '../hooks/useToast';

import { BiomechanicsViewport } from '../biomechanics/BiomechanicsViewport';
import { PremiumGate } from '../components/PremiumGate';
import { ActivationLegend } from '../biomechanics/components/ActivationLegend';
import { EquipmentPicker } from '../biomechanics/components/EquipmentPicker';
import { PhaseScrubber } from '../biomechanics/components/PhaseScrubber';
import { SetLogger } from '../biomechanics/components/SetLogger';
import { ViewControls } from '../biomechanics/components/ViewControls';
import {
  useGetAssetManifestQuery,
  useGetProgressionQuery,
  useLogSessionMutation,
  useRecordSetMutation,
} from '../biomechanics/fitnessApi';
import { exerciseClipId, getClip, getClipOrDefault } from '../biomechanics/motions';
import { selectCompletedSets, selectCurrentExercise, selectElapsedSec, selectSessionStatus } from '../biomechanics/selectors';
import { store as biomechanicsStore, useAppDispatch, useAppSelector } from '../biomechanics/store';
import { useBiomechanicsControls } from '../biomechanics/useBiomechanicsControls';
import { buildQueueEntry, exerciseQueued, exerciseSelected, queueReplaced, sessionFinished, sessionStarted } from '../biomechanics/workoutSlice';
import { homeQueue, loadPlace, parsePlace, PLACE_EQUIPMENT, savePlace, type TrainingPlace } from '../biomechanics/places';

/**
 * A translated sentence with some values emphasised: `{name}` placeholders in
 * the (already translated) template are replaced by the given nodes, so the
 * translator sees the whole sentence and the styling survives.
 */
const emphasise = (template: string, values: Record<string, React.ReactNode>): React.ReactNode[] =>
  template.split(/\{(\w+)\}/).map((part, i) =>
    i % 2 === 1 ? <React.Fragment key={i}>{part in values ? values[part] : `{${part}}`}</React.Fragment> : part,
  );

const LabInner: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const units = useUnits();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const controls = useBiomechanicsControls();
  const status = useAppSelector(selectSessionStatus);
  const exercise = useAppSelector(selectCurrentExercise);
  const completedSets = useAppSelector(selectCompletedSets);
  const elapsedSec = useAppSelector(selectElapsedSec);

  const { data: manifest, isLoading: manifestLoading, isError: manifestError, refetch } = useGetAssetManifestQuery();
  const [recordSet] = useRecordSetMutation();
  const [logSession, { isLoading: saving }] = useLogSessionMutation();

  const requestedClip = searchParams.get('clip');
  const requestedExercise = searchParams.get('exercise');
  const sessionQueue = useAppSelector((state) => state.workout.queue);

  // Gym or Home: a ?place= deep link wins, then the last choice on this device.
  const [place, setPlace] = useState<TrainingPlace>(() => parsePlace(searchParams.get('place')) ?? loadPlace());

  const gymQueue = useMemo(() => {
    if (!manifest) return [];
    return manifest.clips.map((clip) =>
      buildQueueEntry({
        exerciseId: clip.id,
        name: clip.name,
        clipId: clip.id,
        targetSets: 3,
        targetReps: clip.posture === 'supine' ? 8 : 6,
        targetWeightKg: clip.id === 'deadlift' ? 100 : clip.id === 'squats' ? 80 : 50,
      }),
    );
  }, [manifest]);
  const homeSet = useMemo(() => homeQueue(), []);
  const queue = place === 'home' ? homeSet : gymQueue;

  // Open a session as soon as the manifest lands, so the viewport always has a
  // clip and the telemetry accumulators always have somewhere to go.
  useEffect(() => {
    if (queue.length === 0 || status !== 'idle') return;
    dispatch(sessionStarted({ workoutType: 'Strength', queue, equipment: PLACE_EQUIPMENT[place] }));
  }, [queue, status, place, dispatch]);

  // The store outlives this screen, so a session opened on the other place's set
  // (or a ?place= link into a running session) is switched over, keeping its sets.
  useEffect(() => {
    if (status === 'idle' || queue.length === 0 || sessionQueue.length === 0) return;
    if (sessionQueue.some((item) => item.exerciseId === queue[0].exerciseId && item.clipId === queue[0].clipId)) return;
    dispatch(queueReplaced({ queue, equipment: PLACE_EQUIPMENT[place] }));
  }, [status, queue, sessionQueue, place, dispatch]);

  const handlePlace = useCallback(
    (next: TrainingPlace) => {
      if (next === place) return;
      haptic('selection');
      setPlace(next);
      savePlace(next);
      const params = new URLSearchParams(searchParams);
      params.set('place', next);
      params.delete('clip');
      params.delete('exercise');
      setSearchParams(params, { replace: true });
    },
    [place, searchParams, setSearchParams],
  );

  // Honour a deep link once the queue exists.
  useEffect(() => {
    if (!requestedClip || sessionQueue.length === 0 || requestedExercise) return;
    const index = sessionQueue.findIndex((item) => item.clipId === requestedClip);
    if (index >= 0 && index !== sessionQueue.findIndex((item) => item.exerciseId === exercise?.exerciseId)) {
      dispatch(exerciseSelected(index));
    }
  }, [requestedClip, requestedExercise, sessionQueue, exercise?.exerciseId, dispatch]);

  // "See it in 3D" from the library: queue that exercise's generated demo and select it.
  useEffect(() => {
    if (!requestedExercise || status === 'idle' || sessionQueue.length === 0) return;
    if (exercise?.exerciseId === requestedExercise) return;
    const clip = getClip(exerciseClipId(requestedExercise));
    if (!clip) return;
    dispatch(
      exerciseQueued(
        buildQueueEntry({ exerciseId: requestedExercise, name: clip.name, clipId: clip.id, targetSets: 3, targetReps: 10, targetWeightKg: 0 }),
      ),
    );
  }, [requestedExercise, status, sessionQueue.length, exercise?.exerciseId, dispatch]);

  const progressionArgs = useMemo(
    () => ({ userId: profile?.uid ?? '', exerciseId: exercise?.exerciseId ?? '' }),
    [profile?.uid, exercise?.exerciseId],
  );
  const { data: progression } = useGetProgressionQuery(progressionArgs, {
    skip: !profile?.uid || !exercise?.exerciseId,
  });

  const handleSelect = useCallback(
    (index: number) => {
      haptic('selection');
      dispatch(exerciseSelected(index));
      const clipId = sessionQueue[index]?.clipId;
      if (clipId) {
        const next = new URLSearchParams(searchParams);
        next.set('clip', clipId);
        next.delete('exercise');
        setSearchParams(next, { replace: true });
      }
    },
    [dispatch, sessionQueue, searchParams, setSearchParams],
  );

  const handleSetLogged = useCallback(
    (payload: { weightKg: number; rpe: number; reps: number }) => {
      if (!profile?.uid || !exercise) return;
      // Fire and forget: the optimistic cache update has already moved the UI,
      // and `recordSet` rolls itself back if the write genuinely fails.
      void recordSet({
        userId: profile.uid,
        exerciseId: exercise.exerciseId,
        reps: payload.reps,
        weightKg: payload.weightKg,
        rpe: payload.rpe,
      });
    },
    [profile?.uid, exercise, recordSet],
  );

  const handleFinish = useCallback(async () => {
    if (!profile?.uid) {
      showToast(t('Sign in to save this session'), 'info');
      return;
    }
    if (completedSets.length === 0) {
      showToast(t('Log at least one set first'), 'info');
      return;
    }
    haptic('success');
    const volumeKg = completedSets.reduce((total, set) => total + set.weightKg * set.reps, 0);
    try {
      await logSession({
        userId: profile.uid,
        workoutType: 'Strength',
        durationMin: Math.max(1, Math.round(elapsedSec / 60)),
        // Rough MET-equivalent: strength work at ~5 MET against body weight.
        caloriesBurned: Math.round(5 * (profile.weight || 70) * (elapsedSec / 3600)),
        sets: completedSets,
        notes: `Biomechanics Lab · ${Math.round(volumeKg)} kg total volume`,
      }).unwrap();
      dispatch(sessionFinished());
      showToast(t('Session saved'));
      navigate('/');
    } catch {
      // logWorkout queues offline internally, so a rejection here means the
      // write genuinely could not be accepted — say so instead of pretending.
      showToast(t('Could not save the session — it will retry when you are back online'), 'error');
    }
  }, [profile, completedSets, elapsedSec, logSession, dispatch, showToast, navigate]);

  if (manifestLoading) {
    return (
      <div className="pb-28 pt-4 px-4">
        <div className="glass h-[46vh] flex items-center justify-center gap-2">
          <Loader2 size={18} className="animate-spin text-accent" aria-hidden="true" />
          <span className="text-sm text-text-dim">{t('Loading movement library…')}</span>
        </div>
      </div>
    );
  }

  if (manifestError || !manifest) {
    return (
      <div className="pb-28 pt-4 px-4">
        <div className="glass p-6 text-center space-y-3">
          <h1 className="font-display text-xl font-semibold text-white">{t('Movement library unavailable')}</h1>
          <p className="text-sm text-text-dim">{t('The 3D movement manifest failed to load.')}</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="h-11 px-5 rounded-xl bg-white/[0.06] text-white text-sm font-medium"
          >
            {t('Try again')}
          </button>
        </div>
      </div>
    );
  }

  const activeIndex = sessionQueue.findIndex((item) => item.exerciseId === exercise?.exerciseId);
  const activeClip = getClipOrDefault(exercise?.clipId ?? null);

  return (
    <div className="pb-28 pt-4 px-4 space-y-4">
      {/* Header */}
      <div className="flex items-start gap-3 pt-2">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label={t('Go back')}
          className="w-11 h-11 -ml-1 rounded-xl flex items-center justify-center text-text-dim active:scale-95 transition-transform"
        >
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <div className="flex-1 min-w-0">
          <p className="text-eyebrow text-accent">{t('Biomechanics Lab')}</p>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight leading-tight mt-1 truncate">
            {activeClip.name}
          </h1>
        </div>
      </div>

      {activeClip.simplified ? (
        <div className="glass px-4 py-3 flex items-start gap-2.5" role="note" data-testid="simplified-demo">
          <Info size={15} className="text-accent-3 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-xs text-text-dim leading-relaxed">
            <span className="text-white font-semibold">{t('Simplified demo.')}</span> {tDyn(activeClip.simplifiedNote)}
          </p>
        </div>
      ) : null}

      {/* Gym or Home */}
      <div className="glass p-1 grid grid-cols-2 gap-1" role="radiogroup" aria-label={t('Where are you training?')} data-testid="place-picker">
        {([
          ['gym', t('Gym'), Dumbbell],
          ['home', t('Home'), HomeIcon],
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={place === id}
            onClick={() => handlePlace(id)}
            className={cn(
              'h-11 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors duration-150 active:scale-[0.97]',
              place === id ? 'bg-accent/10 text-accent' : 'text-text-dim',
            )}
          >
            <Icon size={16} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {/* Movement picker */}
      <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1" role="tablist" aria-label={t('Movement')}>
        {sessionQueue.map((item, index) => {
          const selected = index === activeIndex;
          return (
            <button
              key={item.exerciseId}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => handleSelect(index)}
              className={cn(
                'shrink-0 h-11 px-4 rounded-xl border text-sm font-medium transition-colors duration-150 active:scale-[0.97]',
                selected ? 'bg-accent/10 border-accent/30 text-accent' : 'bg-white/[0.02] border-white/[0.06] text-text-dim',
              )}
            >
              {item.name}
            </button>
          );
        })}
      </div>

      {/* Viewport — Pro. The lab is the clearest "look what this does"
          moment in the app, so it is blurred rather than hidden. */}
      <PremiumGate feature="biomechanics-lab">
        <div className="h-[46vh] min-h-[300px] max-h-[440px]">
          <BiomechanicsViewport />
        </div>
      </PremiumGate>

      <PhaseScrubber controls={controls} />

      <SetLogger onSetLogged={handleSetLogged} />

      {progression?.known ? (
        <div className="glass p-4 flex items-start gap-3">
          <Info size={17} className="text-accent-3 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-sm text-text-dim leading-relaxed">
            {emphasise(
              progression.trend === 'up'
                ? t('Based on your history, FitFlow suggests {load} for {reps} reps — you are trending up.')
                : progression.trend === 'down'
                  ? t('Based on your history, FitFlow suggests {load} for {reps} reps — back off slightly this week.')
                  : t('Based on your history, FitFlow suggests {load} for {reps} reps.'),
              {
                load: (<span className="num text-white font-semibold tabular-nums">{units.formatLoad(progression.suggestedWeight)}</span>),
                reps: (<span className="num text-white font-semibold tabular-nums">{progression.suggestedReps}</span>),
              },
            )}
          </p>
        </div>
      ) : null}

      <ActivationLegend />

      <EquipmentPicker />

      <ViewControls controls={controls} />

      <button
        type="button"
        onClick={handleFinish}
        disabled={saving || completedSets.length === 0}
        className="w-full h-14 rounded-2xl bg-accent text-bg font-semibold text-base inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-40 disabled:active:scale-100"
      >
        {saving ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
        {saving
          ? t('Saving…')
          : completedSets.length === 1
            ? t('Finish session (1 set)')
            : t('Finish session ({n} sets)', { n: completedSets.length })}
      </button>
    </div>
  );
};

/**
 * The Redux Provider is mounted here rather than at the app root on purpose.
 *
 * Redux Toolkit plus react-redux costs about 31 kB gzipped, and nothing outside
 * this route reads the store — putting the Provider at the root would tax every
 * cold start on a phone for a feature most sessions never open. The store
 * itself is a module-level singleton, so session state, the RTK Query cache and
 * the telemetry accumulators all survive navigating away and back; only the
 * subscription boundary is scoped. Any other screen that wants the live session
 * wraps itself the same way, and shares the same store instance.
 */
export const Lab: React.FC = () => (
  <ReduxProvider store={biomechanicsStore}>
    <LabInner />
  </ReduxProvider>
);

export default Lab;
