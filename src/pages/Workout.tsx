import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, Suspense } from 'react';
import {
  Play, Plus, Dumbbell, Bike, Waves, Zap, Loader2, ArrowRight,
  Trophy, X, Camera, Share2, Check, Boxes, Flame, MapPin, MoreHorizontal, ChevronDown, Wand2,
} from 'lucide-react';
import type { FormCheckSummary } from '../components/FormCheck';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { celebratePR, celebrateSession } from '../lib/celebrate';
import { haptic } from '../lib/haptics';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { cn } from '../lib/utils';
import { useAuth } from '../hooks/useAuth';
import { logWorkout, createPost } from '../services/dataService';
import { landed } from '../lib/landed';
import { generateWorkoutPlan } from '../services/geminiService';
import { checkAndAwardBadge, checkWorkoutTimeBadge, checkCalorieBadge } from '../services/badgeService';
import { analyzeProgression, updateProgression } from '../services/progressionService';
import { useToast } from '../hooks/useToast';
import { useLocation } from 'react-router-dom';
import { useNav } from '../lib/useNav';
import { ProgressionLog } from '../types';
import { prefetchHandlers } from '../lib/prefetch';
import { AnatomyViewer } from '../components/3d/AnatomyViewer';
import { hasClipFor } from '../biomechanics/motions';
import { exerciseMotionNote } from '../biomechanics/exerciseMotions';
import { coachCueFor, isEndurance, modalityOf } from '../lib/coachCue';
import { msg, t, tDyn } from '../i18n/i18n';
import { useBackHandler } from '../lib/backButton';
import { parseExercise, prettyLabel } from '../lib/exerciseParse';
import { useUnits } from '../hooks/useUnits';
import { SetTable, type SetTableHandle } from '../components/SetTable';
import { clearWorkoutDraft, readWorkoutDraft, saveWorkoutDraft } from '../lib/workoutDraft';
import { seedSets, setsToSave, summarizeSets, type SetEntry } from '../lib/setLog';
import { groupAt, shouldRest, supersetLabel } from '../lib/superset';
import { celebrateTask } from '../components/fitty/fittyVictory';
import { awardFor, formCheckAwardFor } from '../services/xpService';
import {
  createOnceGuard, createTapGuard, nextTick, pendingSessionXp, primaryActionFor, secondaryAdvanceFor,
  sessionStateOf, setProgress, trackFill,
} from '../lib/sessionFlow';
import { formCheckXp, isCameraSuitable, sessionFormXp, FORM_XP } from '../lib/formReview';
import { ChunkyButton } from '../components/session/ChunkyButton';
import { SessionTrack } from '../components/session/SessionTrack';
import { FittySlot, type FittyCue } from '../components/session/FittySlot';
import { RewardFlight, type Flight } from '../components/session/RewardFlight';
import { RestState } from '../components/session/RestState';
import { SessionMenu } from '../components/session/SessionMenu';

// Camera, MediaPipe and the AI review load only when Form check is opened.
const FormCheck = React.lazy(() => import('../components/FormCheck').then((m) => ({ default: m.FormCheck })));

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

/** "3 × 10" for a stack entry's prescription (no load: the hero shows that). */
const prescription = (ex: any): string => {
  const s = typeof ex?.sets === 'number' && ex.sets > 0 ? ex.sets : 3;
  const r = typeof ex?.reps === 'number' && ex.reps > 0 ? ex.reps : 10;
  return `${s} × ${r}`;
};

/** Listens for a plan handed over by the Library. Apart from the page, so a change of address draws this empty piece again and not all of Train. */
const PlanFromRoute: React.FC<{ take: (location: { pathname: string; state: unknown }) => void }> = ({ take }) => {
  const location = useLocation();
  const latest = useRef(take);
  latest.current = take;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { latest.current(location); }, [location.state]);
  return null;
};

