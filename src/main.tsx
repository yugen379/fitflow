import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { warmGoogleIdentity } from './lib/gsi';
import { warmDataLayer, preloadAllRoutes, prefetchAllowed } from './lib/prefetch';
import { hasPersistedAuthSession } from './lib/authSession';
import { runPreload, PRELOAD_DEADLINE_MS, ROUTES_GRACE_MS } from './lib/preload';
import { drawAhead } from './lib/drawAhead';
import { firstScreenDrawn, firstScreenIsUp, firstScreenShown } from './lib/firstScreen';
import type { PreloadTask } from './lib/preload';
import { startReviewSignals } from './lib/reviewPrompt';
import { installUiSfx } from './lib/uiSfx';
import { loadLanguage, resolveLanguage } from './i18n/i18n';

// Both are kicked off before React renders and both are mutually exclusive in
// practice: a signed-out user gets the Google sign-in widget warming, a signed-in
// user gets Firestore warming. Neither pays for the other's download, and
// neither blocks anything.
warmGoogleIdentity();
warmDataLayer();

/**
 * Drive the inline splash's progress bar.
 *
 * The splash lives outside React (it is painted from the first HTML response,
 * long before React exists), so it is updated by touching the DOM directly. A
 * CSS custom property carries the width, which keeps the update to a single
 * style write per step rather than a re-render.
 */
const setSplashProgress = (percent: number): void => {
  const splash = document.getElementById('ff-splash');
  if (!splash) return;
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  splash.style.setProperty('--ff-progress', `${clamped}%`);
  const label = document.getElementById('ff-pct');
  if (label) label.textContent = clamped >= 100 ? 'Ready' : `Loading ${clamped}%`;
};

/**
 * Retire the inline splash.
 *
 * Removed on the frame *after* React has committed, so there is never a gap
 * where neither the splash nor the app is on screen. If anything here throws,
 * the splash is torn out anyway — a stuck overlay would be worse than a missing
 * fade.
 */
const dismissSplash = () => {
  const splash = document.getElementById('ff-splash');
  if (!splash) return;
  requestAnimationFrame(() => {
    splash.setAttribute('data-leaving', 'true');
    const remove = () => splash.remove();
    splash.addEventListener('transitionend', remove, { once: true });
    // Belt and braces: transitionend never fires under prefers-reduced-motion.
    setTimeout(remove, 400);
  });
};

const renderApp = () => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The app's language (src/i18n/i18n.ts). English renders at once with nothing
// to load, exactly as before. Another language loads its one dictionary chunk
// first so the first screen is already translated; loadLanguage never throws
// and gives up after 2.5 s, rendering in English rather than holding the splash.
const appLanguage = resolveLanguage();
if (appLanguage === 'en') {
  void loadLanguage('en');
  renderApp();
} else {
  void loadLanguage(appLanguage).finally(renderApp);
}

// Days of use, session starts, last interaction, last visible error — the
// inputs to the in-app review policy (lib/reviewPrompt.ts). A few listeners
// and one localStorage write; the review code itself loads only on a win.
startReviewSignals();
// A short sound on every button, tab and switch (lib/uiSfx.ts): one delegated listener.
installUiSfx();

/**
 * The boot preload.
 *
 * React is already rendering above — the app is being built behind the splash,
 * not after it — so this buys the remaining round trips rather than delaying
 * anything. When it finishes, every route chunk is in memory and the first tap
 * on any tab is a memory read.
 *
 * The plan adapts to the visitor:
 *   • `data` (Firestore, ~80 kB) only for someone with a persisted session. A
 *     signed-out visitor looking at a sign-in button must never pay for it, and
 *     scripts/perf-proof.mjs fails the build if they do.
 *   • `routes` only when the connection welcomes speculative work — Save-Data
 *     and 2g get the shell and nothing more.
 */
