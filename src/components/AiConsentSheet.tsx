import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check } from 'lucide-react';
import { onAiRefused, setAiConsentAsker } from '../lib/aiConsent';
import { useToast } from '../hooks/useToast';
import { t } from '../i18n/i18n';

/**
 * iPhone only. Apple's rule 5.1.2(i): a clear question before personal data goes to a
 * third-party AI. Shown at the first thing that needs the AI. Both answers are full
 * buttons, and "Not now" keeps the app working.
 *
 * Look: Apple glass (owner, 2026-12-31), `.glass-apple` in index.css.
 * Motion, each with one job: the pane rises (something is asking), its three parts follow
 * 80 ms apart (reading order), the tick answers the tap, and it leaves faster than it came.
 * Only transform and opacity move. With reduced motion it only fades.
 */
const EMPHASIZED = [0.22, 1, 0.36, 1] as const;
const EXIT = [0.4, 0, 1, 1] as const;

export const AiConsentSheet: React.FC = () => {
  const { showToast } = useToast();
  const still = useReducedMotion();
  const [answer, setAnswer] = React.useState<((yes: boolean) => void) | null>(null);
  const [allowed, setAllowed] = React.useState(false);
  const title = React.useRef<HTMLHeadingElement>(null);

  React.useEffect(() => setAiConsentAsker(() => new Promise<boolean>((resolve) => { setAllowed(false); setAnswer(() => resolve); })), []);
  React.useEffect(() => onAiRefused(() => showToast(t('AI is off. You can turn it on in Settings.'), 'info')), [showToast]);
  React.useEffect(() => { if (answer) title.current?.focus({ preventScroll: true }); }, [answer]);

  const done = (yes: boolean) => {
    if (!answer || allowed) return;
    answer(yes);
    if (!yes) { setAnswer(null); return; }
    setAllowed(true);
    window.setTimeout(() => setAnswer(null), 420);
  };
  const part = (i: number) => ({
    initial: { opacity: 0, y: still ? 0 : 10 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: still ? 0.01 : 0.4, delay: still ? 0 : 0.08 + i * 0.08, ease: EMPHASIZED },
  });
  const press = still ? undefined : { scale: 0.97 };
  const rows: [string, string][] = [
    [t('What is sent'), t('What you type or photograph for an AI feature. Also your goal, age, weight, food preferences, and the meals, water, sleep and workouts you logged.')],
    [t('Who gets it'), t('Google Gemini, the AI service FitFlow uses.')],
    [t('What it is for'), t('Meal estimates, coach answers, form check and workout plans.')],
  ];

  return (
    <AnimatePresence>
      {answer && (
        <div className="fixed inset-0 z-[210] flex items-end justify-center p-3 pb-[calc(env(safe-area-inset-bottom)+12px)]" role="dialog" aria-modal="true" aria-labelledby="ai-ok-title" data-testid="ai-consent">
          <motion.div className="absolute inset-0 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.2 } }} transition={{ duration: 0.25 }} />
          <motion.div
            className="glass-apple relative w-full max-w-lg px-6 pt-7 pb-5 max-h-[88dvh] overflow-y-auto overscroll-contain"
            initial={{ opacity: 0, y: still ? 0 : 20, scale: still ? 1 : 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: still ? 0 : 12, transition: { duration: 0.2, ease: EXIT } }}
            transition={{ duration: still ? 0.01 : 0.45, ease: EMPHASIZED }}
          >
            <motion.div {...part(0)}>
              <h2 id="ai-ok-title" ref={title} tabIndex={-1} className="font-display text-3xl font-bold tracking-tight leading-tight outline-none">{t('Use AI in FitFlow?')}</h2>
              <p className="glass-apple-soft text-sm leading-relaxed mt-2">{t('Some features send your data to an AI service. You choose.')}</p>
            </motion.div>
            <motion.dl className="mt-4" {...part(1)}>
              {rows.map(([k, v]) => (
                <div key={k} className="glass-apple-row py-3">
                  <dt className="text-sm font-semibold">{k}</dt>
                  <dd className="glass-apple-soft text-sm leading-relaxed mt-0.5">{v}</dd>
                </div>
              ))}
            </motion.dl>
            <motion.div className="mt-3 space-y-2.5" {...part(2)}>
              <motion.button type="button" whileTap={press} transition={{ duration: 0.1 }} onClick={() => done(true)} className="glass-apple-go w-full h-13 rounded-full font-semibold text-base flex items-center justify-center gap-2">
                {allowed && <motion.span initial={{ opacity: 0, scale: still ? 1 : 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.2, ease: EMPHASIZED }}><Check size={20} strokeWidth={3} aria-hidden="true" /></motion.span>}
                {allowed ? t('AI is on') : t('Allow AI features')}
              </motion.button>
              <motion.button type="button" whileTap={press} transition={{ duration: 0.1 }} onClick={() => done(false)} className="glass-apple-quiet w-full h-13 rounded-full font-semibold text-base">{t('Not now')}</motion.button>
              <p className="glass-apple-soft text-xs text-center leading-relaxed pt-1">
                {t('FitFlow works without it. Change this any time in Settings.')}{' '}
                <a href="/privacy" className="underline underline-offset-2">{t('Privacy Policy')}</a>
              </p>
            </motion.div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
