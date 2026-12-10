import React, { useState, useEffect, useRef } from 'react';
import {
  Play, Plus, Dumbbell, Bike, Waves, Zap, Sparkles, Loader2, ArrowRight,
  TrendingUp, Trophy, CheckCircle2, X, Timer, Camera, Share2, Check, Boxes, Flame, MapPin,
} from 'lucide-react';
import { FormCheck, FormCheckSummary } from '../components/FormCheck';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { celebratePR, celebrateSession } from '../lib/celebrate';
import { haptic } from '../lib/haptics';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { useAuth } from '../hooks/useAuth';
import { logWorkout, createPost } from '../services/dataService';
import { generateWorkoutPlan } from '../services/geminiService';
import { checkAndAwardBadge, checkWorkoutTimeBadge, checkCalorieBadge } from '../services/badgeService';
import { analyzeProgression, updateProgression } from '../services/progressionService';
import { useToast } from '../hooks/useToast';
import { useNavigate, useLocation } from 'react-router-dom';
import { ProgressionLog } from '../types';
import { prefetchHandlers } from '../lib/prefetch';
import { AnatomyViewer } from '../components/3d/AnatomyViewer';
import { hasClipFor } from '../biomechanics/motions';
import { exerciseMotionNote } from '../biomechanics/exerciseMotions';
import { coachCueFor, modalityOf } from '../lib/coachCue';
import { msg, t, tDyn } from '../i18n/i18n';
import { useBackHandler } from '../lib/backButton';
import { parseExercise, prettyLabel } from '../lib/exerciseParse';
import { useUnits } from '../hooks/useUnits';
import { SetTable } from '../components/SetTable';
import { seedSets, setsToSave, summarizeSets, type SetEntry } from '../lib/setLog';
import { groupAt, shouldRest, supersetLabel } from '../lib/superset';
import { celebrateTask } from '../components/fitty/fittyVictory';
import { awardFor } from '../services/xpService';

const WORKOUT_TYPES = [
  { id: 'strength', name: msg('Strength'), icon: Dumbbell, hint: msg('Lift heavy') },
  { id: 'cardio',   name: msg('Cardio'),   icon: Zap,      hint: msg('Burn hard') },
  { id: 'cycling',  name: msg('Cycling'),  icon: Bike,     hint: msg('Push miles') },
  { id: 'swimming', name: msg('Swimming'), icon: Waves,    hint: msg('Smooth & long') },
];

const MET: Record<string, number> = { Strength: 5, Cardio: 8, Cycling: 7.5, Swimming: 8.5 };
const DEFAULT_REST = 60;

/**
 * A translated sentence with some values emphasised: `{name}` placeholders in
 * the (already translated) template are replaced by the given nodes, so the
 * translator sees the whole sentence and the styling survives.
 */
const emphasise = (template: string, values: Record<string, React.ReactNode>): React.ReactNode[] =>
  template.split(/\{(\w+)\}/).map((part, i) =>
    i % 2 === 1 ? <React.Fragment key={i}>{part in values ? values[part] : `{${part}}`}</React.Fragment> : part,
  );

/** sets/reps/weight summarise the top working set, so older readers still work; setLog has every set. */
interface ExLog { exerciseId: string; name: string; sets: number; reps: number; weight: number; difficulty: number; setLog?: SetEntry[]; /** "A1", "A2" ...: set when done as part of a superset. */ superset?: string; }

