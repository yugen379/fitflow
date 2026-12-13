// Grand Screen 3 (owner spec, 2026-12-13): the 2x XP potion scales up to the
// centre and the boost is announced. Shown only when the server really started a
// boost (claimTrifecta returned a boostUntil ahead of now).
// Owner, 2026-12-13 ("it looks AI slop"): one clean flask, one spring, one slow lime
// ring. No lightning arcs, no stacked aura rings, no gradients on the glass.
import React, { useEffect } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { ambient, physOut, revealBeats, sfxOr, SPRING, springAt } from './motionKit';
import { t } from '../../../i18n/i18n';
import { buzz } from '../../../lib/haptics';
import { sfx } from '../winSfx';

// avoid-ai-design-ignore: M1 M4 (one spring entrance and one ring pulse are the owner's brief)

const LIME = '#CCFF00';
const GOLD = '#FFB800';
const INK = '#0A0D0C';
const DIM = 'rgba(255,255,255,0.6)';

/** The 2x XP potion: a flat flask, lime energy that tilts slowly, a gold stopper. */
export const Potion: React.FC<{ size: number; still?: boolean }> = ({ size, still = false }) => (
  <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
    <defs>
      <clipPath id="ff-flask-body">
        <path d="M50 26 H70 V44 C88 51 98 64 98 80 C98 100 81 110 60 110 C39 110 22 100 22 80 C22 64 32 51 50 44 Z" />
      </clipPath>
    </defs>
    {/* the energy: a flat lime fill whose surface tilts a few degrees, nothing more */}
    <g clipPath="url(#ff-flask-body)">
      <motion.g style={{ originX: '60px', originY: '74px' }}
        animate={still ? undefined : { rotate: [-3, 3, -3] }}
        transition={still ? undefined : ambient(3.2)}>
        <rect x="0" y="70" width="120" height="60" fill={LIME} />
        <rect x="0" y="70" width="120" height="4" fill="#E6FF7A" />
      </motion.g>
      {!still && [0, 1].map((i) => (
        <motion.circle key={i} cx={52 + i * 16} r={2.4} fill={INK} opacity={0.35}
          initial={{ cy: 102 }} animate={{ cy: [102, 80], opacity: [0, 0.35, 0] }}
          transition={{ duration: 2.2, repeat: Infinity, delay: i * 1.1, ease: physOut }} />
      ))}
    </g>
    {/* glass outline and one highlight */}
    <path d="M50 26 H70 V44 C88 51 98 64 98 80 C98 100 81 110 60 110 C39 110 22 100 22 80 C22 64 32 51 50 44 Z"
      fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinejoin="round" />
    <path d="M34 64 C37 58 41 55 46 53" fill="none" stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="3" strokeLinecap="round" />
    <rect x="46" y="14" width="28" height="13" rx="3" fill={GOLD} />
    <text x="60" y="96" textAnchor="middle" fontFamily="Bricolage Grotesque, sans-serif" fontWeight="800" fontSize="20" fill={INK}>2x</text>
  </svg>
);

export const BoostScreen: React.FC<{ boostUntil: number; still: boolean }> = ({ boostUntil, still }) => {
  // the potion: arrives on the spring, squashes (anticipation), bursts to 1.14x, settles, then floats
  const beat = useAnimationControls();
  useEffect(() => {
    if (still) return;
    const id = window.setTimeout(() => { void revealBeats(beat); }, 380);
    // the sound and the strong tap land on the burst frame (380 ms + the 220 ms squash)
    const snd = window.setTimeout(() => sfxOr('boost', () => sfx.charge(3)), 600);
    const stop = buzz([[380, 'light'], [600, 'heavy'], [900, 'success']]);
    return () => { window.clearTimeout(id); window.clearTimeout(snd); stop(); };
  }, [still, beat]);
  const until = new Date(boostUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="flex w-full flex-1 min-h-0 flex-col items-center justify-center" data-testid="grand-boost">
      <div className="relative flex items-center justify-center" style={{ width: 'min(56vw, 220px, 30dvh)', aspectRatio: '1 / 1' }}>
        {/* one slow lime ring, the only effect on this screen */}
        {!still && (
          <motion.span aria-hidden="true" className="pointer-events-none absolute inset-0 block rounded-full"
            style={{ border: `2px solid ${LIME}` }}
            initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: [0.7, 1.15], opacity: [0.55, 0] }}
            transition={{ duration: 2.4, repeat: Infinity, ease: physOut, delay: 0.9 }} />
        )}
        <motion.div initial={still ? false : { scale: 0.4, y: 90, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }}
          transition={SPRING}>
          <motion.div animate={still ? undefined : { y: [0, -4, 0] }} transition={still ? undefined : ambient(2.4, 1.1)}>
            <motion.div animate={beat} style={{ originY: 0.9 }} data-testid="grand-boost-potion">
              <Potion size={150} still={still} />
            </motion.div>
          </motion.div>
        </motion.div>
      </div>
      <motion.h2 initial={still ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
        transition={springAt(still ? 0 : 0.55)}
        className="mt-8 font-display text-[28px] font-extrabold leading-tight text-center" style={{ color: '#FFFFFF' }}>
        {t('2x XP BOOST ACTIVATED!')}
      </motion.h2>
      <motion.p initial={still ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
        transition={springAt(still ? 0 : 0.64)}
        className="mt-3 max-w-xs text-[15px] leading-snug text-center" style={{ color: 'rgba(255,255,255,0.85)' }}>
        {t("Earn double XP on all workouts, meals, and steps for the next 30 minutes (or tomorrow's first session).")}
      </motion.p>
      <motion.p initial={still ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={springAt(still ? 0 : 0.73)}
        className="mt-5 text-[13px] font-semibold uppercase tracking-[0.12em] tabular-nums text-center" style={{ color: DIM }}>
        {t('Active until {time}', { time: until })}
      </motion.p>
    </div>
  );
};
