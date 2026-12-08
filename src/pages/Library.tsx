import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Play, Clock, Search, ChevronLeft, X, Dumbbell, Activity, Compass, Plus, SlidersHorizontal, Check, Trash2, Save, Youtube, Box } from 'lucide-react';
import { openExternal } from '../lib/openExternal';
import { ExerciseImage } from '../components/ExerciseImage';
import { useNavigate } from 'react-router-dom';
import exercisesData from '../data/exerciseLibrary.json';
import { Exercise, WorkoutRecord } from '../types';
import { useAuth } from '../hooks/useAuth';
import { logWorkout } from '../services/dataService';
import { useToast } from '../hooks/useToast';
import { cn } from '../lib/utils';
import { t, tDyn, tMuscle } from '../i18n/i18n';
import { ExerciseProgress } from '../components/ExerciseProgress';
// Data-only module (no three.js): decides whether to offer the 3D demo.
import { exerciseMotionNote, hasExerciseMotion } from '../biomechanics/exerciseMotions';
import { useUnits } from '../hooks/useUnits';
import { UnitInput } from '../components/UnitInput';
import { saveWorkoutPlan, listWorkoutPlans, deleteWorkoutPlan, WorkoutPlan } from '../services/workoutPlanService';
import { isLinkedToNext, normalise, supersetLabel, toggleLink } from '../lib/superset';
import { MUSCLE_GROUPS, EQUIPMENT, CATEGORIES as TAXONOMY_CATEGORIES, DIFFICULTIES as TAXONOMY_DIFFICULTIES } from '../data/taxonomy';

import { useBackHandler } from '../lib/backButton';
import { celebrateTask } from '../components/fitty/fittyVictory';
import { awardFor } from '../services/xpService';
// Filter vocabulary comes from src/data/taxonomy.ts, the same source the data
// is normalised against. Held separately here, the two drifted: the equipment
// list omitted six values the dataset actually used (Yoga Mat, Bench, Pull-up
// Bar, Jump Rope, Wall, Box) so those exercises were unfilterable, and the
// 'Resistance Band' chip matched nothing at all.
const CATEGORIES = ['All', ...TAXONOMY_CATEGORIES];
const DIFFICULTIES = ['All', ...TAXONOMY_DIFFICULTIES];

