import { collection, addDoc, query, where, getDocs, orderBy, limit, serverTimestamp, doc, updateDoc, increment, deleteDoc, getDoc, setDoc, writeBatch } from 'firebase/firestore';
import { loggedAt } from '../lib/loggedAt';
import { handleFirestoreError } from '../lib/firebase';
import { db } from '../lib/firestore';
import { MealRecord, WorkoutRecord, Post, UserProfile } from '../types';
import { addToOfflineQueue, dropQueued, patchQueued } from './offlineService';
import { reportSwallowed } from '../lib/telemetry';
import { saveToCatalog } from './foodCatalogService';
import { awardXp } from './xpService';
import { maskBadWords } from '../lib/cleanWords';
import { setWinStats } from '../components/fitty/winStats';
import { checkMacroBadge, checkSocialBadge, checkWeeklyWorkoutBadge } from './badgeService';

/**
 * Mark the user active for today and refresh their streak.
 *
 * This used to compute the streak itself, from `Math.ceil(elapsedMs / 86400000)`
 * against the profile's `updatedAt`. That is elapsed time, not calendar days, and
 * it was wrong in both directions:
 *
 *   • Two logs an hour apart gave `ceil(0.04) === 1`, which read as "a new day"
 *     and incremented the streak AGAIN. Breakfast, lunch and dinner earned three
 *     streak days in one afternoon.
 *   • Two logs on genuinely consecutive days but 25 hours apart gave
 *     `ceil(1.04) === 2`, which read as "a day was missed" and reset the streak
 *     to 1. Logging at 08:00 and then 08:01 the next morning destroyed it.
 *
 * It also keyed off `updatedAt`, which every unrelated profile write touches, so
 * changing a setting moved the streak clock.
 *
 * The app already had a correct, proof-tested streak (`npm run proof:retention`)
 * built on per-day activity markers. This now delegates to it, so there is one
 * streak instead of two that disagree.
 */
export const checkAndUpdateStreak = async (userId: string, at?: number) => {
  const { recordActiveDay } = await import('./analyticsService');
  // A log that waited in the offline queue counts for the day it was done, like the record itself.
  await recordActiveDay(userId, false, loggedAt(at) ?? undefined);
};

const cleanObject = (obj: any) => {
  const newObj: any = {};
  Object.keys(obj).forEach(key => {
    if (obj[key] !== undefined) {
      newObj[key] = obj[key];
    }
  });
  return newObj;
};

/**
 * `queueOnFailure: false` makes the call THROW instead of swallowing the error
 * into the offline queue. The queue replay uses it: without this the replay
 * re-queued the very item it was retrying, and then the caller overwrote the
 * stored queue with its own list — silently deleting the record.
 */
export interface WriteOptions {
  queueOnFailure?: boolean;
  /** Epoch ms it was really done, for a log that waited in the offline queue (lib/loggedAt.ts). */
  at?: number;
  /** The record's own id, made when it was logged: sent twice it is still one record. */
  id?: string;
}

/** Edit a logged meal. Rules allow only name + the four nutrition fields to change. */
export const updateMeal = async (
  mealId: string,
  fields: { name: string; calories: number; protein: number; carbs: number; fats: number },
) => {
  const next = {
    name: mealName(fields.name),
    calories: Math.max(0, Math.round(fields.calories)),
    protein: Math.max(0, Math.round(fields.protein)),
    carbs: Math.max(0, Math.round(fields.carbs)),
    fats: Math.max(0, Math.round(fields.fats)),
  };
  // Still waiting to be sent: change it there too, or the resend puts the old numbers back.
  await patchQueued(mealId, next);
  await updateDoc(doc(db, 'meals', mealId), next);
};

/**
 * Delete a logged meal. Before this existed a typo or an AI misread stayed in
 * the diary forever. Daily totals are derived from the meals query, so they
 * correct themselves; XP already earned is kept (no clawback).
 */
export const deleteMeal = async (mealId: string) => {
  await dropQueued(mealId); // or the resend brings it back
  await deleteDoc(doc(db, 'meals', mealId));
};

type NewMeal = Omit<MealRecord, 'id' | 'timestamp' | 'userId'>;

/** The server refuses a name over 100 characters, and a refused meal was shown as logged and then lost. */
const mealName = (name: unknown): string => String(name ?? '').trim().slice(0, 100) || 'Meal';

const newId = (kind: 'meals' | 'workouts'): string => doc(collection(db, kind)).id;

/**
 * Write a meal or a workout under its own id. A resend from the queue uses the same id AND the same date, so it lands on the same
 * record: the rules let an update through only when the date is unchanged.
 */
