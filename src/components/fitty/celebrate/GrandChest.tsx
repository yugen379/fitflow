// Grand Screen 2 (owner spec, 2026-12-13): the Grand Chest.
// Redesigned the same day (owner: "smooth it, it looks AI slop"): one calm stage on
// pure black. The gold chest (the same ChestArt family as the bronze/silver/gold
// chests) drops in with one clean bounce and a 3 px nudge, breathes under one soft
// gold light, then opens by itself (review 2026-12-13: no closed "Tap the chest!" hold; a tap
// only opens it sooner): 1.2 s after it lands, one rattle carrying three growing drumroll
// ticks and taps (0.55 s to the lid) -> the lid swings up with a 0.3 s gold bloom, one gold ring and a few sparks,
// and ONE small confetti burst. The rewards rise out of the chest one after the
// other (a single Energy orb, the 2x XP potion when a boost was paid) and bob there;
// the counter does not move. CLAIM REWARDS splits the orb into six balls that arc
// into the counter, which ticks up with each one; then the next screen.
// Every number on it is what the server paid (claimTrifecta); nothing is invented.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, useAnimationControls } from 'motion/react';
import { fireConfetti } from './confettiWorker';
import { t } from '../../../i18n/i18n';
import { buzz, haptic } from '../../../lib/haptics';
import { ChestArt } from '../ChestArt';
import { drawEnergySprite, EnergyIcon, EnergyOrb } from '../EnergyOrb';
import { XP_ANCHOR, xpAnchorRect } from '../xpAnchor';
import { sfx } from '../winSfx';
import { PotionIcon } from './AnimatedIcons';
import { ambient, energyLanded, physIn, physOut, popT, sfxOr, SPRING, springAt, safeStart } from './motionKit';
import { Odometer } from './Odometer';
import { Gleam, idleHop, IDLE_PHASE_S, idleSwell } from './IdleFx';
import { CLEAR_PX, METER_INSET_PX, clearRoute, textBox, type Box } from './clearPath';
import { RIVE_SCREENS, RiveAsset, useRiveArt, type RiveAssetHandle } from './rive/RiveAsset';

// avoid-ai-design-ignore: M1 M4 (the drop, rattle and staggered reveal are the owner's brief)

const LIME = '#CCFF00';
const GOLD = '#FFB800';
const WHITE = '#FFFFFF';
const MUTED = 'rgba(255,255,255,0.6)';
/** The reward captions: a solid tone, so a chest sparkle passing behind one cannot wash it out. */
const CAPTION = '#C9CED4';
const POP = SPRING;
const RISE = SPRING;
/** One restrained burst when the lid opens. */
export const GRAND_CONFETTI = [LIME, GOLD, WHITE];

export interface TrifectaReward { chest: number; bonus: number; points: number; boostUntil: number }

const LAND_MS = 560;      // the drop spring touches down (nudge + thump here)
const AUTO_MS = 1200;     // after landing, it waits this long for a tap, then opens itself
const SQUASH_MS = 140;    // anticipation before the first rattle
const RATTLE_MS = 180;    // one rattle = two 90 ms swings
const POP_MS = SQUASH_MS + RATTLE_MS * 3;   // the lid opens
/** The gold bloom at the lid (review: 250-350 ms). */
const BLOOM_S = 0.3;
/** After the lid: the rewards start rising out, and hover (CLAIM REWARDS can show) 0.8 s after it (review: 600-900 ms). */
const RISE_AFTER_MS = 200;
const HOVER_AFTER_MS = 800;
// ── The Rive chest (reward_chest.riv with isLegendary) ───────────────────────
// Its own clock, in ms (60 fps frames in rive/reward_chest/scene.rml):
//   dropLegendary  touches down at frame 18, rebounds, is still by frame 50
//   `shake`        a 500 ms rattle that only starts from idle: one rattle, with the three
//                  drumroll ticks and taps (light, medium, heavy) inside it
//   `open`         fired inside the rattle (never while it blends in or out, where a
//                  trigger is lost); the lid snaps up at frame 9
const RIVE_LAND_MS = 300;
const RIVE_TICK_GAP_MS = 150;
/** The drawn `shake`'s three lid knocks, from the trigger (frames 8.6, 14.4 and 20.3: kicked off its seat,
 *  then slammed back onto it twice). Each rattle's tap lands on its knock, and its sound starts its
 *  hit (SHAKE_HIT_MS into the slice, a little less as the drumroll climbs in pitch) before it. */