export const Library: React.FC = () => {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const units = useUnits();
  const { showToast } = useToast();
  
  // Filtering & Sorting State
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [selectedMuscles, setSelectedMuscles] = useState<string[]>([]);
  const [selectedEquip, setSelectedEquip] = useState<string[]>([]);
  const [difficultyFilter, setDifficultyFilter] = useState('All');
  const [sortBy, setSortBy] = useState<'name' | 'duration' | 'calories' | 'difficulty'>('name');
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  // Exercise Detail & Workout Builder
  const [selectedExercise, setSelectedExercise] = useState<Exercise | null>(null);
  // Android Back closes this overlay instead of leaving the page behind it.
  useBackHandler(!!selectedExercise, () => { setSelectedExercise(null); return true; });
  const [isBuilderMode, setIsBuilderMode] = useState(false);
  const [selectedForWorkout, setSelectedForWorkout] = useState<(Exercise & { sets: number; reps: number; weight: number; userDifficulty: string; superset?: string })[]>([]);
  const [isSavingWorkout, setIsSavingWorkout] = useState(false);
  const [plans, setPlans] = useState<WorkoutPlan[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);

  // Saved sessions the user has built. Loaded once — the list only changes
  // through the two handlers below, which keep it in step locally.
  useEffect(() => {
    let alive = true;
    if (!profile?.uid) { setPlansLoading(false); return; }
    listWorkoutPlans(profile.uid).then((p) => {
      if (alive) { setPlans(p); setPlansLoading(false); }
    });
    return () => { alive = false; };
  }, [profile?.uid]);

  const toggleMuscle = (muscle: string) => {
    setSelectedMuscles(prev => prev.includes(muscle) ? prev.filter(m => m !== muscle) : [...prev, muscle]);
  };

  const toggleEquip = (eq: string) => {
    setSelectedEquip(prev => prev.includes(eq) ? prev.filter(e => e !== eq) : [...prev, eq]);
  };

  const filteredExercises = exercisesData.filter(ex => {
    const matchesCategory = filter === 'All' || ex.category === filter;
    const matchesSearch = ex.name.toLowerCase().includes(search.toLowerCase()) || 
                         ex.muscleGroups.some(m => m.toLowerCase().includes(search.toLowerCase()));
    const matchesDifficulty = difficultyFilter === 'All' || ex.difficulty === difficultyFilter;
    const matchesMuscles = selectedMuscles.length === 0 || ex.muscleGroups.some(m => selectedMuscles.includes(m));
    const matchesEquip = selectedEquip.length === 0 || (ex.equipment && ex.equipment.some(e => selectedEquip.includes(e)));
    
    return matchesCategory && matchesSearch && matchesDifficulty && matchesMuscles && matchesEquip;
  }).sort((a, b) => {
    if (sortBy === 'name') return a.name.localeCompare(b.name);
    if (sortBy === 'duration') return a.duration - b.duration;
    if (sortBy === 'calories') return b.calories_per_minute - a.calories_per_minute;
    if (sortBy === 'difficulty') {
      const order = { 'Beginner': 0, 'Intermediate': 1, 'Advanced': 2 };
      return order[a.difficulty as keyof typeof order] - order[b.difficulty as keyof typeof order];
    }
    return 0;
  });

  const handleSaveToPlan = async (ex: Exercise) => {
    if (!profile?.uid) return;
    // logWorkout never throws — it queues offline on any Firestore failure, so we can
    // always show a positive confirmation to the customer.
    const savedId = await logWorkout(profile.uid, {
      type: ex.name,
      duration: ex.duration,
      caloriesBurned: ex.duration * (ex.calories_per_minute || 5),
      notes: `Library Activity: ${ex.category}`,
    });
    showToast(t('Activity logged to your history'));
    celebrateTask('workout', {
      minutes: ex.duration,
      kcal: ex.duration * (ex.calories_per_minute || 5),
      xp: awardFor(String(savedId)),
    });
    setSelectedExercise(null);
  };

  const addToBuilder = (ex: Exercise) => {
    if (selectedForWorkout.some(e => e.id === ex.id)) {
      // Never a silent no-op: say why nothing changed.
      showToast(t('Already in your session'), 'info');
      return;
    }
    if (selectedForWorkout.length >= 8) {
      showToast(t('Max 8 exercises per session'), "info");
      return;
    }
    setSelectedForWorkout([...selectedForWorkout, { 
      ...ex, 
      sets: 3, 
      reps: 10, 
      weight: 0, 
      userDifficulty: 'Moderate' 
    }]);
  };

  const updateBuilderExercise = (id: string, field: string, value: any) => {
    setSelectedForWorkout(prev => prev.map(ex => 
      ex.id === id ? { ...ex, [field]: value } : ex
    ));
  };

  const removeFromBuilder = (id: string) => {
    // normalise: removing the middle of a pair must not leave a lone "superset".
    setSelectedForWorkout(normalise(selectedForWorkout.filter(e => e.id !== id)));
  };

  /**
   * Save the built stack as a PLAN, not as a completed workout.
   *
   * This used to `addDoc` straight into `workouts` - the collection that means
   * "a session you finished". Nothing ever read it back, so the plan was
   * write-only, while the streak heat-map, the weekly recap, challenge progress,
   * "Week Warrior" and the "you have not trained in N days" nudge all counted it
   * as training that had happened. Picking six exercises credited a full session
   * nobody had performed. See services/workoutPlanService.
   */
  const saveCustomWorkout = async () => {
    if (!profile?.uid || selectedForWorkout.length < 4) {
      showToast(t('Select at least 4 exercises'), "info");
      return;
    }
    setIsSavingWorkout(true);
    try {
      const name = `Custom Stack · ${selectedForWorkout.length} exercises`;
      const exercises = normalise(selectedForWorkout).map(ex => ({
        id: ex.id,
        name: ex.name,
        sets: ex.sets,
        reps: ex.reps,
        weight: ex.weight,
        difficulty: ex.userDifficulty,
        duration: ex.duration,
        caloriesPerMinute: ex.calories_per_minute || 5,
        // Only present when linked: Firestore rejects an `undefined` field.
        ...(typeof ex.superset === 'string' && ex.superset ? { superset: ex.superset } : {}),
      }));
      const id = await saveWorkoutPlan(profile.uid, name, exercises);
      if (!id) {
        // Only reachable when the write genuinely failed. Say so - the previous
        // version claimed "will retry from offline queue" while queueing nothing.
        showToast(t("Couldn't save the session — check your connection"), "error");
        return;
      }
      setPlans(prev => [{
        id,
        name,
        exercises,
        duration: exercises.reduce((a, e) => a + (e.duration || 0), 0),
        calories: Math.round(exercises.reduce((a, e) => a + (e.duration || 0) * e.caloriesPerMinute, 0)),
        createdAt: new Date(),
      }, ...prev]);
      showToast(t('Session saved — start it any time'));
      setIsBuilderMode(false);
      setSelectedForWorkout([]);
    } finally {
      setIsSavingWorkout(false);
    }
  };

  /** Hand the plan to the Workout page, which starts a real timed session. */
  const startPlan = (plan: WorkoutPlan) => {
    navigate("/workout", { state: { startPlan: plan } });
  };

  const removePlan = async (plan: WorkoutPlan) => {
    const ok = await deleteWorkoutPlan(plan.id);
    if (!ok) { showToast(t("Couldn't delete that session"), "error"); return; }
    setPlans(prev => prev.filter(p => p.id !== plan.id));
    showToast(t('Session deleted'));
  };

  return (
    <div className="pb-24 pt-4 px-6 bg-bg min-h-screen">
      <div className="flex justify-between items-end mb-5 pt-2">
        <div>
          <p className="text-eyebrow text-accent">{t('Library')}</p>
          <h1 className="font-display text-3xl font-bold text-white tracking-tight leading-tight mt-1">{t('Exercises')}</h1>
        </div>
        <button
          onClick={() => setIsBuilderMode(!isBuilderMode)}
          className={cn(
            'px-4 h-10 rounded-xl text-sm font-semibold border transition-all',
            isBuilderMode ? 'bg-accent text-bg border-accent' : 'glass text-white',
          )}
        >
          {isBuilderMode ? t('Cancel') : t('Build session')}
        </button>
      </div>

      <div className="relative mb-5">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-text-dim" size={16} />
        <input
          placeholder={t('Search exercises…')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full glass rounded-2xl h-12 pl-11 pr-12 text-sm text-white placeholder:text-text-dim/50 focus:outline-none focus:border-accent/30 transition-colors"
        />
        <button
          onClick={() => setIsFilterOpen(!isFilterOpen)}
          className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center text-text-dim hover:text-accent transition-colors"
          aria-label={t('Filters')}
        >
          <SlidersHorizontal size={16} />
        </button>
      </div>

      <AnimatePresence>
        {isFilterOpen && (
          <motion.div 
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden mb-6 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-surface p-6 rounded-3xl border border-[#222]">
              <div className="space-y-3">
                <p className="text-[10px] font-black uppercase text-accent tracking-widest">{t('Muscle Group')}</p>
                <div className="flex flex-wrap gap-2">
                  {MUSCLE_GROUPS.map(m => (
                    <button 
                      key={m}
                      onClick={() => toggleMuscle(m)}
                      className={cn("px-3 py-1.5 rounded-full text-[8px] font-black uppercase tracking-widest border transition-all",
                        selectedMuscles.includes(m) ? "bg-accent/20 border-accent text-accent" : "bg-bg/50 border-[#333] text-text-dim"
                      )}
                    >
                      {tMuscle(m)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-[10px] font-black uppercase text-accent tracking-widest">{t('Equipment')}</p>
                <div className="flex flex-wrap gap-2">
                  {EQUIPMENT.map(e => (
                    <button 
                      key={e}
                      onClick={() => toggleEquip(e)}
                      className={cn("px-3 py-1.5 rounded-full text-[8px] font-black uppercase tracking-widest border transition-all",
                        selectedEquip.includes(e) ? "bg-accent/20 border-accent text-accent" : "bg-bg/50 border-[#333] text-text-dim"
                      )}
                    >
                      {tDyn(e)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-between items-end md:col-span-2 pt-4 border-t border-[#333]">
                <div className="flex space-x-4">
                  <div className="space-y-2">
                    <p className="text-[8px] font-black uppercase text-text-dim tracking-widest">{t('Difficulty')}</p>
                    <select 
                      value={difficultyFilter} 
                      onChange={(e) => setDifficultyFilter(e.target.value)}
                      className="bg-bg border border-[#333] rounded-lg px-2 py-1 text-[10px] text-white font-black"
                    >
                      {DIFFICULTIES.map(d => <option key={d} value={d}>{d === 'All' ? t('All') : tDyn(d)}</option>)}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <p className="text-[8px] font-black uppercase text-text-dim tracking-widest">{t('Sort By')}</p>
                    <select 
                      value={sortBy} 
                      onChange={(e) => setSortBy(e.target.value as any)}
                      className="bg-bg border border-[#333] rounded-lg px-2 py-1 text-[10px] text-white font-black"
                    >
                      <option value="name">{t('Name')}</option>
                      <option value="duration">{t('Duration')}</option>
                      <option value="calories">{t('Calories/Min')}</option>
                      <option value="difficulty">{t('Difficulty')}</option>
                    </select>
                  </div>
                </div>
                <button 
                  onClick={() => {
                    setSelectedMuscles([]);
                    setSelectedEquip([]);
                    setDifficultyFilter('All');
                    setFilter('All');
                  }}
                  className="text-[10px] font-black text-red-400 uppercase tracking-widest"
                >
                  {t('Reset')}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex space-x-2 overflow-x-auto pb-6 scrollbar-hide -mx-6 px-6">
        {CATEGORIES.map(f => (
          <button 
            key={f}
            onClick={() => setFilter(f)}
            className={cn(
              "px-6 py-2.5 rounded-full text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap",
              filter === f ? "bg-accent text-bg" : "bg-surface text-text-dim border border-[#222]"
            )}
          >
            {f === 'All' ? t('All') : tDyn(f)}
          </button>
        ))}
      </div>

      <AnimatePresence>
        {/* Saved sessions — the plans built here, now actually startable. */}
        {!plansLoading && plans.length > 0 && !isBuilderMode && (
          <div className="mb-8 space-y-3">
            <div className="flex items-center gap-2">
              <Save className="text-accent" size={16} />
              <h2 className="text-sm font-black uppercase text-white tracking-wide">{t('Your sessions')}</h2>
              <span className="text-xs text-text-dim num">{plans.length}</span>
            </div>
            <div className="space-y-2">
              {plans.map(plan => (
                <div
                  key={plan.id}
                  className="glass rounded-2xl p-4 flex items-center gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate">{plan.name}</p>
                    <p className="text-xs text-text-dim num mt-0.5">
                      {t('{n} exercises · {min} min · ~{energy}', { n: plan.exercises.length, min: plan.duration, energy: units.formatEnergy(plan.calories) })}
                    </p>
                  </div>
                  <button
                    onClick={() => startPlan(plan)}
                    className="h-10 px-4 rounded-xl bg-accent text-bg text-xs font-black uppercase flex items-center gap-1.5 shrink-0"
                    aria-label={t('Start {name}', { name: plan.name })}
                  >
                    <Play size={14} /> {t('Start')}
                  </button>
                  <button
                    onClick={() => removePlan(plan)}
                    className="w-10 h-10 rounded-xl glass flex items-center justify-center text-text-dim hover:text-red-400 transition-colors shrink-0"
                    aria-label={t('Delete {name}', { name: plan.name })}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {isBuilderMode && selectedForWorkout.length > 0 && (
          <motion.div 
            initial={{ y: 50, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 50, opacity: 0 }}
            className="mb-8 p-6 bg-surface rounded-[32px] border border-accent/20 space-y-4"
          >
            <div className="flex justify-between items-center">
              <div className="flex items-center space-x-2">
                <Save className="text-accent" size={18} />
                <h3 className="text-sm font-black uppercase text-white">{t('Workout Builder ({n}/8)', { n: selectedForWorkout.length })}</h3>
              </div>
              <button 
                onClick={saveCustomWorkout}
                disabled={isSavingWorkout || selectedForWorkout.length < 4}
                className="bg-accent text-bg px-4 py-2 rounded-xl text-[10px] font-black uppercase disabled:opacity-50"
              >
                {isSavingWorkout ? t('SAVING...') : t('Save Stack')}
              </button>
            </div>
            <div className="flex space-x-4 overflow-x-auto pb-4 scrollbar-hide">
              {selectedForWorkout.map((ex, idx) => (
                <div key={ex.id} className="relative group min-w-[200px] shrink-0">
                  <div className="bg-bg border border-[#333] p-4 rounded-2xl space-y-3">
                    <div className="flex justify-between items-start">
                      <p className="text-[10px] font-black text-white uppercase italic truncate max-w-[120px]">{ex.name}</p>
                      <p className="text-[8px] font-black text-accent uppercase">{ex.duration}m</p>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[7px] font-black text-text-dim uppercase">{t('Sets')}</label>
                        <input 
                          type="number"
                          value={ex.sets}
                          onChange={(e) => updateBuilderExercise(ex.id, 'sets', parseInt(e.target.value) || 0)}
                          className="w-full bg-black/40 border border-white/5 rounded-lg px-2 py-1 text-[10px] text-white font-black"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[7px] font-black text-text-dim uppercase">{t('Reps')}</label>
                        <input 
                          type="number"
                          value={ex.reps}
                          onChange={(e) => updateBuilderExercise(ex.id, 'reps', parseInt(e.target.value) || 0)}
                          className="w-full bg-black/40 border border-white/5 rounded-lg px-2 py-1 text-[10px] text-white font-black"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[7px] font-black text-text-dim uppercase">{t('Weight ({unit})', { unit: units.loadUnit })}</label>
                        {/* Typed in kg or lb, saved in kg (converted once). */}
                        <UnitInput
                          value={ex.weight}
                          unit={units.loadUnit}
                          toDisplay={units.loadValue}
                          fromDisplay={units.loadToKg}
                          onValue={(kg) => updateBuilderExercise(ex.id, 'weight', kg)}
                          aria-label={t('Weight for {name} in {unit}', { name: ex.name, unit: units.loadUnit })}
                          className="w-full bg-black/40 border border-white/5 rounded-lg px-2 py-1 text-[10px] text-white font-black"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[7px] font-black text-text-dim uppercase">{t('Difficulty')}</label>
                        <select
                          value={ex.userDifficulty}
                          onChange={(e) => updateBuilderExercise(ex.id, 'userDifficulty', e.target.value)}
                          className="w-full bg-black/40 border border-white/5 rounded-lg px-1 py-1 text-[9px] text-white font-black"
                        >
                          <option value="Easy">{t('Easy')}</option>
                          <option value="Moderate">{t('Moderate')}</option>
                          <option value="Hard">{t('Hard')}</option>
                          <option value="Extreme">{t('Extreme')}</option>
                        </select>
                      </div>
                    </div>
                    {idx < selectedForWorkout.length - 1 && (
                      <button
                        type="button"
                        data-testid="superset-toggle"
                        aria-pressed={isLinkedToNext(selectedForWorkout, idx)}
                        onClick={() => setSelectedForWorkout(prev => toggleLink(prev, idx))}
                        className={cn(
                          'w-full rounded-lg border px-2 py-1.5 text-[9px] font-black uppercase transition-colors',
                          isLinkedToNext(selectedForWorkout, idx)
                            ? 'border-accent bg-accent/15 text-accent'
                            : 'border-white/10 text-text-dim hover:text-white',
                        )}
                      >
                        {isLinkedToNext(selectedForWorkout, idx)
                          ? `${supersetLabel(selectedForWorkout, idx)} → ${supersetLabel(selectedForWorkout, idx + 1)} · ${t('Superset with next')}`
                          : t('Superset with next')}
                      </button>
                    )}
                  </div>
                  <button
                    onClick={() => removeFromBuilder(ex.id)}
                    className="absolute -top-2 -right-2 bg-red-500 rounded-full p-1.5 text-white shadow-lg opacity-0 group-hover:opacity-100 transition-opacity z-10"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-12">
        {filteredExercises.length > 0 ? filteredExercises.map((ex, i) => (
          <motion.div 
            key={ex.id}
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            // Capped: 137 cards x 0.05 s left the bottom ones invisible for ~7 s.
            transition={{ delay: Math.min(i, 8) * 0.04 }}
            className="group relative h-48 rounded-[24px] overflow-hidden border border-[#222] cursor-pointer"
          >
            <ExerciseThumb exercise={ex as Exercise} />
            <div className="absolute inset-0 bg-gradient-to-t from-bg via-transparent to-transparent" />
            
            {/* z-10 + pointer-events: the full-card "open" overlay below used to sit ON TOP of
                the add-to-plan "+" on a touch screen, so tapping "+" opened the exercise
                sheet instead of adding it. Only the button itself takes taps here. */}
            <div className="absolute inset-x-3 top-3 z-10 flex justify-between pointer-events-none">
              {/* Dark frosted pill: the old accent-on-accent-tint label vanished
                  into bright photos. #FFFFFF, not text-white, so the light-theme
                  .text-white rescue cannot turn it dark on a dark pill — and an
                  explicit rgba, not bg-black/60, because the light theme
                  rewrites every `bg-black/` to a 35% modal veil. */}
              <span className="text-xs font-semibold text-[#FFFFFF] bg-[rgba(0,0,0,0.62)] backdrop-blur-md border border-[rgba(255,255,255,0.22)] px-2.5 py-1 rounded-full">{tDyn(ex.difficulty)}</span>
              {isBuilderMode && (
                <button
                  onClick={(e) => { e.stopPropagation(); addToBuilder(ex as Exercise); }}
                  className={cn(
                    'w-8 h-8 rounded-lg flex items-center justify-center transition-all pointer-events-auto',
                    selectedForWorkout.some(s => s.id === ex.id) ? 'bg-accent text-bg' : 'bg-black/60 text-white hover:bg-accent hover:text-bg',
                  )}
                  aria-label={t('Add to plan')}
                >
                  <Plus size={14} />
                </button>
              )}
            </div>

            <div
              role="button"
              tabIndex={0}
              aria-label={ex.name}
              onClick={() => setSelectedExercise(ex as Exercise)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedExercise(ex as Exercise); } }}
              className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
            >
              <div className="w-12 h-12 rounded-full bg-accent text-bg flex items-center justify-center shadow-[0_8px_24px_-4px_rgba(198,255,61,0.5)]">
                <Play fill="currentColor" size={18} className="ml-0.5" />
              </div>
            </div>

            <div className="absolute inset-x-4 bottom-4 flex justify-between items-end">
              <div className="min-w-0">
                <span className="text-eyebrow text-accent leading-none">{tDyn(ex.category)}</span>
                <h3 className="font-display text-lg font-bold text-white tracking-tight leading-tight mt-1 truncate">{ex.name}</h3>
              </div>
              <div className="flex items-center gap-1 text-text-dim shrink-0">
                <Clock size={11} />
                <span className="num text-xs font-medium">{ex.duration}m</span>
              </div>
            </div>
          </motion.div>
        )) : (
          <div className="col-span-full py-20 flex flex-col items-center justify-center gap-3 text-center">
            <Compass size={36} className="text-text-dim/30" />
            <div className="space-y-1">
              <p className="text-white font-medium">{t('No matches')}</p>
              <p className="text-sm text-text-dim">{t('Try broader filters')}</p>
            </div>
          </div>
        )}
      </div>

      {/* Detail View Modal */}
      <AnimatePresence>
        {selectedExercise && (
          <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/90 backdrop-blur-md"
              onClick={() => setSelectedExercise(null)}
            />
            <motion.div 
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              className="relative bg-bg w-full max-w-2xl h-[92vh] sm:h-auto sm:max-h-[92vh] sm:rounded-3xl overflow-hidden border-t sm:border border-white/[0.06] flex flex-col"
            >
              <ExerciseVideo exercise={selectedExercise} onClose={() => setSelectedExercise(null)} />

              <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
                <div className="flex justify-between items-start gap-3">
                  <div className="space-y-2 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-accent bg-accent/12 border border-accent/25 px-2.5 py-1 rounded-full">{tDyn(selectedExercise.category)}</span>
                      <span className="text-xs text-text-dim font-medium">{tDyn(selectedExercise.difficulty)}</span>
                    </div>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight leading-tight">{selectedExercise.name}</h2>
                  </div>
                  <button
                    data-testid="sheet-add"
                    onClick={() => {
                      // While building a session, Add means add to THE SESSION (it used to log a
                      // finished activity to history, which read as "Add does nothing").
                      if (isBuilderMode) {
                        const had = selectedForWorkout.some(e => e.id === selectedExercise.id);
                        addToBuilder(selectedExercise);
                        if (!had && selectedForWorkout.length < 8) showToast(t('Added to your session'));
                        setSelectedExercise(null);
                      } else {
                        void handleSaveToPlan(selectedExercise);
                      }
                    }}
                    className="btn-3d h-11 px-4 shrink-0"
                  >
                    <Plus size={14} /> {t('Add')}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="glass p-3">
                    <Clock className="text-text-dim" size={14} />
                    <p className="num font-display text-base font-bold text-white mt-1.5">{selectedExercise.duration}m</p>
                    <p className="text-[10px] text-text-dim font-medium">{t('Duration')}</p>
                  </div>
                  <div className="glass p-3">
                    <Activity className="text-text-dim" size={14} />
                    <p className="text-sm font-medium text-white mt-1.5 leading-snug break-words line-clamp-2">{selectedExercise.muscleGroups.map((m) => tMuscle(m)).join(', ')}</p>
                    <p className="text-[10px] text-text-dim font-medium">{t('Focus')}</p>
                  </div>
                  <div className="glass p-3">
                    <Dumbbell className="text-text-dim" size={14} />
                    <p className="text-sm font-medium text-white mt-1.5 leading-snug break-words line-clamp-2">{(selectedExercise.equipment && selectedExercise.equipment.map((q) => tDyn(q)).join(', ')) || t('None')}</p>
                    <p className="text-[10px] text-text-dim font-medium">{t('Equipment')}</p>
                  </div>
                </div>

                <ExerciseProgress exerciseId={selectedExercise.id} name={selectedExercise.name} />

                {hasExerciseMotion(selectedExercise.id) && (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      data-testid="see-in-3d"
                      onClick={() => navigate(`/lab?exercise=${encodeURIComponent(selectedExercise.id)}`)}
                      className="w-full h-12 rounded-2xl bg-accent/10 border border-accent/30 text-accent font-semibold text-sm inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                    >
                      <Box size={16} aria-hidden="true" /> {t('See it in 3D')}
                    </button>
                    {exerciseMotionNote(selectedExercise.id) && (
                      <p className="text-[11px] text-text-dim leading-relaxed px-1">
                        {t('Simplified demo — {note}', { note: tDyn(exerciseMotionNote(selectedExercise.id)) })}
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-3">
                  <h4 className="text-eyebrow text-accent">{t('How to perform')}</h4>
                  <ol className="space-y-2">
                    {selectedExercise.instructions.map((step, idx) => (
                      <li key={idx} className="flex gap-3">
                        <span className="num text-accent font-semibold text-sm w-5 shrink-0">{idx + 1}.</span>
                        <p className="text-sm text-white/85 leading-relaxed">{step}</p>
                      </li>
                    ))}
                  </ol>
                </div>

                {selectedExercise.tips && selectedExercise.tips.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-eyebrow text-accent">{t('Tips')}</h4>
                    <ul className="space-y-2">
                      {selectedExercise.tips.map((tip, idx) => (
                        <li key={idx} className="text-sm text-white/85 bg-accent/8 px-3 py-2 rounded-xl border border-accent/15 leading-relaxed">{tip}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {selectedExercise.commonMistakes && selectedExercise.commonMistakes.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-eyebrow text-accent-2">{t('Avoid')}</h4>
                    <ul className="space-y-2">
                      {selectedExercise.commonMistakes.map((mistake, idx) => (
                        <li key={idx} className="text-sm text-white/85 bg-accent-2/8 px-3 py-2 rounded-xl border border-accent-2/15 leading-relaxed">{mistake}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {selectedExercise.description && (
                  <div className="space-y-2 pb-4">
                    <h4 className="text-eyebrow text-text-dim">{t('About')}</h4>
                    <p className="text-sm text-text-dim leading-relaxed">{selectedExercise.description}</p>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

const ExerciseThumb: React.FC<{ exercise: Exercise }> = ({ exercise }) => (
  <ExerciseImage
    exercise={exercise}
    className="absolute inset-0 w-full h-full opacity-60 group-hover:opacity-80 group-hover:scale-105 transition-all duration-700"
    iconSize={56}
    width={800}
  />
);

const ExerciseVideo: React.FC<{ exercise: Exercise; onClose: () => void }> = ({ exercise, onClose }) => {
  // Many of the saved youtubeIds point to videos that have since been removed,
  // so search results are the primary action — they are always live and return
  // current, relevant tutorials in the user's region.
  const muscle = exercise.muscleGroups?.[0] || '';
  const searchTerms = `${exercise.name} ${muscle} proper form tutorial`.trim();
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchTerms)}`;

  return (
    <div className="aspect-video w-full bg-black relative overflow-hidden">
      <ExerciseImage
        exercise={exercise}
        className="absolute inset-0 w-full h-full"
        iconSize={80}
        width={1280}
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/40" />

      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
        <button
          onClick={() => openExternal(searchUrl)}
          className="w-16 h-16 rounded-full bg-accent text-bg flex items-center justify-center shadow-[0_16px_40px_-8px_rgba(198,255,61,0.55)] hover:scale-105 active:scale-95 transition-transform"
          aria-label={t('Find tutorial on YouTube')}
        >
          <Play size={26} fill="currentColor" className="ml-1" />
        </button>
        <p className="text-white font-display text-lg font-bold tracking-tight leading-tight">
          {t('Find {name} tutorial', { name: exercise.name })}
        </p>
        <button
          onClick={() => openExternal(searchUrl)}
          className="btn-3d h-10 px-5 text-xs"
        >
          <Youtube size={12} />
          {t('Search YouTube')}
        </button>
        <p className="text-text-mute text-[10px] mt-1 max-w-[260px] leading-relaxed">
          {t("Opens live YouTube results so the video is always current — independent of any single creator's upload.")}
        </p>
      </div>

      <button
        onClick={onClose}
        className="absolute top-3 right-3 w-10 h-10 bg-black/60 backdrop-blur-md rounded-full flex items-center justify-center text-white z-10 hover:bg-black/80 transition-colors"
        aria-label={t('Close')}
      >
        <X size={18} />
      </button>
    </div>
  );
};
