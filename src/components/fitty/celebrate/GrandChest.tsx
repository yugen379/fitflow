// Grand Screen 2 (owner spec, 2026-12-13): the Mega Chest.
//   drop from the top, heavy bounce + screen shake -> pulses with light rays ->
//   tap (or auto after 1 s) -> three rattles on a rising drumroll -> the lid
//   blasts off in confetti and light beams -> +N green Energy balls and the 2x XP
//   potion float out and HOVER (the counter does not move yet) -> CLAIM REWARDS
//   -> the balls fly into the top-right Energy counter, which rolls up -> next.
// Every number on it is what the server paid (claimTrifecta); nothing is invented.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useAnimationControls } from 'motion/react';
import { fireConfetti } from './confettiWorker';
import { t } from '../../../i18n/i18n';
import { buzz, haptic } from '../../../lib/haptics';
import { AnimatedNumber } from '../../AnimatedNumber';
import { ChestArt } from '../ChestArt';
import { drawEnergySprite, EnergyIcon, EnergyOrb, paintEnergyOrb } from '../EnergyOrb';
import { XP_ANCHOR, xpAnchorRect } from '../xpAnchor';
import { sfx } from '../winSfx';
import { Potion } from './BoostScreen';

// avoid-ai-design-ignore: M1 M4 (heavy bounce, shake and staggered reveal are the owner's brief)

const LIME = '#CCFF00';
const GOLD = '#FFD700';
const WHITE = '#FFFFFF';
const POP = { type: 'spring', stiffness: 420, damping: 17, mass: 0.8 } as const;
export const GRAND_CONFETTI = [LIME, '#9DFF00', GOLD, '#FFFFFF'];

export interface TrifectaReward { chest: number; bonus: number; points: number; boostUntil: number }

const DROP_MS = 650;     // the chest lands (shake + thump)
const AUTO_MS = 1000;    // waits this long for a tap, then opens by itself
const RATTLE_GAP = 330;  // three rattles
const BLAST_MS = RATTLE_GAP * 3 + 40;
const HOVER_MS = BLAST_MS + 650;
const FLIGHTS = 8;
const FLY_GAP = 0.09;
const FLIGHT = 0.5;

type Phase = 'drop' | 'ready' | 'rattle' | 'blast' | 'hover' | 'flying' | 'done';

/**
 * The energy balls: they burst out of `from`, then circle a big orb and hover
 * there for as long as it takes. Only when `fly` turns true do they stream into
 * the counter, reporting each arrival, and the big orb shrinks away.
 */
