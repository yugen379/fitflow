import { onAuthStateChanged, signOut, type Auth, type User } from 'firebase/auth';

/**
 * A remembered sign-in without the wait (2026-12-29, installed app only).
 *
 * At every start the SDK asks Google's server about the remembered account BEFORE it says who is signed in: 0.5-0.7 s on good Wi-Fi in which
 * nothing of Home can load, on the owner's phone. Offline it already skips that and keeps the remembered user. So the first check of a start is
 * answered "no network", once, and the real one runs a moment later, with the same outcome as before: any error but "no network" signs out.
 *
 * It opens nothing: the server's rules judge every request by its token, and what shows meanwhile was already stored on this phone.
 */
const START_CHECK = /identitytoolkit\.googleapis\.com\/v1\/accounts:lookup|securetoken\.googleapis\.com\/v1\/token/;
const RECHECK_AFTER_MS = 3000;
/** The email or its verified state turned out to be different from what was remembered. */
export const ACCOUNT_CHANGED = 'ff-account-changed';

const recheck = async (auth: Auth, user: User): Promise<void> => {
  if (auth.currentUser !== user) return;
  const before = `${user.email}|${user.emailVerified}`;
  try {
    await user.reload();
    if (`${user.email}|${user.emailVerified}` !== before) window.dispatchEvent(new Event(ACCOUNT_CHANGED));
  } catch (error) {
    if ((error as { code?: string })?.code === 'auth/network-request-failed') {
      window.addEventListener('online', () => { void recheck(auth, user); }, { once: true });
    } else if (auth.currentUser === user) {
      await signOut(auth);
    }
  }
};

/** Call in the same breath as initializeAuth, before the SDK has read its storage. */
export const quickRestore = (auth: Auth): void => {
  const real = window.fetch;
  let armed = true;
  const once: typeof window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (armed && START_CHECK.test(url)) {
      disarm();
      return Promise.reject(new TypeError('the sign-in check waits until the app is up'));
    }
    return real.call(window, input, init);
  };
  const disarm = () => { armed = false; if (window.fetch === once) window.fetch = real; };
  window.fetch = once;
  const off = onAuthStateChanged(auth, (user) => {
    off();
    const skipped = !armed;
    disarm();
    if (user && skipped) window.setTimeout(() => { void recheck(auth, user); }, RECHECK_AFTER_MS);
  });
};
