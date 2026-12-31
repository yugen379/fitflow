// The "All 3 Missions Complete" Grand Finale (owner spec, 2026-12-13).
//   G1 Trifecta lockup: the workout, nutrition and steps badges fly in from the
//      left, bottom and right and snap into the Trifecta Crown; the master streak
//      flame goes Super; confetti and fireworks behind Fitty.
//   G2 Grand Chest (+N Energy, 2x XP potion; balls fly only on CLAIM REWARDS)
//   G3 2x XP BOOST ACTIVATED! (only when the server really started one)
//   G4 Weekly league surge
//   G5 is Home itself: the dialog fades away onto it.
// Owner (2026-12-13, after the phone review: "fewer screens and taps"): the finale is one
// sequence with two taps. G1 plays and moves into the chest by itself (the chest's own
// "Tap the chest!" is the opening; it never opens itself); CLAIM REWARDS is the first tap; G3
// plays and moves on by itself; CONTINUE on the league is the second, and goes Home. A tap
// anywhere hurries a self-playing beat. Nothing past the chest runs before the server has
// answered the claim, and nothing but the user ever closes the finale.
// Every reward number comes from claimTrifecta; if the server cannot pay right
// now, the chest says so and offers a retry instead of showing made-up numbers.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { warmConfetti } from './confettiWorker';
import { ParticleCanvas, Rays, useStage, World } from './stage/Stage';
import type { StageEngine } from './stage/engine';
import { Flame, Volume2, VolumeX } from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { useBackHandler } from '../../../lib/backButton';
import { haptic } from '../../../lib/haptics';
import { t } from '../../../i18n/i18n';
import { claimTrifecta } from '../../../services/xpService';
import { BurstClip } from '../BurstClip';
import { FittyRigFigure } from '../FittyRigLook';
import { TIER_ACCENT, TIER_VISUALS, tierForStreak, tierSuitFilter } from '../fittyTier';
import { SOUND_KEY, sfx, soundChanged, soundWanted, warmSfx } from '../winSfx';
import { TIER_LABEL } from '../tierArt';
import { BadgeCrest } from './BadgeCrest';
import { BoostScreen } from './BoostScreen';
import { CLAIM_DONE_MS, GrandChest, grandConfetti, type TrifectaReward } from './GrandChest';
import { holdRiveWarm, warmRive } from './rive/RiveAsset';
import { LeagueSurge, useLeagueBoard } from './LeagueSurge';
import { loadAllCatStreaks, type CatKind } from './categoryStreaks';
import { CTA_AT_MS, CTA_SETTLE_MS, isSkipTap, physIn, physOut, PRESS, revealBeats, sfxOr, SkipContext, SPRING, springAt, STAGGER } from './motionKit';
import { COUNT_HOLD_MS, COUNT_MS, Odometer } from './Odometer';
import { sayMoment, warmVoice } from '../voice/voicePlayer';
import { VOICE_AFTER_HIT_MS } from '../voice/voiceCues';

// avoid-ai-design-ignore: M1 M4 (fly-in, snap and fireworks are the owner's brief)

const GOLD = '#FFD700';
const WHITE = '#FFFFFF';
type Step = 'lockup' | 'chest' | 'boost' | 'league';
const SNAP_MS = 900;   // the three badges meet
const CROWN_MS = 1150; // the crown appears in the flash
/** Fitty's finale line: just after the crown's burst (CROWN_MS + 120, its success tap). */
export const FINALE_VOICE_MS = CROWN_MS + 120 + VOICE_AFTER_HIT_MS;
/** The flash ring out of the crown stops short of the Super Streak count above it: 2.9 x 80 px with its 6 px stroke keeps 24 px clear of the count (Codex r10 evidence; it went to 4.5 x and crossed it). */
const RING_SCALE = 2.9;
/** The ring round the crown above his head: as wide as the smaller crown needs, clear of the flame (proof:grandprize). */
const RING_SCALE_TOP = 1.9;
/** The crown has burst, its last pop (CROWN_MS + 800) has gone out and the headline and its pill are in by
 *  about 2.2 s: the lockup leaves within 0.8 s of that (Codex r10: no resolved panel sits longer). */
const LOCKUP_SETTLE_MS = 2850;
/** A screen leaves with motion before the next one comes in: it is gone this long before the step changes. */
const EXIT_MS = 170;
/** The leaving screen: a stiff, critically damped spring (settled inside EXIT_MS), back and away from the one coming in. */
const EXIT_SPRING = { type: 'spring', stiffness: 1100, damping: 66, mass: 1 } as const;
/** The light of an impact (pale gold: a saturated colour at low alpha on black reads as brown). */
const RAY_LIGHT = '#FFF3C4';
/** G3: the potion has burst (0.6 s) and its three lines are in (about 1.15 s); it leaves 0.8 s after that
 *  (Codex r10: no resolved panel sits longer; it was 2.1 s). With the exit the beat is 2.1 s end to end.
 *  Its button is up from BOOST_CTA_MS for anyone who reads faster. */
