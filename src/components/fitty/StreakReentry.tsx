// Opens the re-entry screen when the app is opened with a paused streak, at
// most once a day. The pause itself is decided by streakState().
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getStreakState } from '../../services/analyticsService';
import { dayKey, type StreakState } from '../../services/retentionUtils';
import { t } from '../../i18n/i18n';
import { setVictoryOpen, useIntroOpen } from './fittyVictory';
import { ReentryScreen } from './ReentryScreen';
import { PUSH_COMEBACK_EVENT, PUSH_COMEBACK_FLAG } from '../../lib/pushRoute';

const seenKey = (uid: string) => `ff_reentry_${uid}`;

export const StreakReentry: React.FC<{ uid?: string }> = ({ uid }) => {
  const [state, setState] = useState<StreakState | null>(null);
  const navigate = useNavigate();
  const intro = useIntroOpen();

  useEffect(() => {
    setState(null);
    if (!uid) return;
    let live = true;
    let asking = false;
    const seenToday = (today: string): boolean => {
      try { return localStorage.getItem(seenKey(uid)) === today; } catch { return true; }
    };
    // A tapped comeback push asks to see the quest again, even if it was seen today.
    const takePushAsk = (): boolean => {
      try {
        if (sessionStorage.getItem(PUSH_COMEBACK_FLAG) !== '1') return false;
        sessionStorage.removeItem(PUSH_COMEBACK_FLAG);
        return true;
      } catch { return false; }
    };
    const look = () => {
      const today = dayKey(new Date());
      const fromPush = takePushAsk();
      // One question at a time, and never again once seen today (it used to reopen
      // when a second check landed after the user had closed it).
      if (asking || (!fromPush && seenToday(today))) return;
      asking = true;
      getStreakState(uid).then((s) => {
        if (!live || !s.paused || (!fromPush && seenToday(today))) return;
        try { localStorage.setItem(seenKey(uid), today); } catch { /* private mode */ }
        setState(s);
      }).catch(() => { /* offline: nothing to show */ }).finally(() => { asking = false; });
    };
    look();
    // Coming back to an app left open counts as returning too.
    const onVisible = () => { if (document.visibilityState === 'visible') look(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(PUSH_COMEBACK_EVENT, look);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(PUSH_COMEBACK_EVENT, look);
    };
  }, [uid]);

  // The level-up card waits while this is up.
  const open = state !== null && !intro;
  useEffect(() => {
    if (!open) return;
    setVictoryOpen(true, 'reentry');
    return () => setVictoryOpen(false, 'reentry');
  }, [open]);

  const close = useCallback(() => setState(null), []);
  const workout = useCallback(() => {
    setState(null);
    navigate('/workout', {
      state: {
        startPlan: {
          type: 'Strength',
          name: t('15-minute express'),
          exercises: [
            // bodyweight: the translated names can't be read by the English bodyweight test
            { id: 'squat', name: t('Bodyweight squats'), sets: 3, reps: 15, weight: 0, bodyweight: true },
            { id: 'pushup', name: t('Push-ups'), sets: 3, reps: 10, weight: 0, bodyweight: true },
            { id: 'lunge', name: t('Lunges'), sets: 3, reps: 10, weight: 0, bodyweight: true },
            { id: 'plank', name: t('Plank'), sets: 3, reps: 1, weight: 0, bodyweight: true },
          ],
        },
      },
    });
  }, [navigate]);
  const meal = useCallback(() => {
    setState(null);
    try { sessionStorage.setItem('ff_open_ai', '1'); } catch { /* ignore */ }
    navigate('/track');
  }, [navigate]);

  // Waits behind the app-open intro, then shows.
  if (!state || intro) return null;
  return <ReentryScreen streak={state.streak} daysLeft={state.daysLeft} onWorkout={workout} onMeal={meal} onClose={close} />;
};
