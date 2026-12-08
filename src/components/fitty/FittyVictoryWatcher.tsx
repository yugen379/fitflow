import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { FITTY_VICTORY_EVENT, isFittyTaskKind, setVictoryOpen, stopWatching, takeEarlyWins, type FittyTaskKind } from './fittyVictory';
import { FittyErrorBoundary } from './FittyCharacter';
import { tierForStreak } from './fittyTier';

const loadStage = () => import('./FittyVictoryStage');
const FittyVictoryStage = lazy(() => loadStage().then((m) => ({ default: m.FittyVictoryStage })));
const FittyMealCard = lazy(() => loadStage().then((m) => ({ default: m.FittyMealCard })));

const seenKey = (uid: string) => `ff_streak_seen_${uid}`;

export const FittyVictoryWatcher: React.FC<{ uid?: string; streak?: number }> = ({ uid, streak }) => {
  // Full-screen wins wait in line; the meal card never blocks the screen.
  const [queue, setQueue] = useState<FittyTaskKind[]>([]);
  const [meal, setMeal] = useState(0);
  const current = queue[0] ?? null;

  const push = useCallback((kind: FittyTaskKind) => {
    if (kind === 'meal') setMeal((n) => n + 1);
    else setQueue((q) => (q.includes(kind) ? q : [...q, kind]));
  }, []);
  const next = useCallback(() => setQueue((q) => q.slice(1)), []);
  const closeMeal = useCallback(() => setMeal(0), []);

  useEffect(() => {
    const onWin = (e: Event) => {
      const kind = (e as CustomEvent<unknown>).detail;
      if (isFittyTaskKind(kind)) push(kind);
    };
    window.addEventListener(FITTY_VICTORY_EVENT, onWin);
    takeEarlyWins().forEach(push);
    // Warm the art up so the first jump does not start with missing limbs.
    const warm = window.setTimeout(() => { void loadStage().catch(() => {}); }, 3000);
    return () => {
      window.removeEventListener(FITTY_VICTORY_EVENT, onWin);
      stopWatching();
      window.clearTimeout(warm);
      setVictoryOpen(false);
    };
  }, [push]);

  // Streak went up (or crossed an evolution). First sight on a device is
  // recorded silently: no fanfare for old news.
  useEffect(() => {
    if (!uid || typeof streak !== 'number' || !Number.isFinite(streak)) return;
    let seen: number | null = null;
    try {
      const raw = localStorage.getItem(seenKey(uid));
      seen = raw === null ? null : Number(raw);
      localStorage.setItem(seenKey(uid), String(streak));
    } catch { return; }
    if (seen === null || !Number.isFinite(seen) || streak <= seen) return;
    push(tierForStreak(streak) !== tierForStreak(seen) ? 'evolve' : 'streak');
  }, [uid, streak, push]);

  // Other pop-ups (level-up) wait while either Fitty moment is up.
  const busy = current !== null || meal !== 0;
  useEffect(() => { setVictoryOpen(busy); }, [busy]);

  if (current === null && meal === 0) return null;
  return (
    <FittyErrorBoundary key={current ?? 'meal'} onFail={current ? next : closeMeal}>
      <Suspense fallback={null}>
        {current !== null
          ? <FittyVictoryStage key={current} kind={current} streak={streak ?? 0} onClose={next} />
          : <FittyMealCard key={meal} streak={streak ?? 0} onClose={closeMeal} />}
      </Suspense>
    </FittyErrorBoundary>
  );
};
