import { isIosApp } from '../lib/platform';
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth, completeRedirectSignIn, friendlyAuthError } from '../lib/firebase';
import { forgetLooks } from '../lib/drawAhead';
import { ACCOUNT_CHANGED } from '../lib/quickRestore';
import { setStepOwner } from '../lib/stepOwner';
import { consumePendingDisplayName } from '../lib/authSession';
import { UserProfile } from '../types';
import { identify } from '../lib/telemetry';
import { forgetAiConsent } from '../lib/aiConsent';
import { STORAGE_KEY as LANG_STORAGE_KEY, getLanguage, isLang, setLanguage } from '../i18n/i18n';

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  /**
   * True when the profile could not be fetched within PROFILE_TIMEOUT_MS.
   *
   * Distinct from "no profile": the user is signed in and probably HAS a
   * profile, we simply could not reach it. The difference matters — treating
   * this as "no profile" walks an existing user into Onboarding and offers to
   * overwrite their account.
   */
  profileUnreachable: boolean;
  /**
   * Why the profile could not be read, in the user's hands.
   *
   * A generic "connection problem" screen is unactionable for both of us: a
   * rules rejection, a blocked App Check token and a genuinely dead network all
   * look identical. Surfacing the real code turns a support round trip into a
   * screenshot.
   */
  profileErrorCode: string | null;
  /** Re-attempt the profile subscription after a stall. */
  retryProfile: () => void;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * How long the app will block on the profile before giving up and saying so.
 *
 * Chosen against the reported failure: a user sat on the loading screen for
 * three minutes. Anything the user experiences as "it never opened" is a bug
 * regardless of the cause, so the ceiling is a small multiple of a slow-but-
 * working cold start, not a network timeout.
 */
const PROFILE_TIMEOUT_MS = 12000;

/**
 * Absolute ceiling on the loading screen, measured from when the provider
 * mounts — i.e. from what the user experiences as "I opened the app".
 *
 * PROFILE_TIMEOUT_MS alone was not enough. It only starts once Firebase Auth
 * has restored the session AND the Firestore chunk has imported, so a measured
 * stall still took 13.5s to surface. This clock starts immediately and runs in
 * parallel with everything else, which is the only way to bound what the user
 * actually waits.
 */
const BOOT_TIMEOUT_MS = 12000;
/**
 * A user who was signed in last time gets longer before the app gives up on auth.
 * Restoring a session needs one round trip to Google (accounts:lookup), and on a slow
 * connection that took 7+ s; with the 12 s ceiling the login page flashed up for a
 * user who was still signed in. The hint is only a hint (it never grants access) and
 * is cleared as soon as auth reports no user.
 */
const BOOT_TIMEOUT_WITH_SESSION_MS = 30000;
const SESSION_HINT_KEY = 'ff_session_hint';
const hadSession = (): boolean => { try { return localStorage.getItem(SESSION_HINT_KEY) === '1'; } catch { return false; } };
/** How many times a refused profile read is silently asked again before it is shown. */
const MAX_PROFILE_RETRIES = 2;

/**
 * A fresh install signing in to an account that already chose a language.
 *
 * The language is a device setting (localStorage), so a new phone starts in
 * its own locale even though the account picked, say, Malay on the old one.
 * Adopt the account's choice ONLY when this device has never chosen: a choice
 * made here always wins. setLanguage reloads once; the reload is skipped
 * unless the choice actually persisted, so blocked storage can never turn
 * this into a reload loop (the next boot would find no stored choice again).
 */
const adoptProfileLanguage = (lang: unknown): void => {
  try {
    if (!isLang(lang) || lang === getLanguage()) return;
    if (localStorage.getItem(LANG_STORAGE_KEY)) return;
    setLanguage(lang, false);
    if (localStorage.getItem(LANG_STORAGE_KEY) === lang) location.reload();
  } catch { /* storage blocked: stay in the device language */ }
};

