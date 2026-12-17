import { onAuthStateChanged } from 'firebase/auth';
import { app, auth } from '../lib/firebase';
import { reportSwallowed } from '../lib/telemetry';
import { queuePushRoute } from '../lib/pushRoute';

/**
 * Tested reminders: tell the server a push was tapped.
 *
 * Scheduled pushes that are part of a wording/timing experiment carry a
 * `logId` in their FCM data (functions/src/reminderExperiments.ts). When the
 * user taps one, the app reports that id through the `recordPushOpen`
 * callable; the server checks the log belongs to the caller and counts the
 * open once. Nothing here is shown to the user, and a failure never surfaces.
 *
 * A tap that cold-starts the app arrives before sign-in is restored, so ids
 * wait in a queue until there is a signed-in user.
 */
const LOG_ID = /^[A-Za-z0-9]{1,40}$/;
const pending = new Set<string>();
const sent = new Set<string>();

const flush = async (): Promise<void> => {
  if (!auth.currentUser || !pending.size) return;
  const ids = [...pending];
  pending.clear();
  try {
    const { getFunctions, httpsCallable } = await import('firebase/functions');
    const call = httpsCallable<{ logId: string }, { ok: boolean }>(getFunctions(app), 'recordPushOpen', { timeout: 15_000 });
    for (const logId of ids) {
      try {
        await call({ logId });
        sent.add(logId);
      } catch (err) {
        reportSwallowed('pushOpenService.recordPushOpen', err);
      }
    }
  } catch (err) {
    reportSwallowed('pushOpenService.load', err);
  }
};

/** Queue a tapped push's logId (ignores pushes that carry none). */
export const notePushOpened = (logId: unknown): void => {
  if (typeof logId !== 'string' || !LOG_ID.test(logId) || sent.has(logId)) return;
  pending.add(logId);
  void flush();
};

/**
 * A push was tapped (native action, SW message, or the URL a SW-opened window
 * carries): report its logId and queue the screen its `type` is about
 * (src/lib/pushRoute.ts; PushRouteHandler opens it once signed in).
 */
export const handlePushOpen = (data: unknown, tapId?: unknown): void => {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, any>;
  notePushOpened(d.logId ?? d.FCM_MSG?.data?.logId);
  queuePushRoute(d, tapId);
};

/**
 * Starts listening for taps the web service worker reports (and the
 * `?pushLog=` / `?pushType=` / `?pushTap=` it opens a new window with), and
 * flushes the queue on sign-in. Native taps are fed in by App.tsx's
 * pushNotificationActionPerformed listener.
 */
export const startPushOpenTracking = (): (() => void) => {
  const stopAuth = onAuthStateChanged(auth, (u) => { if (u) void flush(); });

  try {
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get('pushLog');
    const typeFromUrl = url.searchParams.get('pushType');
    const tapFromUrl = url.searchParams.get('pushTap');
    if (fromUrl || typeFromUrl) {
      url.searchParams.delete('pushLog');
      url.searchParams.delete('pushType');
      url.searchParams.delete('pushTap');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      handlePushOpen({ logId: fromUrl ?? undefined, type: typeFromUrl ?? undefined }, tapFromUrl ?? undefined);
    }
  } catch { /* no URL to read (tests) — fine */ }

  const onSwMessage = (e: MessageEvent) => {
    if (e.data?.type === 'fitflow-push-open') {
      handlePushOpen({ logId: e.data.logId, type: e.data.pushType }, e.data.tapId);
    }
  };
  const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
  sw?.addEventListener('message', onSwMessage);

  return () => {
    stopAuth();
    sw?.removeEventListener('message', onSwMessage);
  };
};
