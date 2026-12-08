// Opens the re-entry screen when the app is opened with a paused streak, at
// most once a day. The pause itself is decided by streakState().
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getStreakState } from '../../services/analyticsService';
import { dayKey, type StreakState } from '../../services/retentionUtils';
import { t } from '../../i18n/i18n';
import { setVictoryOpen } from './fittyVictory';
import { ReentryScreen } from './ReentryScreen';

const seenKey = (uid: string) => `ff_reentry_${uid}`;

export const StreakReentry: React.FC<{ uid?: string }> = ({ uid }) => {
  const [state, setState] = useState<StreakState | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    setState(null);
    if (!uid) return;
    let live = true;
    const look = () => {
      const today = dayKey(new Date());
      try { if (localStorage.getItem(seenKey(uid)) === today) return; } catch { return; }
      getStreakState(uid).then((s) => {
        if (!live || !s.paused) return;
        try { localStorage.setItem(seenKey(uid), today); } catch { /* private mode */ }
        setState(s);
      }).catch(() => { /* offline: nothing to show */ });
    };
    look();
    // Coming back to an app left open counts as returning too.
    const onVisible = () => { if (document.visibilityState === 'visible') look(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { live = false; document.removeEventListener('visibilitychange', onVisible); };
  }, [uid]);

  // The level-up card waits while this is up.
  const open = state !== null;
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
          name: t('15-minute express'),
          exercises: [
            { id: 'squat', name: t('Bodyweight squats'), sets: 3, reps: 15, weight: 0 },
            { id: 'pushup', name: t('Push-ups'), sets: 3, reps: 10, weight: 0 },
            { id: 'lunge', name: t('Lunges'), sets: 3, reps: 10, weight: 0 },
            { id: 'plank', name: t('Plank'), sets: 3, reps: 1, weight: 0 },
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

  if (!state) return null;
  return <ReentryScreen streak={state.streak} daysLeft={state.daysLeft} onWorkout={workout} onMeal={meal} onClose={close} />;
};
