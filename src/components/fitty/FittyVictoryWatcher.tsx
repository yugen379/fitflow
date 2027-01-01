import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { FITTY_VICTORY_EVENT, isFittyTaskKind, isVictoryOpen, setVictoryOpen, stopWatching, takeEarlyWins, type FittyTaskKind } from './fittyVictory';
import { FittyErrorBoundary } from './FittyCharacter';
import { showSticker } from './stickerBus';
import { clearWinStats } from './winStats';
import { tierForStreak } from './fittyTier';
import { dayKey } from '../../services/retentionUtils';
import { notePrizeOffer, prizeDone } from '../../services/prizeDay';
import { useAuth } from '../../hooks/useAuth';
import { prefetchWin, warmWins } from './winPrefetch';
import { warmSfx } from './winSfx';
import { warmVoiceInTurn } from './voice/voicePlayer';
import { warmConfetti } from './celebrate/confettiWorker';
import { runInTurn } from '../../lib/idleQueue';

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
    // The mark is set when its chest has been seen (services/prizeDay), not here: a prize the app closed on comes back.
    const uid = profileRef.current?.uid;
    if (uid && (kind === 'workout' || kind === 'meal' || kind === 'steps')) {
      if (prizeDone(uid, kind)) return;
      notePrizeOffer(uid, kind);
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
  const whose = useRef(uid);
  useEffect(() => { if (uid && whose.current && whose.current !== uid) clearWinStats(); if (uid) whose.current = uid; }, [uid]);
  const next = useCallback(() => setQueue((q) => q.slice(1)), []);

  useEffect(() => {
    const onWin = (e: Event) => {
      const kind = (e as CustomEvent<unknown>).detail;
      if (isFittyTaskKind(kind)) push(kind);
    };
    window.addEventListener(FITTY_VICTORY_EVENT, onWin);
    takeEarlyWins().forEach(push);
    // Warm the art up so the first jump does not start with missing limbs. One thing at a time, a drawn frame and a spare
    // moment between them (lib/idleQueue.ts); a win on screen holds the rest until it has gone.
    let gone = false;
    const rules = { held: isVictoryOpen, stopped: () => gone };
    const warm = window.setTimeout(() => {
      void runInTurn([
        loadStage,
        () => loadStage().then((m) => m.warmVictoryMedia()),
        // the audio engine, so no win pays for it mid-animation (made at launch already for whoever was signed in: bootWarm)
        warmSfx,
        // the confetti worker too: its first shot otherwise stalls a frame mid-celebration (Codex r9 frame gaps)
        warmConfetti,
        // the past-days streak cache
        () => warmWins(profileRef.current),
        // his lines for the wins (probed and buffered once a session), so the stage's own warm-up on mount finds
        // them ready and no win's first footage or beat pays for them
        () => warmVoiceInTurn(['workout', 'meal', 'steps', 'streak', 'chestwait', 'chest'], false, rules),
      ], rules);
    }, 3000);
    return () => {
      gone = true;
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
