// The streak catching fire: the emblem sits grey and unlit, is pressed flat, a
// ribbon of its own colours whips round it, then it ignites upward in colour.
// DOM layers move by transform and opacity; the ribbon and flecks are a canvas.
import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { FittyTier } from './fittyTier';
import { TIER_EMBLEM, TIER_INK, TIER_SPARK } from './tierArt';
import { LivingEmblem } from './TierFx';
import { physIn } from './celebrate/motionKit';

/** When the emblem lights up, in ms from the screen opening. */
export const IGNITE_AT = 600;
const RIBBON_AT = 620;

const SIZE = 250;
const PAD = 45;
const FIELD = SIZE + PAD * 2;

// entrance, hold, press flat, hold, shoot up, settle
const BEAT_MS = 1750;
const TIMES = [0, 200, 480, 660, IGNITE_AT, 1290, 1440, 1590, BEAT_MS].map((ms) => ms / BEAT_MS);
const SQUASH = {
  opacity: [0, 1, 1, 1, 1, 1, 1, 1, 1],
  scaleX: [0.6, 1, 1, 1.42, 1.5, 0.74, 1.14, 0.97, 1],
  scaleY: [0.6, 1, 1, 0.36, 0.3, 1.34, 0.87, 1.05, 1],
  y: [30, 0, 0, 0, 0, -26, 4, -3, 0],
};
// the colour floods up from the base: the window rises while its content stays put
const FLOOD = { duration: 0.26, ease: [0.22, 1, 0.36, 1] } as const;

/**
 * The unlit flame is FULLY grey and dim (audit item 44): Duolingo's extend starts on a grey flame that bursts
 * into colour. The old grayscale(0.55) still read as a muted tier colour on a recording.
 */
export const UNLIT = 'grayscale(1) brightness(0.55)';

const TAIL = 0.5;

/** Where the ribbon's head is at s (0..1): a tightening spiral into the base. */
const path = (s: number, phase: number): [number, number] => {
  const a = -Math.PI / 2 + phase * (1 - s) + s * Math.PI * 3;
  return [FIELD / 2 + Math.cos(a) * (150 - 90 * s), 110 + 130 * s + Math.sin(a) * (62 - 30 * s)];
};

const ribbon = (ctx: CanvasRenderingContext2D, head: number, phase: number, width: number, color: string): void => {
  const from = Math.max(0, head - TAIL);
  const to = Math.min(1, head);
  if (to - from < 0.02) return;
  const left: Array<[number, number]> = [];
  const right: Array<[number, number]> = [];
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const s = from + ((to - from) * i) / steps;
    const [x, y] = path(s, phase);
    const [x2, y2] = path(s + 0.004, phase);
    const length = Math.hypot(x2 - x, y2 - y) || 1;
    // thin at the tail, fat just behind the head, closed to a point at the tip
    const along = i / steps;
    const half = (width / 2) * Math.pow(along, 0.8) * Math.min(1, (1 - along) * 7 + 0.15);
    const nx = (-(y2 - y) / length) * half;
    const ny = ((x2 - x) / length) * half;
    left.push([x + nx, y + ny]);
    right.push([x - nx, y - ny]);
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  left.concat(right.reverse()).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
};

const IgnitionFx: React.FC<{ colors: readonly string[] }> = ({ colors }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = FIELD * scale;
    canvas.height = FIELD * scale;
    // Duolingo's ignite throws SQUARE sparks: 32 small squares that tumble as they fly, all gone by 0.9 s
    const flecks = Array.from({ length: 32 }, (_, i) => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.7;
      const speed = 170 + Math.random() * 260;
      return { vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: 0.45 + Math.random() * 0.45, w: 5 + Math.random() * 5, spin: (Math.random() - 0.5) * 18, color: colors[i % colors.length] };
    });
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const ms = now - start;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, FIELD, FIELD);
      const k = (ms - RIBBON_AT) / (IGNITE_AT - RIBBON_AT);
      if (k > 0 && k < 1.3) {
        const head = k * 1.2;
        ribbon(ctx, head, 0, 28, colors[0]);
        ribbon(ctx, head, 0, 11, colors[1]);
        ribbon(ctx, head - 0.18, Math.PI, 14, colors[1]);
      }
      const t = (ms - IGNITE_AT) / 1000;
      if (t > 0) {
        flecks.forEach((p) => {
          if (t >= p.life) return;
          const x = FIELD / 2 + p.vx * t;
          const y = PAD + SIZE * 0.55 + p.vy * t + 330 * t * t;
          const size = p.w * (1 - 0.5 * (t / p.life));
          ctx.globalAlpha = 1 - t / p.life;
          ctx.fillStyle = p.color;
          ctx.setTransform(scale, 0, 0, scale, 0, 0);
          ctx.translate(x, y);
          ctx.rotate(p.spin * t);
          ctx.fillRect(-size / 2, -size / 2, size, size);
        });
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        ctx.globalAlpha = 1;
      }
      if (t < 1) frame = requestAnimationFrame(draw);
      else ctx.clearRect(0, 0, FIELD, FIELD);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [colors]);
  return <canvas ref={ref} className="pointer-events-none absolute" style={{ left: -PAD, top: -PAD, width: FIELD, height: FIELD }} aria-hidden="true" />;
};

