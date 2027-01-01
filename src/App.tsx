import React, { lazy, Suspense } from 'react';
import { AppRouter as Router, swapNow } from './lib/AppRouter';
import { Routes, Route, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { installBackButton, setBackFallback } from './lib/backButton';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { ThemeProvider } from './hooks/useTheme';
import { Logo } from './components/Logo';
import { onMessageListener } from './lib/firebase';
import { isNativeApp, forgetPushToken, refreshPushToken } from './lib/pushPermission';
import { handlePushOpen, startPushOpenTracking } from './services/pushOpenService';
import { PushRouteHandler } from './components/PushRouteHandler';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { EmailPasswordForm } from './components/EmailPasswordForm';
import { FacebookSignInButton, AppleSignInButton } from './components/SocialSignInButtons';
import { isProviderAvailable } from './lib/authProviders';
import { isIosApp } from './lib/platform';
import { useToast } from './hooks/useToast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WifiOff } from 'lucide-react';
import { LoadingBar } from './components/LoadingBar';
import { initTelemetry, identify } from './lib/telemetry';
import { warmLikelyRoutes } from './lib/prefetch';
import { lazyPage } from './lib/lazyPage';
import { FirstScreenUp } from './lib/firstScreen';
import { LiquidSkeleton, SpatialPageTransition } from './components/layout/SpatialPageTransition';
import { DockTabs, type DockTab } from './components/layout/DockTabs';
import { t } from './i18n/i18n';
// The bottom nav is the only other eager consumer of the animation library and
// it never renders on the signed-out first paint, so it loads a beat later
// rather than holding up the hero.
// Lazy: its card animates with `motion`, which must stay off the boot path (proof:perf).
const LevelUpWatcher = lazy(() => import('./components/LevelUpWatcher').then(m => ({ default: m.LevelUpWatcher })));
const FittyVictoryWatcher = lazy(() => import('./components/fitty/FittyVictoryWatcher').then(m => ({ default: m.FittyVictoryWatcher })));
const WelcomeVideo = lazy(() => import('./components/fitty/WelcomeVideo').then(m => ({ default: m.WelcomeVideo })));
const StreakReentry = lazy(() => import('./components/fitty/StreakReentry').then(m => ({ default: m.StreakReentry })));
const StickerHost = lazy(() => import('./components/fitty/StickerHost').then(m => ({ default: m.StickerHost })));
// Small logs (water, check-in) open a full-screen chest; meals play the full activity flow (owner, 2026-12-13).
const LogChestHost = lazy(() => import('./components/fitty/LogChestHost').then(m => ({ default: m.LogChestHost })));
const GrandFinaleHost = lazy(() => import('./components/fitty/celebrate/GrandFinaleHost').then(m => ({ default: m.GrandFinaleHost })));
const SquadSyncWatcher = lazy(() => import('./components/SquadSyncWatcher').then(m => ({ default: m.SquadSyncWatcher })));
const FloatingDock = lazy(() => import('./components/layout/FloatingDock').then(m => ({ default: m.FloatingDock })));
const FittyIntro = lazy(() => import('./components/fitty/FittyIntro').then(m => ({ default: m.FittyIntro })));
// Asks for notifications after the first finished mission, never at launch.
const PushPrimer = lazy(() => import('./components/PushPrimer').then(m => ({ default: m.PushPrimer })));

initTelemetry();

const Home = lazy(() => import('./pages/Home').then(m => ({ default: m.Home })));
const Track = lazy(() => import('./pages/Track').then(m => ({ default: m.Track })));
const Workout = lazy(() => import('./pages/Workout').then(m => ({ default: m.Workout })));
const Community = lazy(() => import('./pages/Community').then(m => ({ default: m.Community })));
const Profile = lazy(() => import('./pages/Profile').then(m => ({ default: m.Profile })));
// iPhone only, and on the side: a plain import put the animation library into every start, Android's too (proof:perf).
// Until it is there the AI is simply not asked and nothing is sent (lib/aiConsent.ts).
const AiConsentSheet = lazy(() => import('./components/AiConsentSheet').then((m) => ({ default: m.AiConsentSheet })).catch(() => ({ default: () => null })));
const Wellness = lazyPage('wellness', (m) => m.Wellness);
const Explore = lazyPage('explore', (m) => m.Explore);
const Library = lazyPage('library', (m) => m.Library);
const Analytics = lazyPage('analytics', (m) => m.Analytics);
const MealPlan = lazyPage('mealPlan', (m) => m.MealPlan);
const Challenges = lazyPage('challenges', (m) => m.Challenges);
const Settings = lazyPage('settings', (m) => m.Settings);
const Privacy = lazy(() => import('./pages/Privacy').then(m => ({ default: m.Privacy })));
const DeleteAccount = lazy(() => import('./pages/DeleteAccount').then(m => ({ default: m.DeleteAccount })));
const Terms = lazy(() => import('./pages/Terms').then(m => ({ default: m.Terms })));
const Pro = lazyPage('pro', (m) => m.Pro);
const Coach = lazy(() => import('./pages/Coach').then(m => ({ default: m.Coach })));
const NutritionGoals = lazyPage('nutritionGoals', (m) => m.NutritionGoals);
// Onboarding renders only for a profile that is still incomplete, so it has no
// business sitting on the boot path for the millions of loads where it is not shown.
const Onboarding = lazy(() => import('./pages/Onboarding').then(m => ({ default: m.Onboarding })));
// The Lab pulls in three.js, so it stays in its own chunk and is only fetched
// when an athlete actually opens the 3D view.
const Lab = lazy(() => import('./pages/Lab').then(m => ({ default: m.Lab })));
const TrackActivity = lazy(() => import('./pages/TrackActivity').then(m => ({ default: m.TrackActivity })));
const Steps = lazyPage('steps', (m) => m.Steps);
const Squads = lazy(() => import('./pages/Squads').then(m => ({ default: m.Squads })));
const League = lazy(() => import('./pages/League').then(m => ({ default: m.League })));
const Friends = lazy(() => import('./pages/Friends').then(m => ({ default: m.Friends })));
const Achievements = lazyPage('achievements', (m) => m.Achievements);

// The bottom-nav tabs. Kept alive between visits by DockTabs; must match the
// dock's items in components/layout/FloatingDock.tsx.
const DOCK_TABS: DockTab[] = [
  { path: '/', Page: Home },
  { path: '/track', Page: Track },
  { path: '/workout', Page: Workout },
  { path: '/coach', Page: Coach },
  { path: '/profile', Page: Profile },
];
const DOCK_PATHS = new Set(DOCK_TABS.map((tab) => tab.path));

let renewalChecked = '';

/** Sign out without dragging the auth module onto the boot path. */
const signOutOfApp = async () => {
  try {
    const { auth } = await import('./lib/firebase');
    await forgetPushToken(auth.currentUser?.uid);
    await auth.signOut();
  } catch {
    // Nothing better to offer; a reload will re-run the auth flow.
    location.reload();
  }
};

const ProtectedRoute: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const { user, profile, loading, profileUnreachable, profileErrorCode, retryProfile } = useAuth();
  const { showToast } = useToast();
  // Onboarding is a focused, full-screen flow: the dock sat on top of its
  // Continue button, so it is hidden there even for a complete profile.
  const { pathname } = useLocation();
  const navigate = useNavigate();

  // Android Back: previous route when there is one inside the app, otherwise
  // the Home tab; only on Home does it fall through to "minimise".
  React.useEffect(() => {
    void installBackButton();
  }, []);
  React.useEffect(() => {
    setBackFallback(() => {
      if (pathname === '/') return false;
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (!DOCK_PATHS.has(pathname) && idx > 0) navigate(-1);
      else requestAnimationFrame(() => { window.setTimeout(() => swapNow(() => navigate('/')), 0); });
      return true;
    });
  }, [pathname, navigate]);

  // A claimed Grand Finale ends on Home: the Perfect Day state (gold rings, the banner)
  // is its last screen (owner spec, Grand Screen 5), wherever the last mission was finished.
  React.useEffect(() => {
    const onGrandDone = () => { if (pathname !== '/') navigate('/'); };
    window.addEventListener('fitty:grand-done', onGrandDone);
    return () => window.removeEventListener('fitty:grand-done', onGrandDone);
  }, [pathname, navigate]);

  // Warm the bottom-nav destinations once the app is up. Deliberately after
  // auth resolves: before that the user may still be looking at a spinner, and
  // speculative chunks must never compete with the screen they are waiting for.
  React.useEffect(() => {
    if (!user || loading) return;
    warmLikelyRoutes();
    // Deliver anything a previous session failed to write. This used to run
    // only on an offline->online transition, so a queue built up while online
    // was never sent — workouts and meals sat in it indefinitely.
    void import('./services/offlineService').then((m) => m.startOfflineSync());
  }, [user, loading]);

  // Once per app start, a little after the first screen: keep this phone's push token current, and if a paid period looks over
  // (a missed renewal message), ask the store before the app stops treating the person as subscribed.
  const pushOn = !!profile?.notificationsEnabled;
  const paidUntil = profile?.subscriptionType === 'premium' ? Number(profile.currentPeriodEnd) || 0 : 0;
  React.useEffect(() => {
    const id = user?.uid;
    if (!id || loading || profile?.uid !== id) return;
    const timer = window.setTimeout(() => {
      if (pushOn) void refreshPushToken(id, profile?.fcmToken).catch(() => { /* next start */ });
      if (paidUntil && paidUntil < Date.now() && renewalChecked !== id) {
        renewalChecked = id;
        void import('./services/stripeService').then((m) => m.syncSubscription()).catch(() => { /* next start */ });
      }
    }, 6000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, loading, profile?.uid, pushOn, paidUntil]);

  // Push permission is no longer requested 1.5 s after sign-in (owner,
  // 2026-12-17: ask "after the user's first completed mission ... not on first
  // launch"). PushPrimer asks then, in Fitty's voice, at most once a week;
  // Settings and Onboarding keep their own tap-to-allow controls.

  React.useEffect(() => {
    // Web: FCM foreground messages arrive via the messaging SDK.
    const unsubscribeMessage = onMessageListener((payload: any) => {
      showToast(`${payload?.notification?.title}: ${payload?.notification?.body}`, 'info');
    });
    // Native: FCM only auto-displays when backgrounded — surface foreground
    // pushes as the same in-app toast the web shows.
    let nativeHandle: { remove(): Promise<void> } | undefined;
    let tapHandle: { remove(): Promise<void> } | undefined;
    if (isNativeApp()) {
      import('@capacitor/push-notifications')
        .then(({ PushNotifications }) => {
          // A tapped push reports its logId (tested reminders) and opens the
          // screen its type is about; both wait until signed in (cold start).
          PushNotifications.addListener('pushNotificationActionPerformed', a => {
            handlePushOpen(a.notification?.data, a.notification?.id);
          }).then(h => { tapHandle = h; }).catch(() => {});
          return PushNotifications.addListener('pushNotificationReceived', n => {
            const text = [n.title, n.body].filter(Boolean).join(': ');
            if (text) showToast(text, 'info');
          }).then(h => { nativeHandle = h; });
        })
        .catch(() => { /* plugin missing on this platform — fine */ });
    }
    const stopPushOpens = startPushOpenTracking();
    return () => {
      if (unsubscribeMessage) unsubscribeMessage();
      nativeHandle?.remove().catch(() => {});
      tapHandle?.remove().catch(() => {});
      stopPushOpens();
    };
  }, [showToast]);
  
  if (loading) {
    return (
      <LoadingBar fullScreen label={t('Loading your training data')} />
    );
  }
  
  if (!user) {
    return <><FirstScreenUp /><LoginView /></>;
  }

  // Signed in, but the profile never arrived.
  //
  // This must NOT fall through to the "incomplete profile" check below: that
  // would send an existing user into Onboarding and invite them to overwrite an
  // account we simply could not read. Say what actually happened and offer the
  // two things that genuinely help — try again, or sign out.
  if (profileUnreachable && !profile) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-bg px-8 text-center gap-4">
        <FirstScreenUp />
        <div className="w-12 h-12 rounded-2xl bg-accent-2/12 border border-accent-2/25 flex items-center justify-center text-accent-2">
          <WifiOff size={22} />
        </div>
        <h1 className="font-display text-xl font-bold text-white">{t('Can’t reach your data')}</h1>
        <p className="text-sm text-text-dim leading-relaxed max-w-xs">
          {t('You’re signed in, but FitFlow couldn’t load your profile. This is almost always a connection problem rather than anything wrong with your account.')}
        </p>
        <button
          onClick={retryProfile}
          className="btn-3d h-12 px-8 mt-2"
        >
          {t('Try again')}
        </button>
        <button
          onClick={() => { void signOutOfApp(); }}
          className="text-xs text-text-mute underline underline-offset-4 mt-1"
        >
          {t('Sign out')}
        </button>

        {/* The actual reason, verbatim. Small and monospaced so it reads as
            diagnostics rather than as something the user did wrong — but
            visible, because "connection problem" is unactionable for everyone
            and this turns a support round trip into a screenshot. */}
        {profileErrorCode ? (
          <p className="num text-[10px] text-text-mute/80 mt-4 leading-relaxed max-w-[280px] break-words">
            {profileErrorCode}
          </p>
        ) : null}
      </div>
    );
  }

  // A profile counts as "ready" once core measurements + goal are set. healthConditions
  // is treated as optional — an empty array still satisfies, because the older Firestore
  // rule schema requires it to be a list but the user may legitimately have none.
  const hasArray = (v: any) => Array.isArray(v);
  const isProfileIncomplete =
    !profile?.age || !profile?.weight || !profile?.height || !profile?.goal ||
    !hasArray((profile as any)?.healthConditions);

  if (isProfileIncomplete && window.location.pathname !== '/onboarding') {
    return (
      <Suspense fallback={<LiquidSkeleton />}>
        <FirstScreenUp />
        <Onboarding />
      </Suspense>
    );
  }
  
  return (
    <div className="min-h-dvh bg-bg text-text font-sans max-w-md mx-auto relative overflow-x-hidden">
      {/* Deliberately OUTSIDE the transition: the atmosphere is continuous
          across routes, so the screen is never actually blank between them. */}
      {/* The five dock tabs stay alive between visits (see DockTabs); every
          other page mounts fresh through the transition as before. */}
      <DockTabs tabs={DOCK_TABS} pathname={pathname} />
      {!isProfileIncomplete && <Suspense fallback={null}><LevelUpWatcher /></Suspense>}
      {!isProfileIncomplete && <Suspense fallback={null}><FittyVictoryWatcher uid={profile?.uid} streak={profile?.streak} points={profile?.points} /></Suspense>}
      {!isProfileIncomplete && <Suspense fallback={null}><WelcomeVideo uid={profile?.uid} /></Suspense>}
      {!isProfileIncomplete && <Suspense fallback={null}><StreakReentry uid={profile?.uid} /></Suspense>}
      {!isProfileIncomplete && <Suspense fallback={null}><StickerHost uid={profile?.uid} streak={profile?.streak} /></Suspense>}
      {!isProfileIncomplete && <Suspense fallback={null}><LogChestHost /></Suspense>}
      {/* all 3 missions done: the Grand Finale (owner spec 2026-12-13) */}
      {!isProfileIncomplete && <Suspense fallback={null}><GrandFinaleHost /></Suspense>}
      {!isProfileIncomplete && <Suspense fallback={null}><SquadSyncWatcher /></Suspense>}
      {!isProfileIncomplete && <Suspense fallback={null}><PushPrimer uid={profile?.uid} notificationsEnabled={profile?.notificationsEnabled} /></Suspense>}
      {/* a tapped push opens its screen here, once signed in with a complete profile */}
      {!isProfileIncomplete && <PushRouteHandler />}
      {!DOCK_PATHS.has(pathname) && <SpatialPageTransition>{children}</SpatialPageTransition>}
      {!isProfileIncomplete && pathname !== '/onboarding' && (
        <Suspense fallback={null}>
          <FloatingDock />
        </Suspense>
      )}
    </div>
  );
};

