// Screens 3A/3B/3C (owner spec 2026-12-13): the category crest drops in over rotating
// light rays in its MEDAL colour (bronze 1-2, silver 3-6, gold 7-13, emerald 14-29,
// diamond 30+), wearing its category's icon (steps, workout, meal). On a medal day (3, 7, 14, 30) the old shell rattles, cracks and bursts,
// and the new medal drops in. Other days: it evolves in place (squash, burst, settle) with
// particles to show it stayed charged. A pill shows the days to the next medal.
// The medal has its own three beats (phone review, 2026-12-13: "it reads as a static card"):
//   turn          it hangs above its seat and turns once on its edge, slowly enough to read
//                 (0.6 s; on a medal day it comes round from its second edge-on instant in the new colour)
//   drop + clang  it falls (0.28 s) and hits the floor of its box: a squash, the evolve burst,
//                 the sound and the tap on one frame
//   bounce+shine  it bounces twice as one band of light crosses its face (0.4 s), then the
//                 stage moves on: no unchanged hold (review 2026-12-13: 1.2-1.5 s for the beat)
// All of it on a wrapper around the crest (transforms and opacity): the crest art is untouched.
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { haptic } from '../../../lib/haptics';
import { t } from '../../../i18n/i18n';
import { useAuth } from '../../../hooks/useAuth';
import { sfx } from '../winSfx';
import { physIn, physOut, useCalm, useSkip, safeStart } from './motionKit';
import { BadgeCrest, MEDAL_MILESTONES, SPRING, medalLabel, medalPalette, medalTier, nextMedal, type CrestState } from './BadgeCrest';
import { RIVE_SCREENS, RiveAsset, useRiveArt, type RiveAssetHandle } from './rive/RiveAsset';
import { PeekFitty } from './PeekFitty';
import { markBadgeOwned, type CatKind } from './categoryStreaks';

// avoid-ai-design-ignore: M1 M4 (the drop, rays and particles are the owner's brief)

const WHITE = '#FFFFFF';
const DIM = 'rgba(255,255,255,0.62)';
/** The medal's size: about half the screen's width (214 px on a 412 px phone, more on a tablet), capped by the screen's height. */
const crestPx = (): number => Math.round(Math.max(150, Math.min(window.innerWidth * 0.52, window.innerHeight * 0.27, 300)));
const SINE = [0.37, 0, 0.63, 1] as const;
/** A turn that starts and ends at rest (a full cosine): edge-on a third and two thirds of the way through. */
const turnEase = (u: number): number => (1 - Math.cos(Math.PI * u)) / 2;
// badge_crest.riv: the medal disc is 300 of the 400 artboard, so this canvas (1.32x) draws it
// at the SVG crest's size and leaves room for its glow and sparks.
const RIVE_SCALE = 1.32;
// `evolve` (54 frames): squash to frame 8, then the snap to 1.14 with the shockwave.
// The medal colour changes on the snap; the clang and the tap land on the burst.
const EVOLVE_SNAP_MS = 135;
const EVOLVE_BURST_MS = 230;
/** The edge-on turn, above its seat. */
const TURN_MS = 600;
/** The second edge-on instant of the turn (turnEase reaches three quarters of a turn two thirds of the way in):
 * a medal day shows yesterday's medal for the first part of the turn and comes round in today's. */