/*
 * Why 6s and not something more cautious: being early is cheap. If the profile
 * arrives afterwards, the snapshot handler clears `profileUnreachable` and the
 * app replaces the message on its own — ProtectedRoute only shows it while
 * there is still no profile. The worst case for a slow-but-working connection
 * is a few seconds of an honest status message, never a dead end.
 */

/** Times the server notes for itself. Nothing in the app shows them, yet each one drew every screen again, several times per logged meal. */
const UNSEEN = new Set(['updatedAt', 'lastMealAt']);
const sameProfile = (a: UserProfile, b: UserProfile): boolean => {
  const sig = (p: UserProfile) => JSON.stringify(Object.entries(p).filter(([k]) => !UNSEEN.has(k)).sort(([x], [y]) => (x < y ? -1 : 1)));
  return sig(a) === sig(b);
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profileUnreachable, setProfileUnreachable] = useState(false);
  const [profileErrorCode, setProfileErrorCode] = useState<string | null>(null);
  /** Set the moment anything resolves the gate, so the boot watchdog can stand down. */
  const resolvedRef = useRef(false);
  /** Bumped to re-run the auth/profile effect on an explicit retry. */
  const [retryToken, setRetryToken] = useState(0);
  /** Silent re-asks after a refused profile read; reset once a profile arrives. */
  const autoRetries = useRef(0);

  /**
   * The hard ceiling. Runs from mount, in parallel with auth restore, the
   * Firestore import and the profile subscription — so no combination of slow
   * steps can add up past it.
   */
  useEffect(() => {
    resolvedRef.current = false;
    const timer = setTimeout(() => {
      if (resolvedRef.current) return;
      resolvedRef.current = true;
      setProfileErrorCode((prev) => prev ?? `boot timeout after ${BOOT_TIMEOUT_MS}ms — auth or Firestore never answered`);
      setProfileUnreachable(true);
      setLoading(false);
    }, hadSession() ? BOOT_TIMEOUT_WITH_SESSION_MS : BOOT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [retryToken]);

  // Resolve any pending redirect-based sign-in before setting up the auth listener.
  // Without this, mobile users come back from the Google redirect to an empty login screen.
  useEffect(() => {
    completeRedirectSignIn().catch((e: any) => {
      setAuthError(friendlyAuthError(e?.code));
    });
  }, []);

  // The server's word on a remembered account can come after the profile did (lib/quickRestore.ts): the creator unlock keys on the verified email.
  useEffect(() => {
    const refresh = () => {
      const u = auth.currentUser;
      if (u) setProfile((p) => (p && p.uid === u.uid ? { ...p, authEmail: u.emailVerified ? (u.email || undefined) : undefined } as UserProfile : p));
    };
    window.addEventListener(ACCOUNT_CHANGED, refresh);
    return () => window.removeEventListener(ACCOUNT_CHANGED, refresh);
  }, []);

  useEffect(() => {
    let unsubscribeProfile: (() => void) | undefined;
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    // Bumped on every auth event. An await inside the callback means a slow
    // Firestore chunk could otherwise let a listener for a previous user attach
    // after the next sign-in has already been handled.
    let generation = 0;
    // Bound once the Firestore chunk lands; until then a plain guarded call.
    let safeUnsubscribe = (fn?: (() => void) | null) => {
      try { fn?.(); } catch { /* nothing to salvage */ }
    };

    // Nothing may hold the app on the loading screen indefinitely.
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const clearWatchdog = () => {
      if (watchdog) { clearTimeout(watchdog); watchdog = undefined; }
    };

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      if (!user) forgetLooks();
      else setStepOwner(user.uid); // before anything of this account is on screen: the phone's steps are theirs from now on
      try { if (user) localStorage.setItem(SESSION_HINT_KEY, '1'); else localStorage.removeItem(SESSION_HINT_KEY); } catch { /* storage blocked */ }
      setUser(user);
      const myGeneration = ++generation;
      clearWatchdog();

      // Cleanup previous profile listener if it exists. Guarded: the Firestore
      // SDK can throw out of unsubscribe() when its queue is mid-teardown, and
      // an auth callback is the last place that should be able to take down the
      // whole app. See safeUnsubscribe in lib/firestore.
      if (unsubscribeProfile) {
        safeUnsubscribe(unsubscribeProfile);
        unsubscribeProfile = undefined;
      }

      if (!user) {
        setProfile(null);
        setProfileUnreachable(false);
        resolvedRef.current = true;
        setLoading(false);
        return;
      }

      void (async () => {
        // Firestore is ~80 kB gzipped and is worthless until we know there IS a
        // user, so it is fetched here rather than imported at module scope. For
        // anyone with a persisted session it has already been warmed in parallel
        // since the first frame (see warmDataLayer in lib/prefetch.ts), so this
        // await is normally already resolved.
        let db: import('firebase/firestore').Firestore;
        let fs: typeof import('firebase/firestore');
        try {
          const [firestoreModule, sdk] = await Promise.all([
            import('../lib/firestore'),
            import('firebase/firestore'),
          ]);
          db = firestoreModule.db;
          safeUnsubscribe = firestoreModule.safeUnsubscribe;
          fs = sdk;
        } catch (error) {
          console.error('Firestore unavailable:', error);
          setLoading(false);
          return;
        }

        if (disposed || myGeneration !== generation) return;

        const { doc, setDoc, updateDoc, serverTimestamp, onSnapshot } = fs;
        const userRef = doc(db, 'users', user.uid);

        /**
         * The gate must always open.
         *
         * There is a path through the snapshot handler below that sets nothing
         * at all: a doc that does not exist AND came `fromCache`. That is the
         * ordinary state of a cold start on a slow or unreachable network — the
         * local cache has no profile yet and the server has not answered — and
         * it used to leave `loading` true forever. Users sat on "Loading your
         * training data" indefinitely.
         *
         * So the wait is bounded. On expiry the app stops blocking and says it
         * cannot reach the server, which is both true and actionable, rather
         * than pretending to still be working.
         */
        watchdog = setTimeout(() => {
          if (disposed || myGeneration !== generation) return;
          setProfileErrorCode((prev) => prev ?? `timeout after ${PROFILE_TIMEOUT_MS}ms — no response from Firestore`);
          setProfileUnreachable(true);
          resolvedRef.current = true;
          setLoading(false);
        }, PROFILE_TIMEOUT_MS);
        const tzOffsetHours = -new Date().getTimezoneOffset() / 60;
        const tzId = Intl.DateTimeFormat().resolvedOptions().timeZone;

        // Subscribe FIRST: with the persistent Firestore cache the profile
        // paints instantly from disk and the server update follows — the old
        // flow blocked this listener behind a full getDoc network round-trip
        // (the long "Loading your training data" wait on cold starts).
        let ensuredOnce = false;
        unsubscribeProfile = onSnapshot(userRef, (snapshot) => {
          const fromCache = snapshot.metadata.fromCache;
          if (snapshot.exists()) {
            const data = snapshot.data() as any;
            // The VERIFIED sign-in email rides along (never written back). The
            // creator unlock keys on it, exactly like the server's isProUid —
            // keying on the profile doc's own email made the app say "trial
            // ended" while the server still served Pro (seen on a device).
            const next = { uid: user.uid, ...data, authEmail: user.emailVerified ? (user.email || undefined) : undefined } as UserProfile;
            setProfile((was) => (was && sameProfile(was, next) ? was : next));
            identify(user.uid, {
              email: user.email || undefined,
              displayName: data.displayName,
              subscriptionType: data.subscriptionType,
            });
            clearWatchdog();
            autoRetries.current = 0;
            setProfileUnreachable(false);
            setProfileErrorCode(null);
            resolvedRef.current = true;
            setLoading(false);
            if (!ensuredOnce) {
              ensuredOnce = true;
              adoptProfileLanguage(data.language);
              // Keep timezone in sync (cheap; server reminders need this)
              if (data.tzOffsetHours !== tzOffsetHours || data.tzId !== tzId) {
                updateDoc(userRef, { tzOffsetHours, tzId }).catch(() => {});
              }
            }
          } else if (!fromCache && !ensuredOnce) {
            // The SERVER confirmed there is no profile → first sign-in ever.
            // (A cache-only miss must not create: the real doc may exist.)
            ensuredOnce = true;
            clearWatchdog();
            // Google and Apple deliver a name with the credential. Email
            // sign-up cannot: updateProfile() is still in flight when this
            // runs, so the name the user just typed comes from the sign-up
            // form's one-shot stash instead of being lost to "Guest".
            const typedName = user.displayName ? null : consumePendingDisplayName();
            const initialProfile: UserProfile = {
              uid: user.uid,
              displayName: user.displayName || typedName || 'Guest',
              photoURL: user.photoURL || 'https://api.dicebear.com/7.x/avataaars/svg?seed=' + user.uid,
              subscriptionType: 'free',
              // iPhone: the free time is Apple's 2-week offer on the subscription, so no
              // second trial starts here.
              // Elsewhere: cardless trial (TRIAL_DAYS) starts the instant the account is created.
              // trialStartedAt == serverTimestamp() == rules' request.time, which
              // makes it tamper-proof (the user can never reset or extend it).
              ...(isIosApp() ? { subscriptionStatus: 'free' as const } : { trialStartedAt: serverTimestamp(), subscriptionStatus: 'trialing' as const }),
              streak: 0,
              points: 0,
              level: 1,
              badges: [],
              createdAt: serverTimestamp(),
            };
            // The snapshot listener fires again once this lands.
            setDoc(userRef, { ...initialProfile, tzOffsetHours, tzId } as any).catch(err => {
              console.error('Initial profile create error:', err);
              setLoading(false);
            });
          }
        }, (error: any) => {
          // A signed-in user being refused their OWN profile is almost never
          // real. It happens when the page is reloaded moments after a write or
          // a sign-in: the profile listen can go out before Firestore has picked
          // up the restored credentials, the rules see nobody, and the listener
          // is dead for good. The user was left on "Can't reach your data" until
          // they found the button. Ask again, quietly, with a fresh token; only
          // if that also fails is it shown.
          const refused = error?.code === 'permission-denied' || error?.code === 'unauthenticated';
          if (refused && autoRetries.current < MAX_PROFILE_RETRIES) {
            const attempt = ++autoRetries.current;
            console.warn(`Profile refused (${error?.code}); retry ${attempt}/${MAX_PROFILE_RETRIES}`);
            void user.getIdToken(true).catch(() => {});
            retryTimer = setTimeout(() => { if (!disposed) setRetryToken((n) => n + 1); }, 600 * attempt);
            return;
          }
          console.error('Profile sync error:', error);
          setProfileErrorCode(
            [error?.code, error?.message].filter(Boolean).join(' — ').slice(0, 160) || 'unknown',
          );
          clearWatchdog();
          // An error IS an answer — the app stops blocking. Whether the user can
          // continue depends on whether a cached profile already arrived.
          setProfileUnreachable(true);
          resolvedRef.current = true;
          setLoading(false);
        });

        // The effect may have been torn down while the import was in flight.
        if (disposed || myGeneration !== generation) {
          unsubscribeProfile();
          unsubscribeProfile = undefined;
        }
      })();
    });

    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      clearWatchdog();
      unsubscribeAuth();
      safeUnsubscribe(unsubscribeProfile);
    };
  }, [retryToken]);

  const signIn = async () => {
    // Sign in logic is already in firebase.ts, but we keep it here for context if needed
  };

  const signOut = async () => {
    await import('../lib/pushPermission').then((m) => m.forgetPushToken(auth.currentUser?.uid)).catch(() => { /* sign out anyway */ });
    await auth.signOut();
    forgetAiConsent();
  };

  const retryProfile = () => {
    autoRetries.current = 0;
    setProfileUnreachable(false);
    setProfileErrorCode(null);
    setLoading(true);
    setRetryToken((n) => n + 1);
  };

  return (
    <AuthContext.Provider value={{
      user, profile, loading, signIn, signOut,
      authError, clearAuthError: () => setAuthError(null),
      profileUnreachable, profileErrorCode, retryProfile,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
