// Grand Screen 2 (owner spec, 2026-12-13): the Grand Chest.
// Redesigned the same day (owner: "smooth it, it looks AI slop"): one calm stage on
// pure black. The gold chest (the same ChestArt family as the bronze/silver/gold
// chests) drops in with one clean bounce and a 3 px nudge, breathes under one soft
// gold light, then: anticipation squash -> three rattles that grow (drumroll +
// haptics) -> the lid swings up with a short flash, one gold ring and a few sparks,
// and ONE small confetti burst. The rewards rise out of the chest one after the
// other (a single Energy orb, the 2x XP potion when a boost was paid) and bob there;
// the counter does not move. CLAIM REWARDS splits the orb into six balls that arc
// into the counter, which ticks up with each one; then the next screen.
// Every number on it is what the server paid (claimTrifecta); nothing is invented.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { fireConfetti } from './confettiWorker';
import { t } from '../../../i18n/i18n';
import { buzz, haptic } from '../../../lib/haptics';
import { AnimatedNumber } from '../../AnimatedNumber';
import { ChestArt } from '../ChestArt';
import { drawEnergySprite, EnergyIcon, EnergyOrb } from '../EnergyOrb';
import { XP_ANCHOR, xpAnchorRect } from '../xpAnchor';
import { sfx } from '../winSfx';
import { PotionIcon } from './AnimatedIcons';

// avoid-ai-design-ignore: M1 M4 (the drop, rattle and staggered reveal are the owner's brief)

const LIME = '#CCFF00';
const GOLD = '#FFB800';
const WHITE = '#FFFFFF';
const MUTED = 'rgba(255,255,255,0.6)';
const POP = { type: 'spring', stiffness: 420, damping: 17, mass: 0.8 } as const;
const RISE = { type: 'spring', stiffness: 300, damping: 19 } as const;
/** One restrained burst when the lid opens. */
export const GRAND_CONFETTI = [LIME, GOLD, WHITE];

export interface TrifectaReward { chest: number; bonus: number; points: number; boostUntil: number }

const LAND_MS = 560;      // the drop spring touches down (nudge + thump here)
const AUTO_MS = 1200;     // after landing, it waits this long for a tap, then opens itself
const SQUASH_MS = 140;    // anticipation before the first rattle
const RATTLE_MS = 180;    // one rattle = two 90 ms swings
const POP_MS = SQUASH_MS + RATTLE_MS * 3;   // the lid opens
const RISE_MS = POP_MS + 260;               // the rewards start rising out
const HOVER_MS = RISE_MS + 700;             // they hover: CLAIM REWARDS can show
const BALLS = 6;
const BALL_GAP = 60;      // ms between balls
const BALL_FLIGHT = 550;  // ms per ball, ease-in-out

type Phase = 'drop' | 'ready' | 'rattle' | 'open' | 'hover' | 'flying' | 'done';

const easeInOut = (u: number): number => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);

/**
 * CLAIM REWARDS: six small Energy balls leave the orb 60 ms apart and arc into the
 * counter, reporting each arrival. Drawn on one canvas; the loop stops when the last
 * ball lands (nothing keeps painting afterwards).
 */
