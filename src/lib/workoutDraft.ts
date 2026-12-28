/**
 * The workout in progress, kept on the phone so it survives the app being closed (Android clears a backgrounded app whenever it
 * needs the memory, and until v1.6.30 that lost the whole session). One per user, dropped once the workout is saved or discarded.
 */
import type { SetEntry } from './setLog';

/** Older than this it is not "the workout you are in" any more. */
export const DRAFT_MAX_AGE_MS = 6 * 60 * 60 * 1000;

export interface WorkoutDraft {
  at: number;
  type: string;
  title: string;
  stack: any[];
  curIdx: number;
  timer: number;
  exLogs: any[];
  rows: SetEntry[];
  extraRows: Record<number, SetEntry[]>;
  difficulty: number;
  formChecks: any[];
}

const keyOf = (uid: string): string => `ff_workout_draft_${uid}`;

export const saveWorkoutDraft = (uid: string, draft: Omit<WorkoutDraft, 'at'>): void => {
  try { localStorage.setItem(keyOf(uid), JSON.stringify({ ...draft, at: Date.now() })); } catch { /* storage full or blocked */ }
};

export const clearWorkoutDraft = (uid: string): void => {
  try { localStorage.removeItem(keyOf(uid)); } catch { /* blocked */ }
};

/** The draft to go back to, or null (none, too old, or not readable). */
export const readWorkoutDraft = (uid: string, now = Date.now()): WorkoutDraft | null => {
  try {
    const d = JSON.parse(localStorage.getItem(keyOf(uid)) || 'null') as WorkoutDraft | null;
    if (!d || !d.type || !Array.isArray(d.stack) || !d.stack[d.curIdx] || !Array.isArray(d.rows) || !Array.isArray(d.exLogs)) return null;
    return now - d.at < DRAFT_MAX_AGE_MS && d.at <= now + 60000 ? d : null;
  } catch { return null; }
};
