import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
// Check is the app-wide "done" mark; the plus is the only new glyph here.
// avoid-ai-design-ignore: I3
import { Check, Footprints, Plus } from 'lucide-react';
import { AnimatedNumber } from './AnimatedNumber';
import { useBackHandler } from '../lib/backButton';
import { haptic } from '../lib/haptics';
import { celebrateSmall } from '../lib/celebrate';
import { MAX_TYPED_DAY_STEPS } from '../lib/stepFormulas';
import { t } from '../i18n/i18n';

// Steps the phone did not see (owner, 2027-01-01: "some people track on their watch, so they
// can add it after they check on their watch").
//
// Hero: the number being typed. Primary action: Add steps. One line under it says what today
// becomes, before anything is saved. Two ways to give the number, because a watch shows the
// WHOLE day: adding that to what the phone already counted would count the same walk twice.

export type AddStepsMode = 'add' | 'total';
const QUICK = [500, 1000, 2000, 5000] as const;

/** The header button's mark: footprints with a plus. */
export const AddStepsIcon: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <span className="relative inline-flex" aria-hidden="true">
    <Footprints size={size} />
    <Plus size={Math.round(size * 0.6)} strokeWidth={3.5} className="absolute -top-1.5 -right-2 text-accent" />
  </span>
);

interface Props {
  open: boolean;
  /** What the app shows for today now. */
  today: number;
  onClose: () => void;
  /** Gets the steps to put on top of today's number. False when they could not be added. */
  onAdd: (steps: number) => Promise<boolean>;
}

export const AddStepsSheet: React.FC<Props> = ({ open, today, onClose, onAdd }) => {
  const [mode, setMode] = useState<AddStepsMode>('add');
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  // the result line keeps the number it had when it was saved, while today's own count moves on
  const [result, setResult] = useState(0);
  const timer = useRef<number | null>(null);

  useEffect(() => { if (open) { setMode('add'); setText(''); setState('idle'); } }, [open]);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  useBackHandler(open, () => { onClose(); return true; });

  const typed = Number(text) || 0;
  const extra = mode === 'add' ? typed : typed - today;
  const after = today + Math.max(0, extra);
  const tooMany = after > MAX_TYPED_DAY_STEPS;
  const covered = mode === 'total' && typed > 0 && extra <= 0;
  const can = extra > 0 && !tooMany && state !== 'busy' && state !== 'done';

  const save = async () => {
    if (!can) return;
    setState('busy');
    setResult(after);
    const ok = await onAdd(extra).catch(() => false);
    if (!ok) { setState('failed'); void haptic('error'); return; }
    setState('done');
    void haptic('success');
    celebrateSmall();
    timer.current = window.setTimeout(onClose, 1000);
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100] flex flex-col justify-end sm:justify-center sm:items-center sm:p-4"
          role="dialog" aria-modal="true" aria-labelledby="add-steps-title" data-testid="add-steps-sheet">
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/70" onClick={onClose} />
          <motion.form
            onSubmit={(e) => { e.preventDefault(); void save(); }}
            initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 30 }}
            className="relative bg-surface w-full sm:max-w-sm rounded-t-xl sm:rounded-xl border-t border-white/[0.08] px-6 pt-6 pb-[max(24px,env(safe-area-inset-bottom))] max-h-[92dvh] overflow-y-auto overscroll-contain"
          >
            <h2 id="add-steps-title" className="font-display text-xl font-bold text-white tracking-tight">
              {t('Add steps from your watch')}
            </h2>

            <div role="radiogroup" aria-label={t('What are you entering?')} className="mt-5 grid grid-cols-2 border-b border-white/[0.08]">
              {(['add', 'total'] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={mode === m} data-testid={`add-steps-${m}`}
                  onClick={() => { if (mode !== m) { setMode(m); setState('idle'); void haptic('selection'); } }}
                  className={`relative h-12 px-1 text-sm font-semibold transition-colors duration-200 ${mode === m ? 'text-white' : 'text-text-dim'}`}>
                  {m === 'add' ? t('Extra steps') : t('Total on my watch')}
                  {mode === m && <motion.span layoutId="add-steps-tab" className="absolute inset-x-0 -bottom-px h-0.5 bg-accent" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                </button>
              ))}
            </div>

            <label className="mt-6 flex items-baseline gap-2">
              <input
                inputMode="numeric" autoComplete="off" value={text} placeholder="0" maxLength={6}
                onChange={(e) => { setText(e.target.value.replace(/\D/g, '').slice(0, 6)); if (state === 'failed') setState('idle'); }}
                aria-label={mode === 'add' ? t('Extra steps') : t('Total on my watch')}
                data-testid="add-steps-input"
                className="num w-[4.2em] bg-transparent font-display text-[40px] font-bold leading-none tabular-nums text-white placeholder:text-text-mute outline-none border-b-2 border-white/[0.16] focus:border-accent transition-colors duration-200 pb-1"
              />
              <span className="text-sm text-text-dim">{t('steps')}</span>
            </label>

            {mode === 'add' && (
              <div className="mt-5 flex gap-2" role="group" aria-label={t('Quick picks')}>
                {QUICK.map((q) => (
                  <motion.button key={q} type="button" whileTap={{ scale: 0.94 }}
                    onClick={() => { setText(String(Math.min(999999, typed + q))); void haptic('selection'); }}
                    className="num h-12 flex-1 rounded-full border border-white/[0.10] bg-white/[0.04] text-sm font-bold tabular-nums text-white">
                    +{q.toLocaleString()}
                  </motion.button>
                ))}
              </div>
            )}

            <p className="num mt-5 min-h-10 text-sm tabular-nums text-text-dim" aria-live="polite" data-testid="add-steps-preview">
              {state === 'failed' ? t("That didn't save. Try again.")
                : tooMany ? t('That is over {n} steps for one day. Check the number.', { n: MAX_TYPED_DAY_STEPS.toLocaleString() })
                  : covered ? t('FitFlow already has {n} steps today, so there is nothing to add.', { n: today.toLocaleString() })
                    : (
                      <>
                        {t('Today')}{' '}
                        <span className={`font-bold ${extra > 0 ? 'text-accent' : 'text-white'}`}>
                          <AnimatedNumber value={state === 'busy' || state === 'done' ? result : after} duration={250} fromZero={false} format={(n) => Math.round(n).toLocaleString()} />
                        </span>{' '}
                        {t('steps')}
                        {extra > 0 && <span className="block text-xs text-text-mute mt-1">{t('Check the number first. Added steps stay in your day.')}</span>}
                      </>
                    )}
            </p>

            <motion.button type="submit" whileTap={can ? { scale: 0.97 } : undefined} disabled={!can && state !== 'done'}
              className="mt-4 w-full h-[52px] rounded-full bg-accent text-bg font-bold text-base flex items-center justify-center overflow-hidden disabled:opacity-40"
              data-testid="add-steps-save">
              <AnimatePresence mode="wait" initial={false}>
                {state === 'done' ? (
                  <motion.span key="done" className="inline-flex items-center gap-2"
                    initial={{ y: 18, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 22 }}>
                    <Check size={20} strokeWidth={3.5} aria-hidden="true" />{t('Steps added!')}
                  </motion.span>
                ) : (
                  <motion.span key="add" initial={{ y: -18, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -18, opacity: 0 }} transition={{ duration: 0.15 }}>
                    {t('Add steps')}
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>
            <button type="button" onClick={onClose} className="btn-ghost h-12 w-full mt-2">{t('Cancel')}</button>
          </motion.form>
        </div>
      )}
    </AnimatePresence>
  );
};

export default AddStepsSheet;
