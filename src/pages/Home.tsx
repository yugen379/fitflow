import React, { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useUnits } from '../hooks/useUnits';
import { useTheme } from '../hooks/useTheme';
import { motion, AnimatePresence } from 'motion/react';
import { query, collection, where, onSnapshot, addDoc, serverTimestamp, updateDoc, doc, getDoc, limit, orderBy } from 'firebase/firestore';
import { auth, handleFirestoreError } from '../lib/firebase';
import { db, safeUnsubscribe } from '../lib/firestore';
import { useNav } from '../lib/useNav';
import { Footprints, WifiOff, Calendar, HeartPulse, ChefHat, ChevronRight, Droplets, Moon, BookOpen, Leaf, Users } from 'lucide-react';
import { Logo } from '../components/Logo';
import { checkAndAwardBadge } from '../services/badgeService';
import { awardXp, claimFullDay } from '../services/xpService';
import { useTodayActivity } from '../hooks/useTodayActivity';
import { scheduleReminders, getDaysSinceLastWorkout } from '../services/notificationService';
import { CoachBriefingCard } from '../components/CoachBriefingCard';
import { recordActiveDay } from '../services/analyticsService';
import { WeeklyRecap } from '../components/WeeklyRecap';
import { PermissionsPrompt } from '../components/PermissionsPrompt';
import { isIosApp } from '../lib/platform';
import { DailyHabits } from '../components/DailyHabits';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { celebrateSmall } from '../lib/celebrate';
import { haptic } from '../lib/haptics';
import { DailyChallenge } from '../components/DailyChallenge';
import { TrialBanner } from '../components/TrialBanner';
import { TodayMission } from '../components/TodayMission';
import { XPBar } from '../components/XPBar';
import { FittyHomeCard } from '../components/fitty/FittyHomeCard';
import { RECHARGE_XP, RestRecharge, rechargedToday } from '../components/fitty/RestRecharge';
import { StepHubWidget } from '../components/StepHubWidget';
import { prefetchPath } from '../lib/prefetch';
import { HydrationDrop } from '../components/HydrationDrop';
import { NotificationCenter } from '../components/ui/NotificationCenter';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { useSteps } from '../hooks/useSteps';
import { computeDailyTargets } from '../lib/nutritionTargets';
import { buildMission, MissionTask } from '../services/missionUtils';
import { useStepGoal } from '../hooks/useStepGoal';
import { goalWords } from '../services/coachBriefing';
import { t } from '../i18n/i18n';
import { useDayKey } from '../hooks/useDayKey';

import { useBackHandler } from '../lib/backButton';
import { cancelSticker, showSticker } from '../components/fitty/stickerBus';
import { setSheetScene } from '../components/fitty/stickerScenes';
import { fittyReact } from '../components/fitty/fittyVictory';
import { syncWidget } from '../services/widgetService';
import { dayActivity } from '../lib/stepFormulas';

/** Workout types done on foot: TrackActivity's GPS walk and run, and the Library's two. */
const ON_FOOT: ReadonlySet<string> = new Set(['Walking', 'Running', 'Treadmill Run', 'Incline Walk']);

/** Daily hydration target. Was hard-coded as 3000 in three separate places. */
const WATER_GOAL_ML = 3000;

/** A full-width tappable row between two hairlines: no box, no icon tile. */
const ROW = 'w-full flex items-center gap-3 py-4 min-h-[56px] text-left border-y border-white/[0.08] active:bg-white/[0.03] transition-colors';

