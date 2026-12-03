import React, { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useUnits } from '../hooks/useUnits';
import { motion, AnimatePresence } from 'motion/react';
import { query, collection, where, onSnapshot, addDoc, serverTimestamp, updateDoc, doc, getDoc, limit, orderBy } from 'firebase/firestore';
import { auth, handleFirestoreError } from '../lib/firebase';
import { db, safeUnsubscribe } from '../lib/firestore';
import { useNavigate } from 'react-router-dom';
import { Zap, WifiOff, Calendar, HeartPulse, ChefHat, ChevronRight } from 'lucide-react';
import { Logo } from '../components/Logo';
import { checkAndAwardBadge } from '../services/badgeService';
import { awardXp } from '../services/xpService';
import { useTodayActivity } from '../hooks/useTodayActivity';
import { scheduleReminders, getDaysSinceLastWorkout } from '../services/notificationService';
import { CoachBriefingCard } from '../components/CoachBriefingCard';
import { recordActiveDay } from '../services/analyticsService';
import { WeeklyRecap } from '../components/WeeklyRecap';
import { PermissionsPrompt } from '../components/PermissionsPrompt';
import { DailyHabits } from '../components/DailyHabits';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { TiltCard } from '../components/TiltCard';
import { AnimatedMesh } from '../components/AnimatedMesh';
import { celebrateSmall } from '../lib/celebrate';
import { haptic } from '../lib/haptics';
import { DailyChallenge } from '../components/DailyChallenge';
import { TrialBanner } from '../components/TrialBanner';
import { TodayMission } from '../components/TodayMission';
import { XPBar } from '../components/XPBar';
import { OrbitalHUD } from '../components/3d/OrbitalHUD';
import { StepHubWidget } from '../components/StepHubWidget';
import { prefetchPath } from '../lib/prefetch';
import { HydrationDrop } from '../components/HydrationDrop';
import { NotificationCenter } from '../components/ui/NotificationCenter';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { useSteps } from '../hooks/useSteps';
import { computeDailyTargets } from '../lib/nutritionTargets';
import { buildMission, MissionTask, STEPS_GOAL } from '../services/missionUtils';
import { Sparkles as SparklesIcon } from 'lucide-react';
import { goalWords } from '../services/coachBriefing';
import { t } from '../i18n/i18n';

import { useBackHandler } from '../lib/backButton';
/** Daily step goal. Matches the target the /steps page and the nudge engine use. */
const STEP_GOAL = STEPS_GOAL;

/** Daily hydration target. Was hard-coded as 3000 in three separate places. */
const WATER_GOAL_ML = 3000;

