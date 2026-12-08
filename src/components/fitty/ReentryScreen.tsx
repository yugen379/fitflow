// "Easy re-entry": the streak is paused and the user is back. Fitty is powered
// down; one workout, meal or mission charges him up again. Both states are real
// footage on black, so nothing looks cut out and pasted on.
import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { haptic } from '../../lib/haptics';
import { useBackHandler } from '../../lib/backButton';
import { t } from '../../i18n/i18n';
import { tierForStreak, tierSuitFilter } from './fittyTier';
import restSrc from '../../assets/fitty/video/fitty-rest.mp4';
import powerSrc from '../../assets/fitty/video/fitty-power.mp4';
import { TIER_INK, TIER_SPARK } from './tierArt';
import { Embers } from './TierFx';
import { sfx } from './winSfx';

const LIME = '#CCFF00';
// the footage's own black melts into the screen's
const EDGES = 'linear-gradient(transparent, #000 7%, #000 90%, transparent)';
const SIDES = 'linear-gradient(90deg, transparent, #000 16%, #000 84%, transparent)';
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
  const power = useRef<HTMLVideoElement | null>(null);
  const look = tierSuitFilter(tier, 'full', 'dark');
  const footage: React.CSSProperties = { filter: look, objectFit: 'contain' };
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
    power.current?.play().catch(() => {});
    window.setTimeout(() => { void haptic('heavy'); }, 700);
    window.setTimeout(go, 1800);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6 }}
      className="fixed inset-0 z-[115] flex flex-col overflow-hidden" style={{ background: '#000' }}
      role="dialog" aria-modal="true" aria-label={t('Easy re-entry')} data-testid="streak-reentry" data-tier={tier}
    >
      {/* shards stay up with Fitty, never across the words */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[60%]"><Embers colors={TIER_SPARK[tier]} count={waking ? 70 : 18} speed={waking ? 5 : 0.45} /></div>
      <motion.h2
        initial={{ opacity: 0, y: -18, letterSpacing: '0.18em' }} animate={{ opacity: 1, y: 0, letterSpacing: '0em' }}
        transition={{ duration: 0.9, delay: 0.25, ease: 'easeOut' }}
        className="relative z-10 mx-auto w-full max-w-sm px-6 pt-16 font-display text-5xl font-bold leading-none" style={{ color: '#F1F7E8' }}
      >
        {waking ? t('Powering up') : t('Easy re-entry')}
      </motion.h2>

      {/* slow push-in: resting and dim, with his light trying to come back */}
      <motion.div
        className="relative -mt-2 min-h-0 flex-1"
        initial={{ scale: 0.94 }} animate={{ scale: waking ? 1.1 : 1.03 }}
        transition={{ duration: waking ? 1.7 : 7, ease: 'easeOut' }}
        style={{ maskImage: EDGES, WebkitMaskImage: EDGES }}
      >
        {/* a box the shape of the footage, so its sides can fade too */}
        <div className="relative mx-auto h-full max-w-full" style={{ aspectRatio: '9 / 16', maskImage: SIDES, WebkitMaskImage: SIDES }}>
        <motion.div className="absolute inset-0"
          animate={waking ? { opacity: 0 } : reduced() ? { filter: 'grayscale(0.8) brightness(0.6)' }
            : { filter: ['grayscale(0.9) brightness(0.5)', 'grayscale(0.2) brightness(0.95)', 'grayscale(0.85) brightness(0.55)', 'grayscale(0.4) brightness(0.8)', 'grayscale(0.9) brightness(0.5)'] }}
          transition={waking ? { duration: 0.2 } : { duration: 2.4, delay: 0.8, repeat: Infinity, times: [0, 0.12, 0.24, 0.36, 1] }}>
          <video src={restSrc} muted playsInline loop autoPlay={!reduced()} preload="auto" disablePictureInPicture
            className="h-full w-full" style={footage} />
        </motion.div>
        <video ref={power} src={powerSrc} muted playsInline preload="auto" disablePictureInPicture
          className="absolute inset-0 h-full w-full" style={{ ...footage, opacity: waking ? 1 : 0, transition: 'opacity 200ms' }} />
        </div>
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