const put = (kind: 'meals' | 'workouts', userId: string, id: string, record: object, at?: number): Promise<void> =>
  setDoc(doc(db, kind, id), {
    ...cleanObject(record),
    ...(kind === 'meals' ? { name: mealName((record as { name?: unknown }).name) } : {}),
    userId,
    timestamp: loggedAt(at) ?? serverTimestamp(),
  });

/** Log one food. The screen may close as soon as this answers: badges and other bookkeeping follow in the background. */
export const logMeal = async (userId: string, meal: NewMeal, options: WriteOptions = {}): Promise<string> => {
  const saving = saveMeal(userId, meal, options);
  // The replay of the offline queue has to know how it really ended.
  return options.queueOnFailure === false ? saving : withinSaveWait(saving);
};

/**
 * Log a plate of several foods as one meal: the first food marks the day (streak, which XP is worked out from), then the others go
 * together. One after the other, a plate of three was about fifteen trips to the server before the win screen could start (2026-12-28).
 */
export const logMeals = async (userId: string, meals: NewMeal[]): Promise<string> => {
  if (!meals.length) return '';
  const sum = (k: 'calories' | 'protein') => Math.round(meals.reduce((n, m) => n + (Number(m[k]) || 0), 0));
  // the win card is about the plate, not about its last row
  const plate = { kcal: sum('calories'), protein: sum('protein') };
  return withinSaveWait((async () => {
    // Every food is handed over at once: sent one by one, closing the app on a dead line lost all but the first.
    const stored = await Promise.all(meals.map((m) => storeMeal(userId, m, {})));
    void (async () => {
      let marksDay = true;
      for (const [i, s] of stored.entries()) {
        if (!s.landed) continue;
        await finishMeal(userId, meals[i], s.id, undefined, plate, marksDay);
        marksDay = false;
      }
    })().catch(() => { /* best-effort */ });
    return stored[0].answer;
  })());
};

interface Stored { id: string; landed: boolean; answer: string }

/** Step one: the record itself. Offline or refused, it waits in the queue under the same id. */
const storeMeal = async (userId: string, meal: NewMeal, { queueOnFailure = true, at, id = newId('meals') }: WriteOptions): Promise<Stored> => {
  if (!navigator.onLine && queueOnFailure) {
    const queuedAt = Date.now();
    // Firestore keeps a copy too, so the meal is in the list straight away; the queue sends the XP and the streak later.
    void put('meals', userId, id, meal, queuedAt).catch(() => { /* the queue has it */ });
    try {
      await addToOfflineQueue({ type: 'logMeal', payload: meal, userId, id, queuedAt });
    } catch (queueErr) {
      // The write failed AND the fallback queue failed. The meal the
      // customer just logged now exists nowhere, and the UI has already told
      // them it saved. That is the worst outcome this app has, so it is the
      // one failure on this path that is reported instead of swallowed.
      reportSwallowed('dataService.logMeal.offline', queueErr, { userId });
    }
    return { id, landed: false, answer: 'offline-queued' };
  }
  try {
    await put('meals', userId, id, meal, at);
    return { id, landed: true, answer: id };
  } catch (error) {
    handleFirestoreError(error, 'create', 'meals');
    if (!queueOnFailure) throw error;
    // Don't bubble the error — queue and pretend success so the UI stays calm.
    try {
      await addToOfflineQueue({ type: 'logMeal', payload: meal, userId, id });
    } catch (queueErr) {
      // The write failed AND the fallback queue failed. The meal the
      // customer just logged now exists nowhere, and the UI has already told
      // them it saved. That is the worst outcome this app has, so it is the
      // one failure on this path that is reported instead of swallowed.
      reportSwallowed('dataService.logMeal.failed', queueErr, { userId });
    }
    return { id, landed: false, answer: 'queued' };
  }
};