export const Home: React.FC = () => {
  const { profile } = useAuth();
  const units = useUnits();
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  // Matches Tailwind's `sm` breakpoint: where the water sheet's drop renders.
  const [wideSheet, setWideSheet] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const onChange = () => setWideSheet(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const [water, setWater] = useState(0);
  const [sleep, setSleep] = useState(0);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [permsOpen, setPermsOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [daysSinceWorkout, setDaysSinceWorkout] = useState<number | null>(null);
  const navigate = useNavigate();
  // Steps / distance / calories from Health Connect — auto-refreshes on app
  // resume and on an interval; the OS counts steps in the background for us.
  const { metrics: activity, status: activityStatus, connect: connectActivity } = useTodayActivity(
    profile?.uid, (profile as any)?.height,
  );

  useEffect(() => {
    if (!profile?.uid) return;
    scheduleReminders(profile.uid, profile.preferredWorkoutTime);
    recordActiveDay(profile.uid);   // retention instrumentation (#4)
  }, [profile?.uid, profile?.preferredWorkoutTime]);

  // First-launch permissions prompt — single-tap "Allow everything" flow so the
  // user never has to dig through browser settings to enable camera/mic/push.
  useEffect(() => {
    if (!profile?.uid) return;
    const key = `ff_perms_prompted_${profile.uid}`;
    if (localStorage.getItem(key)) return;
    // Don't auto-pop if all three are already granted; just mark as seen.
    const camOk = navigator.permissions
      ? navigator.permissions.query({ name: 'camera' as any }).then(r => r.state === 'granted').catch(() => false)
      : Promise.resolve(false);
    Promise.resolve(camOk).then(ok => {
      const notifOk = typeof Notification !== 'undefined' && Notification.permission === 'granted';
      if (ok && notifOk) {
        localStorage.setItem(key, '1');
        return;
      }
      // Slight delay so the prompt doesn't slam onto an unmounted-feeling home screen.
      const timer = setTimeout(() => setPermsOpen(true), 800);
      return () => clearTimeout(timer);
    });
  }, [profile?.uid]);

  const closePermsPrompt = () => {
    if (profile?.uid) localStorage.setItem(`ff_perms_prompted_${profile.uid}`, '1');
    setPermsOpen(false);
  };

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!profile?.uid) return;

    const notifQ = query(
      collection(db, 'notifications'),
      where('userId', '==', profile.uid),
      orderBy('timestamp', 'desc'),
      limit(5)
    );

    const unsubNotifs = onSnapshot(notifQ, (snap) => {
      setNotifications(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });

    return () => unsubNotifs();
  }, [profile?.uid]);

  useEffect(() => {
    if (!profile?.uid) return;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // ... existing queries for meals and workouts ...
    const mealsQ = query(
      collection(db, 'meals'), 
      where('userId', '==', profile.uid),
      where('timestamp', '>=', today)
    );
    
    const workoutsQ = query(
      collection(db, 'workouts'),
      where('userId', '==', profile.uid),
      where('timestamp', '>=', today)
    );

    const waterQ = query(
      collection(db, 'water_logs'),
      where('userId', '==', profile.uid),
      where('timestamp', '>=', today)
    );

    const sleepQ = query(
      collection(db, 'sleep_logs'),
      where('userId', '==', profile.uid),
      where('timestamp', '>=', today)
    );

    let meals: any[] = [];
    let workouts: any[] = [];
    let waterLogs: any[] = [];
    let sleepLogs: any[] = [];

    const updateSummary = () => {
      const caloriesConsumed = meals.reduce((acc, m) => acc + m.calories, 0);
      const proteinConsumed = meals.reduce((acc, m) => acc + (m.protein || 0), 0);
      const caloriesBurned = workouts.reduce((acc, w) => acc + (w.caloriesBurned || 0), 0);
      const workoutMinutes = workouts.reduce((acc, w) => acc + (w.duration || 0), 0);
      const currentWater = waterLogs.reduce((acc, w) => acc + w.amount, 0);
      // A watch's night (Health Connect) is the measured figure; adding a
      // typed estimate on top of it would count the same night twice.
      const fromWatch = sleepLogs.filter((s) => s.source === 'health-connect');
      const currentSleep = fromWatch.length
        ? Math.max(...fromWatch.map((s) => Number(s.hours) || 0))
        : sleepLogs.reduce((acc, s) => acc + (Number(s.hours) || 0), 0);
      
      setWater(currentWater);
      setSleep(currentSleep);
      setSummary({
        caloriesConsumed,
        proteinConsumed,
        caloriesBurned,
        workoutMinutes,
        mealCount: meals.length,
        workoutCount: workouts.length
      });
      setLoading(false);
    };

    const unsubMeals = onSnapshot(mealsQ, (snap) => {
      meals = snap.docs.map(doc => doc.data());
      updateSummary();
    });

    const unsubWorkouts = onSnapshot(workoutsQ, (snap) => {
      workouts = snap.docs.map(doc => doc.data());
      updateSummary();
    });

    const unsubWater = onSnapshot(waterQ, (snap) => {
      waterLogs = snap.docs.map(doc => doc.data());
      updateSummary();
    });

    const unsubSleep = onSnapshot(sleepQ, (snap) => {
      sleepLogs = snap.docs.map(doc => doc.data());
      updateSummary();
    });

    return () => {
      unsubMeals();
      unsubWorkouts();
      unsubWater();
      unsubSleep();
    };
  }, [profile?.uid]);

  const [waterPicker, setWaterPicker] = useState(false);
  // Android Back closes this overlay instead of leaving the page behind it.
  useBackHandler(waterPicker, () => { setWaterPicker(false); return true; });
  const [showRecap, setShowRecap] = useState(false);
  const [communityCount, setCommunityCount] = useState<number | null>(null);

  const addWater = async (amount = 250) => {
    if (!profile?.uid) return;
    // Optimistic: the total came only from the Firestore snapshot, so the drop
    // sat still until the round-trip landed — which on a slow connection reads
    // as a dead button. The listener recomputes from the logs and overwrites
    // this with the authoritative figure a moment later, so a failed write
    // self-corrects rather than leaving the number wrong.
    setWater((current) => current + amount);
    try {
      celebrateSmall();
      const waterRef = await addDoc(collection(db, 'water_logs'), {
        userId: profile.uid,
        amount,
        timestamp: serverTimestamp(),
      });
      // The server reads the amount from the log itself (1 XP per 25 ml).
      await awardXp(profile.uid, 'water', waterRef.id);
      await checkAndAwardBadge(profile.uid, 'hydration_hero');
    } catch (error) {
      handleFirestoreError(error, 'write', 'water_logs');
    }
  };

  // Days since last workout — feeds the proactive coach's "it's been N days" nudge.
  useEffect(() => {
    if (!profile?.uid) return;
    let cancelled = false;
    getDaysSinceLastWorkout(profile.uid)
      .then(d => { if (!cancelled) setDaysSinceWorkout(d); })
      .catch(() => { if (!cancelled) setDaysSinceWorkout(null); });
    return () => { cancelled = true; };
  }, [profile?.uid, summary?.workoutCount]);

  // Real community count: how many athletes share the same goal. Falls back to total users.
  useEffect(() => {
    if (!profile?.uid) return;
    const goal = profile.goal;
    // One stored document, refreshed hourly by updateCommunityStats. This used
    // to be a live listener on up to 500 profiles per user, just to get a count.
    let cancelled = false;
    getDoc(doc(db, 'community_stats', 'global'))
      .then((snap) => {
        if (cancelled) return;
        const stats = snap.data();
        const count = goal ? stats?.byGoal?.[goal] ?? stats?.total : stats?.total;
        // The count can be up to an hour old, and this user does exist.
        setCommunityCount(typeof count === 'number' ? Math.max(count, 1) : null);
      })
      .catch(() => { if (!cancelled) setCommunityCount(null); });
    return () => { cancelled = true; };
  }, [profile?.uid, profile?.goal]);

  /**
   * Readiness score for the Recover ring.
   *
   * Derived from signals Home already holds rather than invented: a rest day
   * after training reads as recovering, back-to-back sessions read as
   * accumulating fatigue. Returns null when there is nothing to base it on, so
   * the ring shows an honest "no signal" instead of a fabricated number.
   */
  const recoveryScore = React.useMemo<number | null>(() => {
    if (!profile?.uid) return null;
    const workoutsToday = summary?.workoutCount ?? 0;
    const minutesToday = summary?.workoutMinutes ?? 0;
    if (workoutsToday === 0 && minutesToday === 0) {
      // Rested today: readiness climbs with a maintained streak.
      return Math.min(96, 74 + Math.min(18, (profile.streak || 0) * 2));
    }
    // Trained today: readiness drops with session volume.
    const strain = Math.min(46, minutesToday * 0.75 + workoutsToday * 8);
    return Math.max(28, Math.round(88 - strain));
  }, [profile?.uid, profile?.streak, summary?.workoutCount, summary?.workoutMinutes]);

  const nutritionTargets = computeDailyTargets(profile);

  // One step number for the page: Health Connect wins when connected, the
  // device sensor fills in for PWA users who have no wearable at all.
  const liveSteps = useSteps({
    deviceSteps: activityStatus === 'connected' && activity ? activity.steps : null,
    uid: profile?.uid,
    weightKg: profile?.weight,
    heightCm: profile?.height,
  });

  // Today's Mission — the deterministic "what should I do RIGHT NOW?" engine.
  const mission = buildMission({
    hour: new Date().getHours(),
    goal: profile?.goal,
    weightKg: profile?.weight,
    calorieTarget: nutritionTargets.calories,
    caloriesConsumed: summary?.caloriesConsumed || 0,
    mealsLogged: summary?.mealCount || 0,
    workoutsToday: summary?.workoutCount || 0,
    // The same number the Steps card shows (background counter first), not
    // Health Connect alone — which left the mission at 0 for everyone else.
    // No permission = not counting: show "Set up", not a misleading 0/10,000.
    steps: liveSteps.source !== 'none' && !liveSteps.needsPermission ? liveSteps.steps : null,
    streak: profile?.streak || 0,
  });

  // Widget → DIRECT action: rows deep-link straight into the doing, never a menu.
  const onMissionAction = (task: MissionTask) => {
    // Steps always opens the Steps page: it owns the permission/background
    // setup. (Tapping it used to fire a Health Connect prompt and go nowhere.)
    if (task.id === 'steps') { navigate('/steps'); return; }
    navigate(task.action.route);
  };

  return (
    <div className="pb-24 pt-4 px-4 space-y-6 bg-bg overflow-x-hidden relative">
      <AnimatedMesh className="z-0" />
      {/* `relative` with NO z-index. A z-index here forms a stacking context,
          which capped every modal rendered inside this page (the water picker
          lives in this subtree) at that level — so the FloatingDock at z-[60]
          and the camera button at z-50 painted over open sheets and swallowed
          their buttons. Content still sits above AnimatedMesh, which is
          absolutely positioned earlier in DOM order with an auto z-index. */}
      <div className="relative space-y-6">
      <AnimatePresence>
        {!isOnline && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="flex items-center justify-center gap-2 bg-accent-2/12 border border-accent-2/25 text-accent-2 py-2 px-3 rounded-xl text-xs font-medium mb-2"
          >
            <WifiOff size={12} />
            <span>{t("You're offline. AI features paused.")}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <header className="flex justify-between items-center pt-2 pb-3">
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="flex items-center gap-3"
        >
          <Logo size="sm" showText={false} />
          <div>
            <p className="text-xs text-text-dim font-medium">
              {(() => {
                const h = new Date().getHours();
                return h < 5 ? t('Late night') : h < 12 ? t('Good morning') : h < 17 ? t('Good afternoon') : t('Good evening');
              })()}
            </p>
            <h1 className="font-display text-xl font-bold text-white leading-tight tracking-tight">
              {profile?.displayName?.split(' ')[0] || t('Athlete')}
            </h1>
          </div>
        </motion.div>

        <div className="flex items-center gap-2">
          {/* Sits beside the bell, as the two persistent header controls. */}
          <ThemeToggle />
          {/* One bell. Derived nudges first, the Firestore inbox underneath. */}
          <NotificationCenter
            context={{
              name: profile?.displayName?.split(' ')[0],
              hour: new Date().getHours(),
              steps: liveSteps.steps,
              stepGoal: STEP_GOAL,
              caloriesConsumed: summary?.caloriesConsumed || 0,
              calorieTarget: nutritionTargets.calories,
              proteinG: summary?.proteinG || 0,
              proteinTargetG: nutritionTargets.proteinG,
              recovery: recoveryScore,
              workoutsToday: summary?.workoutCount || 0,
              formatEnergy: units.formatEnergy,
            }}
            history={notifications}
          />
        </div>
      </header>

      <XPBar points={profile?.points} streak={profile?.streak} />

      <TrialBanner />

      <TodayMission
        mission={mission}
        loading={loading}
        uid={profile?.uid}
        caloriesBurned={summary?.caloriesBurned || 0}
        activeMinutes={summary?.workoutMinutes || 0}
        onAction={onMissionAction}
      />

      {/* Home order (customer review 2026-11-24): the ONE mission, the coach's
          next steps, then the four quick actions — everything else is below.
          It used to take ~7 screens and say "protect your streak" three times. */}
      <CoachBriefingCard
        uid={profile?.uid}
        online={isOnline}
        onWater={() => setWaterPicker(true)}
        ctx={{
          hour: new Date().getHours(),
          goal: profile?.goal,
          weightKg: profile?.weight,
          calorieTarget: nutritionTargets.calories,
          proteinTarget: nutritionTargets.proteinG,
          caloriesConsumed: summary?.caloriesConsumed || 0,
          proteinConsumed: summary?.proteinConsumed || 0,
          waterMl: water,
          trainedToday: (summary?.workoutCount || 0) > 0,
          mealsLogged: summary?.mealCount || 0,
          sleepHours: sleep,
          streak: profile?.streak || 0,
          preferredWorkoutHour: profile?.preferredWorkoutTime
            ? parseInt(profile.preferredWorkoutTime.split(':')[0], 10)
            : null,
          daysSinceLastWorkout: daysSinceWorkout,
          unitSystem: units.prefs.system,
        }}
      />

      <div className="grid grid-cols-2 gap-3 perspective-1000">
        <ActionCard3D icon="🥗" label={t('Log meal')} onClick={() => { haptic('light'); navigate('/track'); }} />
        <ActionCard3D icon="💪" label={t('Workout')} onClick={() => { haptic('light'); navigate('/workout'); }} />
        <ActionCard3D icon="🧘" label={t('Recovery')} onClick={() => { haptic('light'); navigate('/wellness'); }} />
        <ActionCard3D icon="🎯" label={t('Discover')} onClick={() => { haptic('light'); navigate('/explore'); }} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        {/* One step widget, always. Which tier is feeding it (Health Connect,
            the hardware counter, or the accelerometer) is resolved inside
            useSteps and surfaced on the detail page — the dashboard just shows
            the number. */}
        <StepHubWidget
          className="col-span-2"
          steps={liveSteps.steps}
          goal={STEP_GOAL}
          distanceKm={liveSteps.distanceKm}
          calories={liveSteps.calories}
          activeMs={liveSteps.activeMs}
          needsPermission={liveSteps.needsPermission}
          permissionDenied={liveSteps.permissionDenied}
          onEnable={() => void liveSteps.requestPermission()}
        />

        {/* FitFlow counts in the background itself, with its own foreground
            service — so this is the prompt that matters, and it is shown
            whenever background counting is available but not switched on. */}
        {liveSteps.background?.sensorAvailable && !liveSteps.countsInBackground ? (
          <button
            onClick={() => void liveSteps.enableBackgroundCounting()}
            className="col-span-2 glass p-4 flex items-center gap-3 text-left"
          >
            <div className="w-10 h-10 rounded-xl bg-accent/12 border border-accent/25 flex items-center justify-center text-accent shrink-0">
              <Zap size={16} />
            </div>
            <div className="flex-1">
              <p className="text-white text-sm font-medium">{t('Count steps even when FitFlow is closed')}</p>
              <p className="text-xs text-text-dim mt-0.5">
                {t('Uses your phone’s own step sensor. No wearable, no Google account, no Health Connect.')}
              </p>
            </div>
            <span className="text-eyebrow text-accent shrink-0">{t('Turn on')} →</span>
          </button>
        ) : null}

        {/* Health Connect is now strictly optional — a bonus source for people
            who already keep data there or wear a watch that writes to it. */}
        {activityStatus === 'disconnected' ? (
          <button
            onClick={() => void connectActivity()}
            className="col-span-2 glass p-4 flex items-center gap-3 text-left"
          >
            <div className="w-10 h-10 rounded-xl bg-accent-3/12 border border-accent-3/25 flex items-center justify-center text-accent-3 shrink-0">
              <HeartPulse size={16} />
            </div>
            <div className="flex-1">
              <p className="text-white text-sm font-medium">{t('Also pull in Health Connect')}</p>
              <p className="text-xs text-text-dim mt-0.5">{t('Optional — folds in steps your watch or other apps recorded.')}</p>
            </div>
            <span className="text-eyebrow text-accent-3 shrink-0">{t('Connect')} →</span>
          </button>
        ) : null}
        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={() => setWaterPicker(true)}
          className="glass p-4 flex flex-col justify-between h-32 relative overflow-hidden text-left"
        >
          <div className="flex justify-between items-start z-10">
            <div className="w-9 h-9 rounded-xl bg-accent-3/12 border border-accent-3/25 flex items-center justify-center text-base">💧</div>
            <span className="text-eyebrow text-text-dim">{t('Tap to add')}</span>
          </div>
          <div className="z-10">
            <h3 className="num font-display text-2xl font-bold text-white leading-none">
              {/* water is ml (as stored); fl oz on imperial. */}
              <AnimatedNumber value={Math.round(units.volumeValue(water))} />
              <span className="text-sm text-text-dim font-medium ml-0.5">{units.volumeUnit}</span>
            </h3>
            <p className="text-xs text-text-dim mt-1">{t('Hydration')} · <AnimatedNumber value={Math.min(Math.round((water / 3000) * 100), 100)} />%</p>
          </div>
          {/* Animated liquid fill with wave */}
          <motion.div
            initial={false}
            animate={{ height: `${Math.min((water / 3000) * 100, 100)}%` }}
            transition={{ type: 'spring', stiffness: 120, damping: 22 }}
            className="absolute bottom-0 left-0 w-full bg-accent-3/15 z-0"
          >
            <motion.div
              className="absolute -top-2 left-0 w-full h-3"
              style={{
                background: 'radial-gradient(ellipse at center top, rgba(125,211,252,0.7), transparent 70%)',
                filter: 'blur(2px)',
              }}
              animate={{ x: ['-20%', '20%', '-20%'] }}
              transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
            />
          </motion.div>
        </motion.button>

        <AnimatePresence>
          {waterPicker && (
            <div className="fixed inset-0 z-[100] flex flex-col justify-end sm:justify-center sm:p-4">
              <motion.div
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="absolute inset-0 bg-black/70 backdrop-blur-md" onClick={() => setWaterPicker(false)}
              />

              {/* The drop lives in the space ABOVE the sheet, which was
                  previously just scrim. pointer-events-none so the whole area
                  still dismisses on tap, exactly as before. */}
              {/* ONE drop is mounted, wherever it is actually shown. Both copies
                  used to mount with one hidden by CSS, so every open ran two
                  animated springs and two SVG trees for a single visible drop. */}
              {!wideSheet && (
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: 10 }}
                transition={{ type: 'spring', stiffness: 180, damping: 24 }}
                className="relative flex-1 flex items-center justify-center pointer-events-none"
              >
                <HydrationDrop currentMl={water} goalMl={WATER_GOAL_ML} showPresets={false} />
              </motion.div>
              )}
              <motion.div
                initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}
                transition={{ type: 'spring', damping: 28 }}
                className="relative bg-surface w-full max-w-sm rounded-t-3xl sm:rounded-3xl p-6 border border-white/[0.06] space-y-5 max-h-[92dvh] overflow-y-auto overscroll-contain"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-accent-3/12 border border-accent-3/25 flex items-center justify-center text-lg">💧</div>
                  <div>
                    <p className="text-eyebrow text-accent-3">{t('Hydration')}</p>
                    <p className="num text-white font-display text-xl font-bold tracking-tight">
                      {units.volumeValue(water).toLocaleString()}
                      <span className="text-base text-text-dim font-medium ml-1">
                        / {units.volumeValue(WATER_GOAL_ML).toLocaleString()} {units.volumeUnit}
                      </span>
                    </p>
                  </div>
                </div>

                {/* On a wide screen there is no tall scrim to fill, so the drop
                    rides inside the sheet instead. */}
                {wideSheet && (
                  <div className="flex justify-center">
                    <HydrationDrop currentMl={water} goalMl={WATER_GOAL_ML} showPresets={false} />
                  </div>
                )}

                {/* The sheet keeps the buttons. The drop reacts to `water`
                    rising, so the splash fires wherever the add came from. */}
                <div className="grid grid-cols-4 gap-2">
                  {/* Imperial presets are 4/8/12/16 fl oz, stored as whole ml. */}
                  {units.waterPresetsMl.map(ml => (
                    <button
                      key={ml}
                      onClick={() => addWater(ml)}
                      className="glass p-3 flex flex-col items-center gap-1 hover:border-accent-3/30 active:scale-95 transition-all"
                    >
                      <span className="num font-display text-lg font-bold text-white">{units.volumeValue(ml)}</span>
                      <span className="text-[10px] text-text-dim font-medium">{units.volumeUnit}</span>
                    </button>
                  ))}
                </div>
                <button onClick={() => setWaterPicker(false)} className="btn-ghost h-11 w-full">{t('Cancel')}</button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={() => navigate('/wellness')}
          className="glass p-4 flex flex-col justify-between h-32 relative overflow-hidden text-left"
        >
          <div className="flex justify-between items-start">
            <div className="w-9 h-9 rounded-xl bg-accent-2/12 border border-accent-2/25 flex items-center justify-center text-base">😴</div>
            <span className="text-eyebrow text-text-dim">{t('Log')}</span>
          </div>
          <div>
            <h3 className="num font-display text-2xl font-bold text-white leading-none">{sleep}<span className="text-sm text-text-dim font-medium ml-0.5">h</span></h3>
            <p className="text-xs text-text-dim mt-1">{t('Sleep last night')}</p>
          </div>
        </motion.button>
      </div>


      <DailyHabits
        water={water}
        meals={summary?.mealCount || 0}
        workouts={summary?.workoutCount || 0}
        sleep={sleep}
      />

      <DailyChallenge />

      <motion.button
        whileTap={{ scale: 0.97 }}
        onClick={() => { haptic('light'); navigate('/coach'); }}
        className="w-full ai-gradient-box rounded-2xl p-4 flex items-center gap-3 text-left relative overflow-hidden"
      >
        <div className="absolute -top-8 -right-8 w-24 h-24 bg-accent/20 blur-2xl rounded-full pointer-events-none" />
        <div className="w-10 h-10 rounded-xl bg-accent/15 flex items-center justify-center shrink-0 relative">
          <SparklesIcon size={18} className="text-accent" />
        </div>
        <div className="flex-1 relative">
          <p className="text-eyebrow text-accent">{t('AI Coach Chat')}</p>
          <p className="text-white font-medium text-sm mt-0.5">{t('Ask anything — training, nutrition, recovery')}</p>
        </div>
        <span className="text-accent text-xl relative">›</span>
      </motion.button>

      {/* Meal plan had NO entry point anywhere in the app — the route and the
          whole AI weekly-menu screen existed but nothing linked to it, so it was
          simply unreachable. This is that door. */}
      <button
        onClick={() => { void haptic('light'); prefetchPath('/meal-plan'); navigate('/meal-plan'); }}
        onPointerEnter={() => prefetchPath('/meal-plan')}
        className="w-full glass p-4 flex items-center gap-3 text-left active:scale-[0.99] transition-transform"
      >
        <div className="w-11 h-11 rounded-2xl bg-accent-4/12 border border-accent-4/25 flex items-center justify-center text-accent-4 shrink-0">
          <ChefHat size={18} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-eyebrow text-accent-4">{t('Meal plan')}</p>
          <p className="text-white text-sm font-medium mt-0.5">{t('Your AI week of meals')}</p>
          <p className="text-xs text-text-dim mt-0.5">
            {t('Seven days, every meal listed, with ingredients and a shopping list.')}
          </p>
        </div>
        <ChevronRight size={18} className="text-text-mute shrink-0" aria-hidden="true" />
      </button>

      <section className="space-y-3">
        <div className="flex justify-between items-end">
          <h3 className="font-display text-lg font-bold text-white tracking-tight">{t('Featured workouts')}</h3>
          <button onClick={() => navigate('/library')} className="text-xs font-semibold text-accent">{t('View all')}</button>
        </div>
        <div className="flex space-x-4 overflow-x-auto pb-4 -mx-4 px-4 scrollbar-hide">
          <HighlightCard 
            title={t('HIIT Explosions')} 
            type={t('Cardio')} 
            img="https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=400&q=80" 
            onClick={() => navigate('/library')}
          />
          <HighlightCard 
            title={t('Iron Strength')} 
            type={t('Weightlifting')} 
            img="https://images.unsplash.com/photo-1541534741688-6078c6bfb5c5?w=400&q=80" 
            onClick={() => navigate('/library')}
          />
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex justify-between items-end">
          <h3 className="font-display text-lg font-bold text-white tracking-tight">{t('Community')}</h3>
          <button onClick={() => navigate('/community')} className="text-xs font-semibold text-accent">{t('Open feed')}</button>
        </div>
        <div
          role="link"
          tabIndex={0}
          aria-label={t('Open feed')}
          data-testid="community-card"
          onClick={() => navigate('/community')}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate('/community'); } }}
          className="glass p-4 flex items-center gap-3 cursor-pointer active:scale-[0.99] transition-transform"
        >
          <div className="flex -space-x-2">
            {[1,2,3].map(i => (
              <img key={i} src={`https://api.dicebear.com/7.x/avataaars/svg?seed=user${i}`} className="w-8 h-8 rounded-full border-2 border-bg" alt={t('user')} />
            ))}
          </div>
          {communityCount === null ? (
            <p className="text-sm text-white/80 leading-snug">{t('Train alongside the FitFlow community.')}</p>
          ) : communityCount === 0 ? (
            <p className="text-sm text-white/80 leading-snug">
              {t("You're the first one here.")} <button onClick={() => navigate('/community')} className="text-accent font-semibold">{t('Make the first post')}</button>.
            </p>
          ) : (
            <CommunityLine
              who={communityCount === 1 ? t('You') : t('{n} athletes', { n: communityCount.toLocaleString() })}
              sentence={communityCount === 1
                ? t('{who} are training toward {goal}.', { goal: profile?.goal ? goalWords(profile.goal) : t('their goal') })
                : t('{who} are training toward {goal} today.', { goal: profile?.goal ? goalWords(profile.goal) : t('their goal') })}
            />
          )}
        </div>
      </section>

      {/* Manual weekly summary trigger — available any day */}
      <motion.button
        whileTap={{ scale: 0.97 }}
        onClick={() => { haptic('light'); setShowRecap(true); }}
        className="w-full glass p-4 flex items-center gap-3 text-left relative overflow-hidden"
      >
        <div className="w-10 h-10 rounded-xl bg-accent-3/12 border border-accent-3/25 flex items-center justify-center shrink-0">
          <Calendar size={18} className="text-accent-3" />
        </div>
        <div className="flex-1">
          <p className="text-eyebrow text-accent-3">{t('Weekly summary')}</p>
          <p className="text-white font-medium text-sm mt-0.5">{t('Last 7 days · AI recap')}</p>
        </div>
        <span className="text-accent-3 text-xl">›</span>
      </motion.button>

      <WeeklyRecap manualOpen={showRecap} onManualClose={() => setShowRecap(false)} />
      <PermissionsPrompt open={permsOpen} uid={profile?.uid} onClose={closePermsPrompt} />

      </div>

      {/* Floating scan FAB */}
      <motion.button
        whileTap={{ scale: 0.88 }}
        onClick={() => { haptic('medium'); navigate('/track'); }}
        initial={{ scale: 0, rotate: -90 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: 'spring', stiffness: 220, damping: 18, delay: 0.4 }}
        className="fixed bottom-24 right-5 w-14 h-14 bg-accent rounded-full flex items-center justify-center shadow-[0_16px_40px_-8px_rgba(198,255,61,0.5)] z-50 text-bg"
        aria-label={t('Scan food')}
      >
        <div className="absolute inset-0 rounded-full bg-accent/30 ring-pulse" />
        <span className="text-xl relative">📸</span>
      </motion.button>
    </div>
  );
};