const EDGE_MS = (TURN_MS * 2) / 3;
/** The fall after the turn. */
const DROP_MS = 280;
/** It hits the floor of its box, and clangs, this long after it appears. */
const CLANG_MS = TURN_MS + DROP_MS;
/** Two bounces and the band of light, after the hit. */
const BOUNCE_MS = 400;
/** The band of light crosses the face from this long after the clang. */
const SHEEN_AFTER_MS = 40;
const SHEEN_S = 0.42;
/** D: the light behind the medal comes in after the medal's own first paint, the glow and then the rays (ms after the medal), not all in one frame. */
const GLOW_IN_MS = 100;
const RAYS_IN_MS = 180;
/** H: the rising particles come in with the rays, not in the medal's first frame. */
const BITS_WITH_RAYS = true;
/** The beat has landed: turn + drop + bounce (1.28 s). */
export const BADGE_LANDED_MS = CLANG_MS + BOUNCE_MS;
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
const Rays: React.FC<{ color: string; alpha: number; calm: boolean; crest: number; /** The rays themselves are in (the glow comes first). */ fans: boolean }> = ({ color, alpha, calm, crest: CREST, fans }) => {
  const size = CREST * 1.9;
  const rays = 14;
  const fade = `badge-rays-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/2" aria-hidden="true" style={{ width: size, height: size, transform: 'translate(-50%, -50%)', zIndex: 0 }}>
      <motion.span className="absolute inset-0 block rounded-full"
        // its own layer (perf): the breathing opacity and the scale-in (0.7 to 1, never above) move a
        // rastered texture instead of repainting the gradient every frame
        // E: the hint for the scale too: without it the browser re-rasters the gradient at every step of the scale-in
        style={{ background: `radial-gradient(circle, ${color} 0%, transparent 58%)`, willChange: 'transform, opacity' }}
        initial={{ opacity: 0, scale: calm ? 1 : 0.7 }}
        animate={calm ? { opacity: alpha } : { opacity: [0, alpha * 0.7, alpha, alpha * 0.7], scale: 1 }}
        transition={calm ? { duration: 0 } : { opacity: { duration: 3.2, repeat: Infinity, ease: SINE }, scale: SPRING }} />
      {fans && <motion.svg viewBox="-100 -100 200 200" width={size} height={size} className="absolute inset-0"
        // the sway rotates the rays and their (round, so unchanged) mask as one composited layer: drawn by
        // JS it was repainted every frame (laptop paint-count probe: 40-69 repaints per badge screen)
        // The fall-off is the rays' own fill (perf, phone trace): it was a CSS mask-image, which gave the
        // badge one more full-size mask layer to raster as it mounted (a 100-130 ms frame on the OPPO).
        // Same curve: the mask's `circle` reached the box corner (r = 141.4 in these units), 18% to 68%.
        style={{ willChange: 'transform, opacity' }}
        initial={{ opacity: 0, rotate: calm ? 0 : -12 }}
        animate={calm ? { opacity: 1, rotate: 0 } : { opacity: 1, rotate: [-12, 12, -12] }}
        transition={calm ? { duration: 0 } : { opacity: SPRING, rotate: { duration: 14, repeat: Infinity, ease: SINE } }}>
        <defs>
          <radialGradient id={fade} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="141.42">
            <stop offset="0.18" stopColor={color} />
            <stop offset="0.68" stopColor={color} stopOpacity="0" />
          </radialGradient>
        </defs>
        {Array.from({ length: rays }, (_, i) => (
          <path key={i} d="M0 0 L-3.2 -100 L3.2 -100 Z" fill={`url(#${fade})`} opacity={i % 2 ? alpha * 0.45 : alpha * 0.8}
            transform={`rotate(${(360 / rays) * i})`} />
        ))}
      </motion.svg>}
    </div>
  );
};