const RIVE_KNOCK_MS = [143, 240, 338];
const SHAKE_HIT_MS = 50;
/** chest_open.mp3 hits 62 ms into its slice: it starts that much before the lid snaps off (less a frame). */
const OPEN_HIT_MS = 45;
const RIVE_OPEN_AT_MS = 400;
const RIVE_LID_MS = 150;
const RIVE_POP_MS = RIVE_OPEN_AT_MS + RIVE_LID_MS;
/** The drawn chest is asked to open a second time this long after the first (see fireLid). */
const OPEN_AGAIN_MS = 120;
/** `open` is 60 frames; a little after it the chest is held still. */
const RIVE_OPEN_DONE_MS = 1600;
// The chest body sits 65.6% down the artboard; the legendary one is 46% of its width.
const RIVE_BODY_Y = 0.656;
const RIVE_BODY_X = 0.46;
/** Width of the chest body on screen, like the drawn Grand Chest it replaces. */
const RIVE_BODY_PX = 216;
/** Once open it sits lower and smaller than the drawn chest did: its lid stands up, and must clear the reward labels. */
const RIVE_SETTLE = { y: 86, scale: 0.6 };
const BALLS = 6;
const BALL_GAP = 60;      // ms between balls
const BALL_FLIGHT = 550;  // ms per ball, ease-in-out
/** A flight that goes round the headline is longer: it gets this much time. */
const BALL_FLIGHT_ROUND = 700;
const BALL_R = 10;
/** The last ball has landed: the chest reports the claim this long after. */
export const CLAIM_DONE_MS = 250;

type Phase = 'drop' | 'ready' | 'rattle' | 'open' | 'hover' | 'flying' | 'done';

/** A ball pulled into the meter: leaves slowly, accelerates, arrives (an attraction curve along the Bezier arc). */
const pull = (u: number): number => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);

/**
 * CLAIM REWARDS: six small Energy balls leave the orb 60 ms apart and arc into the
 * counter, reporting each arrival. Drawn on one canvas; the loop stops when the last
 * ball lands (nothing keeps painting afterwards).
 */