export const Home: React.FC = () => {
  const { profile } = useAuth();
  const units = useUnits();
  const { theme } = useTheme();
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
  const navigate = useNav();
  // Steps / distance / calories from Health Connect — auto-refreshes on app
  // resume and on an interval; the OS counts steps in the background for us.
  const { metrics: activity, status: activityStatus, connect: connectActivity } = useTodayActivity(
    profile?.uid, (profile as any)?.height,
  );

  useEffect(() => {
    if (!profile?.uid) return;
    scheduleReminders(profile.uid, profile.preferredWorkoutTime);
    recordActiveDay(profile.uid, true);   // a visit: retention only, not a streak day
  }, [profile?.uid, profile?.preferredWorkoutTime]);

  // First-launch permissions prompt — single-tap "Allow everything" flow so the
  // user never has to dig through browser settings to enable camera/mic.
  // Notifications are no longer part of it (owner, 2026-12-17: not on first
  // launch): PushPrimer asks after the first finished mission.
  useEffect(() => {
    if (!profile?.uid) return;
    const key = `ff_perms_prompted_${profile.uid}`;
    if (localStorage.getItem(key)) return;
    if (isIosApp()) return; // the iPhone asks for the camera when it is first used (App Store rule 5.1.1(iv))
    // Don't auto-pop if the camera is already granted; just mark as seen.
    const camOk = navigator.permissions
      ? navigator.permissions.query({ name: 'camera' as any }).then(r => r.state === 'granted').catch(() => false)
      : Promise.resolve(false);
    Promise.resolve(camOk).then(ok => {
      if (ok) {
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

  const dayKey = useDayKey();
  const dayLogs = React.useRef({ key: '', meals: [] as any[], workouts: [] as any[], water: [] as any[], sleep: [] as any[] });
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

    // kept while Home is behind another tab: started empty, each return counted today up from zero again, one list after the other
    const key = `${profile.uid}|${dayKey}`;
    if (dayLogs.current.key !== key) dayLogs.current = { key, meals: [], workouts: [], water: [], sleep: [] };
    const logs = dayLogs.current;

    const updateSummary = () => {
      const { meals, workouts, water: waterLogs, sleep: sleepLogs } = logs;
      const caloriesConsumed = meals.reduce((acc, m) => acc + m.calories, 0);
      const proteinConsumed = meals.reduce((acc, m) => acc + (m.protein || 0), 0);
      const caloriesBurned = workouts.reduce((acc, w) => acc + (w.caloriesBurned || 0), 0);
      const workoutMinutes = workouts.reduce((acc, w) => acc + (w.duration || 0), 0);
      // walks and runs: made of the same steps the counter has
      const onFoot = workouts.filter((w) => ON_FOOT.has(w.type));
      const currentWater = waterLogs.reduce((acc, w) => acc + w.amount, 0);
      // A watch's night (Health Connect) is the measured figure; adding a
      // typed estimate on top of it would count the same night twice.
      const fromWatch = sleepLogs.filter((s) => s.source === 'health-connect');
      const currentSleep = fromWatch.length
        ? Math.max(...fromWatch.map((s) => Number(s.hours) || 0))
        : sleepLogs.reduce((acc, s) => acc + (Number(s.hours) || 0), 0);
      
      setWater(currentWater);
      setSleep(currentSleep);
      const next = {
        day: dayKey,
        caloriesConsumed,
        proteinConsumed,
        caloriesBurned,
        workoutMinutes,
        footKcal: onFoot.reduce((acc, w) => acc + (w.caloriesBurned || 0), 0),
        footMinutes: onFoot.reduce((acc, w) => acc + (w.duration || 0), 0),
        mealCount: meals.length,
        workoutCount: workouts.length
      };
      setSummary((was: any) => (was && Object.entries(next).every(([k, v]) => was[k] === v) ? was : next));
      setLoading(false);
    };

    const unsubMeals = onSnapshot(mealsQ, (snap) => {
      logs.meals = snap.docs.map(doc => doc.data());
      updateSummary();
    });

    const unsubWorkouts = onSnapshot(workoutsQ, (snap) => {
      logs.workouts = snap.docs.map(doc => doc.data());
      updateSummary();
    });

    const unsubWater = onSnapshot(waterQ, (snap) => {
      logs.water = snap.docs.map(doc => doc.data());
      updateSummary();
    });

    const unsubSleep = onSnapshot(sleepQ, (snap) => {
      logs.sleep = snap.docs.map(doc => doc.data());
      updateSummary();
    });

    return () => {
      unsubMeals();
      unsubWorkouts();
      unsubWater();
      unsubSleep();
    };
  }, [profile?.uid, dayKey]);

  const [waterPicker, setWaterPicker] = useState(false);
  // Android Back closes this overlay instead of leaving the page behind it.
  useBackHandler(waterPicker, () => { setWaterPicker(false); return true; });
  // The water picker is a screen of its own for Fitty's water sticker.
  useEffect(() => { setSheetScene(waterPicker ? 'water' : null); return () => setSheetScene(null); }, [waterPicker]);
  const [showRecap, setShowRecap] = useState(false);
  const [recharge, setRecharge] = useState(false);
  const [recharged, setRecharged] = useState(() => rechargedToday(profile?.uid));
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
      cancelSticker('bottle');
      showSticker('thumbs'); // waits until the water sheet is closed
      fittyReact(); // the Home Fitty answers the log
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
  // The user's own daily step goal (set on /steps); 10,000 until they pick one.
  const stepGoal = useStepGoal();
  // the same object while nothing in it changed: his card then sits out every other change on this page
  const fittyInput = React.useMemo(() => ({ recoveryScore, workoutsToday: summary?.workoutCount || 0, workoutMinutes: summary?.workoutMinutes || 0, stepGoal }),
    [recoveryScore, summary?.workoutCount, summary?.workoutMinutes, stepGoal]);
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
    // Steps typed in from a watch count whatever the phone's own counter does.
    steps: liveSteps.manual > 0 || (liveSteps.source !== 'none' && !liveSteps.needsPermission) ? liveSteps.steps : null,
    streak: profile?.streak || 0,
    stepGoal,
  });

  // "Burned" and "Active" under the mission: the steps count, not the workouts alone.
  const moved = dayActivity({
    steps: mission.tasks.find((task) => task.id === 'steps')?.current ?? 0,
    weightKg: profile?.weight,
    workoutKcal: summary?.caloriesBurned || 0,
    workoutMinutes: summary?.workoutMinutes || 0,
    footKcal: summary?.footKcal || 0,
    footMinutes: summary?.footMinutes || 0,
  });

  // The whole mission done: the server pays the full-day x10 (it checks the day
  // itself; a step count that has not synced yet makes it answer "missing", and
  // the next step tick asks again).
  const stepBucket = Math.floor((liveSteps.steps || 0) / 1000);
  useEffect(() => {
    if (profile?.uid && mission.complete) void claimFullDay(profile.uid);
  }, [profile?.uid, mission.complete, stepBucket, summary?.mealCount, summary?.workoutCount]);

  // Fitty's pop-ups: a waiting mission, or a dry afternoon, after the user has
  // been on Home for a while. StickerHost decides whether he really appears.
  const missionsLeft = mission.total - mission.done;
  const missionNext = mission.next;
  const workoutPending = mission.tasks.some((task) => task.id === 'workout' && task.state !== 'done');
  // Android home-screen widget: only once the profile and today's data are in, so a cold start never flashes 0.
  const streakNow = profile?.streak || 0;
  useEffect(() => {
    if (loading || !profile?.uid) return;
    void syncWidget({ streak: streakNow, missionDone: mission.done, missionTotal: mission.total, dayKey });
  }, [loading, profile?.uid, streakNow, mission.done, mission.total, dayKey]);
  // Friends: the same streak and mission numbers, for the friends I share them
  // with (Friends screen). Off the boot path, deduplicated in the service.
  const shareStreak = profile?.shareStreak !== false;
  useEffect(() => {
    if (loading || !profile?.uid) return;
    const uid = profile.uid;
    void import('../services/friendsService')
      .then((m) => m.publishMyStatus(uid, shareStreak, { streak: streakNow, day: dayKey, missionDone: mission.done, missionTotal: mission.total }))
      .catch(() => { /* offline: the next change publishes again */ });
  }, [loading, profile?.uid, shareStreak, streakNow, mission.done, mission.total, dayKey]);
  useEffect(() => {
    cancelSticker('point');
    if (loading || !missionNext || new Date().getHours() < 11) return;
    const timer = window.setTimeout(() => showSticker('point', { missionsLeft, workoutPending }), 20_000);
    return () => window.clearTimeout(timer);
  }, [loading, missionNext, missionsLeft, workoutPending]);
  useEffect(() => {
    cancelSticker('bottle');
    const hour = new Date().getHours();
    const dry = water < WATER_GOAL_ML * (hour >= 16 ? 0.5 : 0.25);
    if (loading || hour < 11 || hour >= 21 || !dry) return;
    const timer = window.setTimeout(() => showSticker('bottle'), 40_000);
    return () => window.clearTimeout(timer);
  }, [loading, water]);

  // Widget → DIRECT action: rows deep-link straight into the doing, never a menu.
  const onMissionAction = (task: MissionTask) => {
    // Steps always opens the Steps page: it owns the permission/background
    // setup. (Tapping it used to fire a Health Connect prompt and go nowhere.)
    if (task.id === 'steps') { navigate('/steps'); return; }
    // Logging a meal lands on Fuel with the AI sheet already open (Fuel reads this flag once).
    if (task.id === 'calories' && task.state !== 'over') { try { sessionStorage.setItem('ff_open_ai', '1'); } catch { /* ignore */ } }
    navigate(task.action.route);
  };

  return (
    // Dark Home is pure #000 (CLAUDE.md s5: pure black behind every mascot animation; Fitty is the screen's hero now,
    // variant A, owner 2026-12-18). Light keeps its own canvas.
    <div className="pb-24 pt-4 px-4 space-y-6 bg-bg overflow-x-hidden relative" style={theme === 'dark' ? { background: '#000000' } : undefined}>
      {/* One still, quiet glow behind the header. It replaces a drifting three-colour mesh and grid. It ends above
          Fitty's head (h-36), so his background stays pure black. */}
      <div className="absolute inset-x-0 top-0 h-36 pointer-events-none" aria-hidden="true"
        style={{ background: 'radial-gradient(ellipse at 15% 0%, rgba(198,255,61,0.10), transparent 62%)' }} />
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
              stepGoal,
              caloriesConsumed: summary?.caloriesConsumed || 0,
              calorieTarget: nutritionTargets.calories,
              proteinG: summary?.proteinConsumed || 0,
              proteinTargetG: nutritionTargets.proteinG,
              recovery: recoveryScore,
              workoutsToday: summary?.workoutCount || 0,
              formatEnergy: units.formatEnergy,
            }}
            history={notifications}
          />
        </div>
      </header>

      {/* Streak lives in Fitty's card below; this corner is reserved for the Flow Energy Orbs counter. */}
      <XPBar points={profile?.points} />

      <FittyHomeCard
        streak={profile?.streak || 0}
        perfectDay={!loading && mission.complete}
        activeToday={loading || mission.done > 0}
        input={fittyInput}
      />

      <TodayMission
        streak={profile?.streak || 0}
        mission={mission}
        // yesterday's totals still stand while the new day's are on their way
        loading={loading || (!!summary && summary.day !== dayKey)}
        uid={profile?.uid}
        caloriesBurned={moved.kcal}
        activeMinutes={moved.minutes}
        onAction={onMissionAction}
      />

      {/* Rest Day Recharge (owner rules): offered only while nothing is done today, once a day. */}
      {!loading && profile?.uid && mission.done === 0 && !recharged && !rechargedToday(profile.uid) && (
        <button type="button" data-testid="rest-recharge-open" onClick={() => setRecharge(true)}
          className="-mt-2 flex min-h-[44px] w-full items-center justify-between px-1 text-sm">
          <span className="text-text-dim">{t('Rest day?')}</span>
          <span className="font-semibold text-accent">{t('Recharge +{n} Energy', { n: RECHARGE_XP })}</span>
        </button>
      )}
      {recharge && profile?.uid && (
        <RestRecharge uid={profile.uid} streak={profile.streak || 0} points={profile.points || 0}
          onClose={(done) => { setRecharge(false); if (done) setRecharged(true); }} />
      )}

      {/* Trial notice sits below the mission so Fitty + all 3 missions fit on the first screen. */}
      <TrialBanner />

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
          stepGoalReached: mission.tasks.some((task) => task.id === 'steps' && task.state === 'done'),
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

      <div className="grid grid-cols-2 gap-3">
        {/* One step widget, always. Which tier is feeding it (Health Connect,
            the hardware counter, or the accelerometer) is resolved inside
            useSteps and surfaced on the detail page — the dashboard just shows
            the number. */}
        <StepHubWidget
          className="col-span-2"
          steps={liveSteps.steps}
          goal={stepGoal}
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
            className={ROW + ' col-span-2'}
          >
            <Footprints size={18} className="text-accent shrink-0" aria-hidden="true" />
            <div className="flex-1">
              <p className="text-white text-sm font-medium">{t('Count steps even when FitFlow is closed')}</p>
              <p className="text-xs text-text-dim mt-0.5">
                {t('Uses your phone’s own step sensor. No wearable, no Google account, no Health Connect.')}
              </p>
            </div>
            <span className="text-eyebrow text-accent shrink-0 inline-flex items-center gap-0.5">{t('Turn on')}<ChevronRight size={14} aria-hidden="true" /></span>
          </button>
        ) : null}

        {/* Health Connect is now strictly optional — a bonus source for people
            who already keep data there or wear a watch that writes to it. */}
        {activityStatus === 'disconnected' && !(liveSteps.background?.sensorAvailable && !liveSteps.countsInBackground) ? (
          <button
            onClick={() => void connectActivity()}
            className={ROW + ' col-span-2'}
          >
            <HeartPulse size={18} className="text-accent-3 shrink-0" aria-hidden="true" />
            <div className="flex-1">
              <p className="text-white text-sm font-medium">{t('Also pull in Health Connect')}</p>
              <p className="text-xs text-text-dim mt-0.5">{t('Optional — folds in steps your watch or other apps recorded.')}</p>
            </div>
            <span className="text-eyebrow text-accent-3 shrink-0 inline-flex items-center gap-0.5">{t('Connect')}<ChevronRight size={14} aria-hidden="true" /></span>
          </button>
        ) : null}
        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={() => setWaterPicker(true)}
          className="col-span-2 rounded-xl bg-surface-2 border border-white/[0.08] p-4 flex flex-col justify-between h-32 relative overflow-hidden text-left"
        >
          <div className="flex justify-between items-start z-10">
            <Droplets size={18} className="text-accent-3" aria-hidden="true" />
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
            <div
              className="ff-hydro-wave absolute -top-2 left-0 w-full h-3"
              style={{
                background: 'radial-gradient(ellipse at center top, rgba(125,211,252,0.7), transparent 70%)',
                filter: 'blur(2px)',
              }}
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
                  <div className="w-10 h-10 rounded-xl bg-accent-3/12 border border-accent-3/25 flex items-center justify-center text-accent-3"><Droplets size={18} aria-hidden="true" /></div>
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
                      data-sfx="water"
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
          className={ROW + ' col-span-2'}
        >
          <Moon size={18} className="text-accent-2 shrink-0" aria-hidden="true" />
          <div className="flex-1">
            <p className="text-sm text-text-dim">{t('Sleep last night')}</p>
            <h3 className="num font-display text-2xl font-bold text-white leading-none mt-1">{sleep}<span className="text-sm text-text-dim font-medium ml-0.5">h</span></h3>
          </div>
          <span className="text-eyebrow text-text-dim shrink-0">{t('Log')}</span>
          <ChevronRight size={16} className="text-text-mute shrink-0" aria-hidden="true" />
        </motion.button>
      </div>


      <DailyHabits
        water={water}
        meals={summary?.mealCount || 0}
        workouts={summary?.workoutCount || 0}
        sleep={sleep}
      />

      <DailyChallenge />

      {/* Meal plan had NO entry point anywhere in the app — the route and the
          whole AI weekly-menu screen existed but nothing linked to it, so it was
          simply unreachable. This is that door. */}
      <button
        onClick={() => { void haptic('light'); prefetchPath('/meal-plan'); navigate('/meal-plan'); }}
        onPointerEnter={() => prefetchPath('/meal-plan')}
        className={ROW}
      >
        <ChefHat size={20} className="text-accent-4 shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <p className="text-eyebrow text-accent-4">{t('Meal plan')}</p>
          <p className="text-white text-sm font-medium mt-0.5">{t('Your AI week of meals')}</p>
          <p className="text-xs text-text-dim mt-0.5">
            {t('Seven days, every meal listed, with ingredients and a shopping list.')}
          </p>
        </div>
        <ChevronRight size={18} className="text-text-mute shrink-0" aria-hidden="true" />
      </button>

      {/* Everything that used to be four tiles and a photo carousel: plain rows, one
          icon set, no stock photos. */}
      <section className="space-y-2" aria-label={t('Explore')}>
        <h3 className="font-display text-lg font-bold text-white tracking-tight">{t('Explore')}</h3>
        <div className="border-y border-white/[0.08] divide-y divide-white/[0.08]">
          {([
            { to: '/library', label: t('Exercise library'), Icon: BookOpen },
            { to: '/wellness', label: t('Recovery'), Icon: Leaf },
          ] as const).map(({ to, label, Icon }) => (
            <button
              key={to}
              onClick={() => { void haptic('light'); navigate(to); }}
              className="w-full flex items-center gap-3 py-3.5 min-h-[52px] text-left active:bg-white/[0.03] transition-colors"
            >
              <Icon size={18} className="text-accent shrink-0" aria-hidden="true" />
              <span className="flex-1 text-sm font-medium text-white">{label}</span>
              <ChevronRight size={18} className="text-text-mute shrink-0" aria-hidden="true" />
            </button>
          ))}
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
          className={ROW + ' cursor-pointer'}
        >
          <Users size={18} className="text-accent shrink-0" aria-hidden="true" />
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
        className={ROW}
      >
        <Calendar size={18} className="text-accent-3 shrink-0" aria-hidden="true" />
        <div className="flex-1">
          <p className="text-eyebrow text-accent-3">{t('Weekly summary')}</p>
          <p className="text-white font-medium text-sm mt-0.5">{t('Last 7 days · AI recap')}</p>
        </div>
        <ChevronRight size={16} className="text-text-mute shrink-0" aria-hidden="true" />
      </motion.button>

      <WeeklyRecap manualOpen={showRecap} onManualClose={() => setShowRecap(false)} />
      <PermissionsPrompt open={permsOpen} uid={profile?.uid} onClose={closePermsPrompt} withNotifications={false} />

      </div>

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
