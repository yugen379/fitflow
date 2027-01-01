// "Easy re-entry": the streak is paused and the user is back. Fitty is powered
// down; one workout, meal or mission charges him up again. Both states are real
// footage on black, so nothing looks cut out and pasted on.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { haptic } from '../../lib/haptics';
import { useBackHandler } from '../../lib/backButton';
import { t } from '../../i18n/i18n';
import { TIER_ACCENT, tierForStreak, tierSuitFilter } from './fittyTier';
import { CLEAR_POSTER } from '../../lib/clearPoster';
import restSrc from '../../assets/fitty/video/fitty-rest.mp4';
import powerSrc from '../../assets/fitty/video/fitty-power.mp4';
import { useClip } from '../../lib/clipStore';
import { TIER_LABEL, TIER_SPARK } from './tierArt';
import { Embers } from './TierFx';
import { sfx, soundWanted } from './winSfx';
import { playVoice } from './voiceChannel';
import { sayMoment } from './voice/voicePlayer';
import { VOICE_AFTER_HIT_MS } from './voice/voiceCues';
import beforeSound from '../../assets/fitty/voice/reentry-before.m4a';
import chargeSound from '../../assets/fitty/voice/reentry-charge.m4a';

// the footage's own black melts into the screen's
const EDGES = 'linear-gradient(transparent, #000 7%, #000 90%, transparent)';
const SIDES = 'linear-gradient(90deg, transparent, #000 16%, #000 84%, transparent)';
const reduced = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** The screen's heavy beat (its title has nearly landed). */
const REENTRY_BEAT_MS = 900;
/** Fitty's comeback line: just after that beat. */
export const COMEBACK_VOICE_MS = REENTRY_BEAT_MS + VOICE_AFTER_HIT_MS;

export interface ReentryProps {
  streak: number;
  daysLeft: number;
  onWorkout: () => void;
  onMeal: () => void;
  onClose: () => void;
}