const BallFlight: React.FC<{ from: { x: number; y: number }; onArrive: (n: number) => void; onDone: () => void; clear?: ReadonlyArray<React.RefObject<HTMLElement | null>> }> = ({ from, onArrive, onDone, clear }) => {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const cbs = useRef({ onArrive, onDone });
  cbs.current = { onArrive, onDone };
  useEffect(() => {
    const c = canvas.current;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth, h = c.clientHeight;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = xpAnchorRect();
    // the meter's icon end: a ball never lands on the digits
    const to = r && r.width ? { x: r.left - METER_INSET_PX, y: r.top + r.height / 2 } : { x: w - 90, y: 34 };
    // the headline between the orb and the meter: no ball comes within CLEAR_PX of its words (Codex r8)
    const boxes = (clear ?? []).map((c) => textBox(c.current)).filter((b): b is Box => !!b);
    // each ball starts from a slightly different point on the orb and bends its own way
    const starts = Array.from({ length: BALLS }, (_, i) => {
      const a = (i / BALLS) * Math.PI * 2;
      const s = { x: from.x + Math.cos(a) * 18, y: from.y + Math.sin(a) * 18 };
      return { ...s, bend: (i % 2 ? 1 : -1) * (40 + i * 10), route: clearRoute(s, to, boxes, CLEAR_PX + BALL_R * 1.4, w, i * 2) };
    });
    const flight = starts.some((s) => s.route) ? BALL_FLIGHT_ROUND : BALL_FLIGHT;
    let arrived = 0;
    let raf = 0;
    let done = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      const ms = now - t0;
      g.clearRect(0, 0, w, h);
      for (let i = 0; i < BALLS; i += 1) {
        const u = (ms - i * BALL_GAP) / flight;
        if (u < 0 || u >= 1) continue;
        const e = pull(u);
        const s = starts[i];
        const cx = (s.x + to.x) / 2 + s.bend, cy = Math.min(s.y, to.y) - 60;
        const p = s.route ? s.route(e) : {
          x: (1 - e) ** 2 * s.x + 2 * (1 - e) * e * cx + e * e * to.x,
          y: (1 - e) ** 2 * s.y + 2 * (1 - e) * e * cy + e * e * to.y,
        };
        drawEnergySprite(g, p.x, p.y, BALL_R * (1 - 0.45 * e));
      }
      while (arrived < BALLS && ms >= arrived * BALL_GAP + flight) {
        cbs.current.onArrive(arrived);
        arrived += 1;
      }
      if (arrived >= BALLS) {
        g.clearRect(0, 0, w, h);
        done = window.setTimeout(() => cbs.current.onDone(), CLAIM_DONE_MS);
        return; // the loop stops: nothing left to draw
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(done); };
    // the headline is read once, as the balls leave
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from]);
  return <canvas ref={canvas} className="pointer-events-none fixed inset-0 h-full w-full" style={{ zIndex: 20 }} aria-hidden="true" />;
};

/** The one soft gold light behind the chest: breathes, expands once when it opens. */
const Light: React.FC<{ phase: Phase; still: boolean }> = ({ phase, still }) => {
  const burst = phase === 'open';
  const after = phase === 'hover' || phase === 'flying' || phase === 'done';
  return (
    <motion.span className="pointer-events-none absolute left-1/2 block rounded-full" aria-hidden="true"
      style={{ top: '58%', width: 280, height: 280, marginLeft: -140, marginTop: -140,
        background: 'radial-gradient(closest-side, rgba(255,184,0,0.6), rgba(255,184,0,0.18) 55%, rgba(255,184,0,0) 100%)' }}
      initial={still ? false : { opacity: 0, scale: 0.6 }}
      animate={still ? { opacity: 0.5, scale: 1 }
        : burst ? { opacity: [0.7, 1, 0.35], scale: [1, 1.7, 1.25] }
          : after ? { opacity: [0.35, 0.45, 0.35], scale: [1.2, 1.26, 1.2] }
            : phase === 'drop' ? { opacity: 0.4, scale: 0.85 }
              : { opacity: [0.55, 0.7, 0.55], scale: [1, 1.05, 1] }}
      transition={still ? { duration: 0 }
        : burst ? { duration: 0.9, ease: physOut }
          : phase === 'drop' ? SPRING
            : ambient(2.4)} />
  );
};

/** One gold ring and a few short sparks from the chest mouth. */
const Pop: React.FC = () => (
  <span className="pointer-events-none absolute left-1/2 block" style={{ top: '58%' }} aria-hidden="true">
    <motion.span className="absolute block rounded-full" style={{ width: 120, height: 120, marginLeft: -60, marginTop: -60, border: `3px solid ${GOLD}` }}
      initial={{ scale: 0.4, opacity: 0.8 }} animate={{ scale: 2.4, opacity: 0 }} transition={{ duration: 0.6, ease: physOut }} />
    {Array.from({ length: 14 }, (_, i) => {
      const a = (i / 14) * Math.PI * 2 - Math.PI / 2 + (i % 2 ? 0.12 : -0.12);
      const d = 80 + (i % 3) * 22;
      return (
        <motion.span key={i} className="absolute block rounded-full"
          style={{ width: 4, height: 12, marginLeft: -2, marginTop: -6, background: i % 3 ? GOLD : WHITE, rotate: (a * 180) / Math.PI + 90 }}
          initial={{ x: 0, y: 0, opacity: 0, scaleY: 0.4 }}
          animate={{ x: Math.cos(a) * d, y: Math.sin(a) * d, opacity: [0, 1, 0], scaleY: [0.4, 1, 0.3] }}
          transition={{ duration: 0.55, ease: physOut }} />
      );
    })}
  </span>
);