const BallFlight: React.FC<{ from: { x: number; y: number }; onArrive: (n: number) => void; onDone: () => void }> = ({ from, onArrive, onDone }) => {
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
    const to = r && r.width ? { x: r.left + 14, y: r.top + r.height / 2 } : { x: w - 90, y: 34 };
    // each ball starts from a slightly different point on the orb and bends its own way
    const starts = Array.from({ length: BALLS }, (_, i) => {
      const a = (i / BALLS) * Math.PI * 2;
      return { x: from.x + Math.cos(a) * 18, y: from.y + Math.sin(a) * 18, bend: (i % 2 ? 1 : -1) * (40 + i * 10) };
    });
    let arrived = 0;
    let raf = 0;
    let done = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      const ms = now - t0;
      g.clearRect(0, 0, w, h);
      for (let i = 0; i < BALLS; i += 1) {
        const u = (ms - i * BALL_GAP) / BALL_FLIGHT;
        if (u < 0 || u >= 1) continue;
        const e = easeInOut(u);
        const s = starts[i];
        const cx = (s.x + to.x) / 2 + s.bend, cy = Math.min(s.y, to.y) - 60;
        const x = (1 - e) ** 2 * s.x + 2 * (1 - e) * e * cx + e * e * to.x;
        const y = (1 - e) ** 2 * s.y + 2 * (1 - e) * e * cy + e * e * to.y;
        drawEnergySprite(g, x, y, 10 * (1 - 0.35 * e));
      }
      while (arrived < BALLS && ms >= arrived * BALL_GAP + BALL_FLIGHT) {
        cbs.current.onArrive(arrived);
        arrived += 1;
      }
      if (arrived >= BALLS) {
        g.clearRect(0, 0, w, h);
        done = window.setTimeout(() => cbs.current.onDone(), 250);
        return; // the loop stops: nothing left to draw
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(done); };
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
        : burst ? { duration: 0.9, ease: 'easeOut' }
          : phase === 'drop' ? { duration: 0.5 }
            : { duration: 2.4, repeat: Infinity, ease: 'easeInOut' }} />
  );
};