const BOOST_BEAT_MS = 1950;
/** The boost's button shows as its lines land (the beat is shorter than CTA_AT_MS + a usable moment). */
const BOOST_CTA_MS = 1000;
/** Wide phones lost about 450 ms at lockup mount on the last proof run. Keep headroom for that startup cost.
 *  1200 plus the 0.2 s fade made it pressable 1389 ms in (1230 too: it is seen a frame or two late), just under the 1.4 s every screen keeps for its moment (2026-12-22). */
const LOCKUP_CTA_MS = 1260;
/** When each screen's button shows (ms after it starts). */
const ctaAt = (s: Step): number => (s === 'boost' ? BOOST_CTA_MS : s === 'lockup' ? LOCKUP_CTA_MS : CTA_AT_MS);
/** Reduced motion: a self-playing beat is a still screen, read from scratch. */
const CALM_BEAT_MS = 2400;
/** A tap settles the beat; it moves on this soon after, so its settled pose is still seen. */
const HURRY_HOLD_MS = 450;
/** A tap that lands just after a beat moved on by itself was meant for the beat before. */
const TAP_GUARD_MS = 350;
/** The league's CONTINUE shows by then at the latest (a league that is slow to load, or never does). */
const LEAGUE_CTA_CAP_MS = 9000;
/** The beats that play and move on by themselves. The chest and the league wait for the user. */
const AUTO_BEAT: Partial<Record<Step, number>> = { lockup: LOCKUP_SETTLE_MS, boost: BOOST_BEAT_MS };
/** When a self-playing beat has landed and stands in its settled pose: the lockup's crown, last pop, headline and pill are in
 *  by about 2.2 s; the boost's three lines by about 1.15 s (see LOCKUP_SETTLE_MS and BOOST_BEAT_MS). CONTINUE pressed after
 *  that leaves at once: the settled remount it used to make first showed the same pose and cost a 150-500 ms frame at
 *  CPU 4x on the press (perf 2026-12-17, proof:grandprize). */
const AUTO_LANDED: Partial<Record<Step, number>> = { lockup: 2200, boost: 1150 };

const reducedMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * The master daily streak flame in its completed state, in the flame's own colours: the
 * flickering Flame and the day count in the tier's energy colour (fittyTier), exactly as
 * the existing flame (owner: no gold or any other recolour). It grows in on the crown's
 * beat with the owner pop.
 */
const SuperFlame: React.FC<{ streak: number; still: boolean }> = ({ streak, still }) => {
  const ink = TIER_VISUALS[tierForStreak(streak)].energyDark;
  // ruby is 3.47:1 on black: large text only, the small label stays white
  const label = TIER_LABEL[tierForStreak(streak)];
  return (
    <motion.div className="flex items-center gap-2" data-testid="grand-super-flame"
      initial={still ? false : { scale: 0.8, opacity: 0 }} animate={{ scale: still ? 1 : [0.8, 1.12, 1], opacity: 1 }}
      transition={still ? { duration: 0 } : { scale: { duration: 0.42, times: [0, 0.55, 1], ease: [physOut, physOut], delay: CROWN_MS / 1000 + 0.1 }, opacity: springAt(CROWN_MS / 1000 + 0.1) }}>
      <Flame size={34} aria-hidden="true" className="ff-flicker" style={{ color: ink }} fill="currentColor" />
      <div className="leading-none">
        <p className="font-display text-2xl font-extrabold tabular-nums" style={{ color: ink }}>
          <Odometer value={streak} from={Math.max(0, streak - 1)} delay={CROWN_MS / 1000 + 0.2} calm={still} total="lockup:streak" />
        </p>
        <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: label }}>{t('Super Streak')}</p>
      </div>
    </motion.div>
  );
};