const LoginView: React.FC = () => {
  const { showToast } = useToast();
  const { authError, clearAuthError } = useAuth();

  React.useEffect(() => {
    if (authError) {
      showToast(authError, 'error');
      clearAuthError();
    }
  }, [authError, showToast, clearAuthError]);

  /*
   * One busy flag across every sign-in route on the screen.
   *
   * Four ways in (email, Google, Facebook, Apple) means four ways to start a
   * second attempt while the first is still in flight — and a redirect started
   * underneath a popup leaves the user on a blank page with no way back.
   */
  const [busy, setBusy] = React.useState(false);
  const onError = React.useCallback((msg: string) => showToast(msg, 'error'), [showToast]);

  // A provider that is not enabled in the Firebase Console answers
  // `auth/operation-not-allowed` — a developer's instruction printed on a
  // customer's screen. Ask before rendering rather than apologising after.
  const native = isNativeApp();
  const showEmail = isProviderAvailable('password', native);
  const showGoogle = isProviderAvailable('google.com', native);
  const anySocial =
    showGoogle ||
    isProviderAvailable('facebook.com', native) ||
    isProviderAvailable('apple.com', native);

  return (
    /*
     * Scrolls, and is measured in dvh rather than vh.
     *
     * The old screen was a fixed h-screen with nothing but a single button at
     * the bottom. A real form does not fit that on a short phone in landscape,
     * or with the keyboard up, or at 200% text size — and h-screen on iOS
     * Safari is taller than the visible viewport, which would put the submit
     * button under the browser chrome.
     */
    <div className="min-h-dvh w-full bg-bg px-6 py-10 overflow-y-auto relative">

      <div className="max-w-sm mx-auto w-full relative z-10">
        <div className="flex flex-col items-center text-center">
          <div className="ff-rise">
            <Logo size="lg" showText={false} />
          </div>

          <h1 className="ff-rise ff-d1 font-display text-4xl font-extrabold text-white mt-5 tracking-tight leading-[0.95]">
            {t('Train smarter.')}<br/>
            {t('Move farther.')}
          </h1>

          <p className="ff-rise ff-d2 text-text-dim text-sm font-medium mt-3 max-w-[300px] leading-relaxed">
            {t('AI workouts, nutrition, recovery and community.')}
          </p>

        </div>

        {/* Email + password first: it is the only route that needs nothing
            from Google, Facebook or Apple to be reachable. */}
        {showEmail && (
          <div className="ff-rise-lg ff-d4 mt-8">
            <EmailPasswordForm onError={onError} onBusyChange={setBusy} />
          </div>
        )}

        {/* The divider only earns its place when there is something on both
            sides of it. */}
        {showEmail && anySocial && (
          <div className="ff-rise-lg ff-d4 flex items-center gap-3 my-6" aria-hidden>
            <span className="h-px flex-1 bg-white/10" />
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-text-mute">{t('or continue with')}</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>
        )}

        <div className={`ff-rise-lg ff-d4 flex flex-col items-center gap-2.5${showEmail && anySocial ? '' : ' mt-8'}`}>
          {/* iPhone: Apple first, as people expect there (and never below Google, rule 4.8). */}
          {isIosApp() && <AppleSignInButton onError={onError} onSigningChange={setBusy} disabled={busy} />}
          {showGoogle && <GoogleSignInButton onError={onError} onSigningChange={setBusy} />}
          <FacebookSignInButton onError={onError} onSigningChange={setBusy} disabled={busy} />
          {!isIosApp() && <AppleSignInButton onError={onError} onSigningChange={setBusy} disabled={busy} />}
        </div>

        <p className="text-center text-xs text-text-mute mt-6 pb-6">
          {/* One whole sentence for translators; the two links are spliced in at
              their {placeholders} so word order can change per language. */}
          {t('By continuing you agree to our {terms} and {privacy}.').split(/(\{terms\}|\{privacy\})/).map((part, i) =>
            part === '{terms}' ? <a key={i} href="/terms" className="text-text-dim hover:text-accent underline-offset-2 hover:underline">{t('Terms')}</a>
            : part === '{privacy}' ? <a key={i} href="/privacy" className="text-text-dim hover:text-accent underline-offset-2 hover:underline">{t('Privacy Policy')}</a>
            : <React.Fragment key={i}>{part}</React.Fragment>)}
        </p>
      </div>
    </div>
  );
};

