/**
 * Whose steps this phone is counting.
 *
 * A phone has one step sensor and may have several accounts. Until 2026-12-30 nothing remembered whose count was
 * stored, so signing out and into another account handed the first person's day (and up to 400 days of history) to
 * the second, and synced it into their `step_days`, where a day can never go down again.
 *
 * Rules, the same as StepStore.setOwner in Java:
 *   - the owner changes when ANOTHER account signs in, never on sign-out: the same person coming back keeps their day;
 *   - days stored before owners existed belong to the first account that signs in after the update;
 *   - a deleted account leaves nothing behind for the next one.
 *
 * Dependency-free on purpose: useAuth is in the first bundle, the pedometer is not.
 */
const OWNER_KEY = 'ff-steps-owner';
/** The account that took over the days stored without an owner. */
const LEGACY_KEY = 'ff-steps-legacy-owner';
/** The owner after a deletion. Not empty: an empty owner's steps go to whoever signs in next. */
export const NOBODY = '-';

const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* private mode: this session only */ } };

let owner: string | null = read(OWNER_KEY);
let legacyOwner: string | null = read(LEGACY_KEY);
const listeners = new Set<(next: string, before: string | null) => void>();

/** The account today's steps belong to; null on a phone nobody has signed in on. */
export const stepOwner = (): string | null => owner;

/** May this account see the days stored before owners existed? */
export const ownsLegacyDays = (uid: string | null): boolean => uid === null || uid === legacyOwner;

export const setStepOwner = (uid: string): void => {
  if (!uid || uid === owner) return;
  const before = owner;
  if (before === null) { legacyOwner = uid; write(LEGACY_KEY, uid); }
  owner = uid;
  write(OWNER_KEY, uid);
  listeners.forEach((f) => f(uid, before));
};

/** Told right away, in the same breath as the switch, so nothing is saved under the wrong account in between. */
export const onStepOwner = (listener: (next: string, before: string | null) => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