export const ReentryScreen: React.FC<ReentryProps> = ({ streak, daysLeft, onWorkout, onMeal, onClose }) => {
  const tier = tierForStreak(streak);
  const { accent, edge, ink } = TIER_ACCENT[tier];
  const power = useRef<HTMLVideoElement | null>(null);
  const restClip = useClip(restSrc);
  const powerClip = useClip(powerSrc);
  const look = tierSuitFilter(tier, 'full', 'dark');
  const footage: React.CSSProperties = { filter: look, objectFit: 'contain' };
  const [waking, setWaking] = useState<null | (() => void)>(null);
  const first = useRef<HTMLButtonElement | null>(null);
  useBackHandler(true, onClose);
  // leaving mid charge-up must not navigate afterwards
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((id) => window.clearTimeout(id)), []);

  // The owner's two sounds (2026-12-09): a low hum while he rests, the charge-up when a way back is chosen.
  // Same mute switch as the other win sounds.
  const sounds = useRef<{ before: HTMLAudioElement; charge: HTMLAudioElement } | null>(null);
  const stopLine = useRef<() => void>(() => {});
  const wakingNow = useRef(false);
  // when the screen was put on (in the commit, before any paint or effect): its beat and his line are timed from it, not
  // from when an effect gets to run (on a busy phone a passive effect can run a few hundred ms after the screen is up)
  const shownAt = useRef(0);
  useLayoutEffect(() => { shownAt.current = performance.now(); }, []);
  const leftOf = (ms: number) => Math.max(0, ms - (performance.now() - shownAt.current));
  useEffect(() => {
    if (!soundWanted()) return;
    const before = new Audio(beforeSound);
    const charge = new Audio(chargeSound);
    charge.preload = 'auto';
    sounds.current = { before, charge };
    void playVoice(before).catch(() => { /* sound refused: the picture carries on */ });
    // Fitty's comeback line, just after the screen's heavy beat. One voice at a time: the line pauses the hum,
    // and the hum carries on from where it was once the line is over (never once he is powering up).
    stopLine.current = sayMoment('comeback', {
      delayMs: leftOf(COMEBACK_VOICE_MS),
      fallback: false,
      onEnd: () => {
        const s = sounds.current;
        if (!s || wakingNow.current || !s.before.paused || s.before.ended) return;
        void playVoice(s.before).catch(() => {});
      },
    });
    return () => { sounds.current = null; stopLine.current(); before.pause(); charge.pause(); };
  }, []);

  useEffect(() => {
    first.current?.focus({ preventScroll: true });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const beat = window.setTimeout(() => { void haptic('heavy'); }, leftOf(REENTRY_BEAT_MS));
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = overflow; window.clearTimeout(beat); window.removeEventListener('keydown', onKey); };
  }, [onClose]);

  // Choosing a way back powers Fitty up before leaving; a second tap skips it.
  const left = useRef(false);
  const leave = (go: () => void) => {
    if (left.current) return;
    left.current = true;
    timers.current.forEach((id) => window.clearTimeout(id));
    go();
  };
  const wake = (go: () => void) => {
    if (waking) { leave(waking); return; }
    if (reduced()) { go(); return; }
    setWaking(() => go);
    // the charge-up is his voice now: a comeback line still waiting or speaking stops
    wakingNow.current = true;
    stopLine.current();
    if (sounds.current) {
      sounds.current.before.pause();
      void playVoice(sounds.current.charge).catch(() => {});
    }
    sfx.open();
    void haptic('success');
    power.current?.play().catch(() => {});
    const at = (ms: number, run: () => void) => timers.current.push(window.setTimeout(run, ms));
    at(350, () => { void haptic('heavy'); });
    at(2300, () => { sfx.open(); void haptic('heavy'); });
    at(3300, () => { void haptic('success'); });
    at(4200, () => leave(go));
  };

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6 }}
      className="fixed inset-0 z-[115] flex flex-col overflow-hidden" style={{ background: '#000', '--slab': accent, '--slab-edge': edge, '--slab-ink': ink } as React.CSSProperties}
      role="dialog" aria-modal="true" aria-label={t('Easy re-entry')} data-testid="streak-reentry" data-tier={tier}
    >
      {/* shards stay up with Fitty, never across the words */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[60%]"><Embers colors={TIER_SPARK[tier]} count={waking ? 24 : 12} speed={waking ? 3 : 0.45} /></div>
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
        initial={{ scale: 1.08 }} animate={{ scale: waking ? 1.24 : 1.18 }}
        transition={{ duration: waking ? 3.9 : 7, ease: 'easeOut' }}
        style={{ maskImage: EDGES, WebkitMaskImage: EDGES }}
      >
        {/* a box the shape of the footage, so its sides can fade too */}
        <div className="relative mx-auto h-full max-w-full" style={{ aspectRatio: '9 / 16', maskImage: SIDES, WebkitMaskImage: SIDES }}>
        {/* the tired loop already carries its dimness and weak flickers */}
        <video src={restClip} poster={CLEAR_POSTER} muted playsInline loop autoPlay={!reduced()} preload="auto" disablePictureInPicture
          className="absolute inset-0 h-full w-full" style={{ ...footage, opacity: waking ? 0 : 1, transition: 'opacity 280ms' }} />
        <video ref={power} src={powerClip} poster={CLEAR_POSTER} muted playsInline preload="auto" disablePictureInPicture
          className="absolute inset-0 h-full w-full" style={{ ...footage, opacity: waking ? 1 : 0, transition: 'opacity 280ms' }} />
        </div>
      </motion.div>

      <motion.div
        initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 220, damping: 24, delay: 0.7 }}
        className="relative mx-auto w-full max-w-sm px-6 pb-6 pt-2"
      >
        <p className="text-xl font-bold text-balance" style={{ color: '#fff' }}>{t('Busy couple of days? No stress.')}</p>
        <p className="mt-2 text-sm" style={{ color: 'rgba(255,255,255,0.65)' }}>
          {t('Your streak is paused at')} <strong style={{ color: TIER_LABEL[tier] }}>{streak}</strong>.{' '}
          {daysLeft <= 1 ? t('Today is the last day to bring it back.') : t('Do one thing in the next {n} days to bring it back.', { n: daysLeft })}
        </p>
        <button ref={first} type="button" onClick={() => wake(onWorkout)} className="btn-slab mt-6 h-[52px] w-full">{t('15-minute express workout')}</button>
        <button type="button" onClick={() => wake(onMeal)} className="mt-4 h-12 w-full rounded-[10px] text-sm font-bold" style={{ color: tier === 'blaze' ? '#FFFFFF' : accent, border: `1.5px solid ${accent}` }}>
          {t('Log a meal')}
        </button>
        <button type="button" onClick={onClose} className="mt-2 h-11 w-full text-sm font-semibold" style={{ color: 'rgba(255,255,255,0.55)' }}>
          {t('Later')}
        </button>
      </motion.div>
    </motion.div>
  );
};