const HoverThenFly: React.FC<{ from: React.RefObject<HTMLElement | null>; fly: boolean; onArrive: (n: number) => void; onDone: () => void }> = ({ from, fly, onArrive, onDone }) => {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const flyAt = useRef<number | null>(null);
  const flyNow = useRef(fly);
  flyNow.current = fly;
  const cbs = useRef({ onArrive, onDone });
  cbs.current = { onArrive, onDone };
  useEffect(() => {
    const c = canvas.current;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    let raf = 0;
    const start = performance.now();
    const targets: Array<{ x: number; y: number }> = [];
    let arrived = 0;
    let finished = false;
    // The chest's position is read every 200 ms, not every frame: a layout read each
    // frame forced a style recalc while the chest shook (perf, 2026-12-13).
    let box: DOMRect | undefined;
    let boxAt = -1;
    const frame = (now: number) => {
      const time = (now - start) / 1000;
      const dpr = Math.min(2, window.devicePixelRatio || 1); // a 3x full-screen canvas costs more than it shows
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      if (now - boxAt > 200) { box = from.current?.getBoundingClientRect(); boxAt = now; }
      const cx = box ? box.left + box.width / 2 : w / 2;
      const cy = box ? box.top + box.height / 2 : h / 2;
      if (flyNow.current && flyAt.current === null) flyAt.current = time;
      const since = flyAt.current === null ? -1 : time - flyAt.current;
      const out = Math.min(1, time / 0.55);
      const ease = 1 - (1 - out) ** 3;
      const big = 34;
      // the big orb hovers, then shrinks once the last ball has left
      const heroScale = since < 0 ? ease : Math.max(0, 1 - Math.max(0, since - FLY_GAP * FLIGHTS) / 0.3);
      if (0 < heroScale) paintEnergyOrb(g, cx, cy + Math.sin(time * 2.2) * 4, big * heroScale, time, { charge: 1 });
      for (let i = 0; i < FLIGHTS; i += 1) {
        const a = (i / FLIGHTS) * Math.PI * 2 + time * 1.9;
        const orbit = big * (1.9 + (i % 3) * 0.25) * ease;
        const hx = cx + Math.cos(a) * orbit;
        const hy = cy + Math.sin(a) * orbit * 0.45;
        const leave = since - i * FLY_GAP;
        if (leave < 0) { drawEnergySprite(g, hx, hy, 11); continue; }
        if (leave >= FLIGHT) continue;
        if (!targets[i]) {
          const r = xpAnchorRect();
          targets[i] = r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: w - 60, y: 32 };
        }
        const to = targets[i];
        const u = leave / FLIGHT;
        const e = u * u * (1.8 - 0.8 * u);
        const bx = hx + (i % 2 ? 1 : -1) * w * 0.2, by = hy - h * 0.12;
        const x = (1 - e) ** 2 * hx + 2 * (1 - e) * e * bx + e * e * to.x;
        const y = (1 - e) ** 2 * hy + 2 * (1 - e) * e * by + e * e * to.y;
        drawEnergySprite(g, x, y, 11 * (1.1 - 0.45 * e));
      }
      while (since >= 0 && arrived < FLIGHTS && since >= arrived * FLY_GAP + FLIGHT) {
        cbs.current.onArrive(arrived);
        arrived += 1;
      }
      if (!finished && arrived >= FLIGHTS && since >= FLIGHTS * FLY_GAP + FLIGHT + 0.3) {
        finished = true;
        g.clearRect(0, 0, w, h);
        cbs.current.onDone();
        return; // nothing left to draw: the loop stops instead of painting an empty canvas
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [from]);
  return <canvas ref={canvas} className="pointer-events-none fixed inset-0 h-full w-full" style={{ zIndex: 20 }} aria-hidden="true" />;
};

/** Slowly turning gold light rays behind the chest. */
const Rays: React.FC<{ strong: boolean }> = ({ strong }) => (
  <motion.div className="pointer-events-none absolute left-1/2 top-1/2 block rounded-full" aria-hidden="true"
    style={{ width: '150%', aspectRatio: '1 / 1', translateX: '-50%', translateY: '-50%',
      background: `repeating-conic-gradient(from 0deg, rgba(255,215,0,${strong ? 0.32 : 0.16}) 0deg 9deg, transparent 9deg 30deg)`,
      maskImage: 'radial-gradient(closest-side, #000 25%, transparent)', WebkitMaskImage: 'radial-gradient(closest-side, #000 25%, transparent)' }}
    animate={{ rotate: 360 }} transition={{ duration: 14, repeat: Infinity, ease: 'linear' }} />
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
  const shake = useAnimationControls();
  const orbAt = useRef<HTMLDivElement | null>(null);
  const ready = !!reward;
  const opened = useRef(false);

  // the drop: heavy landing, the screen shakes
  useEffect(() => {
    if (still) return;
    const land = window.setTimeout(() => {
      void shake.start({ x: [0, -10, 9, -6, 4, 0], y: [0, 8, -5, 3, 0], transition: { duration: 0.42 } });
      sfx.shake();
      setPhase('ready');
    }, DROP_MS);
    const stop = buzz([[DROP_MS, 'heavy'], [DROP_MS + 90, 'heavy']]);
    return () => { window.clearTimeout(land); stop(); };
  }, [still, shake]);

  const open = useCallback(() => {
    if (opened.current || !ready) return;
    opened.current = true;
    if (still) { setPhase('hover'); onOpened(); return; }
    setPhase('rattle');
    [0, 1, 2].forEach((n) => window.setTimeout(() => {
      sfx.drumroll(n);
      void haptic('heavy');
      void shake.start({ x: [0, -4 - n * 3, 4 + n * 3, -3, 0], transition: { duration: 0.2 } });
    }, n * RATTLE_GAP));
    window.setTimeout(() => {
      setPhase('blast');
      sfx.blast();
      void haptic('success');
      const burst = (x: number, angle: number) => fireConfetti({ particleCount: 80, angle, spread: 70, startVelocity: 58, gravity: 1, ticks: 220,
        colors: GRAND_CONFETTI, origin: { x, y: 0.55 }, scalar: 1.05, disableForReducedMotion: true });
      burst(0.5, 90); window.setTimeout(() => { burst(0.2, 65); burst(0.8, 115); }, 160);
    }, BLAST_MS);
    window.setTimeout(() => { setPhase('hover'); onOpened(); }, HOVER_MS);
  }, [ready, still, shake, onOpened]);

  // tap it, or it opens by itself a second after it lands (once the server has answered)
  useEffect(() => {
    if (phase !== 'ready' || !ready) return;
    const id = window.setTimeout(open, still ? 0 : AUTO_MS);
    return () => window.clearTimeout(id);
  }, [phase, ready, open, still]);

  useEffect(() => {
    if (!claim || phase !== 'hover') return;
    if (still) { setArrived(FLIGHTS); setPhase('done'); onClaimed(); return; }
    setPhase('flying');
  }, [claim, phase, still, onClaimed]);

  const onArrive = (n: number) => { setArrived(n + 1); sfx.orb(n); void haptic(n === FLIGHTS - 1 ? 'success' : 'selection'); };
  const onDone = useCallback(() => { setPhase('done'); onClaimed(); }, [onClaimed]);

  const out = phase === 'hover' || phase === 'flying' || phase === 'done';
  const chest = reward?.chest ?? 0;
  const before = reward ? Math.max(0, reward.points - reward.chest - reward.bonus) : 0;
  const shown = before + Math.round((chest * arrived) / FLIGHTS);
  const boost = !!reward && reward.boostUntil > Date.now();

  return (
    <motion.div animate={shake} className="relative flex w-full flex-1 min-h-0 flex-col items-center justify-center" data-testid="grand-chest" data-phase={phase}>
      {/* the Energy counter, top right: untouched until CLAIM REWARDS */}
      {reward && (
        <div {...XP_ANCHOR} className="pointer-events-none fixed flex h-11 items-center" style={{ right: 68, top: 'max(0.75rem, env(safe-area-inset-top))', zIndex: 10 }}>
          <motion.p key={arrived} className="flex items-center gap-1.5 font-display text-xl font-bold tabular-nums" style={{ color: LIME }}
            initial={still || !arrived ? false : { scale: 1.35 }} animate={{ scale: 1 }} transition={POP}>
            <EnergyIcon size={20} />
            {still ? (arrived ? before + chest : before) : <AnimatedNumber value={shown} duration={250} fromZero={false} />}
          </motion.p>
        </div>
      )}

      <motion.h2 initial={still ? false : { opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}
        className="font-display text-3xl font-extrabold text-center" style={{ color: GOLD }}>
        {out ? t('Grand Chest opened!') : t('Grand Chest')}
      </motion.h2>

      <div className="relative mt-4 flex items-center justify-center" style={{ width: 'min(88vw, 340px, 44dvh)', aspectRatio: '1 / 1' }}
        onClick={phase === 'ready' ? open : undefined} role={phase === 'ready' && ready ? 'button' : undefined}
        aria-label={phase === 'ready' && ready ? t('Open the Grand Chest') : undefined}>
        {!still && <Rays strong={phase === 'ready' || phase === 'blast'} />}
        {!out && (
          <motion.div style={{ originY: 0.85 }}
            initial={still ? false : { y: '-120vh', scale: 1.15 }}
            animate={phase === 'drop' ? { y: 0, scale: 1 }
              : phase === 'ready' && !still ? { scale: [1, 1.06, 1] }
                : phase === 'rattle' ? { rotate: [0, -7, 7, -9, 9, -11, 11, 0], scale: 1.08 }
                  : { scale: 1 }}
            transition={phase === 'drop' ? { type: 'spring', stiffness: 520, damping: 14, mass: 1.6 }
              : phase === 'ready' ? { duration: 1, repeat: Infinity, ease: 'easeInOut' }
                : phase === 'rattle' ? { duration: (RATTLE_GAP * 3) / 1000 } : { duration: 0.2 }}>
            <ChestArt size={260} open={phase === 'blast'} tier={2} fling={!still} still={still} />
          </motion.div>
        )}

        {/* the blast: white light and gold beams */}
        {phase === 'blast' && (
          <>
            <motion.span className="pointer-events-none fixed inset-0 block" style={{ background: WHITE, zIndex: 30 }} aria-hidden="true"
              initial={{ opacity: 0 }} animate={{ opacity: [0, 0.95, 0] }} transition={{ duration: 0.6, times: [0, 0.25, 1] }} />
            {[-40, -18, 0, 18, 40].map((a) => (
              <motion.span key={a} className="pointer-events-none absolute left-1/2 top-1/2 block origin-bottom" aria-hidden="true"
                style={{ width: 18, height: '120%', marginLeft: -9, marginTop: '-120%', rotate: a, background: `linear-gradient(to top, ${GOLD}, transparent)` }}
                initial={{ scaleY: 0, opacity: 1 }} animate={{ scaleY: 1, opacity: 0 }} transition={{ duration: 0.65, ease: 'easeOut' }} />
            ))}
          </>
        )}

        {/* the rewards, side by side, hovering */}
        {out && (
          <div className="flex w-full items-end justify-center gap-6">
            <motion.div className="flex flex-col items-center" initial={still ? false : { y: 60, opacity: 0, scale: 0.5 }} animate={{ y: 0, opacity: 1, scale: 1 }} transition={POP}>
              <div ref={orbAt} className="flex h-[120px] w-[120px] items-center justify-center">
                {still && phase !== 'done' && <EnergyOrb size={90} />}
              </div>
              <p className="mt-2 font-display text-4xl font-extrabold tabular-nums leading-none" style={{ color: LIME }}>+{chest}</p>
              <p className="mt-1 text-sm font-bold" style={{ color: WHITE }}>{t('Energy')}</p>
            </motion.div>
            {boost && (
              <motion.div className="flex flex-col items-center" initial={still ? false : { y: 60, opacity: 0, scale: 0.5 }} animate={{ y: 0, opacity: 1, scale: 1 }} transition={{ ...POP, delay: still ? 0 : 0.12 }}>
                <motion.div className="flex h-[120px] w-[120px] items-center justify-center"
                  animate={still ? undefined : { y: [0, -8, 0] }} transition={still ? undefined : { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}>
                  <Potion size={104} still={still} />
                </motion.div>
                <p className="mt-2 font-display text-4xl font-extrabold leading-none" style={{ color: GOLD }}>2x</p>
                <p className="mt-1 text-sm font-bold" style={{ color: WHITE }}>{t('XP Boost')}</p>
              </motion.div>
            )}
          </div>
        )}
      </div>

      <p className="mt-4 h-5 text-sm font-bold text-center" style={{ color: WHITE }}>
        {reward === undefined ? t('Getting your rewards…') : phase === 'ready' ? t('Tap the chest!') : ''}
      </p>

      {out && !still && <HoverThenFly from={orbAt} fly={phase === 'flying'} onArrive={onArrive} onDone={onDone} />}
    </motion.div>
  );
};