// The crown's follow-through, on the lockup's own stage (it was a full-screen confetti cannon above the
// page, which fell across the headline and was still falling over the chest). One burst from the
// crown on its impact frame, then three small pops around it, each with its sound. Every particle
// lives inside the crest's box, is depth-sorted around the crown, and is never drawn within 24 px
// of the flame's count, the headline or its pill.
// Owner (2026-12-14, approved in chat after Codex r13): the crown sits ABOVE Fitty's head, smaller, so his eyes and
// mask stay on screen the whole beat (proof:grandprize measures the eyes against it). Its centre is CROWN_AT_Y px from
// the top of the crest's box; the flame and its count sit FLAME_GAP px higher to keep 24 px clear of it and its ring.
const CROWN_PX = 110;
const CROWN_AT_Y = -4;
/** The crown's size against the one it replaces (170 px): its pops and its ring keep their places around it. */
const CROWN_K = CROWN_PX / 170;
const FLAME_GAP = 96;
// The third sits right under the flame: at 0.1 it started inside the 24 px kept clear of the flame and its count,
// and its sparks were first drawn 57-71 ms after its sound (proof:sfxsync 2026-12-23).
const POPS: ReadonlyArray<readonly [number, number, number]> = [[0.2, 0.26, 250], [0.8, 0.22, 520], [0.5, 0.24, 800]];
/** A point around the crown, given as a share of the box as it was when the crown sat at its centre. */
const aroundCrown = (w: number, x: number, y: number) => ({ x: w / 2 + (x - 0.5) * w * CROWN_K, y: CROWN_AT_Y + (y - 0.5) * w * CROWN_K });
const crownBurstIn = (colors: string[], stage: StageEngine, w: number): void => {
  const c = { x: w / 2, y: CROWN_AT_Y };
  stage.push(0);
  stage.shake(0.6);
  stage.punch(0, -150);
  stage.plate.rest(0.34);
  stage.plate.flare(1.2);
  stage.burst({ kind: 'shard', n: 16, ...c, angle: -Math.PI / 2, spread: Math.PI * 2, speed: [260, 560], size: [4.5, 6.5], colors,
    life: [0.7, 1.1], gravity: 520, drag: 2.6, z: [0.6, 1.4], scatter: 46 });
  stage.burst({ kind: 'spark', n: 20, ...c, angle: -Math.PI / 2, spread: Math.PI * 2, speed: [520, 1150], size: [2, 3.2], colors,
    life: [0.28, 0.5], gravity: 300, drag: 3.2, z: [0.6, 1.45], scatter: 40 });
};
const crownPopIn = (colors: string[], stage: StageEngine, w: number, n: number): void => {
  const p = aroundCrown(w, POPS[n][0], POPS[n][1]);
  stage.shake(0.12);
  stage.plate.flare(0.25);
  stage.burst({ kind: 'spark', n: 10, x: p.x, y: p.y, angle: -Math.PI / 2, spread: Math.PI * 2, speed: [180, 460], size: [1.8, 2.8], colors,
    life: [0.3, 0.55], gravity: 420, drag: 3, z: [0.6, 1.4], scatter: 6 });
  stage.burst({ kind: 'shard', n: 4, x: p.x, y: p.y, angle: -Math.PI / 2, spread: Math.PI * 2, speed: [120, 300], size: [3.5, 5], colors,
    life: [0.5, 0.8], gravity: 520, drag: 2.6, z: [0.6, 1.4], scatter: 6 });
};

/** From the screen edges: workout from the left, steps from the right, nutrition from the bottom. */
const FROM: Record<CatKind, { x: string; y: string }> = {
  workout: { x: '-70vw', y: '-14vh' },
  meal: { x: '0vw', y: '70vh' },
  steps: { x: '70vw', y: '-14vh' },
};
const ORDER: CatKind[] = ['workout', 'steps', 'meal'];
/** A badge has landed (its light tap) once it is this close to its seat. */
const SEAT_TAP_PX = 4;
/** The crown's ignite starts this much further into flame_ignite (s): with its usual 34 ms lead-in it was heard 52-64 ms
 *  after the crown flashed in, while the stamp and the chime on the same frame land at +22-29 ms (proof:sfxsync 2026-12-17). */
const LOCKUP_IGNITE_SKIP_S = 0.03;
const SEAT: Record<CatKind, { x: number; y: number }> = { workout: { x: -92, y: 18 }, meal: { x: 0, y: 70 }, steps: { x: 92, y: 18 } };

/** G1: the three badges lock into the Trifecta Crown. Memoised (below): the finale's own state changes as the lockup plays
 *  (the server's answer, the streaks, the button's clock, the league board) and each of them re-rendered this whole tree,
 *  the rig and four crests included, on the beat's busiest frames (perf 2026-12-17, proof:grandprize CPU 4x). */