/** Step two, only for a record the server has: streak, XP, badges. */
const finishMeal = async (userId: string, meal: NewMeal, id: string, at: number | undefined, win: { kcal: number; protein: number }, marksDay: boolean): Promise<void> => {
  if (marksDay) { try { await checkAndUpdateStreak(userId, at); } catch { /* streak is best-effort */ } }
  // XP only on the confirmed write — the offline-queued path earns it on replay.
  // Fire-and-forget: the XP bar reacts via the profile snapshot, not this call.
  // The meal summary card reads these (dependency-free hand-off; the XP joins it later).
  setWinStats('meal', win);
  void awardXp(userId, 'meal', id);
  // Grow the shared food catalog (#3) — best-effort, never blocks the log.
  saveToCatalog({
    name: (meal as any).name,
    calories: (meal as any).calories,
    protein: (meal as any).protein,
    carbs: (meal as any).carbs,
    fats: (meal as any).fats,
  });
  // Denormalize lastMealAt for the server-side meal-time nudge (engagementUtils):
  // the function suppresses a nudge once anything's been logged today. Best-effort.
  // Not for yesterday's meal sent today: nothing has been logged today then.
  const eaten = loggedAt(at);
  if (marksDay && (!eaten || eaten.toDateString() === new Date().toDateString())) void updateDoc(doc(db, 'users', userId), { lastMealAt: serverTimestamp() }).catch(() => { /* best-effort */ });
  // "Macro Master" — 7 consecutive days of macro logging. This is the only
  // meal path in the app, so it is the only place the run can be detected.
  // Fire-and-forget: a badge lookup must never delay the log returning.
  if (marksDay) void checkMacroBadge(userId);
};

const saveMeal = async (userId: string, meal: NewMeal, options: WriteOptions = {}): Promise<string> => {
  const stored = await storeMeal(userId, meal, options);
  const win = { kcal: Math.round(Number(meal.calories) || 0), protein: Math.round(Number(meal.protein) || 0) };
  if (stored.landed) {
    const rest = finishMeal(userId, meal, stored.id, options.at, win, true);
    // the button answers once the meal itself is saved; only the replay of the offline queue has to see the rest through
    if (options.queueOnFailure === false) await rest; else void rest.catch(() => { /* best-effort */ });
  }
  return stored.answer;
};

/** How long a finished workout or a logged meal waits for the server before the app moves on. */
const SAVE_WAIT_MS = 6000;

/**
 * Connected to Wi-Fi with no internet behind it, `navigator.onLine` is true and Firestore's promise stays open until a connection
 * comes back, so the finished workout sat on "Saving…". Firestore already has the write on the phone by then (its persistent
 * cache) and sends it by itself, so after a while this answers 'queued'. It is NOT put in our own queue as well: that would save it
 * twice. The save goes on in the background: streak, XP and badges follow when it lands.
 */
const withinSaveWait = async (saving: Promise<string>): Promise<string> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<string>((resolve) => { timer = setTimeout(() => resolve('queued'), SAVE_WAIT_MS); });
  try { return await Promise.race([saving, waited]); } finally { clearTimeout(timer); }
};

export const logWorkout = async (
  userId: string,
  workout: Omit<WorkoutRecord, 'id' | 'timestamp' | 'userId'>,
  options: WriteOptions = {},
): Promise<string> => {
  const saving = saveWorkout(userId, workout, options);
  // The replay of the offline queue has to know how it really ended.
  return options.queueOnFailure === false ? saving : withinSaveWait(saving);
};

const saveWorkout = async (
  userId: string,
  workout: Omit<WorkoutRecord, 'id' | 'timestamp' | 'userId'>,
  { queueOnFailure = true, at, id = newId('workouts') }: WriteOptions = {},
) => {
  if (!navigator.onLine && queueOnFailure) {
    const queuedAt = Date.now();
    // Shown straight away from Firestore's own copy; same id as the queued one, so it stays one workout.
    void put('workouts', userId, id, workout, queuedAt).catch(() => { /* the queue has it */ });
    try {
      await addToOfflineQueue({ type: 'logWorkout', payload: workout, userId, id, queuedAt });
    } catch (queueErr) {
      // The write failed AND the fallback queue failed. The workout the
      // customer just logged now exists nowhere, and the UI has already told
      // them it saved. That is the worst outcome this app has, so it is the
      // one failure on this path that is reported instead of swallowed.
      reportSwallowed('dataService.logWorkout.offline', queueErr, { userId });
    }
    return 'offline-queued';
  }
  try {
    await put('workouts', userId, id, workout, at);
    try { await checkAndUpdateStreak(userId, at); } catch { /* streak is best-effort */ }
    // XP only on the confirmed write — the offline-queued path earns it on replay.
    // Fire-and-forget: the XP bar reacts via the profile snapshot, not this call.
    void awardXp(userId, 'workout', id);
    // Form checks done in the session earn their own XP, which the server reads
    // from this workout's formChecks. Here rather than in the screen so an
    // offline-queued session earns it on replay too.
    if (workout.formChecks?.length) {
      void awardXp(userId, 'formcheck', id);
    }
    // "Week Warrior" — 5 workouts inside 7 days. Every completed session goes
    // through here, so this is the one place the count is always right.
    void checkWeeklyWorkoutBadge(userId);
    return id;
  } catch (error) {
    handleFirestoreError(error, 'create', 'workouts');
    if (!queueOnFailure) throw error;
    try {
      await addToOfflineQueue({ type: 'logWorkout', payload: workout, userId, id });
    } catch (queueErr) {
      // The write failed AND the fallback queue failed. The workout the
      // customer just logged now exists nowhere, and the UI has already told
      // them it saved. That is the worst outcome this app has, so it is the
      // one failure on this path that is reported instead of swallowed.
      reportSwallowed('dataService.logWorkout.failed', queueErr, { userId });
    }
    return 'queued';
  }
};

