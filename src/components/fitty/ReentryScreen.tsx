// "Easy re-entry": the streak is paused and the user is back. Fitty is powered
// down; one workout, meal or mission lights him up again.
import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { haptic } from '../../lib/haptics';
import { useBackHandler } from '../../lib/backButton';
import { t } from '../../i18n/i18n';
import { tierForStreak } from './fittyTier';
import { TIER_FITTY, TIER_INK, TIER_SPARK } from './tierArt';
import { Embers } from './TierFx';
import { sfx } from './winSfx';

const LIME = '#CCFF00';
const reduced = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export interface ReentryProps {
  streak: number;
  daysLeft: number;
  onWorkout: () => void;
  onMeal: () => void;
  onClose: () => void;
}

export const ReentryScreen: React.FC<ReentryProps> = ({ streak, daysLeft, onWorkout, onMeal, onClose }) => {
  const tier = tierForStreak(streak);
  const art = TIER_FITTY[tier];
  const [waking, setWaking] = useState<null | (() => void)>(null);
  const first = useRef<HTMLButtonElement | null>(null);
  useBackHandler(true, onClose);

  useEffect(() => {
    first.current?.focus({ preventScroll: true });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const beat = window.setTimeout(() => { void haptic('heavy'); }, 900);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = overflow; window.clearTimeout(beat); window.removeEventListener('keydown', onKey); };
  }, [onClose]);

  // Choosing a way back powers Fitty up for a moment before leaving.
  const wake = (go: () => void) => {
    if (waking) return;
    if (reduced()) { go(); return; }
    setWaking(() => go);
    sfx.open();
    void haptic('success');
    window.setTimeout(go, 900);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6 }}
      className="fixed inset-0 z-[115] flex flex-col overflow-hidden" style={{ background: '#05080A' }}
      role="dialog" aria-modal="true" aria-label={t('Easy re-entry')} data-testid="streak-reentry" data-tier={tier}
    >
      {/* shards stay up with Fitty, never across the words */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[60%]"><Embers colors={TIER_SPARK[tier]} count={waking ? 70 : 18} speed={waking ? 5 : 0.45} /></div>
      <motion.h2
        initial={{ opacity: 0, y: -18, letterSpacing: '0.18em' }} animate={{ opacity: 1, y: 0, letterSpacing: '0em' }}
        transition={{ duration: 0.9, delay: 0.25, ease: 'easeOut' }}
        className="relative mx-auto w-full max-w-sm px-6 pt-16 font-display text-5xl font-bold leading-none" style={{ color: '#F1F7E8' }}
      >
        {waking ? t('Powering up') : t('Easy re-entry')}
      </motion.h2>

      {/* slow push-in on a floating, dimmed Fitty */}
      <motion.div
        className="relative flex-1 min-h-0"
        initial={{ scale: 0.92 }} animate={{ scale: waking ? 1.14 : 1.05 }}
        transition={{ duration: waking ? 0.8 : 7, ease: 'easeOut' }}
      >
        <motion.div className="absolute inset-0" animate={reduced() ? undefined : { y: [0, -9, 0] }} transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}>
          <img src={art} alt="" className="absolute inset-0 h-full w-full object-contain" style={{ filter: 'grayscale(0.85) brightness(0.5)' }} />
          {/* the light trying to come back: only opacity animates */}
          <motion.img
            src={art} alt="" className="absolute inset-0 h-full w-full object-contain"
            initial={{ opacity: 0 }}
            animate={waking ? { opacity: 1 } : reduced() ? { opacity: 0.2 } : { opacity: [0.04, 0.42, 0.1, 0.32, 0.04] }}
            transition={waking ? { duration: 0.45 } : { duration: 2.4, delay: 0.8, repeat: Infinity, times: [0, 0.12, 0.24, 0.36, 1] }}
          />
        </motion.div>
      </motion.div>

      <motion.div
        initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 220, damping: 24, delay: 0.7 }}
        className="relative mx-auto w-full max-w-sm px-6 pb-6 pt-2"
      >
        <p className="text-xl font-bold text-balance" style={{ color: '#fff' }}>{t('Busy couple of days? No stress.')}</p>
        <p className="mt-2 text-sm" style={{ color: 'rgba(255,255,255,0.65)' }}>
          {t('Your streak is paused at')} <strong style={{ color: TIER_INK[tier] }}>{streak}</strong>.{' '}
          {daysLeft <= 1 ? t('Today is the last day to bring it back.') : t('Do one thing in the next {n} days to bring it back.', { n: daysLeft })}
        </p>
        <button ref={first} type="button" onClick={() => wake(onWorkout)} className="btn-slab mt-6 h-[52px] w-full">{t('15-minute express workout')}</button>
        <button type="button" onClick={() => wake(onMeal)} className="mt-4 h-12 w-full rounded-[10px] text-sm font-bold" style={{ color: LIME, border: `1.5px solid ${LIME}` }}>
          {t('Log a meal')}
        </button>
        <button type="button" onClick={onClose} className="mt-2 h-11 w-full text-sm font-semibold" style={{ color: 'rgba(255,255,255,0.55)' }}>
          {t('Later')}
        </button>
      </motion.div>
    </motion.div>
  );
};
