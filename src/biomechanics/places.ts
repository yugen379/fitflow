/**
 * "Gym or Home?" — which movement set the Biomechanics Lab opens on.
 *
 * Gym is the five hand-authored barbell clips from the asset manifest. Home is
 * five moves that need at most a pair of dumbbells, taken from the generated
 * library clips (the same ones "See it in 3D" uses), so no new motion is
 * authored here — only chosen.
 *
 * Pure apart from the guarded localStorage helpers: proof:biomechanics imports it.
 */
import type { EquipmentId } from './types';
import { exerciseClipId, getClip } from './motions';
import { buildQueueEntry, type QueuedExercise } from './workoutSlice';

export type TrainingPlace = 'gym' | 'home';
export const TRAINING_PLACES: readonly TrainingPlace[] = ['gym', 'home'];

/**
 * Session equipment per place. Home is dumbbells, not bodyweight: the goblet
 * squat clip lists kettlebell first, so a bodyweight session would draw a
 * kettlebell most home trainees do not own. Bodyweight-only clips (push-up,
 * squat) still resolve to bodyweight.
 */
export const PLACE_EQUIPMENT: Readonly<Record<TrainingPlace, EquipmentId>> = { gym: 'barbell', home: 'dumbbell' };

/** Library exercise id, reps, and a starting load (0 = bodyweight). */
export const HOME_EXERCISES: readonly { id: string; reps: number; kg: number }[] = [
  { id: 'pushups', reps: 12, kg: 0 },
  { id: 'squats', reps: 15, kg: 0 },
  { id: 'lunges_db', reps: 10, kg: 8 },
  { id: 'goblet_squat', reps: 10, kg: 12 },
  { id: 'dumbbell_row', reps: 10, kg: 12 },
];

/** Queue for the home set; an exercise whose clip is missing is left out, never shown blank. */
export const homeQueue = (): QueuedExercise[] =>
  HOME_EXERCISES.flatMap(({ id, reps, kg }) => {
    const clip = getClip(exerciseClipId(id));
    return clip
      ? [buildQueueEntry({ exerciseId: id, name: clip.name, clipId: clip.id, targetSets: 3, targetReps: reps, targetWeightKg: kg })]
      : [];
  });

export const parsePlace = (value: unknown): TrainingPlace | null =>
  value === 'gym' || value === 'home' ? value : null;

const STORAGE_KEY = 'fitflow.lab.place';

export const loadPlace = (): TrainingPlace => {
  try {
    return parsePlace(globalThis.localStorage?.getItem(STORAGE_KEY)) ?? 'gym';
  } catch {
    return 'gym';
  }
};

export const savePlace = (place: TrainingPlace): void => {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, place);
  } catch {
    /* private mode / quota: the choice just is not remembered */
  }
};