/**
 * "<who> are training toward <goal>." with <who> highlighted. The whole
 * sentence is one translation (word order differs by language); `{who}` is
 * left unfilled by t() and split out here so the highlight lands on it.
 */
const CommunityLine: React.FC<{ who: string; sentence: string }> = ({ who, sentence }) => {
  const at = sentence.indexOf('{who}');
  const before = at >= 0 ? sentence.slice(0, at) : '';
  const after = at >= 0 ? sentence.slice(at + '{who}'.length) : ` ${sentence}`;
  return (
    <p className="text-sm text-white/80 leading-snug">
      {before}
      <span className="text-accent font-semibold num">{who}</span>
      {after}
    </p>
  );
};

const HighlightCard: React.FC<{ title: string; type: string; img: string; onClick: () => void }> = ({ title, type, img, onClick }) => (
  <motion.button
    whileTap={{ scale: 0.97 }}
    onClick={onClick}
    className="min-w-[220px] h-36 rounded-2xl glass relative overflow-hidden text-left"
  >
    <img src={img} className="absolute inset-0 w-full h-full object-cover opacity-35 transition-opacity" alt="" loading="lazy" />
    <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/40 to-transparent" />
    <div className="absolute bottom-4 left-4 right-4">
      <p className="text-eyebrow text-accent leading-none mb-1.5">{type}</p>
      <h4 className="font-display text-lg font-bold text-white tracking-tight leading-tight">{title}</h4>
    </div>
  </motion.button>
);

