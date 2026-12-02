/**
 * Workouts -> CSV, one row per set, so a lifter can open the history in
 * Excel / Sheets. Pure functions (no React, no Firebase): npm run proof:csv.
 *
 * Weights are kilograms, as stored. Older workouts that have no per-set log
 * fall back to one row per exercise (its summary); GPS sessions get one row
 * with distance and moving time.
 */

export const CSV_COLUMNS = [
  'date', 'workout', 'type', 'duration_min', 'calories', 'exercise',
  'set', 'warmup', 'weight_kg', 'reps', 'rpe', 'distance_km', 'moving_s',
] as const;

/**
 * Quote when needed, and defuse spreadsheet formulas: a cell that starts with
 * = + - @ (or tab / CR) is executed by Excel, so text from a workout title or
 * exercise name gets a leading apostrophe.
 */
export const csvCell = (v: unknown, isText = false): string => {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (isText && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const num = (n: unknown): number | '' => (typeof n === 'number' && Number.isFinite(n) ? n : '');

/** yyyy-mm-dd in the device's local time. */
const localDate = (d: Date): string => d.toLocaleDateString('en-CA');

export interface CsvWorkout {
  type?: string;
  title?: string;
  duration?: number;
  caloriesBurned?: number;
  timestamp?: { toDate?: () => Date } | Date | number | null;
  exerciseLogs?: any[];
  distanceKm?: number;
  movingSeconds?: number;
}

const dateOf = (t: CsvWorkout['timestamp']): string => {
  const d = t instanceof Date ? t : typeof t === 'number' ? new Date(t) : t?.toDate?.();
  return d && !Number.isNaN(d.getTime()) ? localDate(d) : '';
};

export const workoutsToCsv = (workouts: CsvWorkout[]): string => {
  const rows: string[] = [CSV_COLUMNS.join(',')];
  const push = (cells: (string | number)[], textIdx: number[]) =>
    rows.push(cells.map((c, i) => csvCell(c, textIdx.includes(i))).join(','));

  for (const w of workouts) {
    const head = [dateOf(w.timestamp), w.title || w.type || 'Workout', w.type || '', num(w.duration), num(w.caloriesBurned)];
    const logs = Array.isArray(w.exerciseLogs) ? w.exerciseLogs : [];
    if (logs.length === 0) {
      push([...head, '', '', '', '', '', '', num(w.distanceKm), num(w.movingSeconds)], [1, 2]);
      continue;
    }
    for (const l of logs) {
      const name = String(l?.name ?? '');
      if (Array.isArray(l?.setLog) && l.setLog.length > 0) {
        l.setLog.forEach((s: any, i: number) => {
          push([...head, name, i + 1, s?.warmup ? 'yes' : 'no', num(s?.weight), num(s?.reps), num(s?.rpe), '', ''], [1, 2, 5]);
        });
      } else {
        // Old document: only the summary exists (sets x reps at one weight).
        push([...head, name, num(l?.sets), 'no', num(l?.weight), num(l?.reps), '', '', ''], [1, 2, 5]);
      }
    }
  }
  // CRLF + BOM: what Excel expects to open UTF-8 text without garbling it.
  return '﻿' + rows.join('\r\n') + '\r\n';
};
