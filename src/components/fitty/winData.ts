// Reads the real records behind the streak and quest screens.

import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../lib/firestore';
import { getDailySummary } from '../../services/dataService';
import { getFreezeDays } from '../../services/streakFreezeService';
import { buildMission, type Mission } from '../../services/missionUtils';
import { dayKey } from '../../services/retentionUtils';
import { fetchStepDay } from '../../services/stepSyncService';
import { streakDaysOf } from '../../services/analyticsService';
import { computeDailyTargets } from '../../lib/nutritionTargets';
import type { UserProfile } from '../../types';
import { stepsKnownFor } from './winStats';
import { readStepGoal } from '../../services/stepGoal';

export interface WeekDay { key: string; date: Date; state: 'done' | 'freeze' | 'missed' }

export interface WinData {
  week: WeekDay[];
  mission: Mission | null;
  /** Meals logged today (the meal quest: Log 3 meals). */
  meals?: number;
}

export const loadWinData = async (profile: UserProfile): Promise<WinData> => {
  const uid = profile.uid;
  const today = new Date();
  const keys = Array.from({ length: 7 }, (_, i) => dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (6 - i))));
  const [markers, freezes, summary, synced] = await Promise.all([
    // Only the 7 day markers the week bar shows, by id (perf, 2026-12-13): this used to read
    // every marker the user ever had, a read that grows every day and ran on every win.
    Promise.all(keys.map((k) => getDoc(doc(db, 'activity_days', `${uid}_${k}`)).then((d) => d.data() ?? null).catch(() => null))),
    getFreezeDays(uid).catch(() => [] as string[]),
    // A weak signal after the gym must not cost the quests and chest.
    getDailySummary(uid).catch(() => null),
    fetchStepDay(uid, dayKey(today)).catch(() => 0),
  ]);
  // Home's live count if it has been open, else today's synced total.
  const steps = Math.max(stepsKnownFor(uid, dayKey(today)) ?? 0, synced) || null;
  const done = new Set(streakDaysOf(markers.filter((m): m is Record<string, unknown> => m !== null)));
  const frozen = new Set(freezes);
  const week: WeekDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (6 - i));
    const key = dayKey(date);
    return { key, date, state: done.has(key) ? 'done' : frozen.has(key) ? 'freeze' : 'missed' };
  });
  const mission = summary
    ? buildMission({
      hour: today.getHours(),
      goal: profile.goal,
      weightKg: profile.weight,
      calorieTarget: computeDailyTargets(profile).calories,
      caloriesConsumed: summary.caloriesConsumed,
      mealsLogged: summary.mealCount,
      workoutsToday: summary.workoutCount,
      steps,
      streak: profile.streak,
      stepGoal: readStepGoal(uid, profile.stepGoal),
    })
    : null;
  return { week, mission, meals: summary?.mealCount ?? 0 };
};