/** Rising particles, dimmer than the rim (`alpha` is the palette's particle opacity): sparks for workouts, leaves and sparkles for meals, wind streaks for steps. */
const CrestBits: React.FC<{ kind: CatKind; colors: string[]; alpha: number; crest: number }> = ({ kind, colors, alpha, crest: CREST }) => {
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
      <p className="mt-2 text-center text-[13px] font-semibold tabular-nums" style={{ color: DIM }}>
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
const Sheen: React.FC<{ crest: number }> = ({ crest: CREST }) => (
  <span className="pointer-events-none absolute left-1/2 top-1/2 block overflow-hidden" aria-hidden="true" data-testid="badge-sheen"
    style={{ width: CREST, height: CREST, marginLeft: -CREST / 2, marginTop: -CREST / 2, clipPath: 'circle(40% at 50% 50%)', zIndex: 2 }}>
    <motion.span className="absolute inset-y-0 left-0 block" style={{ width: '34%', background: WHITE, skewX: -20, willChange: 'transform, opacity' }}
      initial={{ x: '-160%', opacity: 0 }} animate={{ x: '420%', opacity: [0, 0.5, 0.5, 0] }}
      transition={{ x: { duration: SHEEN_S, ease: physOut }, opacity: { duration: SHEEN_S, times: [0, 0.15, 0.7, 1], ease: physOut } }} />
  </span>
);

const BadgeScreenImpl: React.FC<{ kind: CatKind; streak: number; unlocked: boolean; /** The daily streak: Fitty wears its colour, not this activity's. */ masterStreak?: number; onLanded?: () => void }> = ({ kind, streak, unlocked, masterStreak = streak, onLanded }) => {
  const { profile } = useAuth();
  const calm = useCalm();
  // This screen is not remounted by a skip (its Rive canvas would start over): it settles in place.
  const skipped = useSkip();
  const settled = calm || skipped;
  const milestone = MEDAL_MILESTONES.has(streak);
  const [CREST] = useState(crestPx);
  const RIVE_CREST = Math.round(CREST * RIVE_SCALE);
  const before = Math.max(0, streak - 1);
  // medal day: the old medal rattles as its turn starts, shows the new colour from the second edge-on instant, and clangs in it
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
  const [light, setLight] = useState(0); // 0 none, 1 the glow, 2 the rays too
  const landed = useRef(onLanded);
  landed.current = onLanded;
  // the medal the Rive crest wears from its first frame: yesterday's on a medal day
  const [firstTier] = useState(() => medalTier(milestone && !calm ? before : streak));

  // Let the medal establish its layer before mounting the large rays and gradient layers.
  useEffect(() => {
    if (!started) return;
    if (calm) { setLight(2); return; }
    const ids = [window.setTimeout(() => setLight(1), GLOW_IN_MS), window.setTimeout(() => setLight(2), RAYS_IN_MS)];
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [started, calm]);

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
    // the SVG crest (the art could not load) has its own drop: only the hit and the sheen are added to it
    const falls = art.mode !== 'fallback';
    // the hit: the medal squashes on the floor of its box, springs back and bounces twice
    const hit = () => {
      const squash = { duration: 0.3, times: [0, 0.3, 0.65, 1], ease: physOut };
      void safeStart(medal, { scaleY: [1, 0.84, 1.06, 1], scaleX: [1, 1.12, 0.97, 1], ...(falls ? { y: [0, 0, -CREST * 0.11, 0, -CREST * 0.03, 0] } : {}),
        transition: { scaleY: squash, scaleX: squash, y: { duration: BOUNCE_MS / 1000, times: [0, 0.12, 0.45, 0.74, 0.88, 1], ease: physOut } } });
    };
    if (!falls) medal.set({ opacity: 1 });
    if (falls) {
      // it hangs above its seat and turns once on its edge (a readable 0.6 s), lifting a little
      // as it winds up, then falls under gravity
      const lift = CREST * 0.5;
      medal.set({ y: -lift, rotateY: 0, opacity: 0, scaleX: 1, scaleY: 1 });
      void safeStart(medal, { y: [-lift, -lift - 14, 0], rotateY: [0, 360], opacity: 1,
        transition: { y: { duration: CLANG_MS / 1000, times: [0, TURN_MS / CLANG_MS, 1], ease: [physOut, physIn] }, rotateY: { duration: TURN_MS / 1000, ease: turnEase }, opacity: { duration: 0.12, ease: physOut } } });
      at(TURN_MS + 20, () => medal.set({ rotateY: 0 }));
    }
    // the evolve burst lands with the clang
    evolve(CLANG_MS);
    if (milestone) {
      // the rattle's sound starts its hit (~50 ms into chest_shake) before the shell's first swing (proof:sfxsync)
      at(30, () => sfx.shake());
      at(60, () => {
        setPhase('crack'); void haptic('medium');
        // the old medal rattles as it starts to turn (the SVG crest has its own crack)
        if (rive) void safeStart(rattle, { rotate: [0, -5, 5, -7, 7, 0], transition: { duration: 0.26, ease: physOut } });
      });
      // the new medal's colour arrives on the second edge-on instant of the turn
      if (rive) at(EDGE_MS, () => { crest.current?.setNumber('tierColorIndex', medalTier(streak)); });
      at(CLANG_MS, () => { setPhase('new'); sfx.badgeClang(); void haptic('heavy'); hit(); });
      at(CLANG_MS + 260, () => { void haptic('success'); });
    } else {
      at(CLANG_MS, () => { sfx.badgeClang(); void haptic('heavy'); hit(); });
    }
    at(CLANG_MS + SHEEN_AFTER_MS, () => setSheen(true));
    at(BADGE_LANDED_MS, () => landed.current?.());
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [calm, milestone, started, rive, skipped, streak, rattle, medal, art.mode, CREST]);

  const crestState: CrestState = settled ? 'idle' : phase === 'crack' ? 'crack' : phase === 'old' ? 'idle' : milestone ? 'drop' : unlocked ? 'drop' : 'pulse';
  const showStreak = phase === 'new' ? streak : before;
  const shown = medalPalette(showStreak);
  // the words are in while the medal turns, so they are read before the beat moves on
  const textDelay = settled ? 0 : 0.2;

  return (
    <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center" data-testid="badge-screen" data-kind={kind} data-milestone={milestone} data-phase={phase} data-medal={m.name} data-art={art.mode} data-art-kind={art.kind}>
      <div className="relative flex items-center justify-center" style={{ width: CREST * 1.5, height: CREST * 1.5 }}>
        {started && light > 0 && <Rays key={shown.name} color={shown.aura} alpha={shown.auraA} calm={settled} crest={CREST} fans={light > 1} />}
        {started && !settled && phase === 'new' && (!BITS_WITH_RAYS || light > 1) && <CrestBits kind={kind} colors={[m.aura, m.hi, ...(m.glints ?? [])]} alpha={m.bitsA} crest={CREST} />}
        {/* the crack bursts into one soft band of the new medal's light */}
        {phase === 'new' && milestone && !settled && (
          <motion.span className="pointer-events-none absolute left-1/2 top-1/2 rounded-full" aria-hidden="true"
            style={{ width: CREST, height: CREST, x: '-50%', y: '-50%', background: `radial-gradient(closest-side, transparent 80%, ${m.hi} 93%, transparent 100%)`, willChange: 'transform, opacity' }}
            initial={{ scale: 0.5, opacity: 0.6 }} animate={{ scale: 1.9, opacity: 0 }} transition={{ ...SPRING, stiffness: 120 }} />
        )}
        {/* hidden until its fall starts, so it is never seen at rest for a frame first */}
        <motion.div className="relative z-[1]" initial={calm ? false : { opacity: 0 }} animate={medal} style={{ transformPerspective: 700, originY: 0.9, willChange: 'transform, opacity' }} data-testid="badge-medal">
          {sheen && !settled && <Sheen crest={CREST} />}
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
      <motion.p className="relative z-10 text-[13px] font-bold uppercase tracking-[0.2em]" style={{ color: m.name === 'blaze' ? WHITE : m.bright }}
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
      {started && <PeekFitty streak={masterStreak} beat={sheen ? 'after' : phase === 'new' ? 'land' : 'wait'} glanceX={0} still={skipped} />}
    </div>
  );
};

/** Memoised (Codex r10 evidence): the stage re-renders on its own clocks (the button, the beat); this screen's props do not change then. */
export const BadgeScreen = React.memo(BadgeScreenImpl);
