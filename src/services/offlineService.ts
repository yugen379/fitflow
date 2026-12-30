/**
 * Durable queue for writes that could not reach Firestore.
 *
 * This existed but never actually delivered anything, in two compounding ways —
 * both of which lost user data permanently and silently:
 *
 *   1. **It only replayed on the `online` event.** A write that failed while the
 *      device was ONLINE (a transient error, a rules rejection, a stalled
 *      Firestore cache) queued and then sat there forever, because `online`
 *      never fires if you never went offline. A user's workout was queued and
 *      never seen again.
 *
 *   2. **The replay deleted what it failed to send.** It retried through
 *      `logWorkout`, which re-queues on failure — and then the loop overwrote
 *      the whole stored queue with its own `remaining` list, discarding the item
 *      the retry had just put back. A failed retry destroyed the record.
 *
 * Now: replay runs on startup, on reconnect and when the tab is brought forward;
 * retries go through the direct write path so nothing re-queues underneath us;
 * and anything that fails stays in the queue with an attempt count.
 */

import { get, set } from 'idb-keyval';

import { logMeal, logWorkout } from './dataService';
import { auth } from '../lib/firebase';
import { MAX_MEAL_KCAL } from '../lib/mealMacros';

const OFFLINE_QUEUE_KEY = 'offline_sync_queue';

/**
 * Give up after this many failures.
 *
 * A permanently invalid record (one the rules will never accept) must not be
 * retried forever on every launch, but the ceiling is high enough that a run of
 * transient failures cannot discard real data.
 */
const MAX_ATTEMPTS = 25;

export interface OfflineAction {
  type: 'logMeal' | 'logWorkout';
  payload: any;
  userId: string;
  /** The record's id in Firestore: a resend lands on the same record instead of making a second one. */
  id?: string;
  /** Epoch ms the action was first queued. */
  queuedAt?: number;
  /** How many delivery attempts have failed. */
  attempts?: number;
}

const readQueue = async (): Promise<OfflineAction[]> => {
  try {
    return (await get<OfflineAction[]>(OFFLINE_QUEUE_KEY)) || [];
  } catch {
    // No IndexedDB (private mode, blocked storage). Nothing to replay.
    return [];
  }
};

const writeQueue = async (queue: OfflineAction[]): Promise<void> => {
  try {
    await set(OFFLINE_QUEUE_KEY, queue);
  } catch {
    // If we cannot persist the queue there is nothing better to do; the items
    // already delivered are safe on the server.
  }
};

/**
 * Serialises every read-modify-write of the queue.
 *
 * Two `addToOfflineQueue` calls that overlap — a user logging a meal and a
 * workout in quick succession while offline, or a log landing while the replay
 * below is mid-flight — both read the same array, both push their own item, and
 * the second write clobbers the first. One of the two records is gone, silently,
 * with no error anywhere. Every mutation now queues behind the previous one.
 */
let mutationChain: Promise<unknown> = Promise.resolve();

const mutate = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = mutationChain.then(fn, fn);
  // Keep the chain alive even if this link rejects, or one failure would wedge
  // every future queue operation.
  mutationChain = next.catch(() => {});
  return next;
};

export const addToOfflineQueue = async (action: OfflineAction) =>
  mutate(async () => {
    const queue = await readQueue();
    queue.push({ ...action, queuedAt: action.queuedAt ?? Date.now(), attempts: action.attempts ?? 0 });
    await writeQueue(queue);
  });

/** Take one item out: sent, or deleted by its owner before it was sent. */
export const dropQueued = (id: string): Promise<void> =>
  mutate(async () => {
    const queue = await readQueue();
    if (queue.some((a) => a.id === id)) await writeQueue(queue.filter((a) => a.id !== id));
  });

/** Edited before it was sent. */
export const patchQueued = (id: string, fields: object): Promise<void> =>
  mutate(async () => {
    const queue = await readQueue();
    if (queue.some((a) => a.id === id)) await writeQueue(queue.map((a) => (a.id === id ? { ...a, payload: { ...a.payload, ...fields } } : a)));
  });

