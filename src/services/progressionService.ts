import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firestore';
import { ProgressionLog } from '../types';

interface ProgressionRecord extends ProgressionLog {
  bestWeight?: number;
  bestReps?: number;
  bestEstimated1RM?: number;
}

const epley1RM = (weight: number, reps: number) =>
  reps === 1 ? weight : weight * (1 + reps / 30);

export const analyzeProgression = async (userId: string, exerciseId: string): Promise<ProgressionLog | null> => {
  try {
    const ref = doc(db, `users/${userId}/progression`, exerciseId);
    const snap = await getDoc(ref);
    if (snap.exists()) return snap.data() as ProgressionLog;
    return null;
  } catch (error) {
    console.error('Progression error:', error);
    return null;
  }
};

export interface PRInfo {
  isWeightPR: boolean;
  isRepsPR: boolean;
  isOneRMPR: boolean;
  previousBest?: { weight: number; reps: number; oneRM: number };
}

/**
 * What to suggest next time. It follows what was really lifted: it used to start at 20 kg and only move by 2.5, so a 100 kg squat
 * reopened at 20 kg. Shared with the Lab's cached suggestion (fitnessApi recordSet), so the two cannot drift apart.
 */
export const nextSuggestion = (
  current: { suggestedWeight: number; suggestedReps: number },
  performance: { completed: boolean; difficulty: number; weight?: number; reps?: number },
): { suggestedWeight: number; suggestedReps: number; trend: ProgressionLog['trend'] } => {
  const base = performance.weight && performance.weight > 0 ? performance.weight : current.suggestedWeight || 20;
  const suggestedReps = performance.reps && performance.reps > 0 ? performance.reps : current.suggestedReps;
  if (performance.difficulty <= 2 && performance.completed) return { suggestedWeight: base + 2.5, suggestedReps, trend: 'up' };
  if (performance.difficulty >= 4) return { suggestedWeight: Math.max(0, base - 2.5), suggestedReps, trend: 'down' };
  return { suggestedWeight: base, suggestedReps, trend: 'stable' };
};

export const updateProgression = async (
  userId: string,
  exerciseId: string,
  performance: { completed: boolean; difficulty: number; weight?: number; reps?: number },
): Promise<PRInfo> => {
  const ref = doc(db, `users/${userId}/progression`, exerciseId);
  const snap = await getDoc(ref);
  let current: ProgressionRecord = {
    suggestedWeight: 20,
    suggestedReps: 10,
    lastUpdated: serverTimestamp(),
    trend: 'stable',
  };
  if (snap.exists()) current = snap.data() as ProgressionRecord;

  const next: ProgressionRecord = { ...current, ...nextSuggestion(current, performance) };

  const pr: PRInfo = { isWeightPR: false, isRepsPR: false, isOneRMPR: false };

  if (performance.weight && performance.reps && performance.completed) {
    // Rounded as it is stored: 133.33 against a stored 133.3 was a "new record" every session.
    const setOneRM = Math.round(epley1RM(performance.weight, performance.reps) * 10) / 10;
    pr.previousBest = current.bestWeight
      ? {
          weight: current.bestWeight,
          reps: current.bestReps || 0,
          oneRM: current.bestEstimated1RM || 0,
        }
      : undefined;
    if (!current.bestWeight || performance.weight > current.bestWeight) {
      next.bestWeight = performance.weight;
      pr.isWeightPR = true;
    }
    if (
      performance.weight === current.bestWeight &&
      performance.reps > (current.bestReps || 0)
    ) {
      next.bestReps = performance.reps;
      pr.isRepsPR = true;
    } else if (!current.bestReps) {
      next.bestReps = performance.reps;
    }
    if (!current.bestEstimated1RM || setOneRM > current.bestEstimated1RM) {
      next.bestEstimated1RM = setOneRM;
      pr.isOneRMPR = true;
    }
  }

  next.lastUpdated = serverTimestamp();

  // Not awaited: offline, Firestore keeps the write and sends it later, but its promise only settles then. Waiting for it held the
  // finished workout on "Saving…" until the phone was back online.
  setDoc(ref, next).catch((error) => console.error('Progression save failed:', error));
  return pr;
};