export const Workout: React.FC = () => {
  const { profile } = useAuth();
  const units = useUnits();
  const { showToast } = useToast();
  const navigate = useNav();
  const reduceMotion = useReducedMotion();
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
  /** Everything that is not the next set lives behind one button (Hick's law). */
  const [menuOpen, setMenuOpen] = useState(false);
  /** The 3D muscle view is one tap away instead of always taking the top of the screen. */
  const [showMuscles, setShowMuscles] = useState(false);
  // Android Back during a session must never silently throw it away (it used
  // to close the whole app). In the active step it opens the session menu,
  // where the same two-tap discard lives; on the summary it just closes it.
  // (The menu registers its own handler when open, and the newest one wins.)
  useBackHandler(!!activeWorkout, () => {
    if (step === 'summary') {
      setActiveWorkout(null);
      setShared(false);
      return true;
    }
    if (!confirmQuit) {
      setMenuOpen(true);
      showToast(t('Workout in progress. Tap "I don\'t want to workout" twice to quit.'), 'info');
    }
    return true;
  });
  const [customPrompt, setCustomPrompt] = useState('');
  const [customFocus, setCustomFocus] = useState<'Strength' | 'Cardio' | 'Cycling' | 'Swimming'>('Strength');
  const [customDuration, setCustomDuration] = useState(30);
  const [customBuilding, setCustomBuilding] = useState(false);

  // ── Session feel: Fitty's inline reaction, flying rewards ─────────────────
  const [fitty, setFitty] = useState<{ cue: FittyCue; key: number }>({ cue: 'idle', key: 0 });
  const react = useCallback((cue: FittyCue) => setFitty((f) => ({ cue, key: f.key + 1 })), []);
  const [flights, setFlights] = useState<Flight[]>([]);
  const flightKey = useRef(0);
  const ctaRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const xpRef = useRef<HTMLSpanElement | null>(null);
  const fly = useCallback((label: string, tone: Flight['tone'], delay = 0) => {
    const launch = () => {
      flightKey.current += 1;
      const f: Flight = {
        key: flightKey.current, label, tone,
        from: ctaRef.current?.getBoundingClientRect() ?? null,
        to: (tone === 'xp' ? xpRef.current : trackRef.current)?.getBoundingClientRect() ?? null,
      };
      setFlights((list) => [...list.slice(-3), f]);
    };
    if (delay) window.setTimeout(launch, delay); else launch();
  }, []);
  const flightDone = useCallback((key: number) => setFlights((list) => list.filter((f) => f.key !== key)), []);
  /** The workout's XP preview flies once per session, on the first set. */
  const workoutXpShown = useRef(false);
  /** The one "Done set" button ticks sets through each table's own tick path. */
  const tableHandles = useRef<Record<number, SetTableHandle | null>>({});
  /** finishSession runs once per session (a double tap used to save twice). */
  const finishGuard = useRef(createOnceGuard());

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
      await landed(createPost(profile.uid, profile.displayName || 'Athlete', profile.photoURL, content));
      setShared(true);
      showToast(t('Shared to your feed'));
    } catch (err) {
      console.warn('Share post failed:', err);
      showToast(t('Something went wrong. Try again.'), 'error');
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

  /** Which session is on screen (startSession counts up): a save that ends late must not touch the next one. */
  const sessionNo = useRef(0);
  // Seeded once per session and exercise. This effect runs again when the kept-alive tab is shown again (see the clock above),
  // and it used to put the plan's rows back over the sets already ticked.
  const seededRef = useRef('');
  useEffect(() => {
    const ex = stack[curIdx];
    if (!activeWorkout || !ex) return;
    const seedKey = `${sessionNo.current}|${curIdx}`;
    if (seededRef.current === seedKey) return;
    seededRef.current = seedKey;
    // The last exercise's advice is not this one's.
    setProgression(null);
    // A saved plan carries the sets/reps/weight the user chose when they built
    // it. Seed the inputs from those first so a plan started with no training
    // history behind it still opens on its own prescription instead of the
    // generic 3 x 10 @ 20. Progression, when there IS history, then overrides —
    // a measured recommendation beats a remembered one.
    const n = typeof ex.sets === 'number' && ex.sets > 0 ? ex.sets : 3;
    const r = typeof ex.reps === 'number' && ex.reps > 0 ? ex.reps : 10;
    // A ride, a swim or cardio lifts nothing: the 20 kg start was hidden on screen there, but saved and counted as lifted volume.
    const noLoad = isEndurance(modalityOf(activeWorkout));
    const startKg = noLoad ? 0 : 20;
    const w = ex.bodyweight ? 0 : typeof ex.weight === 'number' && ex.weight > 0 ? ex.weight : startKg;
    setRows(seedSets(n, w, r));
    // The other exercises of a superset start from their own prescription too.
    const others = groupAt(stack, curIdx).slice(1);
    setExtraRows(Object.fromEntries(others.map((idx) => {
      const o = stack[idx];
      const on = typeof o.sets === 'number' && o.sets > 0 ? o.sets : 3;
      const or = typeof o.reps === 'number' && o.reps > 0 ? o.reps : 10;
      const ow = o.bodyweight ? 0 : typeof o.weight === 'number' && o.weight > 0 ? o.weight : startKg;
      return [idx, seedSets(on, ow, or)];
    })));
    if (profile?.uid) {
      for (const idx of others) {
        const o = stack[idx];
        analyzeProgression(profile.uid, o.id).then((p) => {
          if (!p || seededRef.current !== seedKey) return;
          setExtraRows((prev) => prev[idx] ? { ...prev, [idx]: prev[idx].map((row) => row.done || row.warmup ? row : {
            ...row, reps: p.suggestedReps, weight: o.bodyweight || noLoad ? row.weight : p.suggestedWeight,
          }) } : prev);
        });
      }
    }
    if (!profile?.uid) return;
    analyzeProgression(profile.uid, ex.id).then(p => {
      if (!p || seededRef.current !== seedKey) return;
      setProgression(p);
      // Only rows not yet lifted take the suggestion; a ticked set is history.
      setRows(prev => prev.map(row => row.done || row.warmup ? row : {
        ...row, reps: p.suggestedReps, weight: ex.bodyweight || noLoad ? row.weight : p.suggestedWeight,
      }));
    });
  }, [curIdx, activeWorkout]);

  // Rest timer
  useEffect(() => {
    if (restRemaining === null) return;
    if (restRemaining <= 0) {
      if (restRef.current) clearInterval(restRef.current);
      setRestRemaining(null);
      return;
    }
    restRef.current = setTimeout(() => setRestRemaining(r => (r ?? 0) - 1), 1000);
    return () => { if (restRef.current) clearTimeout(restRef.current); };
  }, [restRemaining]);

  // A real name for the history list (every past session used to read "Strength").
  const [sessionTitle, setSessionTitle] = useState('');
  /** The saved workout's id, for the XP the server awarded it (null while saving or when queued offline). */
  const [savedId, setSavedId] = useState<string | null>(null);
  const [xpLanded, setXpLanded] = useState<{ workout: number | null; form: number | null } | null>(null);
  const startSession = (type: string, exercises: any[] = [], title?: string) => {
    const s = (exercises.length ? exercises : [{ name: type, id: type.toLowerCase() }]).map(parseExercise);
    setSessionTitle(
      (title && title.trim().slice(0, 80)) ||
      (s.length > 1 ? `${s[0].name} + ${s.length - 1} more` : prettyLabel(type) || type),
    );
    sessionNo.current += 1; setIsSaving(false);
    setStack(s); setActiveWorkout(type); setStep('active'); setCurIdx(0); setTimer(0); setExLogs([]);
    setPrs([]); setShared(false); setRestRemaining(null); setFormChecks([]);
    setMenuOpen(false); setShowMuscles(false); setConfirmQuit(false); setSavedId(null); setXpLanded(null);
    setFitty({ cue: 'idle', key: 0 }); setFlights([]);
    workoutXpShown.current = false;
    finishGuard.current.reset();
  };

  // A session handed over from the Library's saved plans.
  //
  // The plan is consumed exactly once: `replace` clears it from history state so
  // a back-navigation, or a remount from a hot reload, cannot silently restart
  // the session on top of one already in progress.
  // Remembers WHICH plan was consumed, not just "one was": the Train tab now
  // stays alive between visits, so a boolean would block every later plan.
  const planStartedRef = useRef<unknown>(null);
  const takePlan = (location: { pathname: string; state: unknown }) => {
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
  };

  // The session is kept on the phone while it runs and comes back if the app was closed (lib/workoutDraft). After the plan effect
  // on purpose: a plan started just now wins over an old draft.
  const inSession = !!activeWorkout && step === 'active' && !isSaving;
  const draftLive = useRef(false);
  useEffect(() => {
    if (!profile?.uid || sessionNo.current > 0) return;
    const d = readWorkoutDraft(profile.uid);
    if (!d) return;
    startSession(d.type, d.stack, d.title);
    seededRef.current = `${sessionNo.current}|${d.curIdx}`; // its rows are the draft's, not the plan's
    setStack(d.stack); setCurIdx(d.curIdx); setTimer(d.timer); setExLogs(d.exLogs);
    setRows(d.rows); setExtraRows(d.extraRows || {}); setDifficulty(d.difficulty); setFormChecks(d.formChecks || []);
    workoutXpShown.current = d.exLogs.length > 0 || d.rows.some((r) => r.done);
    showToast(t('Your workout is back where you left it'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);
  const clockStep = Math.floor(timer / 10); // the clock alone is worth a write every 10 s
  useEffect(() => {
    if (!profile?.uid) return;
    if (inSession) {
      draftLive.current = true;
      saveWorkoutDraft(profile.uid, { type: activeWorkout!, title: sessionTitle, stack, curIdx, timer, exLogs, rows, extraRows, difficulty, formChecks });
    } else if (draftLive.current) {
      // being saved, or discarded
      draftLive.current = false;
      clearWorkoutDraft(profile.uid);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, inSession, activeWorkout, sessionTitle, stack, curIdx, clockStep, exLogs, rows, extraRows, difficulty, formChecks]);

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
      setShowMuscles(false);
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
    // Once per session: a double tap must not save two workouts or play two wins.
    if (!finishGuard.current.take()) return;
    const session = sessionNo.current;
    const here = () => sessionNo.current === session;
    setIsSaving(true);
    react('proud');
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
        // the summary's Completion % ("Perfect Workout!" at 100)
        ...(stack.length ? { completion: Math.min(100, Math.round((new Set(finalLogs.map((l) => l.exerciseId)).size / stack.length) * 100)) } : {}),
        xp: awardFor(String(savedId)),
      });
      if (here() && savedId && savedId !== 'queued' && savedId !== 'offline-queued') setSavedId(String(savedId));
      // The records below read the server too: the summary does not wait for them.
      if (here()) { setStep('summary'); setIsSaving(false); }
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
      if (here()) setPrs(newPRs);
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
    } catch (err) {
      // logWorkout already queues offline on failure, so the data is safe — just move
      // on to the summary screen instead of nagging the customer.
      console.warn('Workout finalize hiccup:', err);
      if (here()) setStep('summary');
    }
    finally { if (here()) setIsSaving(false); }
  };

  // What the server actually awarded, once it answers. A form-check award that
  // never lands (no network, or a server without the formcheck reason yet)
  // stays shown as pending rather than as XP the user has.
  useEffect(() => {
    if (step !== 'summary' || !savedId) return;
    let live = true;
    void Promise.all([awardFor(savedId), formCheckAwardFor(savedId)]).then(([w, f]) => {
      if (live) setXpLanded({ workout: w?.awarded ?? null, form: f?.awarded ?? null });
    });
    return () => { live = false; };
  }, [step, savedId]);

  const calsBurned = Math.floor((MET[activeWorkout || 'Strength'] || 5) * (profile?.weight || 70) * (timer / 3600));

  // ── The session state (lib/sessionFlow.ts) ────────────────────────────────
  const group = activeWorkout && stack.length ? groupAt(stack, curIdx) : [curIdx];
  const groupRows = group.map((idx) => (idx === curIdx ? rows : extraRows[idx] || []));
  const isLastGroup = group[group.length - 1] >= stack.length - 1;
  const sessionState = sessionStateOf({ step, restRemaining, isSaving, groupRows, isLastGroup });
  const primary = primaryActionFor(sessionState, isLastGroup);
  const secondary = secondaryAdvanceFor(sessionState, isLastGroup);
  // A double tap must not carry into the next state's primary (Done set ->
  // Skip rest / Finish session, Skip rest -> Done set): taps in the CTA slot
  // and on Skip rest are ignored for PRIMARY_SETTLE_MS after it changes.
  const tapGuard = useRef(createTapGuard());
  const settled = (fn: () => void) => () => { if (tapGuard.current.allow()) fn(); };
  const fill =trackFill(stack.length, group, groupRows, step === 'summary' || isSaving);
  const prog = setProgress(groupRows);
  const target = nextTick(groupRows);
  const targetIdx = target ? group[target.member] : curIdx;
  // In a superset the button stays "Done set" from A1 to B1: the exercise it is for counts as a change too.
  const tapSlot = group.length > 1 ? targetIdx : -1;
  useLayoutEffect(() => { tapGuard.current.seen(primary, undefined, tapSlot); }, [primary, tapSlot]);
  const targetRow = target ? groupRows[target.member][target.row] : null;
  const anySetDone = exLogs.some((l) => (l.setLog?.length ?? 0) > 0) || groupRows.some((g) => g.some((r) => r.done));
  const formXp = sessionFormXp(formChecks);
  /** How many more form checks this workout pays XP for (the server pays the first few). */
  const formXpChecksLeft = Math.max(0, FORM_XP.maxPerWorkout - formChecks.filter((c) => c.avgRating > 0).length);
  const pendingXp = pendingSessionXp(anySetDone, formXp);
  const streak = Math.max(0, Number(profile?.streak) || 0);
  const curName: string = stack[curIdx]?.name || '';
  const bodyweightNow = !!stack[targetIdx]?.bodyweight || modalityOf(activeWorkout) !== 'strength';
  const nextGroupStart = group[group.length - 1] + 1;
  const upNext = stack[nextGroupStart];

  /** A set was ticked (by the big button or by its row): the micro-celebration. */
  const onSetDone = () => {
    react('cheer');
    fly('+1', 'set');
    if (!workoutXpShown.current) {
      workoutXpShown.current = true;
      fly(t('+{n} XP', { n: pendingSessionXp(true, 0) }), 'xp', 260);
    }
  };

  /** The primary "Done set": ticks the next open set, in superset round order. */
  const doneSet = () => {
    if (!target) return;
    tableHandles.current[targetIdx]?.tick(target.row);
  };

  const advanceLabel = isLastGroup ? t('Finish session') : t('Next exercise');

  return (
    <div className="pb-28 pt-4 px-4 space-y-5">
      <PlanFromRoute take={takePlan} />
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
          <Wand2 size={14} aria-hidden="true" /> {t('AI plan')} · {t('Adapted to your goal')}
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
            <ChunkyButton
              data-testid="start-ai-plan"
              onClick={() => { void haptic('medium'); startSession(aiPlan.type || 'Strength', aiPlan.exercises || [], aiPlan.title); }}
              className="mt-5"
            >
              <Play size={14} fill="currentColor" /> {t('Start')}
            </ChunkyButton>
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
            <button
              type="button"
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
            </button>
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
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            data-testid="session"
            data-session-state={sessionState}
            className="fixed inset-0 z-[70] bg-bg flex flex-col"
          >
            {step === 'active' && (
              <>
                {/* Top bar: one menu button, the whole workout as a track, the XP waiting to bank. */}
                <div className="px-4 pt-[calc(env(safe-area-inset-top)+12px)]">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => { void haptic('light'); setMenuOpen(true); }}
                      className="-ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-dim"
                      aria-label={t('Session options')}
                      data-testid="session-menu-button"
                    >
                      <MoreHorizontal size={22} />
                    </button>
                    <div ref={trackRef} className="flex flex-1">
                      <SessionTrack fill={fill} />
                    </div>
                    <span
                      ref={xpRef}
                      data-testid="session-xp"
                      title={t('XP banks when you finish')}
                      aria-label={t('{n} XP waiting to bank when you finish', { n: pendingXp })}
                      className="num shrink-0 text-sm font-extrabold tabular-nums text-accent-4"
                    >
                      <AnimatedNumber value={pendingXp} duration={500} fromZero={false} /> XP
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between pl-1 text-xs text-text-dim">
                    <span className="num tabular-nums">
                      {String(Math.floor(timer / 60)).padStart(2, '0')}:{String(timer % 60).padStart(2, '0')}
                    </span>
                    <span className="num tabular-nums">{t('Exercise {n} of {total}', { n: curIdx + 1, total: stack.length })}</span>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto overflow-x-hidden">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={curIdx}
                      initial={reduceMotion ? { opacity: 0 } : { x: 56, opacity: 0 }}
                      animate={{ x: 0, opacity: 1 }}
                      exit={reduceMotion ? { opacity: 0 } : { x: -56, opacity: 0 }}
                      transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                    >
                      {/* HERO: the exercise, the set, the numbers. */}
                      <section className="px-5 pt-6">
                        <div className="flex items-start gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-2 text-eyebrow text-accent">
                              {supersetLabel(stack, curIdx) && (
                                <span data-testid="superset-badge" className="rounded-md border border-accent/30 px-1.5 py-0.5 text-[11px] font-semibold tracking-normal">{supersetLabel(stack, curIdx)}</span>
                              )}
                              {tDyn(prettyLabel(activeWorkout))}
                            </p>
                            <h2 className="mt-2 font-display text-[32px] font-bold leading-[1.05] tracking-tight text-white">{curName}</h2>
                          </div>
                          {sessionState !== 'rest' && <FittySlot cue={fitty.cue} cueKey={fitty.key} size={84} streak={streak} />}
                        </div>

                        {sessionState === 'exerciseDone' ? (
                          <motion.div
                            initial={reduceMotion ? false : { scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ type: 'spring', stiffness: 500, damping: 24 }}
                            className="mt-6"
                            data-testid="exercise-done"
                          >
                            <p className="font-display text-2xl font-bold text-accent">{t('Exercise complete!')}</p>
                            <p className="mt-1 text-sm text-text-dim">{t('How hard was that? Rate it below, then keep going.')}</p>
                          </motion.div>
                        ) : (
                          <div className="mt-6 flex items-end gap-6" data-testid="set-hero">
                            <div>
                              <p className="text-eyebrow text-text-dim">{t('Set')}</p>
                              <p className="num mt-1 font-display text-[40px] font-bold leading-none tabular-nums text-white">
                                {prog.current}<span className="text-xl text-text-dim">/{prog.total}</span>
                              </p>
                            </div>
                            <div className="h-10 w-px bg-white/[0.08]" aria-hidden="true" />
                            <div>
                              <p className="text-eyebrow text-text-dim">{t('Reps')}</p>
                              <p className="num mt-1 font-display text-[40px] font-bold leading-none tabular-nums text-white">{targetRow?.reps ?? '–'}</p>
                            </div>
                            {!bodyweightNow && (targetRow?.weight ?? 0) > 0 && (
                              <>
                                <div className="h-10 w-px bg-white/[0.08]" aria-hidden="true" />
                                <div className="min-w-0">
                                  <p className="text-eyebrow text-text-dim">{units.loadUnit}</p>
                                  <p className="num mt-1 font-display text-[40px] font-bold leading-none tabular-nums text-white">
                                    {Math.round(units.loadValue(targetRow?.weight ?? 0) * 10) / 10}
                                  </p>
                                </div>
                              </>
                            )}
                          </div>
                        )}

                        {/* Coach line and progressive overload: sentences, not boxes. */}
                        {progression && (
                          <p className="mt-5 text-sm leading-snug text-white/90">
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
                        )}
                        {/* Progressive overload: gold, because it is a distinct
                            signal from "on plan": the load actually went up. */}
                        {progression && progression.trend === 'up' && (
                          <p className="mt-2 flex items-center gap-2 text-sm font-medium text-white">
                            <Flame size={16} className="shrink-0 text-accent-4" aria-hidden="true" />
                            <span>
                              {emphasise(t('Progressive overload — {load} vs your last session'), {
                                load: <span className="num font-semibold text-accent-4">+{units.formatLoad(2.5)}</span>,
                              })}
                            </span>
                          </p>
                        )}

                        {/* Form check, offered right here for moves the camera can judge. */}
                        {isCameraSuitable(curName) && (
                          <button
                            type="button"
                            data-testid="form-check-open"
                            onClick={() => { void haptic('light'); setShowFormCheck(true); }}
                            className="mt-5 inline-flex h-11 items-center gap-2 rounded-full border border-accent/40 px-4 text-sm font-semibold text-accent"
                          >
                            <Camera size={16} aria-hidden="true" />
                            {t('Check my form')}
                            <span className="num text-xs font-bold text-accent-4 tabular-nums">{t('+{n} XP', { n: FORM_XP.base })}</span>
                          </button>
                        )}
                      </section>

                      {/* ROWS: the set log, effort, muscles, what is next. Hairlines, no cards. */}
                      <section className="mt-6 border-t border-white/[0.08] px-5 pt-5 space-y-5">
                        {/* One row per set. Weights typed in kg or lb, stored in kg
                            (units.loadToKg). Ticking a set starts the rest timer. */}
                        <SetTable
                          rows={rows}
                          onRows={setRows}
                          units={units}
                          handle={(h) => { tableHandles.current[curIdx] = h; }}
                          bodyweight={!!stack[curIdx]?.bodyweight || modalityOf(activeWorkout) !== 'strength'}
                          onDone={(i) => {
                            haptic('medium');
                            onSetDone();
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
                        {groupAt(stack, curIdx).slice(1).map((idx, k) => (
                          <div key={idx} data-testid="superset-member" className="border-t border-white/[0.08] pt-4">
                            <p className="text-xs font-semibold text-accent ml-1 mb-1.5">
                              <span className="mr-2 rounded-md bg-accent/15 border border-accent/30 px-1.5 py-0.5 text-[11px]">{supersetLabel(stack, idx)}</span>
                              {stack[idx]?.name}
                            </p>
                            <SetTable
                              rows={extraRows[idx] || []}
                              onRows={(r) => setExtraRows((prev) => ({ ...prev, [idx]: r }))}
                              units={units}
                              handle={(h) => { tableHandles.current[idx] = h; }}
                              bodyweight={!!stack[idx]?.bodyweight || modalityOf(activeWorkout) !== 'strength'}
                              onDone={(i) => {
                                haptic('medium');
                                onSetDone();
                                const group = groupAt(stack, curIdx);
                                const all = group.map((gi) => (gi === curIdx ? rows : extraRows[gi] || []));
                                if (shouldRest(all, k + 1, i, group[group.length - 1] < stack.length - 1)) setRestRemaining(DEFAULT_REST);
                              }}
                            />
                          </div>
                        ))}

                        <div className="border-t border-white/[0.08] pt-4" data-testid="effort-row">
                          <p className={cn('text-xs font-medium ml-1 mb-2', sessionState === 'exerciseDone' ? 'text-accent' : 'text-text-dim')}>{t('Effort')}</p>
                          <div className="flex gap-1.5">
                            {[1, 2, 3, 4, 5].map(v => (
                              <motion.button
                                key={v}
                                type="button"
                                whileTap={reduceMotion ? undefined : { scale: 0.92 }}
                                onClick={() => { void haptic('selection'); setDifficulty(v); }}
                                aria-label={t('Effort {n} of 5', { n: v })}
                                aria-pressed={difficulty === v}
                                className={cn(
                                  'h-12 flex-1 rounded-lg num font-display text-xl font-bold transition-colors',
                                  difficulty === v ? 'bg-accent text-[#06070A]' : 'border border-white/[0.08] text-text-dim',
                                )}
                              >
                                {v}
                              </motion.button>
                            ))}
                          </div>
                          <p className="text-xs text-text-mute mt-1.5 ml-1">{t('1 = easy, 5 = all out')}</p>
                        </div>

                        {/* Live muscle activation. Reuses the biomechanics engine, so
                            the heatmap is driven by the same solved joint angles the
                            Lab uses rather than a decorative loop. One tap away. */}
                        {hasClipFor(stack[curIdx]?.id) && (
                          <div className="border-t border-white/[0.08] pt-1">
                            <button
                              type="button"
                              onClick={() => setShowMuscles((v) => !v)}
                              aria-expanded={showMuscles}
                              data-testid="muscles-toggle"
                              className="flex min-h-[48px] w-full items-center gap-3 text-left"
                            >
                              <span className="flex-1 text-sm font-semibold text-white">{t('Muscle activation')}</span>
                              <ChevronDown size={16} className={cn('text-text-dim transition-transform', showMuscles && 'rotate-180')} aria-hidden="true" />
                            </button>
                            {showMuscles && (
                              <div className="relative h-52 overflow-hidden rounded-xl bg-surface">
                                <AnatomyViewer exerciseId={stack[curIdx]?.id} showAngles={false} />
                                {exerciseMotionNote(stack[curIdx]?.id) && (
                                  <p className="pointer-events-none absolute left-3 top-3 text-[10px] text-white/60">{t('Simplified demo')}</p>
                                )}
                                <button
                                  type="button"
                                  data-testid="see-in-3d"
                                  onClick={() => { haptic('light'); navigate(`/lab?exercise=${encodeURIComponent(stack[curIdx]?.id ?? '')}`); }}
                                  className="absolute bottom-3 right-3 h-11 px-3 rounded-lg bg-black/50 text-[12px] font-semibold text-white"
                                >
                                  {t('See it in 3D')}
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Next exercise preview. */}
                        {upNext && (
                          <div className="flex items-center gap-3 border-t border-white/[0.08] py-4" data-testid="up-next">
                            <span className="text-eyebrow text-text-dim">{t('Up next')}</span>
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{upNext.name}</span>
                            <span className="num text-xs text-text-dim tabular-nums">{prescription(upNext)}</span>
                          </div>
                        )}
                      </section>
                    </motion.div>
                  </AnimatePresence>
                </div>

                {/* ONE primary action per state (lib/sessionFlow.ts). */}
                <div ref={ctaRef} className="border-t border-white/[0.06] px-5 pt-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
                  {primary === 'doneSet' && (
                    <ChunkyButton onClick={settled(doneSet)} data-testid="cta-done-set">
                      <Check size={18} strokeWidth={3} aria-hidden="true" />
                      {t('Done set')}
                    </ChunkyButton>
                  )}
                  {(primary === 'next' || primary === 'finish') && (
                    <ChunkyButton onClick={settled(nextExercise)} data-testid="cta-advance">
                      <span>{advanceLabel}</span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </ChunkyButton>
                  )}
                  {primary === 'saving' && (
                    <ChunkyButton disabled aria-label={t('Saving…')}>
                      <Loader2 className="animate-spin" size={18} />
                    </ChunkyButton>
                  )}
                  {/* Leaving an exercise early stays one quiet tap away. */}
                  {secondary && (
                    <button
                      type="button"
                      onClick={settled(nextExercise)}
                      disabled={isSaving}
                      data-testid="cta-skip-ahead"
                      className="mt-2 flex h-11 w-full items-center justify-center text-sm font-semibold text-text-dim disabled:opacity-50"
                    >
                      {advanceLabel}
                    </button>
                  )}
                </div>

                <AnimatePresence>
                  {menuOpen && (
                    <SessionMenu
                      showFormCheck={!isCameraSuitable(curName)}
                      onFormCheck={() => { setMenuOpen(false); setShowFormCheck(true); }}
                      confirmQuit={confirmQuit}
                      onQuit={() => {
                        haptic('light');
                        if (!confirmQuit) {
                          setConfirmQuit(true);
                          return;
                        }
                        setConfirmQuit(false);
                        setMenuOpen(false);
                        setActiveWorkout(null);
                      }}
                      onQuitBlur={() => setConfirmQuit(false)}
                      onClose={() => { setMenuOpen(false); setConfirmQuit(false); }}
                    />
                  )}
                </AnimatePresence>

                <AnimatePresence>
                  {showFormCheck && (
                    <Suspense fallback={null}>
                      <FormCheck
                        exerciseName={stack[curIdx]?.name || activeWorkout || 'Exercise'}
                        streak={streak}
                        xpChecksLeft={formXpChecksLeft}
                        onClose={(summary) => {
                          setShowFormCheck(false);
                          if (!summary) return;
                          // XP is counted the way the server counts it: the first
                          // FORM_XP.maxPerWorkout checks with a score.
                          const earned = formXpChecksLeft > 0 ? formCheckXp(summary.avgRating) : 0;
                          setFormChecks(prev => [...prev, summary]);
                          if (earned > 0) {
                            react('proud');
                            fly(t('+{n} XP', { n: earned }), 'xp', 200);
                          }
                        }}
                      />
                    </Suspense>
                  )}
                </AnimatePresence>

                {/* Rest: its own focused state. */}
                <AnimatePresence>
                  {restRemaining !== null && (
                    <RestState
                      remaining={restRemaining}
                      total={DEFAULT_REST}
                      nextName={stack[targetIdx]?.name || curName}
                      nextDetail={target ? t('Set {n} of {total}', { n: prog.current, total: prog.total }) : ''}
                      streak={streak}
                      onSkip={settled(skipRest)}
                    />
                  )}
                </AnimatePresence>
              </>
            )}

            {step === 'summary' && (
              <div className="flex flex-col h-full overflow-y-auto px-5 pt-[calc(env(safe-area-inset-top)+12px)] pb-[calc(env(safe-area-inset-bottom)+16px)]" data-testid="session-summary">
                <button
                  onClick={() => { setActiveWorkout(null); }}
                  className="self-end flex h-11 w-11 items-center justify-center rounded-lg text-text-dim hover:text-white"
                  aria-label={t('Close')}
                >
                  <X size={18} />
                </button>
                <div className="flex flex-col items-center text-center">
                  <FittySlot cue="proud" cueKey={1} size={112} streak={streak} />
                  <h2 className="mt-3 font-display text-4xl font-bold text-white tracking-tight">{t('Session complete.')}</h2>
                  <p className="text-text-dim text-sm mt-1">{t('Saved to your training log.')}</p>
                </div>

                {/* The numbers: one row, hairline-divided, no boxes. */}
                <div className="mt-8 grid grid-cols-3 border-y border-white/[0.08] py-4" data-testid="summary-stats">
                  <div className="px-1">
                    <p className="text-eyebrow text-text-dim">{t('Calories')}</p>
                    <p className="num mt-1 text-3xl font-bold text-accent tabular-nums">
                      <AnimatedNumber value={Math.round(units.energyValue(calsBurned))} duration={1400} />
                    </p>
                    <p className="text-xs text-text-dim mt-0.5">{t('{unit} burned', { unit: units.energyUnit })}</p>
                  </div>
                  <div className="border-l border-white/[0.08] px-3">
                    <p className="text-eyebrow text-text-dim">{t('Duration')}</p>
                    <p className="num mt-1 text-3xl font-bold text-white tabular-nums">
                      <AnimatedNumber value={Math.floor(timer / 60)} duration={1400} />
                      <span className="text-base text-text-dim">m</span>
                    </p>
                    <p className="text-xs text-text-dim mt-0.5">{t('total time')}</p>
                  </div>
                  <div className="border-l border-white/[0.08] px-3">
                    <p className="text-eyebrow text-text-dim">{t('XP')}</p>
                    <p className="num mt-1 text-3xl font-bold text-accent-4 tabular-nums" data-testid="summary-xp">
                      +<AnimatedNumber value={xpLanded ? (xpLanded.workout ?? 0) + (xpLanded.form ?? 0) : pendingXp} duration={1400} />
                    </p>
                    <p className="text-xs text-text-dim mt-0.5">
                      {xpLanded && (xpLanded.form !== null || formXp === 0)
                        ? t('earned')
                        : formXp > 0 && xpLanded
                          ? t('+{n} form XP pending', { n: formXp })
                          : t('pending')}
                    </p>
                  </div>
                </div>

                {prs.length > 0 && (
                  <motion.section
                    initial={reduceMotion ? false : { opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 380, damping: 24 }}
                    className="mt-6"
                  >
                    <div className="flex items-center gap-2">
                      <Trophy size={14} className="text-accent-4" />
                      <span className="text-eyebrow text-accent-4">{prs.length > 1 ? t('New personal records') : t('New personal record')}</span>
                    </div>
                    <ul className="mt-2 border-t border-white/[0.08]">
                      {prs.map((pr, i) => (
                        <li key={i} className="flex justify-between items-center border-b border-white/[0.08] py-3">
                          <p className="text-white font-medium text-sm">{pr.name}</p>
                          <p className="num text-sm">
                            <span className="text-accent-4 font-semibold">
                              {pr.type === 'weight' ? units.formatLoad(pr.value) : pr.type === 'reps' ? t('{n} reps', { n: pr.value }) : t('{load} 1RM', { load: units.formatLoad(pr.value) })}
                            </span>
                          </p>
                        </li>
                      ))}
                    </ul>
                  </motion.section>
                )}

                {exLogs.length > 0 && (
                  <ul className="mt-6 border-t border-white/[0.08]">
                    {exLogs.map((log, i) => (
                      <li key={i} className="flex justify-between items-center border-b border-white/[0.08] py-3">
                        <div>
                          <p className="text-white font-medium text-sm">{log.name}</p>
                          <p className="num text-xs text-text-dim mt-0.5">{log.sets} × {log.reps}{log.weight > 0 ? ` @ ${units.formatLoad(log.weight)}` : ''}</p>
                        </div>
                        <Check className="text-accent" size={18} strokeWidth={3} />
                      </li>
                    ))}
                  </ul>
                )}

                {formChecks.length > 0 && (
                  <section className="mt-6" data-testid="summary-form-checks">
                    <div className="flex items-center gap-2">
                      <Camera size={14} className="text-accent" />
                      <span className="text-eyebrow text-accent">{t('AI form check')}</span>
                      <span className="num text-xs text-text-dim ml-auto">
                        {t('avg {n}/10', { n: Math.round(
                          (formChecks.reduce((a, c) => a + c.avgRating, 0) / formChecks.length) * 10
                        ) / 10 })}
                      </span>
                    </div>
                    <ul className="mt-2 border-t border-white/[0.08]">
                      {formChecks.map((c, i) => (
                        <li key={i} className="border-b border-white/[0.08] py-3 space-y-1">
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
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <div className="mt-auto space-y-3 pt-8">
                  <ChunkyButton
                    tone="quiet"
                    onClick={() => shareToFeed(exLogs)}
                    disabled={sharing || shared}
                    className="disabled:opacity-60"
                  >
                    {sharing ? (<Loader2 className="animate-spin" size={16} />)
                      : shared ? (<><Check size={16} className="text-accent" /> {t('Shared to feed')}</>)
                      : (<><Share2 size={16} /> {t('Share to community feed')}</>)}
                  </ChunkyButton>
                  <ChunkyButton
                    onClick={() => { setActiveWorkout(null); setShared(false); }}
                  >
                    {t('Done')}
                  </ChunkyButton>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {flights.map((f) => <RewardFlight key={f.key} flight={f} onDone={flightDone} />)}

      {/* Custom workout builder modal */}
      <AnimatePresence>
        {customOpen && (
          <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:p-4">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80" onClick={() => setCustomOpen(false)}
            />
            <motion.div
              initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}
              transition={{ type: 'spring', damping: 28 }}
              className="relative bg-surface w-full max-w-md rounded-t-3xl sm:rounded-3xl p-6 space-y-5 border border-white/[0.06] max-h-[90vh] overflow-y-auto"
            >
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 ai-gradient-box rounded-xl flex items-center justify-center">
                    <Wand2 size={16} className="text-accent" />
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
                {customBuilding ? <><Loader2 className="animate-spin" size={16} /> {t('Building…')}</> : <><Wand2 size={14} /> {t('Build & start')}</>}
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
