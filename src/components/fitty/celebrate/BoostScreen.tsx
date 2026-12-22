// Grand Screen 3 (owner spec, 2026-12-13): the 2x XP potion scales up to the
// centre and the boost is announced. Shown only when the server really started a
// boost (claimTrifecta returned a boostUntil ahead of now).
// Owner, 2026-12-13 ("it looks AI slop"): one clean flask, one spring, one slow
// ring in the streak tier's accent. No lightning arcs, no stacked aura rings, no gradients on the glass.
import React, { useEffect, useRef } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { ambient, physOut, revealBeats, sfxOr, SPRING, springAt } from './motionKit';
import { t } from '../../../i18n/i18n';
import { buzz, haptic } from '../../../lib/haptics';
import { sfx } from '../winSfx';
import { TIER_ACCENT, tierForStreak } from '../fittyTier';
import { ParticleCanvas, useStage, World } from './stage/Stage';

// avoid-ai-design-ignore: M1 M4 (one spring entrance and one ring pulse are the owner's brief)

/** The potion's own liquid (owner: lime liquid, gold cap; proof:reward G2/G3). The ring and the sparks wear the streak tier. */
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

export const BoostScreen: React.FC<{ boostUntil: number; streak: number; still: boolean }> = ({ boostUntil, streak, still }) => {
  const { accent } = TIER_ACCENT[tierForStreak(streak)];
  // read from a ref by the beat: a streak that lands while this screen is up changes the colour, never restarts the beat
  const accentNow = useRef(accent);
  accentNow.current = accent;
  // the potion: arrives on the spring, squashes (anticipation), bursts to 1.14x, settles, then floats
  const beat = useAnimationControls();
  // The stage: the flask's box is the World (camera and a few sparks); the three lines are UI the
  // camera never moves and no spark is drawn near. Still no aura and no rays: the owner's brief stands.
  const box = useRef<HTMLDivElement | null>(null);
  const headline = useRef<HTMLHeadingElement | null>(null);
  const lines = useRef<HTMLParagraphElement | null>(null);
  const until_ = useRef<HTMLParagraphElement | null>(null);
  const stage = useStage(still, useRef([headline, lines, until_]).current);
  // The success tap on the frame the ring starts its first pulse (its own motion, not a timer beside it; proof:sfxsync)
  const ringed = useRef(false);
  const onRing = (v: Record<string, unknown>) => {
    if (ringed.current || !(Number(v.scale) > 0.705)) return;
    ringed.current = true;
    void haptic('success');
  };
  useEffect(() => {
    if (still) return;
    const offs = [
      // anticipation: the flask squashes and the camera leans in with it
      stage.at(380, () => { void revealBeats(beat); stage.push(0.035); }),
      // impact, on the burst frame (380 ms + the 220 ms squash): the sound, the strong tap, the camera lets go, the stopper spits
      stage.at(600, () => {
        sfxOr('boost', () => sfx.charge(3));
        const w = box.current?.clientWidth ?? 200;
        stage.push(0);
        stage.shake(0.4);
        stage.punch(0, -120);
        stage.burst({ kind: 'spark', n: 12, x: w / 2, y: w * 0.2, angle: -Math.PI / 2, spread: 1.5, speed: [360, 820], size: [2, 3], colors: [accentNow.current, '#FFFFFF', GOLD],
          life: [0.3, 0.5], gravity: 900, drag: 2.8, z: [0.6, 1.4], scatter: 8 });
        stage.burst({ kind: 'shard', n: 5, x: w / 2, y: w * 0.2, angle: -Math.PI / 2, spread: 1.2, speed: [260, 520], size: [4, 5.5], colors: [accentNow.current, GOLD],
          life: [0.6, 0.9], gravity: 1300, drag: 1.8, z: [0.6, 1.4], scatter: 8 });
      }),
    ];
    const stop = buzz([[380, 'light'], [600, 'heavy']]);
    return () => { offs.forEach((off) => off()); stop(); };
  }, [still, beat, stage]);
  const until = new Date(boostUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="flex w-full flex-1 min-h-0 flex-col items-center justify-center" data-testid="grand-boost">
      <div ref={box} className="relative" style={{ width: 'min(56vw, 220px, 30dvh)', aspectRatio: '1 / 1' }}>
      <World stage={stage} origin="50% 70%" className="absolute inset-0 flex items-center justify-center">
        <ParticleCanvas stage={stage} depth="back" bleed={40} />
        {/* one slow ring in the streak tier's accent, the only standing effect on this screen */}
        {!still && (
          <motion.span aria-hidden="true" className="pointer-events-none absolute inset-0 block rounded-full" data-testid="grand-boost-ring"
            style={{ border: `2px solid ${accent}` }}
            initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: [0.7, 1.15], opacity: [0.55, 0] }}
            transition={{ duration: 2.4, repeat: Infinity, ease: physOut, delay: 0.9 }} onUpdate={onRing} />
        )}
        <motion.div initial={still ? false : { scale: 0.4, y: 90, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }}
          transition={SPRING}>
          <motion.div animate={still ? undefined : { y: [0, -4, 0] }} transition={still ? undefined : ambient(2.4, 1.1)}>
            <motion.div animate={beat} style={{ originY: 0.9 }} data-testid="grand-boost-potion">
              <Potion size={150} still={still} />
            </motion.div>
          </motion.div>
        </motion.div>
        <ParticleCanvas stage={stage} depth="front" bleed={40} />
      </World>
      </div>
      <motion.h2 ref={headline} initial={still ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
        transition={springAt(still ? 0 : 0.55)}
        className="mt-8 font-display text-[28px] font-extrabold leading-tight text-center" style={{ color: '#FFFFFF' }}>
        {t('2x XP BOOST ACTIVATED!')}
      </motion.h2>
      <motion.p ref={lines} initial={still ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
        transition={springAt(still ? 0 : 0.64)}
        className="mt-3 max-w-xs text-[15px] leading-snug text-center" style={{ color: 'rgba(255,255,255,0.85)' }}>
        {t("Earn double XP on all workouts, meals, and steps for the next 30 minutes (or tomorrow's first session).")}
      </motion.p>
      <motion.p ref={until_} initial={still ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={springAt(still ? 0 : 0.73)}
        className="mt-5 text-[13px] font-semibold uppercase tracking-[0.12em] tabular-nums text-center" style={{ color: DIM }}>
        {t('Active until {time}', { time: until })}
      </motion.p>
    </div>
  );
};