import { ToastProvider } from './hooks/useToast';

const lazyRoute = (el: React.ReactNode) => (
  <ErrorBoundary>
    {/* A flowing shimmer shaped like the page, so the swap to real content
        reads as a fill rather than a second flash of blank. */}
    <Suspense fallback={<LiquidSkeleton />}><FirstScreenUp />{el}</Suspense>
  </ErrorBoundary>
);

export default function App() {
  return (
    <ErrorBoundary>
    <ThemeProvider>
    <ToastProvider>
      <AuthProvider>
        <Suspense fallback={null}><FittyIntro /></Suspense>
        <Suspense fallback={null}>{isIosApp() && <AiConsentSheet />}</Suspense>
        <Router>
          <Routes>
            {/* ONE layout route for every signed-in page. React Router keeps a
                layout element mounted across navigation between its children,
                which is what lets DockTabs keep the five tabs alive. (Before,
                each route had its own ProtectedRoute, so nothing could persist.) */}
            <Route element={<ProtectedRoute><Outlet /></ProtectedRoute>}>
              {/* Dock tabs render inside ProtectedRoute via DockTabs. */}
              {DOCK_TABS.map((tab) => <Route key={tab.path} path={tab.path} element={null} />)}
              <Route path="/community" element={lazyRoute(<Community />)} />
              <Route path="/league" element={lazyRoute(<League />)} />
              <Route path="/friends" element={lazyRoute(<Friends />)} />
              <Route path="/onboarding" element={lazyRoute(<Onboarding />)} />
              <Route path="/wellness" element={lazyRoute(<Wellness />)} />
              <Route path="/explore" element={lazyRoute(<Explore />)} />
              <Route path="/library" element={lazyRoute(<Library />)} />
              <Route path="/analytics" element={lazyRoute(<Analytics />)} />
              <Route path="/meal-plan" element={lazyRoute(<MealPlan />)} />
              <Route path="/challenges" element={lazyRoute(<Challenges />)} />
              <Route path="/squads" element={lazyRoute(<Squads />)} />
              <Route path="/squads/:squadId" element={lazyRoute(<Squads />)} />
              <Route path="/settings" element={lazyRoute(<Settings />)} />
              <Route path="/pro" element={lazyRoute(<Pro />)} />
              <Route path="/nutrition-goals" element={lazyRoute(<NutritionGoals />)} />
              <Route path="/lab" element={lazyRoute(<Lab />)} />
              <Route path="/steps" element={lazyRoute(<Steps />)} />
              <Route path="/track-activity" element={lazyRoute(<TrackActivity />)} />
              <Route path="/achievements" element={lazyRoute(<Achievements />)} />
            </Route>
            <Route path="/privacy" element={lazyRoute(<Privacy />)} />
            <Route path="/delete-account" element={lazyRoute(<DeleteAccount />)} />
            <Route path="/terms" element={lazyRoute(<Terms />)} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Router>
      </AuthProvider>
    </ToastProvider>
    </ThemeProvider>
    </ErrorBoundary>
  );
}
