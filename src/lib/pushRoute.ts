// Where a tapped push lands. Dependency-free (no Firebase), so screens and the
// lazy Fitty hosts can import the flags without pulling the SDK in.
//
// Every push carries `data.type` (functions/src/index.ts pushViaFcm). A tap
// opens the screen that push is about. The four notifPrefs groups
// (users/{uid}.notifPrefs: streak, meals, comeback, social) are accepted as
// types too, next to the names the server sends today, so either naming lands.
// An unknown type opens the app where it was, exactly as before.

export type PushIntent = 'streak' | 'comeback' | 'meals' | 'social' | 'workout' | 'trial' | 'recap';

const TYPE_TO_INTENT: Record<string, PushIntent> = {
  streak: 'streak', streak_risk: 'streak', streak_saver: 'streak', streak_reminder: 'streak',
  comeback: 'comeback', winback: 'comeback', comeback_quest: 'comeback', low_flow: 'comeback',
  meals: 'meals', meal: 'meals', meal_nudge: 'meals', meal_reminder: 'meals',
  social: 'social', friend: 'social', friend_activity: 'social', kudos: 'social',
  squad: 'social', squad_activity: 'social', league: 'social', community: 'social',
  workout_reminder: 'workout',
  trial_ending: 'trial',
  weekly_recap: 'recap',
};

const INTENT_ROUTE: Record<PushIntent, string> = {
  streak: '/',
  comeback: '/',
  meals: '/track',
  social: '/community',
  workout: '/workout',
  trial: '/pro',
  recap: '/',
};

// Social pushes about a squad or the league open that screen; the rest of
// social (friend streaks, kudos, the feed) opens Community.
const TYPE_ROUTE: Record<string, string> = {
  squad: '/squads', squad_activity: '/squads', league: '/league',
};

export interface PushRoute { intent: PushIntent; route: string }

/** Pure: the screen a push with this data opens, or null to stay put. */
export const routeForPush = (data: unknown): PushRoute | null => {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, any>;
  const raw = d.type ?? d.FCM_MSG?.data?.type;
  if (typeof raw !== 'string') return null;
  const type = raw.trim().toLowerCase();
  const intent = TYPE_TO_INTENT[type];
  return intent ? { intent, route: TYPE_ROUTE[type] ?? INTENT_ROUTE[intent] } : null;
};

/** Read by StreakReentry: a comeback push opens the quest even if it was seen today. */
export const PUSH_COMEBACK_FLAG = 'ff_push_comeback';
export const PUSH_COMEBACK_EVENT = 'fitflow:push-comeback';
/** Read by Track: a meals push opens the meal log sheet (the flag Home's "Log meal" uses). */
export const OPEN_MEAL_LOG_FLAG = 'ff_open_ai';
export const OPEN_MEAL_LOG_EVENT = 'fitflow:open-meal-log';

// One tap opens one screen. Keys are kept for the tab's life (sessionStorage),
// so a replayed native action or a second SW message for the same tap is a no-op.
const HANDLED_KEY = 'ff_push_handled';
const handledMem = new Set<string>();
const readHandled = (): string[] => {
  try {
    const v = JSON.parse(sessionStorage.getItem(HANDLED_KEY) || '[]');
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : [];
  } catch { return []; }
};
const wasHandled = (key: string): boolean => handledMem.has(key) || readHandled().includes(key);
const markHandled = (key: string): void => {
  handledMem.add(key);
  try {
    const list = readHandled().filter((k) => k !== key);
    list.push(key);
    sessionStorage.setItem(HANDLED_KEY, JSON.stringify(list.slice(-50)));
  } catch { /* storage blocked: the in-memory set still dedupes this run */ }
};

let queued: PushRoute | null = null;
const routeListeners = new Set<() => void>();

/** The route waiting for the signed-in app to take it (PushRouteHandler). */
export const takePushRoute = (): PushRoute | null => { const r = queued; queued = null; return r; };
export const subscribePushRoute = (l: () => void): (() => void) => {
  routeListeners.add(l);
  return () => { routeListeners.delete(l); };
};

/**
 * Queue the screen a tapped push opens. `tapId` identifies this one tap (FCM
 * message id, else the logId); without one, the same type within 5 s counts
 * as the same tap. Returns the route queued, or null (unknown type, or a
 * repeat of a tap already handled).
 */
export const queuePushRoute = (data: unknown, tapId?: unknown): PushRoute | null => {
  const r = routeForPush(data);
  if (!r) return null;
  const d = data as Record<string, any>;
  const logId = d.logId ?? d.FCM_MSG?.data?.logId;
  const id = typeof tapId === 'string' && tapId ? tapId
    : typeof logId === 'string' && logId ? logId
    : `${r.intent}@${Math.floor(Date.now() / 5000)}`;
  const key = `tap:${id}`;
  if (wasHandled(key)) return null;
  markHandled(key);
  queued = r;
  routeListeners.forEach((l) => l());
  return r;
};