/** Items queued by an older version have no id. They get one before their first resend, so that every later try is the same record. */
const withIds = (): Promise<OfflineAction[]> =>
  mutate(async () => {
    const queue = await readQueue();
    if (queue.every((a) => a.id && a.queuedAt)) return queue;
    const named = queue.map((a) => ({ ...a, id: a.id ?? crypto.randomUUID(), queuedAt: a.queuedAt ?? Date.now() }));
    await writeQueue(named);
    return named;
  });

/** How many writes are still waiting, for the UI to be honest about it. */
export const pendingOfflineCount = async (): Promise<number> => (await readQueue()).length;

let syncing = false;

export const syncOfflineQueue = async (): Promise<{ sent: number; failed: number }> => {
  // Re-entrancy guard: startup, `online` and `visibilitychange` can all fire at
  // once, and two replays racing would deliver duplicates.
  //
  // The flag MUST be claimed synchronously, before the first `await`. It used to
  // be set after `await readQueue()`, so two callers both read `syncing === false`,
  // both suspended on the same await, and both replayed the SAME queue — every
  // item delivered twice. A duplicated meal or workout is worse than a delayed
  // one, and this is the exact failure the guard was written to stop.
  if (syncing) return { sent: 0, failed: 0 };
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { sent: 0, failed: 0 };
  syncing = true;

  let sent = 0;
  let failed = 0;

  try {
    for (const { id } of await withIds()) {
      // Read again just before sending: it may have been edited or deleted since.
      const action = (await readQueue()).find((a) => a.id === id);
      if (!action || !id) continue;
      // Someone else's, from before they signed out. The server only takes it from them: it waits, and that is not a failed try.
      if (action.userId !== auth.currentUser?.uid) continue;
      // Queued before the per-meal limit: the server will never take it, so let it go.
      if (action.type === 'logMeal' && Number(action.payload?.calories) > MAX_MEAL_KCAL) { await dropQueued(id); continue; }
      try {
        // `queueOnFailure: false` — the retry must THROW rather than quietly
        // re-queueing the item we are already holding.
        const options = { queueOnFailure: false, at: action.queuedAt, id };
        if (action.type === 'logMeal') await logMeal(action.userId, action.payload, options);
        else if (action.type === 'logWorkout') await logWorkout(action.userId, action.payload, options);
        sent += 1;
        // At once, not after the whole queue: the app can be closed at any point in between.
        await dropQueued(id);
      } catch (error) {
        const attempts = (action.attempts ?? 0) + 1;
        if (attempts >= MAX_ATTEMPTS) {
          console.error('Dropping offline action after repeated failures:', action, error);
          await dropQueued(id);
        } else {
          failed += 1;
          // KEPT, not dropped: only its count changes, whatever else was queued meanwhile.
          await mutate(async () => writeQueue((await readQueue()).map((a) => (a.id === id ? { ...a, attempts } : a))));
        }
      }
    }
  } finally {
    syncing = false;
  }

  return { sent, failed };
};

/**
 * Wire the replay triggers. Called once from the app entry.
 *
 * Startup is the important one: a queue built up in a previous session used to
 * need an offline→online transition to ever be delivered, which for most users
 * never came.
 */
let wired = false;

export const startOfflineSync = (): void => {
  if (typeof window === 'undefined') return;
  // Idempotent. The doc comment says "called once from the app entry", but the
  // actual caller is a ProtectedRoute effect — and there is one ProtectedRoute
  // per route, so every navigation mounted a fresh one and added another pair of
  // listeners that nothing ever removed. Replay is still triggered on each call.
  void syncOfflineQueue();
  if (wired) return;
  wired = true;
  window.addEventListener('online', () => void syncOfflineQueue());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncOfflineQueue();
  });
};