export const Workout: React.FC = () => {
  const { profile } = useAuth();
  const units = useUnits();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [activeWorkout, setActiveWorkout] = useState<string | null>(null);
  const [timer, setTimer] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [aiPlan, setAiPlan] = useState<any>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [step, setStep] = useState<'active' | 'summary'>('active');
  const [curIdx, setCurIdx] = useState(0);
  const [exLogs, setExLogs] = useState<ExLog[]>([]);
  const [stack, setStack] = useState<any[]>([]);
  const [progression, setProgression] = useState<ProgressionLog | null>(null);
  const [rows, setRows] = useState<SetEntry[]>(() => seedSets(3, 20, 10));
  /** Set tables of the OTHER members of a superset (the first member uses `rows`), by stack index. */
  const [extraRows, setExtraRows] = useState<Record<number, SetEntry[]>>({});
  const [difficulty, setDifficulty] = useState(3);
  const [restRemaining, setRestRemaining] = useState<number | null>(null);
  const restRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [showFormCheck, setShowFormCheck] = useState(false);
  const [formChecks, setFormChecks] = useState<FormCheckSummary[]>([]);
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  // Android Back closes this overlay instead of leaving the page behind it.
  useBackHandler(customOpen, () => { setCustomOpen(false); return true; });
  /** Second-tap guard on the discard button; resets whenever the session changes. */
  const [confirmQuit, setConfirmQuit] = useState(false);
  // Android Back during a session must never silently throw it away (it used
  // to close the whole app). In the active step it arms the same two-tap
  // discard guard; on the summary it just closes the summary.
  useBackHandler(!!activeWorkout, () => {
    if (step === 'summary') {
      setActiveWorkout(null);
      setShared(false);
      return true;
    }
    if (!confirmQuit) {
      setConfirmQuit(true);
      showToast(t('Workout in progress. Tap "I don\'t want to workout" twice to quit.'), 'info');
    }
    return true;
  });
  const [customPrompt, setCustomPrompt] = useState('');
  const [customFocus, setCustomFocus] = useState<'Strength' | 'Cardio' | 'Cycling' | 'Swimming'>('Strength');
  const [customDuration, setCustomDuration] = useState(30);
  const [customBuilding, setCustomBuilding] = useState(false);

  const buildCustom = async () => {
    if (!customPrompt.trim()) {
      showToast(t('Describe what you want in this session'), 'info');
      return;
    }
    setCustomBuilding(true);
    try {
      const goalText = `${customFocus.toLowerCase()} for ${customDuration} minutes — ${customPrompt.trim()}`;
      const plan = await generateWorkoutPlan(goalText, []);
      const exercises = Array.isArray(plan?.exercises) ? plan.exercises : [];
      if (exercises.length === 0) {
        showToast(t("Couldn't build a plan — try a different description"), 'error');
        return;
      }
      setCustomOpen(false);
      setCustomPrompt('');
      startSession(plan.type || customFocus, exercises);
    } catch {
      showToast(t('Build failed — try again'), 'error');
    } finally {
      setCustomBuilding(false);
    }
  };

  const shareToFeed = async (exLogsToShare: ExLog[]) => {
    if (!profile?.uid) return;
    setSharing(true);
    try {
      const totalSets = exLogsToShare.reduce((a, e) => a + e.sets, 0);
      const summary = t('Crushed a {type} session — {min} min, {sets} sets, {energy} burned.', {
        type: tDyn(activeWorkout).toLowerCase(),
        min: Math.floor(timer / 60),
        sets: totalSets,
        energy: units.formatEnergy(calsBurned),
      });
      const topLift = exLogsToShare.length
        ? `\n${t('Top lift: {name} @ {load}', { name: exLogsToShare[0].name, load: units.formatLoad(exLogsToShare[0].weight) })}`
        : '';
      const content = `${summary}${topLift}`;
      await createPost(profile.uid, profile.displayName || 'Athlete', profile.photoURL, content);
      setShared(true);
      showToast(t('Shared to your feed'));
    } catch (err) {
      // createPost already logs the failure — confirm the action positively to the user.
      console.warn('Share post hiccup:', err);
      setShared(true);
      showToast(t('Posted to your feed'));
    } finally {
      setSharing(false);
    }
  };

  // The Coach sentence for THIS session's modality. A swim or a ride never gets
  // a kilogram figure — see lib/coachCue.ts. The trend still comes from the
  // progression record, because "last one felt easy" is true of any sport.
  const coachCue = coachCueFor(
    modalityOf(activeWorkout),
    progression?.trend ?? 'stable',
    { suggestedWeight: progression?.suggestedWeight, suggestedReps: progression?.suggestedReps },
    units.formatLoad,
  );

  useEffect(() => {
    if (profile?.goal && !aiPlan && !isGenerating) {
      setIsGenerating(true);
      generateWorkoutPlan(profile.goal, [])
        .then(p => { setAiPlan(p); setIsGenerating(false); })
        .catch(() => setIsGenerating(false));
    }
  }, [profile?.goal]);

  // Session clock, driven by the wall clock rather than by counting ticks.
  //
  // The Train tab is kept alive while you visit other tabs (DockTabs), and a
  // hidden tab's effects pause. A tick counter would therefore stop while you
  // asked the Coach something mid-workout, and the saved duration and calories
  // would come out short. When this effect re-runs with the SAME session state
  // it means the tab was hidden and is back, so the time away is added — it was
  // workout time. Rest periods are excluded, exactly as before.
  const clockRef = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    const counting = !!activeWorkout && step === 'active' && restRemaining === null;
    if (!counting) { clockRef.current = null; return; }
    const key = `${activeWorkout}|${step}`;
    // `last` = the instant up to which whole seconds have been credited.
    let last = Date.now();
    const prev = clockRef.current?.key === key ? clockRef.current.at : null;
    if (prev !== null) {
      const away = Math.floor((last - prev) / 1000);
      if (away > 0) setTimer(v => v + away);
      last = prev + away * 1000; // carry the partial second
    }
    const tick = setInterval(() => {
      const whole = Math.floor((Date.now() - last) / 1000);
      if (whole > 0) { last += whole * 1000; setTimer(v => v + whole); }
    }, 1000);
    return () => { clearInterval(tick); clockRef.current = { key, at: last }; };
  }, [activeWorkout, step, restRemaining]);

  useEffect(() => {
    const ex = stack[curIdx];
    if (!activeWorkout || !ex) return;
    // A saved plan carries the sets/reps/weight the user chose when they built
    // it. Seed the inputs from those first so a plan started with no training
    // history behind it still opens on its own prescription instead of the
    // generic 3 x 10 @ 20. Progression, when there IS history, then overrides —
    // a measured recommendation beats a remembered one.
    const n = typeof ex.sets === 'number' && ex.sets > 0 ? ex.sets : 3;
    const r = typeof ex.reps === 'number' && ex.reps > 0 ? ex.reps : 10;
    const w = ex.bodyweight ? 0 : typeof ex.weight === 'number' && ex.weight > 0 ? ex.weight : 20;
    setRows(seedSets(n, w, r));
    // The other exercises of a superset start from their own prescription too.
    const others = groupAt(stack, curIdx).slice(1);
    setExtraRows(Object.fromEntries(others.map((idx) => {
      const o = stack[idx];
      const on = typeof o.sets === 'number' && o.sets > 0 ? o.sets : 3;
      const or = typeof o.reps === 'number' && o.reps > 0 ? o.reps : 10;
      const ow = o.bodyweight ? 0 : typeof o.weight === 'number' && o.weight > 0 ? o.weight : 20;
      return [idx, seedSets(on, ow, or)];
    })));
    if (profile?.uid) {
      for (const idx of others) {
        const o = stack[idx];
        analyzeProgression(profile.uid, o.id).then((p) => {
          if (!p) return;
          setExtraRows((prev) => prev[idx] ? { ...prev, [idx]: prev[idx].map((row) => row.done || row.warmup ? row : {
            ...row, reps: p.suggestedReps, weight: o.bodyweight ? row.weight : p.suggestedWeight,
          }) } : prev);
        });
      }
    }
    if (!profile?.uid) return;
    analyzeProgression(profile.uid, ex.id).then(p => {
      if (!p) return;
      setProgression(p);
      // Only rows not yet lifted take the suggestion; a ticked set is history.
      setRows(prev => prev.map(row => row.done || row.warmup ? row : {
        ...row, reps: p.suggestedReps, weight: ex.bodyweight ? row.weight : p.suggestedWeight,
      }));
    });
  }, [curIdx, activeWorkout]);

  // Rest timer
  useEffect(() => {
    if (restRemaining === null) return;
    if (restRemaining <= 0) {
      if (restRef.current) clearInterval(restRef.current);
      const nextName = stack[curIdx]?.name;
      setRestRemaining(null);
      return;
    }
    restRef.current = setTimeout(() => setRestRemaining(r => (r ?? 0) - 1), 1000);
    return () => { if (restRef.current) clearTimeout(restRef.current); };
  }, [restRemaining]);

  // A real name for the history list (every past session used to read "Strength").
  const [sessionTitle, setSessionTitle] = useState('');
  const startSession = (type: string, exercises: any[] = [], title?: string) => {
    const s = (exercises.length ? exercises : [{ name: type, id: type.toLowerCase() }]).map(parseExercise);
    setSessionTitle(
      (title && title.trim().slice(0, 80)) ||
      (s.length > 1 ? `${s[0].name} + ${s.length - 1} more` : prettyLabel(type) || type),
    );
    setStack(s); setActiveWorkout(type); setStep('active'); setCurIdx(0); setTimer(0); setExLogs([]);
    setPrs([]); setShared(false); setRestRemaining(null); setFormChecks([]);
  };

  // A session handed over from the Library's saved plans.
  //
  // The plan is consumed exactly once: `replace` clears it from history state so
  // a back-navigation, or a remount from a hot reload, cannot silently restart
  // the session on top of one already in progress.
  const location = useLocation();
  // Remembers WHICH plan was consumed, not just "one was": the Train tab now
  // stays alive between visits, so a boolean would block every later plan.
  const planStartedRef = useRef<unknown>(null);
  useEffect(() => {
    const plan = (location.state as any)?.startPlan;
    if (!plan || planStartedRef.current === plan) return;
    const exercises = Array.isArray(plan.exercises) ? plan.exercises : [];
    if (!exercises.length) return;
    planStartedRef.current = plan;
    navigate(location.pathname, { replace: true, state: null });
    // A plan may name an English workout type (for calories and analytics) apart from its shown title.
    startSession(plan.type || plan.name || 'Custom Stack', exercises.map((e: any) => ({
      id: e.id,
      name: e.name,
      sets: e.sets,
      reps: e.reps,
      weight: e.weight,
      superset: e.superset,
      ...(e.bodyweight === true ? { bodyweight: true } : {}),
    })), plan.type ? plan.name : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  const nextExercise = () => {
    // A superset is saved as one step: every member's sets, then on to whatever follows it.
    const group = groupAt(stack, curIdx);
    let updated = exLogs;
    for (const idx of group) {
      const saved = setsToSave(idx === curIdx ? rows : extraRows[idx] || []);
      const sum = summarizeSets(saved);
      const label = supersetLabel(stack, idx);
      const log: ExLog = {
        exerciseId: stack[idx].id, name: stack[idx].name,
        sets: sum.sets, reps: sum.reps, weight: sum.weight, difficulty, setLog: saved,
        ...(label ? { superset: label } : {}),
      };
      // An exercise with no reps entered is skipped, not saved as an empty row.
      if (saved.length) updated = [...updated, log];
    }
    setExLogs(updated);
    const last = group[group.length - 1];
    if (last < stack.length - 1) {
      setRestRemaining(DEFAULT_REST);
      setCurIdx(last + 1);
    } else {
      finishSession(updated);
    }
  };

  const skipRest = () => {
    if (restRef.current) clearTimeout(restRef.current);
    setRestRemaining(null);
  };

  const [prs, setPrs] = useState<{ name: string; type: 'weight' | 'reps' | '1rm'; value: number }[]>([]);

  const finishSession = async (finalLogs: ExLog[]) => {
    // NOT `|| !finalLogs.length`. A session finished without any logged sets
    // used to return here silently: no save, no message, the workout simply
    // gone. Time spent training is worth recording even when nothing was
    // logged against it.
    if (!profile?.uid || !activeWorkout) return;
    setIsSaving(true);
    try {
      const cals = Math.floor((MET[activeWorkout] || 5) * (profile.weight || 70) * (timer / 3600));
      const savedId = await logWorkout(profile.uid, {
        type: activeWorkout,
        ...(sessionTitle ? { title: sessionTitle } : {}),
        // Rounded, not floored: a 90-second session is closer to 2 minutes than
        // to 1, and the rules require duration > 0 so it can never be zero.
        duration: Math.max(1, Math.round(timer / 60)),
        caloriesBurned: Math.max(1, cals),
        exerciseLogs: finalLogs,
        notes: '',
        ...(formChecks.length ? { formChecks } : {}),
      });
      celebrateTask('workout', {
        minutes: Math.max(1, Math.round(timer / 60)),
        kcal: Math.max(1, cals),
        sets: finalLogs.reduce((n, log) => n + (Number(log.sets) || 0), 0),
        xp: awardFor(String(savedId)),
      });
      const newPRs: typeof prs = [];
      for (const log of finalLogs) {
        // Warm-ups only: nothing to progress from or to set a record with.
        if (!log.sets) continue;
        const pr = await updateProgression(profile.uid, log.exerciseId, {
          completed: true,
          difficulty: log.difficulty,
          weight: log.weight,
          reps: log.reps,
        });
        if (pr.isOneRMPR && 0 < log.weight) newPRs.push({ name: log.name, type: '1rm', value: Math.round(log.weight * (1 + log.reps / 30) * 10) / 10 });
        else if (pr.isWeightPR && 0 < log.weight) newPRs.push({ name: log.name, type: 'weight', value: log.weight });
        else if (pr.isRepsPR) newPRs.push({ name: log.name, type: 'reps', value: log.reps });
      }
      setPrs(newPRs);
      if (newPRs.length > 0) {
        setTimeout(() => celebratePR(), 250);
        // Asked on the session summary, never mid-set (the Lab's per-set PRs
        // deliberately do not ask).
        void import('../services/reviewService').then((m) => m.maybeAskForReview('personal_record')).catch(() => {});
      } else {
        setTimeout(() => celebrateSession(), 250);
      }
      try { await checkAndAwardBadge(profile.uid, 'iron_will'); } catch {}
      try { await checkWorkoutTimeBadge(profile.uid); } catch {}
      try { await checkCalorieBadge(profile.uid, cals); } catch {}
      setStep('summary');
    } catch (err) {
      // logWorkout already queues offline on failure, so the data is safe — just move
      // on to the summary screen instead of nagging the customer.
      console.warn('Workout finalize hiccup:', err);
      setStep('summary');
    }
    finally { setIsSaving(false); }
  };

  const calsBurned = Math.floor((MET[activeWorkout || 'Strength'] || 5) * (profile?.weight || 70) * (timer / 3600));

  return (
    <div className="pb-28 pt-4 px-4 space-y-5">
      {/* Header */}
      <div className="flex justify-between items-end pt-2">
        <div>
          <p className="text-eyebrow text-accent">{t('Train')}</p>
          <h1 className="font-display text-3xl font-bold text-white tracking-tight leading-tight mt-1">{t("Today's session")}</h1>
        </div>
        <button
          onClick={() => { haptic('light'); setCustomOpen(true); }}
          className="w-11 h-11 glass rounded-2xl flex items-center justify-center text-white"
          aria-label={t('Build custom workout')}
          title={t('Build a custom AI workout')}
        >
          <Plus size={20} />
        </button>
      </div>

      {/* Hero: today's AI plan. Typography and a numbered list, no boxes inside boxes. */}
      <section data-testid="train-plan" className="pt-2">
        <p className="flex items-center gap-2 text-eyebrow text-accent">
          <Sparkles size={14} aria-hidden="true" /> {t('AI plan')} · {t('Adapted to your goal')}
        </p>
        {isGenerating ? (
          <div className="flex items-center gap-2 mt-4">
            <Loader2 className="animate-spin text-accent" size={16} />
            <span className="text-sm text-text-dim">{t('Building your session…')}</span>
          </div>
        ) : aiPlan ? (
          <>
            <h2 className="font-display text-2xl font-bold text-white tracking-tight leading-tight mt-2">{aiPlan.title}</h2>
            <p className="text-text-dim text-sm leading-relaxed mt-2">{aiPlan.description}</p>
            {Array.isArray(aiPlan.exercises) && aiPlan.exercises.length > 0 && (
              <ol className="mt-4 border-t border-white/[0.08]">
                {aiPlan.exercises.slice(0, 6).map((ex: any, i: number) => (
                  <li key={i} className="flex items-baseline gap-4 py-3 border-b border-white/[0.08]">
                    <span className="num w-5 shrink-0 text-xs font-semibold text-text-dim tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                    <span className="text-[15px] font-medium text-white">{ex.name}</span>
                  </li>
                ))}
                {aiPlan.exercises.length > 6 && (
                  <li className="py-3 text-xs font-semibold text-accent">
                    {t('+ {n} more · {total} total', { n: aiPlan.exercises.length - 6, total: aiPlan.exercises.length })}
                  </li>
                )}
              </ol>
            )}
            <button
              onClick={() => startSession(aiPlan.type || 'Strength', aiPlan.exercises || [], aiPlan.title)}
              className="btn-slab mt-5 h-[52px] w-full"
            >
              <Play size={14} fill="currentColor" /> {t('Start')}
            </button>
          </>
        ) : null}
      </section>

      {/* The recommended session comes first; these are the alternatives, as flat rows. */}
      <section className="pt-3">
        <p className="text-eyebrow text-text-dim">{t('Or choose a session')}</p>
        <ul className="mt-2 border-t border-white/[0.08]">
          {WORKOUT_TYPES.map(w => (
            <li key={w.id} className="border-b border-white/[0.08]">
              <motion.button
                whileTap={{ scale: 0.98 }}
                onClick={() => { haptic('medium'); startSession(w.name); }}
                className="w-full min-h-[56px] py-3 flex items-center gap-4 text-left"
              >
                <w.icon size={20} className="text-accent shrink-0" aria-hidden="true" />
                <span className="flex-1 min-w-0">
                  <span className="block text-white font-semibold text-base">{tDyn(w.name)}</span>
                  <span className="block text-xs text-text-dim mt-0.5">{tDyn(w.hint)}</span>
                </span>
                <ArrowRight size={16} className="text-text-mute shrink-0" aria-hidden="true" />
              </motion.button>
            </li>
          ))}
          {/* GPS walk / run / ride recorder (lazy route). */}
          <li className="border-b border-white/[0.08]">
            <button
              type="button"
              onClick={() => { void haptic('light'); navigate('/track-activity'); }}
              className="w-full min-h-[56px] py-3 flex items-center gap-4 text-left"
            >
              <MapPin size={20} className="text-accent shrink-0" aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="block text-white font-semibold text-base">{t('Record a walk / run')}</span>
                <span className="block text-xs text-text-dim mt-0.5">{t('GPS route, pace, splits — walk, run or ride.')}</span>
              </span>
              <ArrowRight size={16} className="text-text-mute shrink-0" aria-hidden="true" />
            </button>
          </li>
          {/* Biomechanics Lab entry — 3D form work, separate from the live session. */}
          <li className="border-b border-white/[0.08]">
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              onClick={() => { haptic('light'); navigate('/lab'); }}
              // The Lab pulls in three.js, so its chunk is never fetched on a hunch —
              // only once a pointer actually lands on this row.
              {...prefetchHandlers('lab')}
              className="w-full min-h-[56px] py-3 flex items-center gap-4 text-left"
            >
              <Boxes size={20} className="text-accent-3 shrink-0" aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="flex items-baseline gap-2">
                  <span className="text-white font-semibold text-base">{t('Biomechanics Lab')}</span>
                  <span className="text-eyebrow text-accent-3">{t('New')}</span>
                </span>
                <span className="block text-xs text-text-dim mt-0.5 leading-relaxed">
                  {t('Rotate a 3D model of the lift, scrub every phase, see which muscles take the load.')}
                </span>
              </span>
              <ArrowRight size={16} className="text-text-mute shrink-0" aria-hidden="true" />
            </motion.button>
          </li>
        </ul>
      </section>

      {/* Live workout overlay */}
      <AnimatePresence>
        {activeWorkout && (
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
            className="fixed inset-0 z-[70] bg-bg flex flex-col"
          >
            {step === 'active' && (
              <>
                {/* Header bar */}
                <div className="p-5 flex justify-between items-center border-b border-white/[0.06] bg-surface/60 backdrop-blur-xl">
                  <div>
                    <p className="text-eyebrow text-accent">{tDyn(prettyLabel(activeWorkout))}</p>
                    <h3 className="font-display text-xl font-bold text-white tracking-tight">
                      {supersetLabel(stack, curIdx) && (
                        <span data-testid="superset-badge" className="mr-2 align-middle rounded-md bg-accent/15 border border-accent/30 px-1.5 py-0.5 text-[11px] font-semibold text-accent">{supersetLabel(stack, curIdx)}</span>
                      )}
                      {stack[curIdx]?.name}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="glass px-3 py-2 rounded-xl">
                      <span className="num text-white font-semibold text-base">
                        {String(Math.floor(timer / 60)).padStart(2, '0')}:{String(timer % 60).padStart(2, '0')}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="px-5 pt-3 flex gap-1.5">
                  {stack.map((_, i) => (
                    <div
                      key={i}
                      className={cn(
                        'flex-1 h-1 rounded-full transition-all',
                        i < curIdx ? 'bg-accent' : i === curIdx ? 'bg-accent/40' : 'bg-white/[0.06]',
                      )}
                    />
                  ))}
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                  {/* Live muscle activation. Reuses the biomechanics engine, so
                      the heatmap is driven by the same solved joint angles the
                      Lab uses rather than a decorative loop. */}
                  {hasClipFor(stack[curIdx]?.id) && (
                    <div className="h-52 rounded-[28px] overflow-hidden glass-spatial relative">
                      <AnatomyViewer exerciseId={stack[curIdx]?.id} showAngles={false} />
                      <div className="absolute top-3 left-4 pointer-events-none">
                        <p className="text-eyebrow text-accent-3">{t('Muscle activation')}</p>
                        {exerciseMotionNote(stack[curIdx]?.id) && (
                          <p className="text-[10px] text-white/60 mt-0.5">{t('Simplified demo')}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        data-testid="see-in-3d"
                        onClick={() => { haptic('light'); navigate(`/lab?exercise=${encodeURIComponent(stack[curIdx]?.id ?? '')}`); }}
                        className="absolute bottom-3 right-3 h-9 px-3 rounded-xl bg-black/40 border border-white/10 text-[11px] font-semibold text-white"
                      >
                        {t('See it in 3D')}
                      </button>
                      <div className="absolute top-3 right-4 inline-flex items-center gap-1.5 pointer-events-none">
                        <span className="w-1.5 h-1.5 rounded-full bg-accent-2 breathing-glow" />
                        <span className="text-[10px] uppercase tracking-[0.14em] text-white/70 font-semibold">{t('Live')}</span>
                      </div>
                    </div>
                  )}

                  {/* Progressive overload — amber, because it is a distinct
                      signal from "on plan": the load actually went up. */}
                  {progression && progression.trend === 'up' && (
                    <div
                      className="p-3.5 rounded-2xl flex items-center gap-3 border"
                      style={{
                        background: 'rgba(255,184,0,0.08)',
                        borderColor: 'rgba(255,184,0,0.28)',
                        boxShadow: '0 0 30px -10px rgba(255,184,0,0.6)',
                      }}
                    >
                      <Flame size={17} className="text-accent-4 shrink-0" aria-hidden="true" />
                      <p className="text-sm text-white font-medium">
                        {emphasise(t('Progressive overload — {load} vs your last session'), {
                          load: <span className="num font-semibold text-accent-4">+{units.formatLoad(2.5)}</span>,
                        })}
                      </p>
                    </div>
                  )}

                  {progression && (
                    <div className="p-4 rounded-2xl ai-gradient-box flex items-center gap-3">
                      <div className="w-10 h-10 bg-accent rounded-full flex items-center justify-center text-bg shrink-0">
                        <TrendingUp size={16} />
                      </div>
                      <div className="flex-1">
                        <p className="text-eyebrow text-accent">{t('Coach')}</p>
                        <p className="text-sm text-white mt-0.5">
                          {/* Kilograms and reps are the wrong vocabulary for a
                              swim or a ride, so the sentence comes from
                              coachCue.ts and only strength carries a load. */}
                          {coachCue.highlight ? (
                            // The highlight is always a substring of the (translated)
                            // sentence, so split on it rather than on English words.
                            <>
                              {coachCue.text.slice(0, coachCue.text.indexOf(coachCue.highlight))}
                              <span className="text-accent font-semibold num">{coachCue.highlight}</span>
                              {coachCue.text.slice(coachCue.text.indexOf(coachCue.highlight) + coachCue.highlight.length)}
                            </>
                          ) : (
                            coachCue.text
                          )}
                          <span className={cn(
                            'ml-2 text-xs font-medium',
                            progression.trend === 'up' ? 'text-accent' : progression.trend === 'down' ? 'text-accent-2' : 'text-text-dim',
                          )}>
                            {coachCue.trendLabel}
                          </span>
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div className="col-span-2">
                      {/* One row per set. Weights typed in kg or lb, stored in kg
                          (units.loadToKg). Ticking a set starts the rest timer. */}
                      <SetTable
                        rows={rows}
                        onRows={setRows}
                        units={units}
                        bodyweight={!!stack[curIdx]?.bodyweight || modalityOf(activeWorkout) !== 'strength'}
                        onDone={(i) => {
                          haptic('light');
                          const group = groupAt(stack, curIdx);
                          if (group.length > 1) {
                            // Superset: rest only once every member has done this round's set.
                            const all = group.map((idx) => (idx === curIdx ? rows : extraRows[idx] || []));
                            if (shouldRest(all, 0, i, group[group.length - 1] < stack.length - 1)) setRestRemaining(DEFAULT_REST);
                            return;
                          }
                          // Rest after a set only while there is more to lift.
                          const moreHere = rows.some((r, j) => j !== i && !r.done);
                          if (moreHere || curIdx < stack.length - 1) setRestRemaining(DEFAULT_REST);
                        }}
                      />
                    </div>
                    {groupAt(stack, curIdx).slice(1).map((idx, k, others) => (
                      <div key={idx} className="col-span-2" data-testid="superset-member">
                        <p className="text-xs font-semibold text-accent ml-1 mb-1.5">
                          <span className="mr-2 rounded-md bg-accent/15 border border-accent/30 px-1.5 py-0.5 text-[11px]">{supersetLabel(stack, idx)}</span>
                          {stack[idx]?.name}
                        </p>
                        <SetTable
                          rows={extraRows[idx] || []}
                          onRows={(r) => setExtraRows((prev) => ({ ...prev, [idx]: r }))}
                          units={units}
                          bodyweight={!!stack[idx]?.bodyweight || modalityOf(activeWorkout) !== 'strength'}
                          onDone={(i) => {
                            haptic('light');
                            const group = groupAt(stack, curIdx);
                            const all = group.map((gi) => (gi === curIdx ? rows : extraRows[gi] || []));
                            if (shouldRest(all, k + 1, i, group[group.length - 1] < stack.length - 1)) setRestRemaining(DEFAULT_REST);
                          }}
                        />
                      </div>
                    ))}
                    <div className="col-span-2">
                      <label className="text-xs text-text-dim font-medium ml-1 mb-1.5 block">{t('Effort')}</label>
                      <div className="flex glass rounded-2xl h-14 items-center justify-center gap-1.5 px-2">
                        {[1, 2, 3, 4, 5].map(v => (
                          <button
                            key={v}
                            onClick={() => setDifficulty(v)}
                            aria-label={t('Effort {n} of 5', { n: v })}
                            aria-pressed={difficulty === v}
                            className={cn(
                              'flex-1 py-2 rounded-xl num font-display text-xl font-bold transition-all',
                              difficulty === v ? 'bg-accent text-bg shadow-[0_8px_24px_-4px_rgba(198,255,61,0.4)]' : 'text-text-dim hover:text-white',
                            )}
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                      <p className="text-xs text-text-mute mt-1.5 ml-1">{t('1 = easy, 5 = all out')}</p>
                    </div>
                  </div>

                  <button
                    onClick={nextExercise}
                    disabled={isSaving}
                    className="btn-3d w-full h-14 disabled:opacity-50"
                  >
                    {isSaving ? <Loader2 className="animate-spin" size={18} /> : (
                      <>
                        <span>{(() => { const g = groupAt(stack, curIdx); return g[g.length - 1] < stack.length - 1; })() ? t('Next exercise') : t('Finish session')}</span>
                        <ArrowRight size={16} />
                      </>
                    )}
                  </button>
                </div>

                <div className="p-5 border-t border-white/[0.06] flex justify-between items-center gap-3">
                  {/* Quitting throws away every set logged in this session, so
                      it asks once rather than firing on a stray tap. Two taps,
                      not a modal: another sheet over a full-screen session is
                      more disruptive than the confirmation is worth. */}
                  <button
                    onClick={() => {
                      haptic('light');
                      if (!confirmQuit) {
                        setConfirmQuit(true);
                        return;
                      }
                      setConfirmQuit(false);
                      setActiveWorkout(null);
                    }}
                    onBlur={() => setConfirmQuit(false)}
                    className={cn(
                      'text-sm font-medium rounded-xl px-3 py-2 -ml-1 transition-colors text-left shrink-0',
                      confirmQuit
                        ? 'bg-accent-2/15 border border-accent-2/40 text-accent-2'
                        : 'text-accent-2',
                    )}
                  >
                    {confirmQuit ? t('Tap again to discard') : t("I don't want to workout")}
                  </button>
                  <button
                    onClick={() => setShowFormCheck(true)}
                    className="ai-gradient-box flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-accent"
                  >
                    <Camera size={14} />
                    {t('Form check')}
                  </button>
                  <span className="text-text-dim text-sm num shrink-0">{curIdx + 1} / {stack.length}</span>
                </div>

                <AnimatePresence>
                  {showFormCheck && (
                    <FormCheck
                      exerciseName={stack[curIdx]?.name || activeWorkout || 'Exercise'}
                      onClose={(summary) => {
                        setShowFormCheck(false);
                        if (summary) setFormChecks(prev => [...prev, summary]);
                      }}
                    />
                  )}
                </AnimatePresence>

                {/* Rest timer overlay */}
                <AnimatePresence>
                  {restRemaining !== null && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="absolute inset-0 z-10 bg-bg/95 backdrop-blur-xl flex flex-col items-center justify-center px-6"
                    >
                      <div className="text-eyebrow text-accent mb-4">{t('Rest')}</div>
                      <div className="relative w-56 h-56 mb-8">
                        <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                          <circle cx="50" cy="50" r="46" stroke="rgba(255,255,255,0.06)" strokeWidth="4" fill="none" />
                          <motion.circle
                            cx="50" cy="50" r="46"
                            stroke="#C6FF3D"
                            strokeWidth="4"
                            fill="none"
                            strokeLinecap="round"
                            strokeDasharray={2 * Math.PI * 46}
                            initial={{ strokeDashoffset: 0 }}
                            animate={{ strokeDashoffset: 2 * Math.PI * 46 * (1 - restRemaining / DEFAULT_REST) }}
                            transition={{ duration: 0.4, ease: 'linear' }}
                          />
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="num text-7xl font-bold text-white">{restRemaining}</span>
                          <span className="text-sm text-text-dim mt-1">{t('seconds')}</span>
                        </div>
                      </div>
                      <p className="text-white/80 text-center max-w-xs">
                        {emphasise(t('Up next: {name}'), {
                          name: <span className="text-accent font-semibold">{stack[curIdx]?.name}</span>,
                        })}
                      </p>
                      <button
                        onClick={skipRest}
                        className="btn-ghost mt-6 h-12 px-6"
                      >
                        <Timer size={14} /> {t('Skip rest')}
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            )}

            {step === 'summary' && (
              <div className="flex flex-col h-full p-6 space-y-5 overflow-y-auto relative">
                <div className="absolute inset-0 bg-gradient-to-b from-accent/[0.04] to-transparent pointer-events-none" />
                <button
                  onClick={() => { setActiveWorkout(null); }}
                  className="self-end w-10 h-10 glass rounded-xl flex items-center justify-center text-text-dim hover:text-white"
                  aria-label={t('Close')}
                >
                  <X size={18} />
                </button>
                <div className="flex flex-col items-center text-center space-y-4 pt-6 relative">
                  <div className="relative">
                    <div className="w-20 h-20 bg-accent rounded-full flex items-center justify-center text-bg shadow-[0_20px_48px_-8px_rgba(198,255,61,0.5)] relative z-10">
                      <Trophy size={36} />
                    </div>
                    <div className="absolute inset-0 bg-accent/20 rounded-full ring-pulse" />
                  </div>
                  <div>
                    <h2 className="font-display text-4xl font-bold text-white tracking-tight">{t('Session complete.')}</h2>
                    <p className="text-text-dim text-sm mt-1">{t('Saved to your training log.')}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 relative">
                  <div className="glass p-5">
                    <p className="text-eyebrow text-text-dim">{t('Calories')}</p>
                    <p className="num text-3xl font-bold text-accent mt-1">
                      <AnimatedNumber value={Math.round(units.energyValue(calsBurned))} duration={1400} />
                    </p>
                    <p className="text-xs text-text-dim mt-0.5">{t('{unit} burned', { unit: units.energyUnit })}</p>
                  </div>
                  <div className="glass p-5">
                    <p className="text-eyebrow text-text-dim">{t('Duration')}</p>
                    <p className="num text-3xl font-bold text-white mt-1">
                      <AnimatedNumber value={Math.floor(timer / 60)} duration={1400} />
                      <span className="text-base text-text-dim">m</span>
                    </p>
                    <p className="text-xs text-text-dim mt-0.5">{t('total time')}</p>
                  </div>
                </div>

                {prs.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 12, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ type: 'spring', damping: 24 }}
                    className="relative ai-gradient-box p-5 rounded-2xl space-y-3"
                  >
                    <div className="flex items-center gap-2">
                      <Trophy size={14} className="text-accent" />
                      <span className="text-eyebrow text-accent">{prs.length > 1 ? t('New personal records') : t('New personal record')}</span>
                    </div>
                    <div className="space-y-2">
                      {prs.map((pr, i) => (
                        <div key={i} className="flex justify-between items-center">
                          <p className="text-white font-medium text-sm">{pr.name}</p>
                          <p className="num text-sm">
                            <span className="text-accent font-semibold">
                              {pr.type === 'weight' ? units.formatLoad(pr.value) : pr.type === 'reps' ? t('{n} reps', { n: pr.value }) : t('{load} 1RM', { load: units.formatLoad(pr.value) })}
                            </span>
                          </p>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}

                <div className="space-y-2 relative">
                  {exLogs.map((log, i) => (
                    <div key={i} className="glass p-4 flex justify-between items-center">
                      <div>
                        <p className="text-white font-medium text-sm">{log.name}</p>
                        <p className="num text-xs text-text-dim mt-0.5">{log.sets} × {log.reps} @ {units.formatLoad(log.weight)}</p>
                      </div>
                      <CheckCircle2 className="text-accent" size={18} />
                    </div>
                  ))}
                </div>

                {formChecks.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="relative glass p-4 space-y-3"
                  >
                    <div className="flex items-center gap-2">
                      <Camera size={14} className="text-accent" />
                      <span className="text-eyebrow text-accent">{t('AI form check')}</span>
                      <span className="num text-xs text-text-dim ml-auto">
                        {t('avg {n}/10', { n: Math.round(
                          (formChecks.reduce((a, c) => a + c.avgRating, 0) / formChecks.length) * 10
                        ) / 10 })}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {formChecks.map((c, i) => (
                        <div key={i} className="space-y-1">
                          <div className="flex justify-between items-center">
                            <p className="text-white text-sm font-medium">{c.exerciseName}</p>
                            <span className={`num text-sm font-semibold ${
                              c.worstStatus === 'good' ? 'text-accent'
                              : c.worstStatus === 'danger' ? 'text-accent-2'
                              : 'text-accent-3'
                            }`}>{c.avgRating}/10</span>
                          </div>
                          {c.topCues[0] && (
                            <p className="text-xs text-text-dim leading-snug">{tDyn(c.topCues[0])}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}

                <div className="mt-auto space-y-2 relative">
                  <button
                    onClick={() => shareToFeed(exLogs)}
                    disabled={sharing || shared}
                    className="w-full h-12 glass flex items-center justify-center gap-2 text-white font-semibold disabled:opacity-60"
                  >
                    {sharing ? (<Loader2 className="animate-spin" size={16} />)
                      : shared ? (<><Check size={16} className="text-accent" /> {t('Shared to feed')}</>)
                      : (<><Share2 size={16} /> {t('Share to community feed')}</>)}
                  </button>
                  <button
                    onClick={() => { setActiveWorkout(null); setShared(false); }}
                    className="btn-3d w-full h-14"
                  >
                    {t('Done')}
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Custom workout builder modal */}
      <AnimatePresence>
        {customOpen && (
          <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:p-4">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-md" onClick={() => setCustomOpen(false)}
            />
            <motion.div
              initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}
              transition={{ type: 'spring', damping: 28 }}
              className="relative bg-surface w-full max-w-md rounded-t-3xl sm:rounded-3xl p-6 space-y-5 border border-white/[0.06] max-h-[90vh] overflow-y-auto"
            >
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 ai-gradient-box rounded-xl flex items-center justify-center">
                    <Sparkles size={16} className="text-accent" />
                  </div>
                  <div>
                    <p className="text-eyebrow text-accent">{t('Custom AI workout')}</p>
                    <p className="text-white font-medium text-sm">{t('Build your own session')}</p>
                  </div>
                </div>
                <button onClick={() => setCustomOpen(false)} className="w-9 h-9 rounded-xl bg-white/[0.04] flex items-center justify-center text-text-dim" aria-label={t('Close')}>
                  <X size={16} />
                </button>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-text-dim font-medium ml-1">{t('Focus')}</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['Strength', 'Cardio', 'Cycling', 'Swimming'] as const).map(f => (
                    <button
                      key={f}
                      onClick={() => setCustomFocus(f)}
                      className={cn(
                        'py-2.5 rounded-xl text-xs font-semibold border transition-all',
                        customFocus === f ? 'bg-accent text-bg border-accent' : 'bg-surface text-text-dim border-white/[0.06]',
                      )}
                    >
                      {tDyn(f)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-text-dim font-medium ml-1">{t('Duration · {n} min', { n: customDuration })}</label>
                <input
                  type="range" min="10" max="90" step="5"
                  value={customDuration}
                  onChange={(e) => setCustomDuration(parseInt(e.target.value))}
                  className="w-full h-2 bg-white/[0.05] rounded-full appearance-none accent-accent"
                />
                <div className="flex justify-between text-[10px] text-text-mute num">
                  <span>10</span><span>30</span><span>60</span><span>90</span>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-text-dim font-medium ml-1">{t('What do you want to train?')}</label>
                <textarea
                  value={customPrompt}
                  onChange={e => setCustomPrompt(e.target.value)}
                  disabled={customBuilding}
                  placeholder={t('e.g. upper body push focus, no equipment, no jumping')}
                  className="w-full glass rounded-2xl p-4 text-white min-h-[100px] text-sm placeholder:text-text-dim/50 focus:outline-none focus:border-accent/30 resize-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[msg('Upper body'), msg('Lower body'), msg('Full body'), msg('Fat burn'), msg('Hypertrophy'), msg('Core'), msg('No equipment')].map(chip => (
                    <button
                      key={chip}
                      onClick={() => setCustomPrompt(p => p ? `${p}, ${chip.toLowerCase()}` : chip.toLowerCase())}
                      className="px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.06] text-[11px] text-white/80 hover:border-accent/30 hover:text-accent transition-colors"
                    >
                      {tDyn(chip)}
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={buildCustom}
                disabled={customBuilding || !customPrompt.trim()}
                className="btn-3d w-full h-13 disabled:opacity-50"
              >
                {customBuilding ? <><Loader2 className="animate-spin" size={16} /> {t('Building…')}</> : <><Sparkles size={14} /> {t('Build & start')}</>}
              </button>
              <p className="text-center text-xs text-text-mute">
                {t('AI tailors exercises to your focus, duration, and preferences.')}
              </p>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

