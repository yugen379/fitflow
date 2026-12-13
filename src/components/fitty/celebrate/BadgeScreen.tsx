// Screens 3A/3B/3C (owner spec 2026-12-13): the category crest drops in over rotating
// light rays in its MEDAL colour (bronze 1-2, silver 3-6, gold 7-13, emerald 14-29,
// diamond 30+), wearing its category's icon (steps, workout, meal). On a medal day (3, 7, 14, 30) the old shell rattles, cracks and bursts,
// and the new medal drops in. Other days: it evolves in place (squash, burst, settle) with
// particles to show it stayed charged. A pill shows the days to the next medal.
// The medal has its own three beats (phone review, 2026-12-13: "it reads as a static card"):
//   drop + flip   it falls in spinning on its edge and hits the floor of its box
//   clang         the hit: a squash, the evolve burst, the sound and the tap on one frame
//   shine sweep   one band of light crosses its face as it settles
// All of it on a wrapper around the crest (transforms and opacity): the crest art is untouched.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { haptic } from '../../../lib/haptics';
import { t } from '../../../i18n/i18n';
import { useAuth } from '../../../hooks/useAuth';
import { sfx } from '../winSfx';
import { physIn, physOut, useCalm, useSkip } from './motionKit';
import { BadgeCrest, MEDAL_MILESTONES, SPRING, medalLabel, medalPalette, medalTier, nextMedal, type CrestState } from './BadgeCrest';
import { RIVE_SCREENS, RiveAsset, useRiveArt, type RiveAssetHandle } from './rive/RiveAsset';
import { markBadgeOwned, type CatKind } from './categoryStreaks';

// avoid-ai-design-ignore: M1 M4 (the drop, rays and particles are the owner's brief)

const WHITE = '#FFFFFF';
const DIM = 'rgba(255,255,255,0.62)';
const CREST = 200;
const SINE = [0.37, 0, 0.63, 1] as const;
// badge_crest.riv: the medal disc is 300 of the 400 artboard, so this canvas draws it
// at the SVG crest's size and leaves room for its glow and sparks.
const RIVE_CREST = 264;
// `evolve` (54 frames): squash to frame 8, then the snap to 1.14 with the shockwave.
// The medal colour changes on the snap; the clang and the tap land on the burst.
const EVOLVE_SNAP_MS = 135;
const EVOLVE_BURST_MS = 230;
/** An ordinary day: the medal's fall ends, and it clangs, this long after it appears. */
const CLANG_MS = 380;
/** A medal day: the old shell has cracked and the new medal turns over on this beat. */
const TURN_MS = 1350;
/** The band of light crosses the face this long after the clang. */
const SHEEN_AFTER_MS = 300;
const SHEEN_S = 0.55;
/** badge_crest's categoryIndex: which icon the medal wears. */
export const CATEGORY_INDEX: Record<CatKind, number> = { steps: 0, workout: 1, meal: 2 };


export const badgeTitle = (kind: CatKind, unlocked: boolean): string => {
  if (unlocked) {
    return kind === 'workout' ? t('WORKOUT BADGE UNLOCKED!') : kind === 'meal' ? t('NUTRITION BADGE UNLOCKED!') : t('STEPS BADGE UNLOCKED!');
  }
  return kind === 'workout' ? t('Workout Badge Powered Up!') : kind === 'meal' ? t('Nutrition Badge Powered Up!') : t('Steps Badge Powered Up!');
};

/**
 * The medal's aura: a soft light that falls off to nothing (never a ring), plus thin rays
 * that sway slowly behind the crest. `alpha` is the aura's peak opacity from the palette.
 */
