import { CapacitorHttp } from '@capacitor/core';
import { auth } from './firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import { isIosApp } from './platform';

const BUNDLE_ID = 'com.fitflow.fitness';

/**
 * Apple: an app with Sign in with Apple must cancel that link when the account is
 * deleted. Apple only accepts a fresh code, so the person confirms with Apple once
 * more, and Firebase passes the code on (needs the Apple key in the Firebase console).
 *
 * 'cancelled' = they closed Apple's window: do not delete. 'failed' = Apple or Firebase
 * did not take it: the account is still deleted, because that is what was asked for.
 */
export type RevokeResult = 'not-needed' | 'done' | 'cancelled' | 'failed';

export const revokeAppleLink = async (): Promise<RevokeResult> => {
  const user = auth.currentUser;
  if (!isIosApp() || !user?.providerData.some((p) => p.providerId === 'apple.com')) return 'not-needed';
  let code: string | undefined;
  try {
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
    code = (await FirebaseAuthentication.signInWithApple()).credential?.authorizationCode;
  } catch (e: any) {
    return /1001|cancel/i.test(`${e?.code ?? ''} ${e?.message ?? ''}`) ? 'cancelled' : 'failed';
  }
  if (!code) return 'failed';
  try {
    // The same request as Firebase's own iOS code. The code belongs to the app, not to the website,
    // so the app's ID goes with it. Sent natively: a web page may not set that header.
    const res = await CapacitorHttp.post({
      url: `https://identitytoolkit.googleapis.com/v2/accounts:revokeToken?key=${firebaseConfig.apiKey}`,
      headers: { 'Content-Type': 'application/json', 'X-Ios-Bundle-Identifier': BUNDLE_ID },
      data: { providerId: 'apple.com', tokenType: 'CODE', token: code, idToken: await user.getIdToken() },
      connectTimeout: 10000, readTimeout: 10000,
    });
    return res.status >= 200 && res.status < 300 ? 'done' : 'failed';
  } catch { return 'failed'; }
};
