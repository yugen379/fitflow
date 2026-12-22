import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { FITTY_VICTORY_EVENT, isFittyTaskKind, setVictoryOpen, stopWatching, takeEarlyWins, type FittyTaskKind } from './fittyVictory';
import { FittyErrorBoundary } from './FittyCharacter';
import { showSticker } from './stickerBus';
import { tierForStreak } from './fittyTier';
import { dayKey } from '../../services/retentionUtils';
import { useAuth } from '../../hooks/useAuth';
import { prefetchWin, warmWins } from './winPrefetch';
import { warmSfx } from './winSfx';
import { warmVoice } from './voice/voicePlayer';
import { warmConfetti } from './celebrate/confettiWorker';

const loadStage = () => import('./FittyVictoryStage');
const FittyVictoryStage = lazy(() => loadStage().then((m) => ({ default: m.FittyVictoryStage })));

const seenKey = (uid: string) => `ff_streak_seen_${uid}`;

export const FittyVictoryWatcher: React.FC<{ uid?: string; streak?: number; points?: number }> = ({ uid, streak, points }) => {
  // The day's first XP total, so the chest can show what was really earned today.
  useEffect(() => {
    if (!uid || typeof points !== 'number') return;
    try {
      const key = `ff_points_day_${uid}_${dayKey(new Date())}`;
      if (localStorage.getItem(key) === null) localStorage.setItem(key, String(points));
    } catch { /* private mode */ }
  }, [uid, points]);
  // Full-screen wins wait in line. Meals now play their own flow too (owner spec, 2026-12-13).
  const [queue, setQueue] = useState<FittyTaskKind[]>([]);
  const current = queue[0] ?? null;

  // The win's reads and its quest-chest claim start now, while the stage's code loads
  // and the clip plays, not when its screens ask (perf, 2026-12-13).
  const { profile } = useAuth();
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const push = useCallback((kind: FittyTaskKind) => {
    // Workout 1/1 (owner file 2026-12-13): the flow plays when the mission reaches 100%,
    // once a day. A second workout the same day is not new progress: no reward screen.
    // (Steps and meals keep their own once-a-day keys where they are detected.)
    const uid = profileRef.current?.uid;
    if (kind === 'workout' && uid) {
      const key = `ff_workout_victory_${uid}`;
      const today = dayKey(new Date());
      try {
        if (localStorage.getItem(key) === today) return;
        localStorage.setItem(key, today);
      } catch { /* private mode: play it */ }
    }
    prefetchWin(profileRef.current, kind);
    setQueue((q) => {
      if (q.includes(kind)) return q;
      // an activity win already ignites the master streak behind its own streak
      // screen, so the plain streak screen does not play twice. An evolution still
      // gets its own screen: the activity flows show their own streak, not Fitty's new colour.
      if (kind === 'streak' && q.some((k) => k === 'workout' || k === 'steps' || k === 'meal')) return q;
      return [...q, kind];
    });
    // He flexes once the win screens are gone (StickerHost waits for them).
    showSticker('flex');
  }, []);
  const next = useCallback(() => setQueue((q) => q.slice(1)), []);

  useEffect(() => {
    const onWin = (e: Event) => {
      const kind = (e as CustomEvent<unknown>).detail;
      if (isFittyTaskKind(kind)) push(kind);
    };
    window.addEventListener(FITTY_VICTORY_EVENT, onWin);
    takeEarlyWins().forEach(push);
    // Warm the art up so the first jump does not start with missing limbs.
    const warm = window.setTimeout(() => {
      void loadStage().then((m) => m.warmVictoryMedia()).catch(() => {});
      // the audio engine and the past-days streak cache, so no win pays for them mid-animation
      warmSfx();
      // the confetti worker too: its first shot otherwise stalls a frame mid-celebration (Codex r9 frame gaps)
      warmConfetti();
      const ric = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) ric(() => warmWins(profileRef.current), { timeout: 8000 }); else warmWins(profileRef.current);
      // his lines for the wins (probed and buffered once a session), so the stage's own warm-up on mount finds
      // them ready and no win's first footage or beat pays for them
      const voice = () => { void warmVoice(['workout', 'meal', 'steps', 'streak', 'chest'], false); };
      if (ric) ric(voice, { timeout: 8000 }); else voice();
    }, 3000);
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
    } catch { return; }
    const remember = () => { try { localStorage.setItem(seenKey(uid), String(streak)); } catch { /* private mode */ } };
    // the streak ended while its screen was up or waiting: "Fitty evolved! 0 day streak!" must never show
    if (streak < 1) setQueue((q) => (q.some((k) => k === 'evolve' || k === 'streak') ? q.filter((k) => k !== 'evolve' && k !== 'streak') : q));
    if (seen === null || !Number.isFinite(seen) || streak <= seen) { remember(); return; }
    const kind: FittyTaskKind = tierForStreak(streak) !== tierForStreak(seen) ? 'evolve' : 'streak';
    // The log that raised the streak reports its own win a moment later; let it
    // go first so the streak is shown once, inside it.
    const timer = window.setTimeout(() => { remember(); push(kind); }, 2500);
    return () => window.clearTimeout(timer);
  }, [uid, streak, push]);

  // Other pop-ups (level-up) wait while a Fitty win is up.
  const busy = current !== null;
  useEffect(() => { setVictoryOpen(busy); }, [busy]);

  if (current === null) return null;
  return (
    <FittyErrorBoundary key={current} onFail={next}>
      <Suspense fallback={null}>
        <FittyVictoryStage key={current} kind={current} streak={streak ?? 0} onClose={next} />
      </Suspense>
    </FittyErrorBoundary>
  );
};
