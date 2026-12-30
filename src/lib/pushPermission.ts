import { Capacitor } from '@capacitor/core';
import { requestNotificationPermission } from './firebase';
import { pushOffered } from './platform';

export type PushPermResult = 'granted' | 'denied';

/** True when running inside the packaged Android/iOS app (Capacitor WebView). */
export const isNativeApp = (): boolean => Capacitor.isNativePlatform();

/**
 * The Android WebView has no Web Speech API, so the mic can't power the AI
 * Coach voice input there — only prompt for it where it actually works (web).
 */
export const micSupported = (): boolean =>
  !isNativeApp() && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

let refreshedFor = '';

/** Register with FCM and hand back this phone's token (permission already granted). */
const nativeToken = async (): Promise<string | null> => {
  const { PushNotifications } = await import('@capacitor/push-notifications');
  let regHandle: { remove(): Promise<void> } | undefined;
  let errHandle: { remove(): Promise<void> } | undefined;
  const token = await new Promise<string | null>(resolve => {
    const timer = setTimeout(() => resolve(null), 10000);
    PushNotifications.addListener('registration', t => { clearTimeout(timer); resolve(t.value); })
      .then(h => { regHandle = h; });
    PushNotifications.addListener('registrationError', () => { clearTimeout(timer); resolve(null); })
      .then(h => { errHandle = h; });
    PushNotifications.register();
  });
  regHandle?.remove().catch(() => {});
  errHandle?.remove().catch(() => {});
  return token;
};

const saveToken = async (uid: string, token: string) => {
  try {
    // App.tsx imports isNativeApp() from this module at boot, so Firestore is
    // pulled in on demand here rather than statically — otherwise a helper that
    // only reports the platform would put ~80 kB on the critical path.
    const [{ db }, { doc, updateDoc, serverTimestamp }] = await Promise.all([
      import('./firestore'),
      import('firebase/firestore'),
    ]);
    await updateDoc(doc(db, 'users', uid), {
      fcmToken: token,
      notificationsEnabled: true,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Profile doc may not be writable yet (mid-onboarding) — the next
    // Settings/Home prompt re-saves it; the permission itself is granted.
  }
};

/**
 * Signing out: this phone must stop getting that person's reminders. The token leaves the account while it can still be written, and
 * a phone also drops the token itself. Bounded, so signing out never hangs without a connection.
 */
export const forgetPushToken = async (uid?: string): Promise<void> => {
  if (!uid) return;
  refreshedFor = '';
  const work = (async () => {
    const [{ db }, { doc, updateDoc, deleteField }] = await Promise.all([import('./firestore'), import('firebase/firestore')]);
    await Promise.allSettled([
      updateDoc(doc(db, 'users', uid), { fcmToken: deleteField() }),
      isNativeApp() ? import('@capacitor/push-notifications').then(({ PushNotifications }) => PushNotifications.unregister()) : null,
    ]);
  })().catch(() => { /* signing out goes on */ });
  await Promise.race([work, new Promise((r) => setTimeout(r, 2000))]);
};

/**
 * Google replaces push tokens now and then, and signing out drops them. Once per app start, for someone who has notifications on and
 * allowed: fetch the current token and store it if it changed. Never asks for anything.
 */
export const refreshPushToken = async (uid: string, saved?: string): Promise<void> => {
  if (!uid || refreshedFor === uid) return;
  refreshedFor = uid;
  if (await getPushPermissionState() !== 'granted') return;
  if (!isNativeApp()) { if (!saved) await requestNotificationPermission(uid); return; }
  const token = await nativeToken().catch(() => null);
  if (token && token !== saved) await saveToken(uid, token);
};

/**
 * Where the OS / browser notification permission stands, without asking.
 * 'prompt': it can still be asked. 'denied': hard-blocked, asking does nothing.
 * The Android WebView usually has no `Notification`, so native reads the plugin.
 */
export type PushPermState = 'granted' | 'denied' | 'prompt' | 'unsupported';
export const getPushPermissionState = async (): Promise<PushPermState> => {
  if (!pushOffered()) return 'unsupported';
  if (!isNativeApp()) {
    if (typeof Notification === 'undefined') return 'unsupported';
    return Notification.permission === 'default' ? 'prompt' : Notification.permission;
  }
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const perm = await PushNotifications.checkPermissions();
    return perm.receive === 'granted' ? 'granted' : perm.receive === 'denied' ? 'denied' : 'prompt';
  } catch {
    return 'unsupported';
  }
};

/**
 * Cross-platform "enable notifications".
 * - Native: OS runtime prompt (Android 13+) via @capacitor/push-notifications,
 *   then registers for FCM and saves the DEVICE token to users/{uid}.fcmToken —
 *   the same field every Cloud Function push (reminders, weekly recap,
 *   engagement nudges, trial alerts) already sends to, so they all work on
 *   Android with no server changes.
 * - Web: Notification API + FCM web token via the existing firebase.ts path.
 */
export const requestPushPermission = async (uid?: string): Promise<PushPermResult> => {
  if (!pushOffered()) return 'denied';
  if (!isNativeApp()) {
    if (typeof Notification === 'undefined') return 'denied';
    try {
      const r = await Notification.requestPermission();
      if (r !== 'granted') return 'denied';
      if (uid) { try { await requestNotificationPermission(uid); } catch { /* token save is best-effort */ } }
      return 'granted';
    } catch {
      return 'denied';
    }
  }

  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive !== 'granted') perm = await PushNotifications.requestPermissions();
    if (perm.receive !== 'granted') return 'denied';

    const token = await nativeToken();
    if (token && uid) await saveToken(uid, token);
    return 'granted';
  } catch {
    return 'denied';
  }
};