const Rays: React.FC<{ color: string; alpha: number; calm: boolean }> = ({ color, alpha, calm }) => {
  const size = CREST * 1.9;
  const rays = 14;
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/2" aria-hidden="true" style={{ width: size, height: size, transform: 'translate(-50%, -50%)', zIndex: 0 }}>
      <motion.span className="absolute inset-0 block rounded-full"
        style={{ background: `radial-gradient(circle, ${color} 0%, transparent 58%)` }}
        initial={calm ? false : { opacity: 0, scale: 0.7 }}
        animate={calm ? { opacity: alpha } : { opacity: [alpha * 0.7, alpha, alpha * 0.7], scale: 1 }}
        transition={calm ? { duration: 0 } : { opacity: { duration: 3.2, repeat: Infinity, ease: SINE }, scale: SPRING }} />
      <motion.svg viewBox="-100 -100 200 200" width={size} height={size} className="absolute inset-0"
        style={{ maskImage: 'radial-gradient(circle, #000 18%, transparent 68%)', WebkitMaskImage: 'radial-gradient(circle, #000 18%, transparent 68%)' }}
        initial={calm ? false : { opacity: 0, rotate: -12 }}
        animate={calm ? { opacity: 1, rotate: 0 } : { opacity: 1, rotate: [-12, 12, -12] }}
        transition={calm ? { duration: 0 } : { opacity: SPRING, rotate: { duration: 14, repeat: Infinity, ease: SINE } }}>
        {Array.from({ length: rays }, (_, i) => (
          <path key={i} d="M0 0 L-3.2 -100 L3.2 -100 Z" fill={color} opacity={i % 2 ? alpha * 0.45 : alpha * 0.8}
            transform={`rotate(${(360 / rays) * i})`} />
        ))}
      </motion.svg>
    </div>
  );
};

