// Demo week for the streak harness: window.__streakWeek = 'perfect' (7 done) | 'routine' (day 3 missed).
const q = new URLSearchParams(location.search);
const w = window as unknown as { __streakWeek?: 'perfect' | 'routine' };
const makeWeek = (mode: 'perfect' | 'routine') => {
  const day = new Date();
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(day); d.setDate(d.getDate() - (6 - i));
    return { key: d.toISOString().slice(0, 10), date: d, state: (mode === 'routine' && i === 2 ? 'missed' : 'done') as 'done' | 'missed' };
  });
};
const task = (id: string, label: string) => ({ id, icon: '', label, current: 1, target: 1, unit: '', pct: 100, state: 'done', action: { label: '', route: '' } });
export const loadWinData = async () => {
  const mode = w.__streakWeek ?? (q.get('week') === 'routine' ? 'routine' : 'perfect');
  return {
    week: makeWeek(mode),
    meals: 3,
    mission: { tasks: [task('workout', 'Workout'), task('calories', 'Calories'), task('steps', 'Steps')], next: null, done: 3, total: 3, complete: true, urgency: 'normal', headline: '' },
  };
};
export type { WinData, WeekDay } from '/src/components/fitty/winData.ts';