export const createPost = async (userId: string, username: string, userPhoto: string, content: string, mediaUrl?: string) => {
  content = maskBadWords(content); // an exercise can carry a name the person typed
  try {
    const postData: any = {
      userId,
      // The rules require the author's own profile name, or 'Athlete' when the
      // profile has none.
      username: username || 'Athlete',
      userPhoto: userPhoto || '',
      content,
      likesCount: 0,
      commentsCount: 0,
      createdAt: serverTimestamp()
    };
    
    if (mediaUrl !== undefined) {
      postData.mediaUrl = mediaUrl;
    }

    const docRef = await addDoc(collection(db, 'posts'), postData);
    // "Social Butterfly" — first community post. Fire-and-forget so the post
    // appears immediately.
    void checkSocialBadge(userId);
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, 'create', 'posts');
    throw error;
  }
};

export const updatePost = async (postId: string, content: string) => {
  try {
    const postRef = doc(db, 'posts', postId);
    await updateDoc(postRef, {
      content,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, 'update', `posts/${postId}`);
    throw error;
  }
};

export const deletePost = async (postId: string) => {
  try {
    const postRef = doc(db, 'posts', postId);
    await deleteDoc(postRef);
  } catch (error) {
    handleFirestoreError(error, 'delete', `posts/${postId}`);
    throw error;
  }
};

export const getFeed = async () => {
  try {
    const q = query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(20));
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Post));
  } catch (error) {
    handleFirestoreError(error, 'list', 'posts');
  }
};

export const likePost = async (postId: string, userId: string) => {
  try {
    const postRef = doc(db, 'posts', postId);
    const likeRef = doc(db, `posts/${postId}/likes`, userId);
    
    // Check if already liked to avoid double increment
    const likeSnap = await getDoc(likeRef);
    if (likeSnap.exists()) return;

    // One atomic write. These used to be two: the count went up first, and if
    // the like itself then failed the post kept a like nobody had given. The
    // server also recounts (functions/src/postCounters.ts), and with both
    // halves landing together it never sees the count ahead of the likes.
    const batch = writeBatch(db);
    batch.set(likeRef, { userId, timestamp: serverTimestamp() });
    batch.update(postRef, { likesCount: increment(1) });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, 'update', `posts/${postId}`);
  }
};

export const addComment = async (postId: string, userId: string, username: string, userPhoto: string, content: string) => {
  try {
    // The comment and its count land together, for the same reason as likePost.
    const commentRef = doc(collection(db, `posts/${postId}/comments`));
    const batch = writeBatch(db);
    batch.set(commentRef, {
      userId,
      username: username || 'Athlete',
      userPhoto: userPhoto || '',
      content,
      createdAt: serverTimestamp()
    });
    batch.update(doc(db, 'posts', postId), { commentsCount: increment(1) });
    await batch.commit();

    return commentRef.id;
  } catch (error) {
    handleFirestoreError(error, 'create', `posts/${postId}/comments`);
    throw error;
  }
};

export const getComments = async (postId: string) => {
  try {
    const q = query(
      collection(db, `posts/${postId}/comments`),
      orderBy('createdAt', 'asc'),
      limit(50)
    );
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  } catch (error) {
    handleFirestoreError(error, 'list', `posts/${postId}/comments`);
  }
};

// --- Community safety: report content & block users (Google Play UGC policy) ---

export const reportContent = async (params: {
  reporterId: string;
  targetType: 'post' | 'comment' | 'user';
  targetId: string;
  reportedUserId: string;
  reason: string;
  postId?: string;
}) => {
  try {
    const data: any = {
      reporterId: params.reporterId,
      targetType: params.targetType,
      targetId: params.targetId,
      reportedUserId: params.reportedUserId,
      reason: params.reason,
      createdAt: serverTimestamp(),
    };
    if (params.postId !== undefined) data.postId = params.postId;
    await addDoc(collection(db, 'reports'), data);
  } catch (error) {
    handleFirestoreError(error, 'create', 'reports');
    throw error;
  }
};

