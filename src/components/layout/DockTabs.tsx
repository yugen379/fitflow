/**
 * Keeps the five bottom-nav tabs alive, the way a native tab bar does.
 *
 * Before: every tab switch DESTROYED the page you left and rebuilt the one you
 * tapped from nothing — re-render, re-subscribe every Firestore listener, show
 * "Loading your day…" again, create fresh WebGL contexts and recompile their
 * shaders. Measured on a 4x-throttled CPU, a tab tap reached its content in
 * 300–900 ms, and Home in ~3 s, even though the tap itself registered in ~100 ms.
 *
 * Now each visited tab stays mounted inside React's <Activity>. Switching back
 * is a visibility flip of an already-built screen. While hidden, a tab keeps
 * its DOM and state (scroll, half-typed coach message, last-known numbers), and
 * React pauses its effects — Firestore listeners and animation loops detach and
 * re-attach on return, so hidden tabs cost nothing.
 *
 * Tabs are mounted on first visit (or when prefetch warms them), never all up
 * front, so first launch does no extra work.
 */
import React, { Activity, Suspense, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { ErrorBoundary } from '../ErrorBoundary';
import { keepLook } from '../../lib/drawAhead';
import { FirstScreenUp } from '../../lib/firstScreen';
import { spawnRipple } from '../ui/WaterRipple';
import { tabReturns } from '../../lib/tabReturn';
import { onTour } from '../../lib/tabTour';
import { LiquidSkeleton } from './SpatialPageTransition';

// Why <Activity> and not `content-visibility: hidden` (which keeps a hidden
// subtree's style and layout): measured A/B, two runs each, 4x CPU — Activity
// median 311 ms per tab switch, content-visibility 1289 ms. Keeping hidden tabs
// LIVE meant their listeners and animations competed with the tab being opened.
// Pausing hidden tabs is what makes switching fast.

/** False inside a hidden tab — lets continuous work (WebGL loops) pause. */
const TabVisibleContext = createContext(true);
export const useTabVisible = () => useContext(TabVisibleContext);

/**
 * Use as the `key` of every three.js <Canvas> inside a tab.
 *
 * When <Activity> hides a tab, react-three-fiber's cleanup FORCE-LOSES the
 * WebGL context, but <Activity> keeps the very same <canvas> element. On
 * reveal, fiber re-attached to that dead canvas and drew nothing — on Android
 * the WebView painted its "context lost" icon where the macro spheres belong
 * (found on an Android 16 emulator, v1.6.3 review). The generation advances
 * when a tab is HIDDEN, so the replacement canvas is prepared while hidden and
 * the scene starts exactly once, on a fresh context, when the tab returns.
 */
const CanvasGenerationContext = createContext(0);
export const useCanvasKey = () => useContext(CanvasGenerationContext);

export interface DockTab {
  path: string;
  Page: React.ComponentType;
}

export const DockTabs: React.FC<{ tabs: DockTab[]; pathname: string }> = ({ tabs, pathname }) => {
  const isTab = tabs.some((t) => t.path === pathname);
  const [visited, setVisited] = useState<string[]>(() => (isTab ? [pathname] : []));
  // Derived-state update during render (React's documented pattern): the new
  // tab mounts in the same commit as the navigation, with no extra frame.
  if (isTab && !visited.includes(pathname)) setVisited((v) => (v.includes(pathname) ? v : [...v, pathname]));
  // Shown for a moment behind the splash (lib/tabTour.ts). Never the open tab, and a real tap on it wins.
  const [touring, setTouring] = useState<ReadonlyArray<string>>([]);
  useEffect(() => onTour((paths) => {
    if (paths.length) setVisited((v) => [...v, ...paths.filter((p) => !v.includes(p))]);
    setTouring(paths);
  }), []);
  const visitedRef = useRef(visited);
  visitedRef.current = visited;

  // Pre-build the tabs not yet visited, hidden, in idle time — one per idle
  // slot so a real tap is never queued behind them. A hidden <Activity> renders
  // at the lowest priority and runs NO effects, so this builds the screen only:
  // no Firestore listeners, no WebGL, no timers until the tab is first shown.
  // That turns even the FIRST tap on a tab into a reveal instead of a build.
  useLayoutEffect(() => {
    const ric: (cb: () => void) => number =
      (window as any).requestIdleCallback
        ? (cb) => (window as any).requestIdleCallback(cb, { timeout: 4000 })
        : (cb) => window.setTimeout(cb, 1200);
    const cancel: (id: number) => void =
      (window as any).cancelIdleCallback ? (id) => (window as any).cancelIdleCallback(id) : window.clearTimeout;
    let id = 0;
    let stopped = false;
    const next = () => {
      if (stopped) return;
      const missing = tabs.find((t) => !visitedRef.current.includes(t.path));
      if (!missing) return;
      setVisited((v) => (v.includes(missing.path) ? v : [...v, missing.path]));
      visitedRef.current = [...visitedRef.current, missing.path];
      id = ric(next);
    };
    // Let the first screen finish (data, animations) before starting.
    const start = window.setTimeout(() => { id = ric(next); }, 1500);
    return () => { stopped = true; window.clearTimeout(start); cancel(id); };
  }, [tabs]);

  // Each tab remembers its own scroll position; every other page opens at the top.
  const scrollByPath = useRef(new Map<string, number>());
  const current = useRef(pathname);
  useLayoutEffect(() => {
    const onScroll = () => { scrollByPath.current.set(current.current, window.scrollY); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => {
    current.current = pathname;
    window.scrollTo(0, isTab ? scrollByPath.current.get(pathname) ?? 0 : 0);
  }, [pathname, isTab]);

  // Each page element is created ONCE. A fresh <Page /> per render made React
  // re-render every kept-alive page on every tab switch; a stable element lets
  // it skip the whole subtree unless the page's own state or context changed.
  const pages = useMemo(() => new Map(tabs.map(({ path, Page }) => [path, (
    <ErrorBoundary>
      <Suspense fallback={<LiquidSkeleton />}>
        <FirstScreenUp />
        <Page />
      </Suspense>
    </ErrorBoundary>
  )])), [tabs]);

  return (
    <>
      <ReturnWatch path={isTab ? pathname : null} />
      {tabs.filter((t) => visited.includes(t.path)).map(({ path }) => {
        return (
          <Activity key={path} mode={path === pathname || touring.includes(path) ? 'visible' : 'hidden'}>
            <TabPane path={path} active={path === pathname} touring={path !== pathname && touring.includes(path)}>{pages.get(path)}</TabPane>
          </Activity>
        );
      })}
    </>
  );
};

/** Stands before the tabs in the tree, so its layout effect runs before those of the page that is shown again. */
const ReturnWatch: React.FC<{ path: string | null }> = ({ path }) => {
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (!path) return;
    if (opened.current) tabReturns();
    opened.current = true;
  }, [path]);
  return null;
};

/** The CSS entrances of a tab shown again are over at once for this long (index.css, main[data-back]). */
const BACK_MS = 1500;

/** A screen open this long has its data and is at rest. Was 6 s: a tab never open that long kept the look of an app ten versions old. */
const AT_REST_MS = 2500;

/** Over the splash at one brightness step of 255: unseen, but really drawn. */
const TOUR_STYLE: React.CSSProperties = { position: 'fixed', inset: 0, zIndex: 10000, opacity: 0.004, overflow: 'hidden', pointerEvents: 'none', contain: 'strict' };

const TabPane: React.FC<{ path: string; active: boolean; touring: boolean; children: React.ReactNode }> = ({ path, active, touring, children }) => {
  const ref = useRef<HTMLElement>(null);
  const [generation, setGeneration] = useState(0);
  const [wasActive, setWasActive] = useState(active);
  const [back, setBack] = useState(false);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) setGeneration((g) => g + 1);
    else setBack(true);
  }
  useEffect(() => {
    if (!active || !back) return undefined;
    const timer = window.setTimeout(() => setBack(false), BACK_MS);
    return () => window.clearTimeout(timer);
  }, [active, back]);
  // No fade on the whole page: it made the page a layer and then took the layer away, so the phone drew every part of it twice in the
  // very moment it was shown (You: 50 ms standing still instead of 25, owner's phone, 2027-01-02).
  // The dock's ripple is the first thing a tap draws: prepared here too.
  useEffect(() => { if (touring && ref.current) spawnRipple(ref.current, 100, 300, 'lime'); }, [touring]);
  // Its look is kept once per app version, for the next start (lib/drawAhead.ts).
  useEffect(() => {
    if (!active) return;
    let idle = 0;
    const timer = window.setTimeout(() => {
      const run = () => keepLook(path, [ref.current, document.querySelector('nav')]);
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(run, { timeout: 2000 }); else run();
    }, AT_REST_MS);
    return () => { window.clearTimeout(timer); if (idle) window.cancelIdleCallback(idle); };
  }, [active, path]);
  return (
    <TabVisibleContext.Provider value={active}>
      <CanvasGenerationContext.Provider value={generation}>
        <main ref={ref} className="relative" data-back={back || undefined} style={touring ? TOUR_STYLE : undefined} inert={touring || undefined} aria-hidden={touring || undefined}>{children}</main>
      </CanvasGenerationContext.Provider>
    </TabVisibleContext.Provider>
  );
};
