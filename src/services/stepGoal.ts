// The user's personal daily step goal (owner, 2026-12-12: "users can set their
// own target, not like 10,000").
//
// Two copies, on purpose:
//   - localStorage `ff_step_goal_<uid>`: instant, offline, and the only copy
//     that works before the `stepGoal` Firestore rule is deployed.
//   - users/<uid>.stepGoal: follows the user to a second device or a reinstall.
//     Written ALONE (its own updateDoc), so if the rules refuse the field no
//     other profile field is lost and nothing surfaces to the user.
//
// The local record remembers the last cloud value it saw (`remote`). A cloud
// value that differs from it is a change made elsewhere and wins; otherwise the
// local choice stands (it may be newer and not yet accepted by the server).
//
// No React and no static Firebase import: the proofs load this under Node.

import { clampStepGoal, DEFAULT_STEPS_GOAL, STEP_GOAL_MAX, STEP_GOAL_MIN, STEP_GOAL_INCREMENT } from './missionUtils';

export interface StoredStepGoal {
  goal: number;
  /** The users.stepGoal value last seen from Firestore, if any. */
  remote?: number;
}

const key = (uid?: string | null) => `ff_step_goal_${uid || 'anon'}`;

/** Exactly what the Firestore rule accepts: a whole number, 1,000..50,000. */
export const isValidStepGoal = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= STEP_GOAL_MIN && v <= STEP_GOAL_MAX;

export const parseStored = (raw: string | null | undefined): StoredStepGoal | null => {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<StoredStepGoal> | null;
    if (!v || typeof v.goal !== 'number' || !Number.isFinite(v.goal)) return null;
    return { goal: clampStepGoal(v.goal), remote: isValidStepGoal(v.remote) ? v.remote : undefined };
  } catch {
    return null;
  }
};

/** Pure resolver: local record + the profile's cloud value → the goal to show. */
export const pickStepGoal = (stored: StoredStepGoal | null, remote: unknown): number => {
  if (isValidStepGoal(remote) && remote !== stored?.remote) return remote; // changed elsewhere
  if (stored) return clampStepGoal(stored.goal);
  return DEFAULT_STEPS_GOAL;
};

export const readStepGoalRaw = (uid?: string | null): string | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key(uid));
  } catch {
    return null;
  }
};

const writeStored = (uid: string | null | undefined, v: StoredStepGoal) => {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key(uid), JSON.stringify(v));
  } catch { /* private mode / quota: the in-memory goal still applies this session */ }
};

// ── change notifications (kept-alive tabs must update without a reload) ─────
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
export const subscribeStepGoal = (fn: () => void): (() => void) => {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => { if (!e.key || e.key.startsWith('ff_step_goal_')) fn(); };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
};

/** Non-React read, for one-off loaders (the win screens). */
export const readStepGoal = (uid?: string | null, remote?: unknown): number =>
  pickStepGoal(parseStored(readStepGoalRaw(uid)), remote);

/**
 * A new cloud value arrived on the profile snapshot. If it differs from the
 * last one seen, it was set on another device: adopt it locally.
 */
export const adoptRemoteStepGoal = (uid: string | null | undefined, remote: unknown): void => {
  if (!uid || !isValidStepGoal(remote)) return;
  const stored = parseStored(readStepGoalRaw(uid));
  if (stored?.remote === remote) return;
  writeStored(uid, { goal: remote, remote });
  notify();
};

/**
 * Save a new goal: locally first (instant, offline), then the cloud copy in a
 * write of its own. Resolves with whether the cloud accepted it; never throws.
 */
export const saveStepGoal = async (uid: string | null | undefined, goal: number): Promise<{ goal: number; cloud: boolean }> => {
  const g = clampStepGoal(goal);
  const prev = parseStored(readStepGoalRaw(uid));
  writeStored(uid, { goal: g, remote: prev?.remote });
  notify();
  if (!uid) return { goal: g, cloud: false };
  try {
    const [{ doc, updateDoc }, { db }] = await Promise.all([import('firebase/firestore'), import('../lib/firestore')]);
    await updateDoc(doc(db, 'users', uid), { stepGoal: g });
    return { goal: g, cloud: true };
  } catch {
    // Offline, or the rules are not deployed yet: the local goal stands.
    return { goal: g, cloud: false };
  }
};

export { DEFAULT_STEPS_GOAL, STEP_GOAL_MIN, STEP_GOAL_MAX, STEP_GOAL_INCREMENT };