/** One gold ring and a few short sparks from the chest mouth. */
const Pop: React.FC = () => (
  <span className="pointer-events-none absolute left-1/2 block" style={{ top: '58%' }} aria-hidden="true">
    <motion.span className="absolute block rounded-full" style={{ width: 120, height: 120, marginLeft: -60, marginTop: -60, border: `3px solid ${GOLD}` }}
      initial={{ scale: 0.4, opacity: 0.8 }} animate={{ scale: 2.4, opacity: 0 }} transition={{ duration: 0.6, ease: 'easeOut' }} />
    {Array.from({ length: 14 }, (_, i) => {
      const a = (i / 14) * Math.PI * 2 - Math.PI / 2 + (i % 2 ? 0.12 : -0.12);
      const d = 80 + (i % 3) * 22;
      return (
        <motion.span key={i} className="absolute block rounded-full"
          style={{ width: 4, height: 12, marginLeft: -2, marginTop: -6, background: i % 3 ? GOLD : WHITE, rotate: (a * 180) / Math.PI + 90 }}
          initial={{ x: 0, y: 0, opacity: 0, scaleY: 0.4 }}
          animate={{ x: Math.cos(a) * d, y: Math.sin(a) * d, opacity: [0, 1, 0], scaleY: [0.4, 1, 0.3] }}
          transition={{ duration: 0.55, ease: 'easeOut' }} />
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
  const [phase, setPhase] = useState<Phase>(still ? 'ready' : 'drop');
  const [arrived, setArrived] = useState(0);
  const [risen, setRisen] = useState(false);
  const [flyFrom, setFlyFrom] = useState<{ x: number; y: number } | null>(null);
  const nudge = useAnimationControls();
  const orbAt = useRef<HTMLDivElement | null>(null);
  const ready = !!reward;
  const opened = useRef(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => { timers.current.forEach((id) => window.clearTimeout(id)); }, []);

  // the drop: one clean bounce, a 3 px nudge and a thump when it touches down
  useEffect(() => {
    if (still) return;
    const land = window.setTimeout(() => {
      void nudge.start({ y: [0, 3, 0], transition: { duration: 0.18, ease: 'easeOut' } });
      sfx.pop(2);
      setPhase('ready');
    }, LAND_MS);
    const stop = buzz([[LAND_MS, 'medium']]);
    return () => { window.clearTimeout(land); stop(); };
  }, [still, nudge]);

  const open = useCallback(() => {
    if (opened.current || !ready) return;
    opened.current = true;
    if (still) { setRisen(true); setPhase('hover'); onOpened(); return; }
    const later = (ms: number, fn: () => void) => { timers.current.push(window.setTimeout(fn, ms)); };
    setPhase('rattle');
    const feel = ['light', 'medium', 'heavy'] as const;
    [0, 1, 2].forEach((n) => later(SQUASH_MS + n * RATTLE_MS, () => { sfx.drumroll(n); void haptic(feel[n]); }));
    later(POP_MS, () => {
      setPhase('open');
      sfx.blast();
      void haptic('success');
      fireConfetti({ particleCount: 40, angle: 90, spread: 62, startVelocity: 34, gravity: 1.1, ticks: 72, decay: 0.9,
        colors: GRAND_CONFETTI, origin: { x: 0.5, y: 0.55 }, scalar: 0.85, disableForReducedMotion: true });
    });
    later(RISE_MS, () => setRisen(true));
    later(HOVER_MS, () => { setPhase('hover'); onOpened(); });
  }, [ready, still, onOpened]);

  // tap it, or it opens by itself 1.2 s after landing (once the server has answered)
  useEffect(() => {
    if (phase !== 'ready' || !ready) return;
    const id = window.setTimeout(open, still ? 0 : AUTO_MS);
    return () => window.clearTimeout(id);
  }, [phase, ready, open, still]);

  // CLAIM REWARDS: the orb splits into six balls that fly to the counter
  useEffect(() => {
    if (!claim || phase !== 'hover') return;
    if (still) { setArrived(BALLS); setPhase('done'); onClaimed(); return; }
    const box = orbAt.current?.getBoundingClientRect();
    setFlyFrom(box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 });
    setPhase('flying');
  }, [claim, phase, still, onClaimed]);

  const onArrive = (n: number) => { setArrived(n + 1); sfx.orb(n); void haptic(n === BALLS - 1 ? 'success' : 'selection'); };
  const onDone = useCallback(() => { setPhase('done'); onClaimed(); }, [onClaimed]);

  const isOpen = phase === 'open' || phase === 'hover' || phase === 'flying' || phase === 'done';
  const chest = reward?.chest ?? 0;
  const before = reward ? Math.max(0, reward.points - reward.chest - reward.bonus) : 0;
  const shown = before + Math.round((chest * arrived) / BALLS);
  const boost = !!reward && reward.boostUntil > Date.now();
  const gone = phase === 'flying' || phase === 'done';

  // the chest: drop -> breathe -> squash + three growing rattles -> settle open, lower and smaller
  const chestAnim = phase === 'drop' ? { y: 0, scale: 1, rotate: 0, scaleY: 1 }
    : phase === 'ready' ? (still ? { y: 0, scale: 1 } : { y: 0, scale: [1, 1.02, 1], rotate: 0, scaleY: 1 })
      : phase === 'rattle' ? { scaleY: [1, 0.94, 0.94, 1, 1, 1, 1, 1], rotate: [0, 0, 3, -3, 6, -6, 9, 0] }
        : { y: 44, scale: 0.72, rotate: 0, scaleY: 1 };
  const chestTrans = phase === 'drop' ? { type: 'spring' as const, stiffness: 210, damping: 15, mass: 1 }
    : phase === 'ready' ? (still ? { duration: 0 } : { duration: 2.4, repeat: Infinity, ease: 'easeInOut' as const })
      : phase === 'rattle' ? { duration: POP_MS / 1000, times: [0, 0.18, 0.24, 0.36, 0.5, 0.64, 0.82, 1], ease: 'easeInOut' as const }
        : still ? { duration: 0 } : { type: 'spring' as const, stiffness: 220, damping: 22 };

  return (
    <motion.div animate={nudge} className="relative flex w-full flex-1 min-h-0 flex-col items-center" data-testid="grand-chest" data-phase={phase}>
      {/* the Energy counter, top right: untouched until CLAIM REWARDS */}
      {reward && (
        <div {...XP_ANCHOR} className="pointer-events-none fixed flex h-11 items-center" style={{ right: 68, top: 'max(0.75rem, env(safe-area-inset-top))', zIndex: 10 }}>
          <motion.p key={arrived} className="flex items-center gap-1.5 font-display text-xl font-bold tabular-nums" style={{ color: LIME }}
            initial={still || !arrived ? false : { scale: 1.25 }} animate={{ scale: 1 }} transition={POP}>
            <EnergyIcon size={20} />
            {still ? (arrived ? before + chest : before) : <AnimatedNumber value={shown} duration={220} fromZero={false} />}
          </motion.p>
        </div>
      )}

      <p className="text-xs font-bold uppercase tracking-[0.2em] text-center" style={{ color: MUTED }}>{t('GRAND CHEST')}</p>
      <motion.h2 key={isOpen ? 'open' : 'shut'} initial={still ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: 'easeOut' }}
        className="mt-2 font-display text-[28px] font-bold text-center leading-tight" style={{ color: WHITE }}>
        {isOpen ? t('Rewards unlocked') : t('Tap the chest!')}
      </motion.h2>

      <div className="relative mt-2 w-full flex-1 min-h-0" style={{ minHeight: 340 }}
        onClick={phase === 'ready' ? open : undefined} role={phase === 'ready' && ready ? 'button' : undefined}
        aria-label={phase === 'ready' && ready ? t('Open the Grand Chest') : undefined}>
        <Light phase={phase} still={still} />

        {/* the chest, center stage; once open it settles lower so the rewards rise above it */}
        <div className="absolute left-1/2 flex justify-center" style={{ top: '58%', width: 0 }}>
          <motion.div className="shrink-0" style={{ marginTop: -118, originY: 0.9 }}
            initial={still ? false : { y: '-110vh' }}
            animate={chestAnim} transition={chestTrans}>
            <ChestArt size={236} open={isOpen} tier={2} still={still} />
          </motion.div>
        </div>

        {phase === 'open' && (
          <>
            <motion.span className="pointer-events-none fixed inset-0 block" style={{ background: WHITE, zIndex: 30 }} aria-hidden="true"
              initial={{ opacity: 0 }} animate={{ opacity: [0, 0.6, 0] }} transition={{ duration: 0.1, times: [0, 0.4, 1] }} />
            <Pop />
          </>
        )}

        {/* the rewards rise out of the chest, one after the other, and bob */}
        {risen && (
          <div className="absolute inset-x-0 flex items-end justify-center gap-10" style={{ top: '20%' }}>
            <motion.div className="flex flex-col items-center"
              initial={still ? false : { y: 140, opacity: 0, scale: 0.4 }} animate={{ y: 0, opacity: 1, scale: 1 }} transition={RISE}>
              <motion.div ref={orbAt} className="flex h-[104px] w-[104px] items-center justify-center"
                animate={still || gone ? { scale: gone ? 0 : 1, opacity: gone ? 0 : 1 } : { y: [0, -4, 0, 4, 0] }}
                transition={gone ? { duration: 0.2, ease: 'easeIn' } : still ? { duration: 0 } : { duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}>
                <EnergyOrb size={92} />
              </motion.div>
              <p className="mt-2 font-display text-4xl font-bold tabular-nums leading-none" style={{ color: LIME }}>
                +{still ? chest : <AnimatedNumber value={chest} duration={700} />}
              </p>
              <p className="mt-1 text-sm font-semibold" style={{ color: MUTED }}>{t('Energy')}</p>
            </motion.div>
            {boost && (
              <motion.div className="flex flex-col items-center"
                initial={still ? false : { y: 140, opacity: 0, scale: 0.4 }} animate={{ y: 0, opacity: 1, scale: 1 }} transition={{ ...RISE, delay: still ? 0 : 0.18 }}>
                <motion.div className="flex h-[104px] w-[104px] items-center justify-center"
                  animate={still ? undefined : { y: [0, 4, 0, -4, 0] }} transition={still ? undefined : { duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}>
                  <PotionIcon size={92} still={still} />
                </motion.div>
                <p className="mt-2 font-display text-4xl font-bold leading-none" style={{ color: GOLD }}>2x</p>
                <p className="mt-1 text-sm font-semibold" style={{ color: MUTED }}>{t('XP Boost')}</p>
              </motion.div>
            )}
          </div>
        )}
      </div>

      <p className="mt-2 h-5 text-sm text-center" style={{ color: MUTED }}>
        {reward === undefined ? t('Getting your rewards…') : ''}
      </p>

      {phase === 'flying' && flyFrom && <BallFlight from={flyFrom} onArrive={onArrive} onDone={onDone} />}
    </motion.div>
  );
};