export const blockUser = async (userId: string, blockedUserId: string) => {
  try {
    if (!userId || !blockedUserId || userId === blockedUserId) return;
    await setDoc(doc(db, `users/${userId}/blocks`, blockedUserId), {
      blockedUserId,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, 'create', `users/${userId}/blocks`);
    throw error;
  }
};

export const unblockUser = async (userId: string, blockedUserId: string) => {
  try {
    await deleteDoc(doc(db, `users/${userId}/blocks`, blockedUserId));
  } catch (error) {
    handleFirestoreError(error, 'delete', `users/${userId}/blocks/${blockedUserId}`);
  }
};

export const getDailySummary = async (userId: string) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    // Fetch meals
    const mealsQ = query(
      collection(db, 'meals'), 
      where('userId', '==', userId),
      where('timestamp', '>=', today)
    );
    const mealsSnapshot = await getDocs(mealsQ);
    const meals = mealsSnapshot.docs.map(doc => doc.data() as MealRecord);
    
    // Fetch workouts
    const workoutsQ = query(
      collection(db, 'workouts'),
      where('userId', '==', userId),
      where('timestamp', '>=', today)
    );
    const workoutsSnapshot = await getDocs(workoutsQ);
    const workouts = workoutsSnapshot.docs.map(doc => doc.data() as WorkoutRecord);
    
    const caloriesConsumed = meals.reduce((acc, m) => acc + m.calories, 0);
    const caloriesBurned = workouts.reduce((acc, w) => acc + w.caloriesBurned, 0);
    const protein = meals.reduce((acc, m) => acc + (m.protein || 0), 0);
    const carbs = meals.reduce((acc, m) => acc + (m.carbs || 0), 0);
    const fats = meals.reduce((acc, m) => acc + (m.fats || 0), 0);
    const workoutMinutes = workouts.reduce((acc, w) => acc + (w.duration || 0), 0);
    
    return {
      caloriesConsumed,
      caloriesBurned,
      protein,
      carbs,
      fats,
      workoutMinutes,
      mealCount: meals.length,
      workoutCount: workouts.length
    };
  } catch (error) {
    handleFirestoreError(error, 'list', 'summary');
  }
};

export const getMeals = async (userId: string) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const q = query(
      collection(db, 'meals'),
      where('userId', '==', userId),
      where('timestamp', '>=', today),
      orderBy('timestamp', 'desc')
    );
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as MealRecord));
  } catch (error) {
    handleFirestoreError(error, 'list', 'meals');
  }
};

/**
 * Calories logged per meal over the last `days` days (for the adaptive
 * target). Only the fields the maths needs; uses the same (userId, timestamp)
 * index as getMeals.
 */
export const getMealCaloriesSince = async (userId: string, days: number): Promise<{ at: Date; kcal: number }[]> => {
  try {
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - days);
    const q = query(
      collection(db, 'meals'),
      where('userId', '==', userId),
      where('timestamp', '>=', since),
      orderBy('timestamp', 'desc'),
      limit(2000),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as { timestamp?: { toDate?: () => Date }; calories?: number };
      return { at: data.timestamp?.toDate ? data.timestamp.toDate() : new Date(NaN), kcal: Number(data.calories) || 0 };
    }).filter((m) => Number.isFinite(m.at.getTime()));
  } catch (error) {
    handleFirestoreError(error, 'list', 'meals');
    return [];
  }
};

export const logWeight = async (userId: string, weight: number) => {
  try {
    const docRef = await addDoc(collection(db, 'weight_history'), {
      userId,
      weight,
      timestamp: serverTimestamp()
    });
    
    // Update current weight in user profile too
    const userRef = doc(db, 'users', userId);
    await updateDoc(userRef, { weight });
    
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, 'create', 'weight_history');
    throw error;
  }
};

export const getWeightHistory = async (userId: string) => {
  try {
    const q = query(
      collection(db, 'weight_history'),
      where('userId', '==', userId),
      // Newest first, then flipped: ascending + limit returned the OLDEST
      // weigh-ins, so after 30 logs nothing new ever appeared on the chart.
      orderBy('timestamp', 'desc'),
      limit(180)
    );
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({ 
      id: doc.id, 
      ...doc.data() 
    })).reverse();
  } catch (error) {
    handleFirestoreError(error, 'list', 'weight_history');
  }
};

export const getWorkouts = async (userId: string) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const q = query(
      collection(db, 'workouts'),
      where('userId', '==', userId),
      where('timestamp', '>=', today),
      orderBy('timestamp', 'desc')
    );
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as WorkoutRecord));
  } catch (error) {
    handleFirestoreError(error, 'list', 'workouts');
  }
};