/**
 * `from` is yesterday's tier and `to` today's: crossing 7, 14 or 30 presses the
 * old emblem flat and ignites the new one.
 */
export const IgnitionEmblem: React.FC<{ from: FittyTier; to: FittyTier; lit: boolean; calm: boolean; halo?: boolean }> = ({ from, to, lit, calm, halo = false }) => {
  const evolved = from !== to;
  return (
    <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }} data-testid="ignition-emblem" data-lit={lit} data-halo={halo}>
      {/* A Perfect Week's halo: a soft ring of the tier's own colour that stays behind the flame for the
          rest of that week (perfectWeekHalo). It comes up with the colour, never on the grey flame. */}
      {halo && (
        <motion.span aria-hidden="true" data-testid="perfect-halo" className="pointer-events-none absolute rounded-full"
          style={{ inset: '-6%', border: `4px solid ${TIER_INK[to]}`, boxShadow: `0 0 28px 4px ${TIER_INK[to]}66, inset 0 0 22px 2px ${TIER_INK[to]}44` }}
          initial={calm ? false : { opacity: 0, scale: 0.85 }} animate={{ opacity: lit ? 0.9 : 0, scale: lit ? 1 : 0.85 }}
          transition={calm ? { duration: 0 } : { duration: 0.3, ease: 'easeOut' }} />
      )}
      {lit && !calm && (
        <motion.span initial={{ scale: 0.35, opacity: 1 }} animate={{ scale: 1.35, opacity: 0 }} transition={{ duration: 0.55, ease: 'easeOut' }}
          className="absolute inset-0 rounded-full" style={{ border: `3px solid ${TIER_INK[to]}`, willChange: 'transform, opacity' }} />
      )}
      {lit && !calm && evolved && (
        <motion.span initial={{ scale: 0.2, opacity: 0 }} animate={{ scale: 2.2, opacity: [0, 0.9, 0] }} transition={{ duration: 0.7, delay: 0.35, ease: 'easeOut' }}
          className="absolute inset-0 rounded-full" style={{ border: `6px solid ${TIER_INK[to]}`, willChange: 'transform, opacity' }} />
      )}
      {/* the rings and the squash move on their own layers (perf): drawn by JS into the stage's layer they
          re-rastered it every frame on the phone's GPU */}
      <motion.div className="absolute inset-0" style={{ originX: 0.5, originY: 0.9, willChange: 'transform, opacity' }}
        initial={calm ? false : { opacity: 0, scaleX: 0.6, scaleY: 0.6, y: 30 }}
        animate={calm ? { opacity: 1, scaleX: 1, scaleY: 1, y: 0 } : SQUASH}
        transition={{ duration: BEAT_MS / 1000, times: TIMES, ease: 'easeInOut' }}>
        {!calm && (
          <motion.img src={TIER_EMBLEM[from]} alt="" className="absolute object-contain"
            style={{ left: '4%', top: '2%', width: '92%', height: '96%', filter: UNLIT }}
            animate={{ opacity: lit ? 0 : 1 }} transition={{ delay: lit ? 0.22 : 0, duration: 0.12 }} />
        )}
        <motion.div className="absolute inset-0 overflow-hidden"
          initial={{ y: calm ? '0%' : '100%' }} animate={{ y: lit ? '0%' : '100%' }} transition={FLOOD}>
          <motion.div className="h-full" initial={{ y: calm ? '0%' : '-100%' }} animate={{ y: lit ? '0%' : '-100%' }} transition={FLOOD}>
            <LivingEmblem src={TIER_EMBLEM[to]} size={SIZE} />
          </motion.div>
        </motion.div>
      </motion.div>
      {!calm && <IgnitionFx colors={TIER_SPARK[to]} />}
    </div>
  );
};

/** Yesterday's number in grey; on ignition the digits that change slide up. */
export const RollingNumber: React.FC<{ value: number; lit: boolean; ink: string; from?: number; delay?: number }> = ({ value, lit, ink, from, delay = 0.08 }) => {
  const next = String(value);
  const prev = String(from ?? Math.max(0, value - 1)).padStart(next.length, ' ');
  const grey = '#A1A1A6';
  // Codex r9: one value per frame. A changed digit leaves upward and only then does the new one
  // come up into its place (mode="wait"): a frame never shows two half digits stacked.
  return (
    <>
      <span className="sr-only">{lit ? value : prev.trim()}</span>
      <span aria-hidden="true" data-testid="odometer-flip" className="flex justify-center overflow-hidden tabular-nums" style={{ height: '1.08em', lineHeight: '1.08em' }}>
        {next.split('').map((digit, i) => (prev[i] === digit ? (
          <span key={i} style={{ color: lit ? ink : grey }}>{digit}</span>
        ) : (
          <span key={i} className="relative inline-block" style={{ height: '1.08em' }}>
            <span className="invisible">{digit}</span>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={lit ? 'now' : 'was'} className="absolute inset-0 text-center"
                style={{ color: lit ? ink : grey }}
                initial={{ y: '70%', opacity: 0 }} animate={{ y: '0%', opacity: 1 }}
                exit={{ y: '-70%', opacity: 0, transition: { duration: 0.09, ease: physIn, delay: delay + i * 0.045 } }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}>
                {lit ? digit : prev[i].trim()}
              </motion.span>
            </AnimatePresence>
          </span>
        )))}
      </span>
    </>
  );
};