const LockupBeat: React.FC<{ streaks: Record<CatKind, number> | null; master: number; still: boolean }> = ({ streaks, master, still }) => {
  const [snapped, setSnapped] = useState(still);
  // the foil and sparks wear the streak tier; read from a ref, so a new streak never restarts the beat
  const foil = useRef<string[]>([]);
  foil.current = grandConfetti(master);
  // the crown: anticipation squash -> 1.14x burst -> settle, on the snap
  const crown = useAnimationControls();
  // ── The stage: the crest's box is the World (camera, light, particles); the flame, the headline and its pill are UI ──
  const flameBox = useRef<HTMLDivElement | null>(null);
  const headline = useRef<HTMLHeadingElement | null>(null);
  const pill = useRef<HTMLParagraphElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  // the box's width: the badges fly up into the crown above his head as they meet
  const [boxW, setBoxW] = useState(284);
  useLayoutEffect(() => { if (box.current?.clientWidth) setBoxW(box.current.clientWidth); }, []);
  const stage = useStage(still, useRef([flameBox, headline, pill]).current);
  useEffect(() => { if (still) stage.plate.snap(0.34); }, [still, stage]);
  useEffect(() => {
    if (still) return;
    const w = () => box.current?.clientWidth ?? 300;
    const crownBurst = (s: StageEngine, px: number) => crownBurstIn(foil.current, s, px);
    const crownPop = (s: StageEngine, px: number, n: number) => crownPopIn(foil.current, s, px, n);
    // every cue of the beat is on the stage's one timeline: a state, its sound and its motion start in the same frame
    // the crown's beats are chained on its entrance: none may start after the lockup unmounts (a page error in motion)
    let live = true;
    const offs = [
      // anticipation: as the three badges close on their seats the camera creeps in
      stage.at(SNAP_MS - 420, () => stage.push(0.035)),
      stage.at(SNAP_MS, () => { setSnapped(true); stage.shake(0.3); stage.plate.rest(0.16); }),
      stage.at(CROWN_MS - 120, () => { void crown.start({ opacity: 1, scale: 1, rotate: 0, transition: SPRING }).then(() => { if (live) void revealBeats(crown); }); }),
      // impact: the crown bursts to 1.14x, the camera lets go and shakes, the light flares, the foil leaves
      // the success tap on the burst's own frame (proof:sfxsync)
      stage.at(CROWN_MS + 120, () => { crownBurst(stage, w()); void haptic('success'); }),
      // follow-through: three pops around the crown, each smaller than the burst, each with its sound
      ...POPS.map(([, , at], i) => stage.at(CROWN_MS + at, () => { crownPop(stage, w(), i); sfxOr('fireworkPop', () => {}, i); })),
    ];
    // a light tap as each badge lands: driven by the badge's own motion (onBadge, below); the heavy one comes with the crown
    return () => { live = false; offs.forEach((off) => off()); };
  }, [still, crown, stage]);
  // The badges' snap ends where they meet and the crown flashes in there: the stamp, the chime, the
  // catch and the heavy tap are one hit, on the frame the crown shows (driven by its own motion, so
  // the slow frame the fireworks start on cannot leave the sound ahead of it; proof:sfxsync).
  const met = useRef(still);
  // Each badge's light tap on the frame it reaches its seat (within SEAT_TAP_PX): its own motion, not a timer, so a
  // slow first frame of the lockup cannot leave the tap ahead of the badge (proof:sfxsync).
  const seated = useRef(new Set<CatKind>());
  const onBadge = (k: CatKind) => (v: Record<string, unknown>) => {
    if (seated.current.has(k)) return;
    // the badges start in vw / vh (FROM): read every value in px
    const px = (q: unknown): number => {
      if (typeof q === 'number') return q;
      const s = String(q); const n = Number.parseFloat(s);
      return s.endsWith('vw') ? (n * window.innerWidth) / 100 : s.endsWith('vh') ? (n * window.innerHeight) / 100 : n;
    };
    if (!(Math.hypot(px(v.x) - SEAT[k].x, px(v.y) - SEAT[k].y) <= SEAT_TAP_PX)) return;
    seated.current.add(k);
    void haptic('light');
  };
  const onCrown = (v: Record<string, unknown>) => {
    if (met.current || !(Number(v.opacity) >= 0.1)) return;
    met.current = true;
    sfx.upgrade(2); sfx.chime(); sfxOr('flameIgnite', () => sfx.ignite(LOCKUP_IGNITE_SKIP_S), LOCKUP_IGNITE_SKIP_S); void haptic('heavy');
  };
  const look = tierSuitFilter(tierForStreak(master), 'full', 'dark');
  return (
    <div className="flex w-full flex-1 min-h-0 flex-col items-center justify-center" data-testid="grand-lockup">
      <div ref={flameBox} style={{ marginBottom: FLAME_GAP }}><SuperFlame streak={master} still={still} /></div>
      {/* 36dvh: on a short screen (a phone browser with its bars) the headline and the pill keep their gaps */}
      <div ref={box} className="relative mt-2 shrink-0" style={{ width: 'min(88vw, 340px, 36dvh)', aspectRatio: '1 / 1' }}>
      <World stage={stage} origin="50% 50%" className="absolute inset-0 flex items-center justify-center" data-testid="grand-lockup-world">
        {/* back: dark until the crown lands, then one flare of rays that rests low behind it */}
        <Rays stage={stage} color={RAY_LIGHT} size="118%" style={{ left: '50%', top: '50%' }} />
        <ParticleCanvas stage={stage} depth="back" bleed={130} />
        {/* Fitty behind, powering up, with the burst */}
        <div className="absolute inset-0 opacity-90">
          {/* the ONE Fitty (the rig), jumping as the crown lands behind the badges */}
          <FittyRigFigure tier={tierForStreak(master)} testId="grand-lockup-fitty" />
        </div>
        {!still && <BurstClip play={snapped} left="50%" top="50%" size="130%" filter={look} />}
        {/* the three category badges */}
        {ORDER.map((k, i) => (
          // each flies in on a spring arc (x and y on different springs bend its path), 90 ms apart
          <motion.div key={k} className="absolute" data-testid={`grand-lockup-${k}`} style={{ left: '50%', top: '50%', marginLeft: -40, marginTop: -40 }}
            initial={still ? false : { x: FROM[k].x, y: FROM[k].y, scale: 1.2, opacity: 0 }}
            animate={snapped ? { x: SEAT[k].x * 0.35 * CROWN_K, y: CROWN_AT_Y - boxW / 2, scale: 0.55 * CROWN_K, opacity: 0 }
              : { x: SEAT[k].x, y: SEAT[k].y, scale: 1, opacity: 1 }}
            onUpdate={still || snapped ? undefined : onBadge(k)}
            transition={snapped ? { duration: 0.22, ease: physIn }
              : { x: springAt(0.1 + i * STAGGER), y: { ...SPRING, stiffness: 170, damping: 18, delay: 0.1 + i * STAGGER }, scale: springAt(0.1 + i * STAGGER), opacity: springAt(0.1 + i * STAGGER) }}>
            <BadgeCrest kind={k} streak={streaks?.[k] ?? master} size={80} state="idle" />
          </motion.div>
        ))}
        {/* the crown: appears in a flash as they meet */}
        {snapped && (
          // above his head: a zero-size anchor CROWN_AT_Y px from the box's top, the crown and its ring centred on it
          <div className="absolute flex items-center justify-center" style={{ left: '50%', top: CROWN_AT_Y, width: 0, height: 0 }}>
            {!still && (
              <motion.span className="pointer-events-none absolute block shrink-0 rounded-full" aria-hidden="true"
                style={{ width: 80, height: 80, border: `6px solid ${GOLD}` }}
                initial={{ scale: 0.4, opacity: 1 }} animate={{ scale: RING_SCALE_TOP, opacity: 0 }} transition={{ duration: 0.6, delay: (CROWN_MS - SNAP_MS) / 1000, ease: physOut }} />
            )}
            <motion.div className="relative shrink-0" data-testid="grand-crown" initial={still ? false : { scale: 0.5, opacity: 0, rotate: -12 }} animate={still ? { scale: 1, opacity: 1, rotate: 0 } : crown}
              onUpdate={still ? undefined : onCrown}>
              <BadgeCrest kind="trifecta" streak={master} size={CROWN_PX} state={still ? 'idle' : 'pulse'} />
            </motion.div>
          </div>
        )}
        {/* front: the foil and sparks nearer than the crown */}
        <ParticleCanvas stage={stage} depth="front" bleed={130} />
      </World>
      </div>
      <motion.h2 ref={headline} initial={still ? false : { opacity: 0, scale: 0.8, y: 12 }} animate={{ opacity: 1, scale: still ? 1 : [0.8, 1.12, 1], y: 0 }}
        transition={still ? { duration: 0 } : { scale: { duration: 0.42, times: [0, 0.55, 1], ease: [physOut, physOut], delay: CROWN_MS / 1000 + 0.3 }, opacity: springAt(CROWN_MS / 1000 + 0.3), y: springAt(CROWN_MS / 1000 + 0.3) }}
        className="mt-4 font-display text-[34px] font-extrabold leading-[1.05] text-center" style={{ color: WHITE }}>
        {t('ALL DAILY MISSIONS COMPLETE!')}
      </motion.h2>
      <motion.p ref={pill} initial={still ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={springAt(still ? 0 : CROWN_MS / 1000 + 0.3 + STAGGER)}
        className="mt-3 mb-4 rounded-[10px] px-4 py-2 text-[15px] font-bold leading-snug text-center" style={{ background: GOLD, color: '#0A0D0C' }}>
        {t('Trifecta Lockup & Super Streak Ignited!')}
      </motion.p>
    </div>
  );
};
const Lockup = React.memo(LockupBeat);

/** onClose(claimed): claimed is true once the server answered the Trifecta claim, so the
 *  host marks the day only then (a failed claim keeps the Grand Chest "saved for today"). */
export const GrandFinale: React.FC<{ onClose: (claimed: boolean) => void }> = ({ onClose }) => {
  const { profile } = useAuth();
  const uid = profile?.uid ?? '';
  const master = profile?.streak ?? 0;
  // the button wears the streak tier's accent (.btn-slab reads these)
  const slab = TIER_ACCENT[tierForStreak(master)];
  const [pref] = useState(reducedMotion);
  const [step, setStep] = useState<Step>('lockup');
  // Tap anywhere to skip: the screen that is up remounts in its settled pose and the
  // button shows at once. The Trifecta claim lives here, so a skip never re-asks it.
  const [skippedStep, setSkippedStep] = useState<Step | null>(null);
  const skipped = skippedStep === step;
  const still = pref || skipped;
  const [leaving, setLeaving] = useState(false);
  const [reward, setReward] = useState<TrifectaReward | null | undefined>(undefined);
  const [streaks, setStreaks] = useState<Record<CatKind, number> | null>(null);
  const [opened, setOpened] = useState(false);
  const [claim, setClaim] = useState(false);
  // the closed chest's button was pressed: it opens as soon as it has landed
  const [openAsk, setOpenAsk] = useState(false);
  // The league's rank beat (count, rise, settle) has landed: its CONTINUE shows. Never stuck:
  // a tap anywhere settles the beat, and LEAGUE_CTA_CAP_MS shows the button whatever happens.
  const [leagueLanded, setLeagueLanded] = useState(false);
  const onLeagueLanded = useCallback(() => setLeagueLanded(true), []);
  const [sound, setSound] = useState(soundWanted);
  // The league is watched from the finale's first frame, before the claim is paid: by the time
  // its screen shows, the board (and the Energy the server just counted) is already here.
  const board = useLeagueBoard(uid);
  // The button's own clock: every screen has one ctaAt(step) in, while its beat plays on.
  const [ctaStep, setCtaStep] = useState<Step | null>(null);
  // the button was pressed on a beat that was still playing: it moves on sooner than after a background tap
  const [pressed, setPressed] = useState(false);
  const asked = useRef(false);
  // before the first firework (1.15 s in): the cannon and the audio engine, if idle did not
  useEffect(() => { warmConfetti(); warmSfx(); warmRive({ gpu: false }); return holdRiveWarm(); }, []);
  // Fitty's finale line, just after the crown's burst (the lockup's success hit). Said once, here: a skip remounts
  // the lockup, not the finale. A moment with no recording yet stays silent.
  const stopFinaleLine = useRef<() => void>(() => {});
  useEffect(() => {
    void warmVoice(['finale', 'chestwait', 'chest'], false);
    const stop = sayMoment('finale', { delayMs: FINALE_VOICE_MS, fallback: false });
    stopFinaleLine.current = stop;
    return stop;
  }, []);
  // The Grand Chest's line, as its rewards rise out of the open chest (GrandChest's onOpened).
  const stopChestLine = useRef<() => void>(() => {});
  useEffect(() => () => stopChestLine.current(), []);
  // Sound turned off mid-line: his line stops at once.
  useEffect(() => { if (!sound) { stopFinaleLine.current(); stopChestLine.current(); } }, [sound]);
  // the shut chest: he asks for the tap
  useEffect(() => {
    if (step !== 'chest' || openAsk || opened) return undefined;
    const stop = sayMoment('chestwait', { delayMs: 1400, fallback: false });
    stopChestLine.current = stop;
    return stop;
  }, [step, openAsk, opened]);
  const onChestOpened = useCallback(() => {
    setOpened(true);
    stopChestLine.current();
    stopChestLine.current = sayMoment('chest', { delayMs: VOICE_AFTER_HIT_MS, fallback: false });
  }, []);

  // Ask the server for the Trifecta as the lockup plays, so the chest is ready.
  const ask = useCallback(() => {
    if (!uid) return;
    setReward(undefined);
    void claimTrifecta(uid).then((r) => setReward(r ?? null)).catch(() => setReward(null));
  }, [uid]);
  useEffect(() => {
    if (!uid || asked.current) return;
    asked.current = true;
    ask();
  }, [uid, ask]);
  useEffect(() => {
    if (!profile) return;
    let live = true;
    void loadAllCatStreaks(profile).then((s) => {
      if (live) setStreaks({ workout: s.workout.count, meal: s.meal.count, steps: s.steps.count });
    }).catch(() => { /* the badges wear the master streak colour */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const answered = useRef(false);
  answered.current = !!reward;
  const leave = useCallback(() => {
    if (leaving) return;
    setLeaving(true);
    window.setTimeout(() => onClose(answered.current), pref ? 0 : 320);
  }, [leaving, onClose, pref]);
  useBackHandler(true, leave);

  const boostOn = !!reward && reward.boostUntil > Date.now();
  const order: Step[] = ['lockup', 'chest', ...(boostOn ? ['boost' as const] : []), 'league'];
  // One hero at a time: the screen on stage leaves with motion (EXIT_MS), and only then does the step
  // change and the next one come in. Nothing of one beat is still on screen under the next. A still
  // screen (reduced motion) just changes.
  const [exiting, setExiting] = useState(false);
  const exitTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(exitTimer.current), []);
  const next = useCallback(() => {
    const i = order.indexOf(step);
    if (i >= order.length - 1) { leave(); return; }
    if (exiting) return;
    const to = order[i + 1];
    if (pref) { setStep(to); return; }
    setExiting(true);
    // (perf 2026-12-17: a startTransition here split the next screen's mount over frames, but left the screen empty for
    //  1.0-1.3 s at CPU 4x between the press and the next screen (264 ms without it): a black gap, so not used.)
    exitTimer.current = window.setTimeout(() => { setExiting(false); setStep(to); }, EXIT_MS);
  }, [order, step, leave, exiting, pref]);
  // once per chest screen: a skip remount reports the claim again and must not skip the next screen too
  const claimedOnce = useRef(false);
  const claimed = useCallback(() => {
    if (claimedOnce.current) return;
    claimedOnce.current = true;
    // a claim that was fast-forwarded (or a still screen): the meter's new total is seen, then it moves on.
    // Played out: the meter finishes its count (COUNT_MS after the last ball, which was CLAIM_DONE_MS
    // before this) and holds its final value COUNT_HOLD_MS before the next beat (Codex r9).
    window.setTimeout(next, still ? CTA_SETTLE_MS : Math.max(350, COUNT_MS + COUNT_HOLD_MS - CLAIM_DONE_MS));
  }, [next, still]);
  // a tap meant for one screen must not also skip the next
  const movedAt = useRef(0);
  useEffect(() => { movedAt.current = Date.now(); }, [step]);
  // The lockup and the boost play, hold and move on by themselves: the lockup once its crown
  // and fireworks have settled, the boost once it has been read. A tap anywhere settles the
  // beat and moves on shortly after. They only ever step forward, never out of the finale.
  const auto = AUTO_BEAT[step] !== undefined;
  const nextNow = useRef(next);
  nextNow.current = next;
  useEffect(() => {
    const beat = AUTO_BEAT[step];
    // Owner, 2026-12-16 ("after each one ... a button ... like Duolingo"): the lockup and the boost no longer move on
    // by themselves; they wait for CONTINUE. A tap elsewhere only settles the beat. Pressed: it settles, then moves on.
    if (beat === undefined || leaving || !pressed) return;
    const id = window.setTimeout(() => nextNow.current(), CTA_SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [step, skipped, pref, leaving, pressed]);
  useEffect(() => {
    setPressed(false);
    if (pref) { setCtaStep(step); return; }
    const id = window.setTimeout(() => setCtaStep(step), ctaAt(step));
    return () => window.clearTimeout(id);
  }, [step, pref]);
  const ctaDue = ctaStep === step;
  const onBackgroundTap = (e: React.MouseEvent) => {
    if (!isSkipTap(e.target)) return;
    if (auto) {
      if (Date.now() - movedAt.current < TAP_GUARD_MS) return;
      // a second tap (or any tap on a still screen) moves on now
      // only settles the beat now; CONTINUE moves on (owner, 2026-12-16)
      if (!skipped && !pref) setSkippedStep(step);
      return;
    }
    if (skipped || pref) return;
    setSkippedStep(step);
  };
  const press = () => {
    if (Date.now() - movedAt.current < 500) return;
    if (step === 'chest') {
      if (reward === null) { ask(); return; }
      if (!reward || claim) return;
      // the closed chest's button opens it (owner, 2027-01-01); once it is open the same button claims
      if (!opened) { setOpenAsk(true); return; }
      movedAt.current = Date.now();
      setClaim(true);
      return;
    }
    if (auto) {
      // the button on a self-playing beat: it settles, then moves on (already settled, or landed by itself: it moves on now)
      if (skipped || pref || Date.now() - movedAt.current >= (AUTO_LANDED[step] ?? Infinity)) { next(); return; }
      setPressed(true);
      setSkippedStep(step);
      return;
    }
    // the league's CONTINUE before its rank beat has landed: the board settles as the finale leaves
    if (step === 'league' && !leagueLanded && !still) setSkippedStep(step);
    next();
  };

  useEffect(() => {
    if (step !== 'league' || leagueLanded) return;
    const id = window.setTimeout(() => setLeagueLanded(true), LEAGUE_CTA_CAP_MS);
    return () => window.clearTimeout(id);
  }, [step, leagueLanded]);

  const label = step === 'chest' ? (reward === null ? t('Try again') : opened ? t('CLAIM REWARDS') : openAsk ? t('Opening…') : t('Tap to open!')) : t('CONTINUE');
  // Every screen has its button by CTA_AT_MS (Codex r8), while its beat plays on: a self-playing
  // beat (it still moves on by itself), the chest once the server has answered (it used to wait
  // for the chest to open), the league before its rank beat has landed.
  const chestCta = reward === null || (!!reward && !claim && (opened || ctaDue));
  const ctaShown = auto ? ctaDue : step === 'chest' ? chestCta : step !== 'league' || leagueLanded || still || ctaDue;
  // what the button is, for the proofs: 'optional' on a beat that moves on by itself anyway,
  // 'early' while the screen is still playing, 'ready' once it waits for the user
  // (since 2026-12-16 the lockup and the boost wait for their button: 'ready', no longer 'optional')
  const ctaKind = auto ? 'ready' : (step === 'chest' && !!reward && !opened) || (step === 'league' && !leagueLanded && !still) ? 'early' : 'ready';

  // the Escape key, the page behind not scrolling
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') leave(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = overflow; window.removeEventListener('keydown', onKey); };
  }, [leave]);

  const toggleSound = () => setSound((on) => {
    try { localStorage.setItem(SOUND_KEY, on ? 'off' : 'on'); } catch { /* private mode */ }
    soundChanged();
    return !on;
  });

  return (
    <motion.div role="dialog" aria-modal="true" aria-label={t('ALL DAILY MISSIONS COMPLETE!')} data-testid="grand-finale" data-step={step}
      className="fixed inset-0 z-[165] touch-none flex flex-col items-center px-6 pb-8"
      style={{ background: '#000', paddingTop: 'max(3.5rem, calc(env(safe-area-inset-top) + 2.5rem))', '--slab': slab.accent, '--slab-edge': slab.edge, '--slab-ink': slab.ink } as React.CSSProperties}
      onClick={onBackgroundTap} data-skipped={skipped} data-exiting={exiting ? '1' : undefined}
      initial={pref ? false : { opacity: 0 }} animate={{ opacity: leaving ? 0 : 1 }} transition={{ duration: 0.3, ease: physOut }}>
      <button type="button" onClick={toggleSound} aria-label={sound ? t('Sound on') : t('Sound off')} aria-pressed={sound}
        className="absolute right-3 z-10 flex h-11 w-11 items-center justify-center rounded-[10px]"
        style={{ top: 'max(0.75rem, env(safe-area-inset-top))', color: WHITE, background: 'rgba(0,0,0,0.6)' }}>
        {sound ? <Volume2 size={22} aria-hidden="true" /> : <VolumeX size={22} aria-hidden="true" />}
      </button>

      <SkipContext.Provider value={skipped}>
      {/* each screen slides in on the spring; its parts cascade in themselves (no whole-screen fade).
          It leaves the other way, back and away, before the next one mounts: the two are never on screen together */}
      {/* the chest screen settles in place on a skip: its Rive canvas must not start over */}
      <motion.div key={skipped && step !== 'chest' ? `${step}:skipped` : step} className="flex w-full max-w-md flex-1 min-h-0 flex-col items-center"
        initial={still ? false : { x: 40 }} animate={exiting ? { x: -36, scale: 0.96, opacity: 0 } : { x: 0, scale: 1, opacity: 1 }} transition={exiting ? EXIT_SPRING : SPRING}>
        {step === 'lockup' && <Lockup streaks={streaks} master={master} still={still} />}
        {step === 'chest' && (
          <>
            <GrandChest reward={reward} still={still} streak={master} claim={claim} openAsk={openAsk} onOpened={onChestOpened} onClaimed={claimed} />
            {reward === null && (
              <p className="mb-2 max-w-xs text-sm text-center" style={{ color: WHITE }} data-testid="grand-offline">
                {t("Couldn't reach the server. Your Grand Chest is saved for today: try again when you're online.")}
              </p>
            )}
          </>
        )}
        {step === 'boost' && reward && <BoostScreen boostUntil={reward.boostUntil} streak={master} still={still} />}
        {step === 'league' && <LeagueSurge uid={uid} streak={master} board={board} gain={(reward?.chest ?? 0) + (reward?.bonus ?? 0)} chest={reward?.chest ?? 0} bonus={reward?.bonus ?? 0} still={still} onLanded={onLeagueLanded} />}
      </motion.div>
      </SkipContext.Provider>

      <div className="flex w-full max-w-xs shrink-0 flex-col items-center gap-2" style={{ minHeight: 52 }}>
        {ctaShown && (
          // the entrance on the wrapper, the press on the button: the rebound never waits on the entrance delay
          <motion.div key={`${step}-${reward === null}${skipped ? ':now' : ''}`} className="w-full"
            initial={still ? false : { y: 80, opacity: 0 }} animate={exiting ? { y: 24, opacity: 0 } : { y: 0, opacity: 1 }}
            transition={exiting ? EXIT_SPRING : springAt(still || auto || ctaKind === 'early' ? 0 : 0.2)}>
            <motion.button {...PRESS} type="button" onClick={press} className="btn-slab h-[52px] w-full" data-testid="grand-cta" data-cta={ctaKind}>
              {label}
            </motion.button>
          </motion.div>
        )}
        {step === 'chest' && reward === null && (
          <button type="button" onClick={leave} className="h-11 text-sm font-bold" style={{ color: 'rgba(255,255,255,0.72)' }}>{t('Skip for now')}</button>
        )}
      </div>
    </motion.div>
  );
};