export const GrandChest: React.FC<{
  /** undefined = still asking the server, null = it could not pay right now. */
  reward: TrifectaReward | null | undefined;
  still: boolean;
  /** CLAIM REWARDS was pressed. */
  claim: boolean;
  /** The rewards are out and hovering: the parent shows CLAIM REWARDS. */
  onOpened: () => void;
  /** The balls reached the counter: the parent moves on. */
  onClaimed: () => void;
}> = ({ reward, still, claim, onOpened, onClaimed }) => {
  // the reward_chest scene, legendary: drawn by the app (no splash), or the .riv when
  // RIVE_SCREENS.grandChest is on. Reduced motion shows it still.
  const art = useRiveArt(!RIVE_SCREENS.grandChest);
  const rive = art.mode === 'rive';
  const riveOn = art.mode !== 'fallback';
  const started = art.mode !== 'wait';
  const riveChest = useRef<RiveAssetHandle | null>(null);
  // `open` once per chest: a second one would replay the burst
  const lidFired = useRef(false);
  const fireLid = () => {
    if (lidFired.current) return;
    lidFired.current = true;
    riveChest.current?.fire('open');
    // A trigger that lands while the state machine blends in or out of a rattle is lost (a
    // tap-to-skip can open at any moment). The drawn chest is asked once more, past the
    // longest blend (80 ms): by then it is in `open` and ignores it, or it opens now.
    if (art.kind === 'drawn') timers.current.push(window.setTimeout(() => riveChest.current?.fire('open'), OPEN_AGAIN_MS));
  };
  const [riveBox] = useState(() => {
    const w = Math.round(Math.min(RIVE_BODY_PX / RIVE_BODY_X, window.innerWidth * 1.2));
    return { w, h: Math.round((w * 460) / 400) };
  });
  const [phase, setPhase] = useState<Phase>(still ? 'ready' : 'drop');
  // Once its lid burst has played, the chest is held on its open pose: the rewards, their
  // bob and the flight to the counter then get every frame (the canvas renderer is not free).
  const openOn = rive && (phase === 'open' || phase === 'hover' || phase === 'flying' || phase === 'done');
  useEffect(() => {
    if (!openOn) return;
    const id = window.setTimeout(() => riveChest.current?.hold(), RIVE_OPEN_DONE_MS + OPEN_AGAIN_MS);
    return () => window.clearTimeout(id);
  }, [openOn]);
  const [arrived, setArrived] = useState(0);
  const [risen, setRisen] = useState(false);
  // the lid's burst (1.14x) has played: the chest settles lower so the rewards rise above it
  const [burstDone, setBurstDone] = useState(still);
  const [flyFrom, setFlyFrom] = useState<{ x: number; y: number } | null>(null);
  const nudge = useAnimationControls();
  const orbAt = useRef<HTMLDivElement | null>(null);
  const ready = !!reward;
  const opened = useRef(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => { timers.current.forEach((id) => window.clearTimeout(id)); }, []);
  // the headline the flying balls stay clear of
  const kicker = useRef<HTMLParagraphElement | null>(null);
  const title = useRef<HTMLHeadingElement | null>(null);
  const clearOf = useRef([kicker, title]).current;

  // the drop: one clean bounce, a 3 px nudge and a thump when it touches down
  // (the Rive chest drops by itself; the thump waits for the frame it touches down)
  useEffect(() => {
    if (still || !started || phase !== 'drop') return;
    const landAt = rive ? RIVE_LAND_MS : LAND_MS;
    const land = window.setTimeout(() => {
      // the heavy drop: a short screen shake as it touches down
      void safeStart(nudge, { x: [0, -5, 4, -2, 0], y: [0, 6, -2, 1, 0], transition: { duration: 0.3, ease: physOut } });
      sfx.pop(2); sfx.thump();
      setPhase('ready');
    }, landAt);
    const stop = buzz([[landAt, 'heavy']]);
    return () => { window.clearTimeout(land); stop(); };
    // phase is read only to stop a second drop: it leaves 'drop' inside this effect's own timer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still, started, rive, nudge]);

  // Tap to skip (the screen is not remounted, so the Rive chest keeps playing): drop
  // whatever beat was running and go straight to the open chest and its rewards.
  useEffect(() => {
    if (!still) return;
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
    setPhase((p) => {
      if (p !== 'drop' && p !== 'rattle' && p !== 'open') return p;
      opened.current = false;
      return 'ready';
    });
  }, [still]);

  const open = useCallback(() => {
    if (opened.current || !ready) return;
    opened.current = true;
    if (still) { fireLid(); setRisen(true); setBurstDone(true); setPhase('hover'); onOpened(); return; }
    const later = (ms: number, fn: () => void) => { timers.current.push(window.setTimeout(fn, ms)); };
    setPhase('rattle');
    const feel = ['light', 'medium', 'heavy'] as const;
    // the Rive chest: three real rattles, each fired with its sound and tap, then the lid
    const rattleAt = (n: number) => (rive ? n * RIVE_TICK_GAP_MS : SQUASH_MS + n * RATTLE_MS);
    const popAt = rive ? RIVE_POP_MS : POP_MS;
    if (rive) {
      later(0, () => riveChest.current?.fire('shake'));
      RIVE_KNOCK_MS.forEach((k, n) => {
        later(Math.max(0, k - Math.round(SHAKE_HIT_MS / (1 + 0.1 * n))), () => sfxOr('chestShake', () => sfx.drumroll(n), n));
        later(k, () => { void haptic(feel[n]); });
      });
      later(RIVE_OPEN_AT_MS, fireLid);
      later(popAt - OPEN_HIT_MS, () => sfxOr('chestOpen', () => sfx.blast()));
    } else {
      [0, 1, 2].forEach((n) => later(rattleAt(n), () => { sfxOr('chestShake', () => sfx.drumroll(n), n); void haptic(feel[n]); }));
    }
    later(popAt, () => {
      setPhase('open');
      if (!rive) sfxOr('chestOpen', () => sfx.blast());
      void haptic('success');
      // the Rive chest throws its own confetti: still one burst, not two
      if (!rive) fireConfetti({ particleCount: 40, angle: 90, spread: 62, startVelocity: 34, gravity: 1.1, ticks: 72, decay: 0.9,
        colors: GRAND_CONFETTI, origin: { x: 0.5, y: 0.55 }, scalar: 0.85, disableForReducedMotion: true });
    });
    later(popAt + 300, () => setBurstDone(true));
    later(popAt + RISE_AFTER_MS, () => setRisen(true));
    later(popAt + HOVER_AFTER_MS, () => { setPhase('hover'); onOpened(); });
    // fireLid reads refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, still, rive, onOpened]);

  // tap it, or it opens by itself 1.2 s after landing (once the server has answered)
  useEffect(() => {
    if (phase !== 'ready' || !ready || !(started || still)) return;
    const id = window.setTimeout(open, still ? 0 : AUTO_MS);
    return () => window.clearTimeout(id);
  }, [phase, ready, open, still, started]);

  // CLAIM REWARDS: the orb splits into six balls that fly to the counter
  useEffect(() => {
    if (!claim || phase !== 'hover') return;
    if (still) { setArrived(BALLS); setPhase('done'); onClaimed(); return; }
    const box = orbAt.current?.getBoundingClientRect();
    setFlyFrom(box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 });
    setPhase('flying');
  }, [claim, phase, still, onClaimed]);

  const onArrive = (n: number) => { setArrived(n + 1); energyLanded(n, n === BALLS - 1); };
  const onDone = useCallback(() => { setPhase('done'); onClaimed(); }, [onClaimed]);

  const isOpen = phase === 'open' || phase === 'hover' || phase === 'flying' || phase === 'done';
  const chest = reward?.chest ?? 0;
  const before = reward ? Math.max(0, reward.points - reward.chest - reward.bonus) : 0;
  const shown = before + Math.round((chest * arrived) / BALLS);
  const boost = !!reward && reward.boostUntil > Date.now();
  const gone = phase === 'flying' || phase === 'done';
  // the rewards hover and the screen waits for CLAIM REWARDS: it stays alive (Codex r9: no frozen tableau)
  const idle = phase === 'hover';

  // the chest: heavy drop -> breathe -> anticipation squash + three growing rattles (to ±8°)
  // -> the lid bursts it to 1.14x -> it settles open, lower and smaller
  const chestAnim = phase === 'drop' ? { y: 0, scale: 1, rotate: 0, scaleY: 1 }
    : phase === 'ready' ? (still ? { y: 0, scale: 1 } : { y: 0, scale: [1, 1.02, 1], rotate: 0, scaleY: 1 })
      : phase === 'rattle' ? { scaleY: [1, 0.9, 0.92, 1, 1, 1, 1, 1], rotate: [0, 0, 4, -4, 6, -6, 8, 0] }
        : phase === 'open' && !burstDone ? { y: -10, scale: 1.14, rotate: 0, scaleY: 1 }
          : { y: 44, scale: 0.72, rotate: 0, scaleY: 1 };
  const chestTrans = phase === 'drop' ? { ...SPRING, stiffness: 240, damping: 16, mass: 1.1 }
    : phase === 'ready' ? (still ? { duration: 0 } : ambient(2.4))
      : phase === 'rattle' ? { duration: POP_MS / 1000, times: [0, 0.18, 0.24, 0.36, 0.5, 0.64, 0.82, 1], ease: physOut }
        : still ? { duration: 0 } : phase === 'open' && !burstDone ? { ...SPRING, stiffness: 520 } : SPRING;

  return (
    <motion.div animate={nudge} className="relative flex w-full flex-1 min-h-0 flex-col items-center" data-testid="grand-chest" data-phase={phase} data-art={art.mode} data-art-kind={art.kind}>
      {/* The Energy counter, top right: untouched until CLAIM REWARDS. It is drawn on the page itself,
          not inside this screen: a fixed element inside a moving parent (the slide-in, the landing
          nudge) is carried along with it, and it slid across the title for a moment (review 2026-12-13). */}
      {reward && createPortal(
        <div {...XP_ANCHOR} className="pointer-events-none fixed flex h-11 items-center" data-testid="grand-energy-pill" style={{ right: 68, top: 'max(0.75rem, env(safe-area-inset-top))', zIndex: 170 }}>
          {/* each ball that lands rolls the meter up */}
          <p className="flex items-center gap-1.5 font-display text-xl font-bold tabular-nums" style={{ color: LIME }}>
            {/* the icon takes the bump; the total rolls up in place, so it reads while it counts (Codex r8) */}
            <motion.span key={arrived} className="inline-flex" initial={still || !arrived ? false : { scale: 1.3 }} animate={{ scale: 1 }} transition={POP}>
              <EnergyIcon size={20} />
            </motion.span>
            <Gleam on={idle} color={LIME} phase={2 * IDLE_PHASE_S} className="flex items-center gap-1.5">
              <Odometer value={still ? (arrived ? before + chest : before) : shown} from={before} pop={false} calm={still} total="grand:meter" /> <span className="text-sm font-semibold">{t('Energy')}</span>
            </Gleam>
          </p>
        </div>,
        document.body,
      )}

      {/* The top row (48 px) belongs to the Energy counter; the title starts 24 px under it, so the
          two never crowd each other (review 2026-12-13). The finale pads 56 px above this. */}
      <p ref={kicker} className="mt-7 text-[13px] font-bold uppercase tracking-[0.2em] text-center" style={{ color: MUTED }}>{t('GRAND CHEST')}</p>
      {/* It opens by itself, so the line says so (a tap on the chest still opens it sooner). It comes
          in with the chest, not over Rive's splash; its line is kept from the start */}
      <motion.h2 ref={title} key={!started && !still ? 'wait' : isOpen ? 'open' : 'shut'} initial={still ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={SPRING}
        className="mt-2 font-display text-[28px] font-bold text-center leading-tight" style={{ color: WHITE, visibility: started || still ? undefined : 'hidden' }}>
        {isOpen ? t('Rewards unlocked') : t('Opening…')}
      </motion.h2>

      <div className="relative mt-2 w-full flex-1 min-h-0" style={{ minHeight: 340 }}
        onClick={phase === 'ready' ? open : undefined} role={phase === 'ready' && ready ? 'button' : undefined}
        aria-label={phase === 'ready' && ready ? t('Open the Grand Chest') : undefined}>
        <Light phase={phase} still={still} />

        {/* the chest, center stage; once open it settles lower so the rewards rise above it */}
        <div className="absolute left-1/2 flex justify-center" style={{ top: '58%', width: 0 }}>
          {riveOn ? (
            // One canvas from the drop to the open idle (never remounted): the file plays the
            // drop, the rattles, the lid burst, its rays and confetti. Only the settle is ours:
            // once open it sits lower and smaller so the rewards rise above it.
            <motion.div className="shrink-0" data-testid="grand-chest-rive"
              style={{ width: riveBox.w, height: riveBox.h, marginTop: -riveBox.h * RIVE_BODY_Y, transformOrigin: `50% ${RIVE_BODY_Y * 100}%` }}
              initial={false} animate={burstDone && isOpen ? RIVE_SETTLE : { y: 0, scale: 1 }}
              transition={still ? { duration: 0 } : SPRING}>
              {/* the press: a tap compresses it before it opens */}
              <motion.div className="h-full w-full" whileTap={phase === 'ready' && ready ? { scale: 0.96 } : undefined} transition={SPRING} data-no-skip={phase === 'ready' ? true : undefined}>
                {/* while it waits, the open chest hops a little each cycle (its canvas is held still: this is the wrapper) */}
                <motion.div className="h-full w-full" style={{ transformOrigin: `50% ${RIVE_BODY_Y * 100}%` }} {...idleHop(idle, 0, 10)}>
                  <RiveAsset ref={riveChest} name="reward_chest" fallback={null} placeholder={null} {...art.props}
                    bools={{ isLegendary: true }} style={{ width: '100%', height: '100%' }} />
                </motion.div>
              </motion.div>
            </motion.div>
          ) : (
            <motion.div className="shrink-0" style={{ marginTop: -118, originY: 0.9 }}
              initial={still ? false : { y: '-110vh' }}
              animate={chestAnim} transition={chestTrans}>
              {/* the press: a tap compresses it before it opens */}
              <motion.div whileTap={phase === 'ready' && ready ? { scale: 0.96 } : undefined} transition={SPRING} data-no-skip={phase === 'ready' ? true : undefined}>
                <motion.div style={{ originY: 0.9 }} {...idleHop(idle, 0, 10)}><ChestArt size={236} open={isOpen} tier={2} still={still} /></motion.div>
              </motion.div>
            </motion.div>
          )}
        </div>

        {phase === 'open' && (
          <>
            <motion.span className="pointer-events-none fixed inset-0 block" style={{ background: 'radial-gradient(circle at 50% 46%, rgba(255,246,200,0.95) 0%, rgba(255,215,0,0.45) 22%, rgba(255,215,0,0) 58%)', zIndex: 30 }} aria-hidden="true"
              // a gold burst from the lid, not a full-screen white wash (half-faded white over black reads as a grey frame)
              initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: [0, 1, 0], scale: [0.7, 1.15, 1.3] }} transition={{ duration: BLOOM_S, times: [0, 0.35, 1], ease: physOut }} />
            {/* the Rive chest bursts with its own rays */}
            {!riveOn && <Pop />}
          </>
        )}

        {/* the rewards rise out of the chest, one after the other, and bob */}
        {risen && (
          // clear of the chest's rays and sparkles below them, and above every particle layer but the flight
          <div className="absolute inset-x-0 flex items-end justify-center gap-10" style={{ top: '3%', zIndex: 5 }} data-testid="grand-rewards">
            <motion.div className="flex flex-col items-center"
              initial={still ? false : { y: 140, opacity: 0, scale: 0.8 }} animate={{ y: 0, opacity: 1, scale: still ? 1 : [0.8, 1.12, 1] }}
              transition={still ? { duration: 0 } : { y: RISE, opacity: RISE, scale: popT(0.12) }}>
              <motion.div ref={orbAt} className="flex h-[104px] w-[104px] items-center justify-center"
                animate={still || gone ? { scale: gone ? 0 : 1, opacity: gone ? 0 : 1 } : { y: [0, -4, 0, 4, 0] }}
                transition={gone ? { duration: 0.2, ease: physIn } : still ? { duration: 0 } : ambient(2.4)}>
                {/* its heartbeat while it waits (no ring: one would cross the "+N" under it) */}
                <motion.div {...idleSwell(idle, 0, 1.1)}><EnergyOrb size={92} /></motion.div>
              </motion.div>
              <motion.p className="mt-2 font-display text-4xl font-bold tabular-nums leading-none" style={{ color: LIME }} {...idleSwell(idle, IDLE_PHASE_S)}>
                <Gleam on={idle} color={LIME} phase={IDLE_PHASE_S}>
                  <Odometer value={chest} prefix="+" delay={0.25} calm={still} total="grand:amount" />
                </Gleam>
              </motion.p>
              <p className="mt-1 text-sm font-semibold" style={{ color: CAPTION }} data-total-label="grand:amount">{t('Energy')}</p>
            </motion.div>
            {boost && (
              <motion.div className="flex flex-col items-center"
                initial={still ? false : { y: 140, opacity: 0, scale: 0.8 }} animate={{ y: 0, opacity: 1, scale: still ? 1 : [0.8, 1.12, 1] }}
                transition={still ? { duration: 0 } : { y: springAt(0.18), opacity: springAt(0.18), scale: popT(0.3) }}>
                <motion.div className="flex h-[104px] w-[104px] items-center justify-center"
                  animate={still ? undefined : { y: [0, 4, 0, -4, 0] }} transition={still ? undefined : ambient(2.4)}>
                  <PotionIcon size={92} still={still} />
                </motion.div>
                <p className="mt-2 font-display text-4xl font-bold leading-none" style={{ color: GOLD }}>2x</p>
                <p className="mt-1 text-sm font-semibold" style={{ color: CAPTION }}>{t('XP Boost')}</p>
              </motion.div>
            )}
          </div>
        )}
      </div>

      <p className="mt-2 h-5 text-sm text-center" style={{ color: MUTED }} data-testid="grand-chest-hint">
        {/* a quiet hint only: it opens by itself, a tap just opens it sooner */}
        {reward === undefined ? t('Getting your rewards…') : phase === 'ready' && !still ? t('Tap the chest!') : ''}
      </p>

      {phase === 'flying' && flyFrom && <BallFlight from={flyFrom} onArrive={onArrive} onDone={onDone} clear={clearOf} />}
    </motion.div>
  );
};