/** Rising particles, dimmer than the rim (`alpha` is the palette's particle opacity): sparks for workouts, leaves and sparkles for meals, wind streaks for steps. */
const CrestBits: React.FC<{ kind: CatKind; colors: string[]; alpha: number }> = ({ kind, colors, alpha }) => {
  const bits = useMemo(() => Array.from({ length: 8 }, (_, i) => ({
    x: (Math.sin(i * 12.9898) * 0.5 + 0.5) * 100,
    delay: 0.35 + i * 0.3,
    dur: 1.6 + (i % 5) * 0.25,
    color: colors[i % colors.length],
    i,
  })), [colors]);
  if (kind === 'steps') {
    return (
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {bits.slice(0, 5).map((b) => (
          <motion.span key={b.i} className="absolute left-0 h-[3px] rounded-full" style={{ top: `${20 + b.i * 8}%`, width: 46, background: b.color }}
            initial={{ x: -60, opacity: 0 }} animate={{ x: [-60, CREST * 1.6], opacity: [0, alpha, 0] }}
            transition={{ duration: 1.1, delay: b.delay, repeat: Infinity, repeatDelay: 0.6, ease: SINE }} />
        ))}
      </div>
    );
  }
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {bits.map((b) => (
        <motion.span key={b.i} className="absolute" style={{ left: `${b.x}%`, bottom: '10%' }}
          initial={{ y: 0, opacity: 0 }} animate={{ y: -CREST * 0.9, opacity: [0, alpha, 0], rotate: kind === 'meal' ? 180 : 0 }}
          transition={{ duration: b.dur, delay: b.delay, repeat: Infinity, ease: SINE }}>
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

/** The mini medal bar: progress from this medal's first day to the next medal (scaleX). */
const TierPill: React.FC<{ streak: number; calm: boolean; delay: number }> = ({ streak, calm, delay }) => {
  const m = medalPalette(streak);
  const next = nextMedal(streak);
  const span = next ? Math.max(1, nextFloorGap(streak)) : 1;
  const pct = next ? Math.max(0.04, Math.min(1, 1 - next.daysLeft / span)) : 1;
  return (
    <div className="mt-5 w-full max-w-[260px]" data-testid="tier-pill" data-medal={m.name}>
      <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,0.10)' }}>
        <motion.div className="h-full w-full rounded-full" style={{ background: `linear-gradient(90deg, ${m.mid}, ${m.bright})`, transformOrigin: 'left center' }}
          initial={calm ? false : { scaleX: 0 }} animate={{ scaleX: pct }}
          transition={calm ? { duration: 0 } : { ...SPRING, delay }} />
      </div>
      <p className="mt-2 text-center text-xs font-semibold tabular-nums" style={{ color: DIM }}>
        {next ? (next.daysLeft === 1 ? t('1 day to {medal}', { medal: medalLabel(next.name) }) : t('{n} days to {medal}', { n: next.daysLeft, medal: medalLabel(next.name) })) : t('Top badge colour reached')}
      </p>
    </div>
  );
};

/** Length in days of the medal band `streak` is in (for the pill's fill). */
const nextFloorGap = (streak: number): number => {
  const next = nextMedal(streak);
  if (!next) return 1;
  let floor = streak;
  while (floor > 0 && medalPalette(floor - 1).name === medalPalette(streak).name) floor -= 1;
  return streak + next.daysLeft - floor;
};

/** One band of light across the medal's face, clipped to its disc. Sits beside the crest, never inside its art. */
const Sheen: React.FC = () => (
  <span className="pointer-events-none absolute left-1/2 top-1/2 block overflow-hidden" aria-hidden="true" data-testid="badge-sheen"
    style={{ width: CREST, height: CREST, marginLeft: -CREST / 2, marginTop: -CREST / 2, clipPath: 'circle(40% at 50% 50%)', zIndex: 2 }}>
    <motion.span className="absolute inset-y-0 left-0 block" style={{ width: '34%', background: WHITE, skewX: -20 }}
      initial={{ x: '-160%', opacity: 0 }} animate={{ x: '420%', opacity: [0, 0.5, 0.5, 0] }}
      transition={{ x: { duration: SHEEN_S, ease: physOut }, opacity: { duration: SHEEN_S, times: [0, 0.15, 0.7, 1], ease: physOut } }} />
  </span>
);

export const BadgeScreen: React.FC<{ kind: CatKind; streak: number; unlocked: boolean; onLanded?: () => void }> = ({ kind, streak, unlocked, onLanded }) => {
  const { profile } = useAuth();
  const calm = useCalm();
  // This screen is not remounted by a skip (its Rive canvas would start over): it settles in place.
  const skipped = useSkip();
  const settled = calm || skipped;
  const milestone = MEDAL_MILESTONES.has(streak);
  const before = Math.max(0, streak - 1);
  // medal day: old shell rattles + cracks (~0.5s in), new medal drops in at ~1.35s
  const [phase, setPhase] = useState<'old' | 'crack' | 'new'>(milestone && !calm ? 'old' : 'new');
  const m = medalPalette(streak);
  // the badge_crest scene on the big crest: drawn by the app (no splash), or the .riv when
  // RIVE_SCREENS.badge is on. Reduced motion shows it still, in today's medal.
  const art = useRiveArt(!RIVE_SCREENS.badge);
  const started = art.mode !== 'wait';
  const rive = art.mode === 'rive';
  const crest = useRef<RiveAssetHandle | null>(null);
  const rattle = useAnimationControls();
  // the medal's own motion (drop + flip, the hit, the turn on a medal day), on a wrapper around the crest
  const medal = useAnimationControls();
  const [sheen, setSheen] = useState(false);
  const landed = useRef(onLanded);
  landed.current = onLanded;
  // the medal the Rive crest wears from its first frame: yesterday's on a medal day
  const [firstTier] = useState(() => medalTier(milestone && !calm ? before : streak));

  const uid = profile?.uid;
  useEffect(() => { if (uid) markBadgeOwned(uid, kind); }, [uid, kind]);

  // The beats start when the crest is on screen (after Rive's splash, or at once with the SVG).
  useEffect(() => {
    if (!started) return;
    // a still screen (reduced motion) has landed as it appears
    if (calm) { void haptic('success'); landed.current?.(); return; }
    if (skipped) {
      // tap to skip: the new medal, settled, no burst
      medal.stop();
      medal.set({ y: 0, rotateY: 0, scaleX: 1, scaleY: 1, opacity: 1 });
      setSheen(false);
      landed.current?.();
      setPhase('new');
      crest.current?.setNumber('tierColorIndex', medalTier(streak));
      rattle.stop();
      rattle.set({ rotate: 0 });
      return;
    }
    const ids: number[] = [];
    const at = (ms: number, f: () => void) => { ids.push(window.setTimeout(f, ms)); };
    // Rive: `evolve` is fired ahead of the beat so its burst lands on it, with the clang and the tap
    const evolve = (burstAt: number, tier?: number) => {
      if (!rive) return;
      at(burstAt - EVOLVE_BURST_MS, () => { crest.current?.fire('evolve'); });
      if (tier !== undefined) at(burstAt - EVOLVE_BURST_MS + EVOLVE_SNAP_MS, () => { crest.current?.setNumber('tierColorIndex', tier); });
    };
    // the hit: the medal squashes on the floor of its box and springs back
    const hit = () => { void medal.start({ scaleY: [1, 0.86, 1.06, 1], scaleX: [1, 1.1, 0.97, 1], transition: { duration: 0.32, times: [0, 0.3, 0.65, 1], ease: physOut } }); };
    // the SVG crest (the art could not load) has its own drop: only the hit and the sheen are added to it
    const falls = art.mode !== 'fallback';
    if (!falls) medal.set({ opacity: 1 });
    if (falls) {
      // it falls in under gravity, spinning on its edge; a medal day's old shell just drops flat
      medal.set({ y: -240, rotateY: milestone ? 0 : -540, opacity: 0, scaleX: 1, scaleY: 1 });
      void medal.start({ y: 0, rotateY: 0, opacity: 1,
        transition: { y: { duration: (milestone ? 300 : CLANG_MS) / 1000, ease: physIn }, rotateY: { duration: 0.52, ease: physOut }, opacity: { duration: 0.12, ease: physOut } } });
    }
    if (milestone) {
      if (falls) at(300, () => { hit(); void haptic('light'); });
      at(500, () => {
        setPhase('crack'); sfx.shake(); void haptic('medium');
        // the old medal rattles harder and harder before it turns (the SVG crest has its own crack)
        if (rive) void rattle.start({ rotate: [0, -4, 4, -6, 6, -8, 8, 0], transition: { duration: 0.6, ease: physOut } });
      });
      evolve(TURN_MS, medalTier(streak));
      // the new medal turns over once as the colour changes, and clangs
      at(TURN_MS - 130, () => { void medal.start({ rotateY: [0, 360], transition: { duration: 0.5, ease: physOut } }).then(() => medal.set({ rotateY: 0 })); });
      at(TURN_MS, () => { setPhase('new'); sfx.badgeClang(); void haptic('heavy'); hit(); });
      at(TURN_MS + SHEEN_AFTER_MS, () => setSheen(true));
      at(1750, () => { void haptic('success'); });
      at(TURN_MS + 950, () => landed.current?.());
    } else {
      // the evolve burst lands ~0.4s in
      evolve(CLANG_MS);
      at(CLANG_MS, () => { sfx.badgeClang(); void haptic('heavy'); hit(); });
      at(CLANG_MS + SHEEN_AFTER_MS, () => setSheen(true));
      at(CLANG_MS + 950, () => landed.current?.());
    }
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [calm, milestone, started, rive, skipped, streak, rattle, medal, art.mode]);

  const crestState: CrestState = settled ? 'idle' : phase === 'crack' ? 'crack' : phase === 'old' ? 'idle' : milestone ? 'drop' : unlocked ? 'drop' : 'pulse';
  const showStreak = phase === 'new' ? streak : before;
  const shown = medalPalette(showStreak);
  const textDelay = settled ? 0 : milestone ? 1.55 : 0.55;

  return (
    <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="badge-screen" data-kind={kind} data-milestone={milestone} data-phase={phase} data-medal={m.name} data-art={art.mode} data-art-kind={art.kind}>
      <div className="relative flex items-center justify-center" style={{ width: CREST * 1.5, height: CREST * 1.5 }}>
        {started && <Rays key={shown.name} color={shown.aura} alpha={shown.auraA} calm={settled} />}
        {started && !settled && phase === 'new' && <CrestBits kind={kind} colors={[m.aura, m.hi, ...(m.glints ?? [])]} alpha={m.bitsA} />}
        {/* the crack bursts into one soft band of the new medal's light */}
        {phase === 'new' && milestone && !settled && (
          <motion.span className="pointer-events-none absolute left-1/2 top-1/2 rounded-full" aria-hidden="true"
            style={{ width: CREST, height: CREST, x: '-50%', y: '-50%', background: `radial-gradient(closest-side, transparent 80%, ${m.hi} 93%, transparent 100%)` }}
            initial={{ scale: 0.5, opacity: 0.6 }} animate={{ scale: 1.9, opacity: 0 }} transition={{ ...SPRING, stiffness: 120 }} />
        )}
        {/* hidden until its fall starts, so it is never seen at rest for a frame first */}
        <motion.div className="relative z-[1]" initial={calm ? false : { opacity: 0 }} animate={medal} style={{ transformPerspective: 700, originY: 0.9 }} data-testid="badge-medal">
          {sheen && !settled && <Sheen />}
          {art.mode === 'fallback' ? (
            <BadgeCrest key={phase === 'new' ? 'new' : 'old'} kind={kind} streak={showStreak} size={CREST} state={crestState} />
          ) : (
            // one canvas for the whole screen: the medal colour and `evolve` are driven on it, never remounted
            <motion.div animate={rattle} className="relative shrink-0" style={{ width: CREST, height: CREST }}
              data-testid={`crest-${kind}`} data-state={rive ? 'rive' : 'wait'} data-medal={shown.name}>
              <RiveAsset ref={crest} name="badge_crest" fallback={null} placeholder={null} {...art.props}
                numbers={{ tierColorIndex: firstTier, categoryIndex: CATEGORY_INDEX[kind] }}
                className="pointer-events-none absolute left-1/2 top-1/2"
                style={{ position: 'absolute', width: RIVE_CREST, height: RIVE_CREST, marginLeft: -RIVE_CREST / 2, marginTop: -RIVE_CREST / 2 }} />
            </motion.div>
          )}
        </motion.div>
      </div>
      {/* the words come in with the crest, not over Rive's splash; their space is kept from the start */}
      <div key={started ? 'go' : 'wait'} className="flex w-full flex-col items-center" style={{ visibility: started ? undefined : 'hidden' }}>
      <motion.p className="relative z-10 text-[11px] font-bold uppercase tracking-[0.22em]" style={{ color: m.bright }}
        initial={calm ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay: textDelay }}>
        {medalLabel(m.name)}
      </motion.p>
      <motion.h2 className="relative z-10 mt-1 max-w-sm px-5 text-center font-display text-2xl font-extrabold uppercase leading-tight tracking-tight" style={{ color: WHITE, textWrap: 'balance' }}
        initial={calm ? false : { opacity: 0, y: 16, scale: 0.8 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ ...SPRING, delay: textDelay + 0.09 }}>
        {badgeTitle(kind, unlocked)}
      </motion.h2>
      <motion.p className="relative z-10 mt-2 max-w-sm px-4 text-center text-sm font-medium" style={{ color: DIM }}
        initial={calm ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay: textDelay + 0.18 }}>
        {t('{n}-Day Streak • Badge color evolved based on your streak!', { n: streak })}
      </motion.p>
      <TierPill streak={streak} calm={settled} delay={textDelay + 0.27} />
      </div>
    </div>
  );
};
