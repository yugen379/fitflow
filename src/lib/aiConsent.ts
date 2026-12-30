/**
 * Permission to send personal data to the AI (Google Gemini). iPhone app only.
 *
 * App Store rule 5.1.2(i): say clearly that personal data goes to a third-party
 * AI, and get explicit permission BEFORE it does. geminiService asks here before
 * every request, so no screen can forget to.
 *
 * Fail-safe: with no answer, or no sheet mounted to ask with, nothing is sent
 * and the app uses its built-in answers. Android and the website are unchanged
 * (`required` stays false there).
 *
 * No imports on purpose: geminiService is also loaded by Node proof harnesses.
 */
export type AiConsent = 'yes' | 'no' | 'unset';

const KEY = 'ff_ai_consent';
let required = false;
let asker: (() => Promise<boolean>) | null = null;
let asking: Promise<boolean> | null = null;
let refused: (() => void) | null = null;
let refusedAt = 0;

/** main.tsx switches this on in the iPhone app. */
export const requireAiConsent = (on: boolean): void => { required = on; };
export const aiConsentRequired = (): boolean => required;

export const readAiConsent = (): AiConsent => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'yes' || v === 'no' ? v : 'unset';
  } catch { return 'unset'; }
};

export const saveAiConsent = (yes: boolean): void => {
  try { localStorage.setItem(KEY, yes ? 'yes' : 'no'); } catch { /* storage blocked: asked again next time */ }
};

/** On sign-out: the next person on this phone answers for themselves. */
export const forgetAiConsent = (): void => {
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
};

/** May data go to the AI right now, without asking anything? */
export const aiAllowed = (): boolean => !required || readAiConsent() === 'yes';

/** The sheet registers itself here. Returns the clean-up. */
export const setAiConsentAsker = (fn: () => Promise<boolean>): (() => void) => {
  asker = fn;
  return () => { if (asker === fn) asker = null; };
};

/** Tells the person why an AI feature gave a simpler answer. At most once in 20 s. */
export const onAiRefused = (fn: () => void): (() => void) => {
  refused = fn;
  return () => { if (refused === fn) refused = null; };
};
const tellRefused = (): false => {
  if (refused && Date.now() - refusedAt > 20_000) { refusedAt = Date.now(); refused(); }
  return false;
};

/** Settings: show the question again, so switching on is an informed yes too. */
export const askAiConsentAgain = async (): Promise<boolean> => { forgetAiConsent(); return ensureAiConsent(); };

/**
 * For something the person just asked for (a photo, a question): asks once.
 * A "no" is remembered and never asked again; Settings can switch it on.
 */
export const ensureAiConsent = async (): Promise<boolean> => {
  if (aiAllowed()) return true;
  if (readAiConsent() === 'no' || !asker) return tellRefused();
  if (!asking) {
    asking = asker()
      .then((yes) => { saveAiConsent(yes); return yes; })
      .catch(() => false)
      .finally(() => { asking = null; });
  }
  return asking;
};
