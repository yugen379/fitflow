// One prize each for the workout, the day's calories and the steps; the Grand Prize after all three.
// This remembers which prize the person has really SEEN today. Until 2027-01-01 a prize was marked as given the moment
// it was queued, in memory only: the app closing before it showed lost it for the whole day.
// Dependency-free: xpService, Home and the win screens all read it.

export type PrizeKind = 'workout' | 'meal' | 'steps';
export const PRIZE_KINDS: readonly PrizeKind[] = ['workout', 'meal', 'steps'];
/** What each prize pays (functions/src/xp.ts QUEST_CHEST_XP: fixed, never multiplied). */
export const PRIZE_XP: Record<PrizeKind, number> = { workout: 15, meal: 20, steps: 25 };
/** A prize that could not be shown or paid (offline, a failed screen) is offered again after this long. */
export const OFFER_AGAIN_MS = 10 * 60_000;

const today = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const keyOf = (uid: string, kind: PrizeKind): string => `ff_prize_${kind}_${uid}`;
// Kept beside the stored mark, so a full or blocked storage cannot replay a prize within one session.
const seen = new Map<string, string>();
const offered = new Map<string, number>();

export const prizeDone = (uid: string, kind: PrizeKind): boolean => {
  const key = keyOf(uid, kind);
  if (seen.get(key) === today()) return true;
  try { return localStorage.getItem(key) === today(); } catch { return false; }
};
/** `day`: the day its screens opened (closing them after midnight must not use up tomorrow's prize). */
export const markPrizeDone = (uid: string, kind: PrizeKind, day: string = today()): void => {
  const key = keyOf(uid, kind);
  seen.set(key, day);
  try { localStorage.setItem(key, day); } catch { /* private mode: this session only */ }
};
/** Its screens are on their way: nobody else offers the same prize meanwhile. */
export const notePrizeOffer = (uid: string, kind: PrizeKind): void => { offered.set(`${keyOf(uid, kind)}_${today()}`, Date.now()); };
/** It was already on its way once today. */
export const wasOffered = (uid: string, kind: PrizeKind): boolean => offered.has(`${keyOf(uid, kind)}_${today()}`);
export const mayOfferPrize = (uid: string, kind: PrizeKind): boolean => {
  if (prizeDone(uid, kind)) return false;
  const at = offered.get(`${keyOf(uid, kind)}_${today()}`);
  return at === undefined || Date.now() - at > OFFER_AGAIN_MS;
};
/** On a finished day: is a single prize still to be shown? The Grand Prize waits for it. */
export const prizeWaiting = (uid: string, except: readonly (string | null | undefined)[] = []): boolean =>
  PRIZE_KINDS.some((k) => !except.includes(k) && mayOfferPrize(uid, k));
