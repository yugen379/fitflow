// Screens 3A/3B/3C (owner spec 2026-12-13): the category crest drops in over rotating
// light rays in the streak colour. Crossing 7, 14 or 30 days: the old badge cracks open in
// a burst of light and morphs into the new one. Other days: it pulses with energy
// particles to show it stayed charged. A tier pill shows the way to the next colour.
import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { haptic } from '../../../lib/haptics';
import { t } from '../../../i18n/i18n';
import { useAuth } from '../../../hooks/useAuth';
import { sfx } from '../winSfx';
import { nextEvolution, TIER_MIN_DAYS, tierForStreak } from '../fittyTier';
import { BadgeCrest, crestPalette, type CrestState } from './BadgeCrest';
import { markBadgeOwned, type CatKind } from './categoryStreaks';

// avoid-ai-design-ignore: M1 M4 (the drop, rays and particles are the owner's brief)

const WHITE = '#FFFFFF';
const DIM = 'rgba(255,255,255,0.62)';
const CREST = 200;
const MILESTONES = new Set([TIER_MIN_DAYS.blaze, TIER_MIN_DAYS.frost, TIER_MIN_DAYS.legend]);

const reducedMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export const badgeTitle = (kind: CatKind, unlocked: boolean): string => {
  if (unlocked) {
    return kind === 'workout' ? t('WORKOUT BADGE UNLOCKED!') : kind === 'meal' ? t('NUTRITION BADGE UNLOCKED!') : t('STEPS BADGE UNLOCKED!');
  }
  return kind === 'workout' ? t('Workout Badge Powered Up!') : kind === 'meal' ? t('Nutrition Badge Powered Up!') : t('Steps Badge Powered Up!');
};

/** One soft light behind the crest in the tier colour, breathing slowly (no sunburst). */
const Rays: React.FC<{ color: string; calm: boolean }> = ({ color, calm }) => (
  <motion.span className="pointer-events-none absolute left-1/2 top-1/2 block rounded-full" aria-hidden="true"
    style={{ width: CREST * 1.5, height: CREST * 1.5, x: '-50%', y: '-50%', zIndex: 0,
      background: `radial-gradient(circle, ${color} 0%, transparent 62%)` }}
    initial={calm ? false : { opacity: 0, scale: 0.7 }}
    animate={calm ? { opacity: 0.28 } : { opacity: [0.22, 0.32, 0.22], scale: 1 }}
    transition={calm ? { duration: 0 } : { opacity: { duration: 3.2, repeat: Infinity, ease: 'easeInOut' }, scale: { duration: 0.3, ease: 'easeOut' } }} />
);

/** Rising particles: sparks for workouts, leaves and sparkles for meals, wind streaks for steps. */
const CrestBits: React.FC<{ kind: CatKind; colors: string[] }> = ({ kind, colors }) => {
  const bits = useMemo(() => Array.from({ length: 8 }, (_, i) => ({
    x: (Math.sin(i * 12.9898) * 0.5 + 0.5) * 100,
    delay: i * 0.35,
    dur: 1.6 + (i % 5) * 0.25,
    color: colors[i % colors.length],
    i,
  })), [colors]);
  if (kind === 'steps') {
    return (
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {bits.slice(0, 5).map((b) => (
          <motion.span key={b.i} className="absolute h-[3px] rounded-full" style={{ top: `${20 + b.i * 8}%`, width: 46, background: b.color, opacity: 0.7 }}
            initial={{ left: '-20%', opacity: 0 }} animate={{ left: ['-20%', '110%'], opacity: [0, 0.8, 0] }}
            transition={{ duration: 1.1, delay: b.delay, repeat: Infinity, repeatDelay: 0.6, ease: 'easeIn' }} />
        ))}
      </div>
    );
  }
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {bits.map((b) => (
        <motion.span key={b.i} className="absolute" style={{ left: `${b.x}%`, bottom: '10%' }}
          initial={{ y: 0, opacity: 0 }} animate={{ y: -CREST * 0.9, opacity: [0, 0.8, 0], rotate: kind === 'meal' ? 180 : 0 }}
          transition={{ duration: b.dur, delay: b.delay, repeat: Infinity, ease: 'easeOut' }}>
          {kind === 'meal' && b.i % 2 === 0 ? (
            <svg width="12" height="12" viewBox="0 0 12 12"><path d="M6 0 C10 3 10 9 6 12 C2 9 2 3 6 0 Z" fill={b.color} /></svg>
          ) : (
            <span className="block h-1.5 w-1.5 rounded-full" style={{ background: b.color }} />
          )}
        </motion.span>
      ))}
    </div>
  );
};