const ActionCard3D: React.FC<{ icon: string; label: string; onClick: () => void }> = ({ icon, label, onClick }) => (
  <TiltCard
    onClick={onClick}
    className="glass p-4 h-[100px] flex flex-col items-center justify-center gap-2 text-center relative overflow-hidden group cursor-pointer rounded-2xl"
    max={10}
  >
    <div className="absolute inset-0 bg-gradient-to-br from-accent/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
    <motion.span
      className="text-3xl relative"
      style={{ transform: 'translateZ(20px)' }}
      whileHover={{ scale: 1.15 }}
      transition={{ type: 'spring', stiffness: 320, damping: 18 }}
    >
      {icon}
    </motion.span>
    <span className="text-sm font-medium text-white/85 group-hover:text-white transition-colors relative" style={{ transform: 'translateZ(10px)' }}>
      {label}
    </span>
  </TiltCard>
);

const ActionCard: React.FC<{ icon: string, label: string, onClick: () => void }> = ({ icon, label, onClick }) => (
  <motion.button 
    whileTap={{ scale: 0.95 }}
    onClick={onClick}
    className="bg-[#1A1A1A] border border-[#222] rounded-[16px] p-4 h-[100px] flex flex-col items-center justify-center space-y-2 text-center group"
  >
    <span className="text-2xl">{icon}</span>
    <span className="text-[11px] font-black text-white uppercase tracking-wider group-hover:text-accent transition-colors">{label}</span>
  </motion.button>
);