const buildCriticalPlan = (): PreloadTask[] => {
  const tasks: PreloadTask[] = [
    {
      id: 'fonts',
      weight: 1,
      // Webfonts swapping in after the splash leaves is a visible reflow on the
      // first screen; waiting here means the app appears settled when it lands.
      run: () =>
        typeof document !== 'undefined' && (document as Document & { fonts?: FontFaceSet }).fonts
          ? (document as Document & { fonts: FontFaceSet }).fonts.ready
          : Promise.resolve(),
    },
    {
      id: 'shell',
      weight: 1,
      // One frame, so the bar cannot complete before React has painted anything.
      run: () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    },
  ];

  // Firestore (~80 kB) only for someone with a persisted session. A signed-out
  // visitor looking at a sign-in button must never pay for it, and
  // scripts/perf-proof.mjs fails the build if they do.
  if (hasPersistedAuthSession()) {
    tasks.push({ id: 'data', weight: 2, run: () => import('./lib/firestore') });
  }
  return tasks;
};

/** Critical work owns the first 50% of the bar, route chunks the next 30%, the first screen's own drawing the rest. */
const CRITICAL_SHARE = 0.5;
const ROUTES_SHARE = 0.3;
/** The longest the splash waits for the first screen once everything is loaded. After that the app's own loading screens take over. */
const FIRST_SCREEN_MS = 3000;

const boot = async () => {
  try {
    setSplashProgress(0);

    // Fitty's thread: started here, while the page waits for the sign-in and the
    // data layer, not after them, where they met Home's first render and the route chunks (2026-12-29). Same rule as the
    // routes below: signed in, and speculative work is welcome.
    // Asked once, here: Firebase moves its session out of localStorage while it starts, and the same question later says no.
    const signedIn = hasPersistedAuthSession();
    const speculative = signedIn && prefetchAllowed();
    const warm = speculative ? import('./lib/bootWarm') : null;
    const motion = warm ? warm.then((m) => m.warmMotion()).catch(() => {}) : null;
    // The two that stop the page (the sound engine, the confetti's worker) once Home is there, while it draws itself behind the splash.
    const celebrations = warm ? firstScreenShown().then(() => warm).then((m) => m.warmCelebrations()).catch(() => {}) : null;

    // The dock screens' shapes, drawn once behind the splash while the sign-in is on its way (lib/drawAhead.ts).
    if (signedIn) void drawAhead(window.location.pathname, firstScreenIsUp).catch(() => {});

    await runPreload(
      buildCriticalPlan(),
      ({ percent }) => setSplashProgress(percent * CRITICAL_SHARE),
      PRELOAD_DEADLINE_MS,
    );

    // Started ONCE, and deliberately not awaited directly: if the grace window
    // expires this promise carries on downloading in the background while the
    // user is already using the app.
    //
    // Gated on a persisted session as well as the connection: every app page
    // statically imports `lib/firestore`, so preloading routes for a signed-out
    // visitor would pull Firestore onto a boot that only needs to draw a
    // sign-in button. See planIds().
    if (motion) {
      const routes = preloadAllRoutes();
      await runPreload(
        [{ id: 'routes', weight: 3, run: () => routes }, { id: 'motion', weight: 1, run: () => motion }],
        ({ percent }) => setSplashProgress(CRITICAL_SHARE * 100 + percent * ROUTES_SHARE),
        ROUTES_GRACE_MS,
      );
    }

    // Signed in: one splash until Home (or the page that was opened) has drawn itself, not a splash, a loading bar and grey boxes.
    if (signedIn) {
      let at = (CRITICAL_SHARE + ROUTES_SHARE) * 100;
      const creep = window.setInterval(() => { at = Math.min(97, at + 1); setSplashProgress(at); }, 120);
      try { await runPreload([{ id: 'first-screen', weight: 1, run: firstScreenDrawn }, ...(celebrations ? [{ id: 'celebrations', weight: 1, run: () => celebrations }] : [])], () => {}, FIRST_SCREEN_MS); } finally { window.clearInterval(creep); }
    }
  } catch {
    // Preload is an optimisation. It must never be the reason the app does not
    // start, so any failure falls through to dismissing the splash.
  } finally {
    setSplashProgress(100);
    dismissSplash();
  }
};

try {
  void boot();
} catch {
  document.getElementById('ff-splash')?.remove();
}

// After load, so it never competes with the first screen. Website: registers
// the PWA worker. Native app: removes any worker a previous install left.
window.addEventListener('load', () => {
  void import('./lib/serviceWorker').then((m) => m.setupServiceWorker()).catch(() => {});
}, { once: true });