/** The mini tier bar: progress from this colour's first day to the next colour. */
const TierPill: React.FC<{ streak: number; calm: boolean }> = ({ streak, calm }) => {
  const c = crestPalette(streak);
  const next = nextEvolution(streak);
  const floor = TIER_MIN_DAYS[tierForStreak(streak)];
  const pct = next ? Math.max(0.04, Math.min(1, (streak - floor) / Math.max(1, TIER_MIN_DAYS[next.tier] - floor))) : 1;
  return (
    <div className="mt-5 w-full max-w-[260px]" data-testid="tier-pill">
      <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,0.10)' }}>
        <motion.div className="h-full rounded-full" style={{ background: c.bright }}
          initial={calm ? false : { width: '0%' }} animate={{ width: `${Math.round(pct * 100)}%` }}
          transition={{ duration: 0.6, delay: calm ? 0 : 1.1, ease: 'easeOut' }} />
      </div>
      <p className="mt-2 text-center text-xs font-semibold tabular-nums" style={{ color: DIM }}>
        {next ? t('{n} days to the next badge colour', { n: next.daysLeft }) : t('Top badge colour reached')}
      </p>
    </div>
  );
};

export const BadgeScreen: React.FC<{ kind: CatKind; streak: number; unlocked: boolean }> = ({ kind, streak, unlocked }) => {
  const { profile } = useAuth();
  const [calm] = useState(reducedMotion);
  const milestone = MILESTONES.has(streak);
  const before = Math.max(0, streak - 1);
  // milestone: old crest first, cracks at 900ms, new crest drops in at 1300ms
  const [phase, setPhase] = useState<'old' | 'crack' | 'new'>(milestone && !calm ? 'old' : 'new');
  const c = crestPalette(streak);

  const uid = profile?.uid;
  useEffect(() => { if (uid) markBadgeOwned(uid, kind); }, [uid, kind]);

  useEffect(() => {
    if (calm) { void haptic('success'); return; }
    const ids: number[] = [];
    if (milestone) {
      ids.push(window.setTimeout(() => { setPhase('crack'); sfx.shake(); void haptic('medium'); }, 700));
      ids.push(window.setTimeout(() => { setPhase('new'); sfx.open(); void haptic('heavy'); }, 1350));
    } else {
      ids.push(window.setTimeout(() => { sfx.upgrade(1); void haptic('heavy'); }, 500));
    }
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [calm, milestone]);

  const crestState: CrestState = phase === 'new' ? (calm ? 'idle' : milestone ? 'drop' : 'pulse') : phase === 'crack' ? 'crack' : 'idle';
  const showStreak = phase === 'new' ? streak : before;
  // the rays wear the colour of the crest on screen: the old tier until it cracks
  const rayColor = crestPalette(showStreak).bright;

  return (
    <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="badge-screen" data-kind={kind} data-milestone={milestone} data-phase={phase}>
      <div className="relative flex items-center justify-center" style={{ width: CREST * 1.5, height: CREST * 1.5 }}>
        <Rays color={rayColor} calm={calm} />
        {!calm && phase === 'new' && <CrestBits kind={kind} colors={[c.bright, c.hi]} />}
        {phase === 'new' && milestone && !calm && (
          <motion.span className="pointer-events-none absolute left-1/2 top-1/2 rounded-full" aria-hidden="true"
            style={{ width: CREST, height: CREST, x: '-50%', y: '-50%', background: WHITE }}
            initial={{ scale: 0.4, opacity: 0.95 }} animate={{ scale: 2.2, opacity: 0 }} transition={{ duration: 0.55, ease: 'easeOut' }} />
        )}
        {/* the first crest on a regular day drops in, then pulses */}
        <motion.div key={phase === 'new' ? 'new' : 'old'} className="relative z-[1]"
          initial={!calm && !milestone ? { y: -CREST * 1.3, opacity: 0 } : false}
          animate={{ y: [!calm && !milestone ? -CREST * 1.3 : 0, 0], opacity: 1 }}
          transition={{ duration: 0.55, ease: [0.3, 1.4, 0.5, 1] }}>
          <BadgeCrest kind={kind} streak={showStreak} size={CREST} state={crestState} />
        </motion.div>
      </div>
      <motion.h2 className="relative z-10 mt-2 max-w-sm px-2 text-center font-display text-2xl font-extrabold leading-tight tracking-tight" style={{ color: WHITE }}
        initial={calm ? false : { opacity: 0, y: 16, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 420, damping: 17, delay: calm ? 0 : milestone ? 1.4 : 0.6 }}>
        {badgeTitle(kind, unlocked)}
      </motion.h2>
      <motion.p className="relative z-10 mt-2 max-w-sm px-4 text-center text-sm font-medium" style={{ color: DIM }}
        initial={calm ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: calm ? 0 : milestone ? 1.6 : 0.8 }}>
        {t('{n}-Day Streak • Badge color evolved based on your streak!', { n: streak })}
      </motion.p>
      <TierPill streak={streak} calm={calm} />
    </div>
  );
};
