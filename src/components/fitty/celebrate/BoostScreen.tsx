// Grand Screen 3 (owner spec, 2026-12-13): the 2x XP potion scales up to the
// centre with an electric aura and the boost is announced. Shown only when the
// server really started a boost (claimTrifecta returned a boostUntil ahead of now).
import React, { useEffect, useId } from 'react';
import { motion } from 'motion/react';
import { t } from '../../../i18n/i18n';
import { buzz } from '../../../lib/haptics';
import { sfx } from '../winSfx';

// avoid-ai-design-ignore: M1 M4 (spring entrance and pulsing aura are the owner's brief)

const LIME = '#CCFF00';
const GOLD = '#FFD700';
const WHITE = '#FFFFFF';
const DIM = 'rgba(255,255,255,0.72)';
const POP = { type: 'spring', stiffness: 420, damping: 17, mass: 0.8 } as const;

/** The 2x XP potion: a round flask of lime energy with a gold stopper and "2x" on it. */
export const Potion: React.FC<{ size: number; still?: boolean }> = ({ size, still = false }) => {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" style={{ overflow: 'visible' }}>
      <defs>
        <radialGradient id={`liq${id}`} cx="0.42" cy="0.38" r="0.7">
          <stop offset="0" stopColor="#F4FFB0" />
          <stop offset="0.45" stopColor={LIME} />
          <stop offset="1" stopColor="#3F7F00" />
        </radialGradient>
        <linearGradient id={`cork${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFF1B8" /><stop offset="0.5" stopColor={GOLD} /><stop offset="1" stopColor="#8A5A00" />
        </linearGradient>
      </defs>
      {/* glass */}
      <path d="M48 22 H72 V40 C92 47 102 62 102 78 C102 99 83 112 60 112 C37 112 18 99 18 78 C18 62 28 47 48 40 Z"
        fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.55)" strokeWidth="3" />
      {/* the energy inside, sloshing */}
      <motion.path d="M24 76 C40 68 52 84 66 76 C80 68 90 80 96 76 C96 96 80 106 60 106 C40 106 24 96 24 76 Z"
        fill={`url(#liq${id})`}
        animate={still ? undefined : { d: [
          'M24 76 C40 68 52 84 66 76 C80 68 90 80 96 76 C96 96 80 106 60 106 C40 106 24 96 24 76 Z',
          'M24 76 C38 82 54 70 66 76 C80 84 88 70 96 76 C96 96 80 106 60 106 C40 106 24 96 24 76 Z',
          'M24 76 C40 68 52 84 66 76 C80 68 90 80 96 76 C96 96 80 106 60 106 C40 106 24 96 24 76 Z',
        ] }}
        transition={still ? undefined : { duration: 1.6, repeat: Infinity, ease: 'easeInOut' }} />
      {/* bubbles */}
      {!still && [0, 1, 2].map((i) => (
        <motion.circle key={i} cx={46 + i * 14} r={3 - i * 0.6} fill="#F4FFB0"
          initial={{ cy: 100, opacity: 0 }} animate={{ cy: [100, 72], opacity: [0, 1, 0] }}
          transition={{ duration: 1.4, repeat: Infinity, delay: i * 0.45, ease: 'easeOut' }} />
      ))}
      <path d="M30 60 C34 52 40 48 46 46" fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="3" strokeLinecap="round" />
      <rect x="44" y="10" width="32" height="14" rx="4" fill={`url(#cork${id})`} />
      <text x="60" y="96" textAnchor="middle" fontFamily="Bricolage Grotesque, sans-serif" fontWeight="800" fontSize="22" fill="#0A0D0C">2x</text>
    </svg>
  );
};

/** Lightning arcs and pulsing rings around the potion. */
const Aura: React.FC = () => (
  <div className="pointer-events-none absolute inset-0" aria-hidden="true">
    {[0, 1, 2].map((i) => (
      <motion.span key={i} className="absolute inset-0 block rounded-full" style={{ border: `2px solid ${LIME}` }}
        initial={{ scale: 0.5, opacity: 0.9 }} animate={{ scale: 1.25, opacity: 0 }}
        transition={{ duration: 1.5, repeat: Infinity, delay: i * 0.5, ease: 'easeOut' }} />
    ))}
    <motion.svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full" animate={{ rotate: 360 }}
      transition={{ duration: 6, repeat: Infinity, ease: 'linear' }}>
      {[0, 72, 144, 216, 288].map((a) => (
        <motion.path key={a} d="M100 18 L108 34 L96 40 L106 58" fill="none" stroke={LIME} strokeWidth="3" strokeLinejoin="round"
          transform={`rotate(${a} 100 100)`} animate={{ opacity: [0, 1, 0, 0.8, 0] }}
          transition={{ duration: 0.9, repeat: Infinity, delay: a / 400, times: [0, 0.15, 0.3, 0.45, 1] }} />
      ))}
    </motion.svg>
  </div>
);

export const BoostScreen: React.FC<{ boostUntil: number; still: boolean }> = ({ boostUntil, still }) => {
  useEffect(() => {
    if (still) return;
    sfx.zap();
    const id = window.setTimeout(() => sfx.charge(4), 300);
    const stop = buzz([[0, 'heavy'], [300, 'medium'], [600, 'success']]);
    return () => { window.clearTimeout(id); stop(); };
  }, [still]);
  const until = new Date(boostUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="flex w-full flex-1 min-h-0 flex-col items-center justify-center" data-testid="grand-boost">
      <div className="relative flex items-center justify-center" style={{ width: 'min(70vw, 280px, 38dvh)', aspectRatio: '1 / 1' }}>
        {!still && <Aura />}
        <motion.div initial={still ? false : { scale: 0.35, y: 120, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 14 }}>
          <motion.div animate={still ? undefined : { y: [0, -8, 0] }} transition={still ? undefined : { duration: 2, repeat: Infinity, ease: 'easeInOut' }}>
            <Potion size={170} still={still} />
          </motion.div>
        </motion.div>
      </div>
      <motion.h2 initial={still ? false : { opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ ...POP, delay: still ? 0 : 0.35 }}
        className="mt-6 font-display text-3xl font-extrabold leading-tight text-center" style={{ color: LIME }}>
        {t('2x XP BOOST ACTIVATED!')}
      </motion.h2>
      <motion.p initial={still ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: still ? 0 : 0.55 }}
        className="mt-3 max-w-xs text-base text-center" style={{ color: WHITE }}>
        {t("Earn double XP on all workouts, meals, and steps for the next 30 minutes (or tomorrow's first session).")}
      </motion.p>
      <p className="mt-3 text-sm font-bold tabular-nums text-center" style={{ color: DIM }}>{t('Active until {time}', { time: until })}</p>
    </div>
  );
};
