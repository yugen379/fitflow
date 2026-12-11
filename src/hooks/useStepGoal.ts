import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from './useAuth';
import {
  adoptRemoteStepGoal, parseStored, pickStepGoal, readStepGoalRaw, subscribeStepGoal,
} from '../services/stepGoal';

/**
 * The user's daily step goal, live. Every screen that shows or judges steps
 * against a goal (mission, Steps page, Home widget, nudges, Fitty) reads this,
 * so a change on the Steps page shows everywhere at once, kept-alive tabs too.
 */
export const useStepGoal = (): number => {
  const { profile } = useAuth();
  const uid = profile?.uid;
  const remote = profile?.stepGoal;
  // The raw string is a stable primitive, so this only re-renders on a change.
  const raw = useSyncExternalStore(subscribeStepGoal, () => readStepGoalRaw(uid), () => null);
  useEffect(() => { adoptRemoteStepGoal(uid, remote); }, [uid, remote]);
  return pickStepGoal(parseStored(raw), remote);
};
