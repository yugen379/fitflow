// avoid-ai-design-ignore: M1 M4 (the energy glow is the owner's own XP art)
// The chest's particles: idle twinkles and the swoosh of a rarity upgrade, and the
// XP energy that bursts out, swirls round the hero orb and streams into the
// counter. Plus the XP burst on the result screen. Canvas only: no library, no files.
import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { drawEnergySprite, paintEnergyOrb } from './EnergyOrb';
import { xpAnchorRect } from './xpAnchor';
import { CLEAR_PX, METER_INSET_PX, clearRoute, textBox, type Box } from './celebrate/clearPath';
import { fxProbe } from './celebrate/fxProbe';

/** Draws in CSS pixels. Return false once nothing moves any more, to stop the loop. */
type Draw = (ctx: CanvasRenderingContext2D, time: number, width: number, height: number, canvas: HTMLCanvasElement) => boolean | void;

const useCanvas = (draw: Draw) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const saved = useRef(draw);
  useLayoutEffect(() => { saved.current = draw; });
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const w = Math.round(width * dpr);
      const h = Math.round(height * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.globalAlpha = 1;
      if (saved.current(ctx, Math.max(0, (now - start) / 1000), width, height, canvas) === false) return;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  return ref;
};

const shape = (ctx: CanvasRenderingContext2D, color: string, points: ReadonlyArray<readonly [number, number]>) => {
  ctx.fillStyle = color;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
};

/** A four-point twinkle. */
const star = (ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) => {
  const n = s * 0.24;
  shape(ctx, color, [[x, y - s], [x + n, y - n], [x + s, y], [x + n, y + n], [x, y + s], [x - n, y + n], [x - s, y], [x - n, y - n]]);
};

const TWINKLES = [
  // none in the top quarter: the chest's name sits just above the box, and nothing twinkles within CLEAR_PX of it
  [0.14, 0.36], [0.86, 0.32], [0.9, 0.55], [0.1, 0.62], [0.2, 0.3],
  [0.74, 0.28], [0.8, 0.8], [0.18, 0.84], [0.05, 0.45], [0.95, 0.4],
] as const;
const SWOOSH = 0.55;

/** Around the closed chest. Each time `level` goes up, a ring whips round it. */
export const ChestTwinkles: React.FC<{ level: number; color: string }> = ({ level, color }) => {
  const ink = useRef(color);
  ink.current = color;
  const wanted = useRef(level);
  useLayoutEffect(() => { wanted.current = level; }, [level]);
  const seen = useRef(0);
  const since = useRef(-10);
  const ref = useCanvas((ctx, time, w, h) => {
    if (wanted.current > seen.current) since.current = time;
    seen.current = wanted.current;

    TWINKLES.forEach(([px, py], i) => {
      const u = (time / 1.7 + i * 0.37) % 1;
      if (u > 0.6) return;
      const k = Math.sin((u / 0.6) * Math.PI);
      ctx.globalAlpha = 0.85 * k;
      star(ctx, px * w, py * h, (4 + (i % 3) * 3) * k, i % 3 ? '#FFFFFF' : ink.current);
    });

    const t = time - since.current;
    if (t < 0 || t >= SWOOSH) return;
    const u = t / SWOOSH;
    const cx = w / 2;
    const cy = h * 0.53;
    const rx = w * 0.4;
    const ry = w * 0.17;
    const head = -Math.PI / 2 + (1 - (1 - u) ** 3) * Math.PI * 2.6;
    const point = (a: number) => {
      const x = Math.cos(a) * rx;
      const y = Math.sin(a) * ry;
      return [cx + x * 0.94 + y * 0.34, cy - x * 0.34 + y * 0.94] as const;
    };
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#FFFFFF';
    for (let ring = 0; ring < 2; ring++) {
      for (let k = 0; k < 16; k++) {
        const a = head + ring * Math.PI - k * 0.13;
        ctx.globalAlpha = (1 - u * u) * (1 - k / 18) * (Math.sin(a) < 0 ? 0.35 : 1);
        ctx.lineWidth = Math.max(1, (ring ? 8 : 15) * (1 - k / 16));
        ctx.beginPath();
        ctx.moveTo(...point(a));
        ctx.lineTo(...point(a - 0.14));
        ctx.stroke();
      }
    }
    const reach = (1 - Math.exp(-4 * t)) / (1 - Math.exp(-4 * SWOOSH));
    ctx.globalAlpha = 1 - u;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.3;
      const d = w * (0.24 + 0.24 * reach) * (1 + (i % 3) * 0.08);
      star(ctx, cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, 5 + (i % 4) * 2, '#FFFFFF');
    }
  });
  return <canvas ref={ref} className="pointer-events-none absolute" style={{ left: '-12%', top: '-12%', width: '124%', height: '124%' }} aria-hidden="true" />;
};

/** Small energy balls that burst out; the first XP_FLIGHTS fly on into the counter. */
const SWARM = 8; // one ball per flight: none are left orbiting after the counter fills
export const XP_FLIGHTS = 8;
const FIRST_LAUNCH = 0.05;
const LAUNCH_GAP = 0.025;
const RISE = 0.7;
const FLY_AT = 1.65;
const FLY_GAP_S = 0.1;
const FLIGHT = 0.45; // the last one lands at 2.8s, before the Continue button
/** A flight that goes round the amount and the headline is longer: it gets this much more time. */
const FLIGHT_ROUND = 0.6;
/** A ball's drawn edge, glow included, in units of the fountain's ball radius (the sprite is 1.33 x the size asked, the biggest ball 1.1). */
const BALL_EDGE = 1.5;
/** The evidence probe's radius for a sprite: the whole painted square's half-side (a 128 px sprite of a 40 px ball), its faintest glow included. */
const SPRITE_EDGE = 1.6;
/** The evidence probe's radius for the hero orb: its sphere and orbiting ribbons. */
const HERO_EDGE = 1.25;
/** The fountain re-reads the layout (its canvas, the floor, the text it keeps clear of) this many frames apart. */
const MEASURE_EVERY = 6;
/** A routed ball runs up the screen this far in from its edge (small by then: about 7 px across its glow). */
const RAIL_PX = 11;
/** The hero's orbiting ribbons calm down once the amount is readable (phone review, 2026-12-13:
 *  the loops kept crossing the chest and its label). They ease from full to this share. */
const CALM_AT = 1.3;
const CALM_FOR = 0.7;
const CALM_RIBBONS = 0.22;
/** The waiting orb's heartbeat: one cycle (s), and how long its ring takes to fade out. */
const PULSE_CYCLE = 1.2;
const PULSE_RING = 0.8;

/**
 * Full screen. The energy bursts out of `floor`, the hero orb rises and hovers
 * there with the small ones swirling round it, then they stream one by one into
 * the XP counter, reporting each arrival. The hero keeps hovering after that.
 */
export const XpFountain: React.FC<{
  floor: React.RefObject<HTMLElement | null>;
  counter: React.RefObject<HTMLElement | null>;
  onArrive: (n: number) => void;
  /** Owner (2026-12-13): the balls hover over the chest until Continue; while true none fly. */
  hold?: boolean;
  /** Seconds between two balls leaving (the quest chest sends them closer together). */
  gap?: number;
  /** The amount and the headline: no ball comes within CLEAR_PX of their text (Codex r8). */
  clear?: ReadonlyArray<React.RefObject<HTMLElement | null>>;
  /** The screen waits for its button (Codex r9): the hero orb beats once a cycle and lets out a soft ring. */
  pulse?: boolean;
  /** The streak tier's accent: the rings and the light on the ground. */
  color: string;
}> = ({ floor, counter, onArrive, hold = false, gap: FLY_GAP = FLY_GAP_S, clear, pulse = false, color }) => {
  const ink = useRef(color);
  ink.current = color;
  const pulsing = useRef(pulse);
  pulsing.current = pulse;
  const pulseFrom = useRef<number | null>(null);
  const arrived = useRef(0);
  const holding = useRef(hold);
  holding.current = hold;
  // When the flights start, in the canvas clock: the old fixed beat, or the moment hold lifts.
  const flyAt = useRef(hold ? Infinity : FLY_AT);
  const targets = useRef<Array<{ x: number; y: number }>>([]);
  const routes = useRef<Array<((u: number) => { x: number; y: number }) | null>>([]);
  const frameN = useRef(0);
  // the layout this canvas last read (MEASURE_EVERY): its box, the floor, and the text to keep clear of in its own space
  const measured = useRef<{ at: number; box: DOMRect; ground: DOMRect | null; boxes: Box[] } | null>(null);
  const ref = useCanvas((ctx, time, w, h, canvas) => {
    if (!holding.current && flyAt.current === Infinity) flyAt.current = time + 0.05;
    const FLY = flyAt.current;
    // Layout is read every MEASURE_EVERY frames, and on any frame a ball takes off (its route is
    // decided then), not on every frame (Codex r10 evidence: the reads forced a style and layout pass
    // per frame while the screen's springs were writing). The text barely moves in 100 ms.
    frameN.current += 1;
    const takeoff = !holding.current && targets.current.length < XP_FLIGHTS && time >= FLY + targets.current.length * FLY_GAP;
    let m = measured.current;
    if (!m || takeoff || frameN.current - m.at >= MEASURE_EVERY) {
      const cb = canvas.getBoundingClientRect();
      const inCanvas: Box[] = [];
      clear?.forEach((c) => { const b = textBox(c.current); if (b) inCanvas.push({ left: b.left - cb.left, right: b.right - cb.left, top: b.top - cb.top, bottom: b.bottom - cb.top }); });
      m = { at: frameN.current, box: cb, ground: floor.current?.getBoundingClientRect() ?? null, boxes: inCanvas };
      measured.current = m;
    }
    // the text the balls stay clear of, in this canvas's own space
    const { box, boxes, ground } = m;
    const fx = ground ? ground.left - box.left : w / 2;
    const fy = ground ? ground.top - box.top : h * 0.62;
    const big = Math.max(36, Math.min(52, w * 0.13));
    const r = Math.max(9, Math.min(15, w * 0.034));
    const jump = Math.min(200, h * 0.22);
    const rest = fy - big * 1.45; // where the hero hovers
    // nothing rises past this line: the lowest text above the hero, and its clear room
    const ceiling = boxes.filter((b) => b.bottom < rest).reduce((y, b) => Math.max(y, b.bottom + CLEAR_PX + r * BALL_EDGE), -Infinity);

    const rise = Math.max(0, Math.min(1, (time - 0.06) / 0.7));
    const eased = 1 - (1 - rise) ** 3;
    const back = 1 + 3 * (rise - 1) ** 3 + 2 * (rise - 1) ** 2;
    const heroY = fy + (rest - fy) * eased + Math.sin(time * 2.2) * big * 0.07 * rise;

    // the light it throws on the ground
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = ink.current;
    ctx.beginPath();
    ctx.ellipse(fx, fy + r * 0.2, big * 1.3 * eased, big * 0.2 * eased, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // the balls hover in a calm, shallow arc round the hero, each bobbing on its own beat
    const swirl = (i: number, at: number) => {
      const a = Math.PI * (1.08 + (0.84 * i) / (SWARM - 1));
      const reach = big * 2.9;
      const bob = big * 0.06;
      // the arc is flattened when the amount sits close above it
      const lift = Math.max(0, Math.min(reach * 0.5, rest - big * 0.1 - bob - ceiling));
      return {
        x: fx + Math.cos(a) * reach,
        y: rest - big * 0.1 + Math.sin(a) * lift + Math.sin(at * 2 + i * 0.9) * bob,
        depth: 1,
      };
    };

    const flightOf = (i: number): number => (routes.current[i] ? FLIGHT_ROUND : FLIGHT);
    const behind: Array<readonly [number, number, number]> = [];
    const front: Array<readonly [number, number, number]> = [];
    const flying: Array<{ x: number; y: number; size: number; alpha: number; i?: number }> = [];
    let kick = 0;
    for (let i = 0; i < SWARM; i += 1) {
      const t = time - (FIRST_LAUNCH + i * LAUNCH_GAP);
      if (t < 0) continue;
      const leaves = FLY + i * FLY_GAP;
      const gone = time - leaves;
      if (i < XP_FLIGHTS && gone >= 0) {
        kick = Math.max(kick, Math.exp(-18 * gone));
        if (targets.current[i] && gone >= flightOf(i)) continue;
        if (!targets.current[i]) {
          // measured as it takes off; a hidden copy of the anchor has no size
          const anchor = xpAnchorRect();
          const to = anchor && anchor.width ? anchor : counter.current?.getBoundingClientRect();
          // the meter's icon end: a ball never lands on the digits
          targets.current[i] = to
            ? { x: to.left - METER_INSET_PX - box.left, y: to.top + to.height / 2 - box.top }
            : { x: w - 40, y: 40 };
          // round the amount and the headline when they are in the way (decided as it takes off)
          // (up the screen's edge and along the meter's own row: the quest's title sits between the headline and the meter)
          routes.current[i] = clearRoute(swirl(i, leaves), targets.current[i], boxes, CLEAR_PX + r * BALL_EDGE, w, 0, RAIL_PX);
        }
        const to = targets.current[i];
        const from = swirl(i, leaves);
        const route = routes.current[i];
        const bendX = from.x + (i % 2 ? 1 : -1) * w * 0.24;
        const bendY = from.y - h * 0.1;
        // three fading echoes make the trail
        for (let k = 3; k >= 0; k -= 1) {
          const u = Math.max(0, gone / (route ? FLIGHT_ROUND : FLIGHT) - k * 0.06);
          const e = u * u * (1.8 - 0.8 * u);
          const p = route ? route(e) : {
            x: (1 - e) ** 2 * from.x + 2 * (1 - e) * e * bendX + e * e * to.x,
            y: (1 - e) ** 2 * from.y + 2 * (1 - e) * e * bendY + e * e * to.y,
          };
          // on a route the ball is down to its small size before it reaches the edge
          const small = route ? 1.1 - 0.7 * Math.min(1, e / 0.3) : 1.1 - 0.55 * e;
          flying.push({ ...p, size: r * small * (1 - k * 0.17), alpha: k ? 0.4 - k * 0.09 : 1, ...(k ? {} : { i }) });
        }
        continue;
      }
      const at = swirl(i, time);
      const u = Math.min(1, t / RISE);
      const out = 1 - (1 - u) ** 3;
      const x = fx + (at.x - fx) * out;
      // its arc tops out under the amount's clear room
      const arc = Math.min(jump * (0.4 + ((i * 7) % 5) / 6), Math.max(0, at.y - ceiling));
      const y = Math.max(ceiling, fy + (at.y - fy) * out - arc * Math.sin(u * Math.PI));
      (at.depth < 0 && u >= 0.5 ? behind : front).push([x, y, r * (0.85 + 0.25 * at.depth)]);
    }

    // the idle heartbeat: once a cycle the orb swells a little and a ring leaves it (never past the clear room under the text)
    let beat = 0;
    if (pulsing.current) {
      if (pulseFrom.current === null) pulseFrom.current = time;
      const ph = (time - pulseFrom.current) % PULSE_CYCLE;
      beat = ph < 0.36 ? Math.sin((ph / 0.36) * Math.PI) : 0;
      const u = ph / PULSE_RING;
      // and never within CLEAR_PX of the text under the orb (the caption)
      const under = boxes.filter((b) => b.top > heroY).reduce((y, b) => Math.min(y, b.top - CLEAR_PX), Infinity);
      const reach = Math.max(0, Math.min(big * 2.6, heroY - ceiling - 2, under - heroY - 2));
      if (u < 1 && reach > big) {
        ctx.globalAlpha = 0.55 * (1 - u) ** 1.5;
        ctx.strokeStyle = ink.current;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(fx, heroY, big + (reach - big) * (1 - (1 - u) ** 3), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    } else pulseFrom.current = null;
    // dev only: what is painted this frame, in viewport px, for the evidence harness
    const probe = fxProbe();
    if (probe) {
      const at = (src: string, x: number, y: number, rad: number, a = 1) => probe({ src, x: x + box.left, y: y + box.top, r: rad, a });
      behind.forEach(([x, y, size]) => at('fountain', x, y, size * SPRITE_EDGE));
      front.forEach(([x, y, size]) => at('fountain', x, y, size * SPRITE_EDGE));
      flying.forEach(({ x, y, size, alpha, i }) => probe({ src: 'flight', x: x + box.left, y: y + box.top, r: size * SPRITE_EDGE, a: alpha, i }));
      if (0 < rise) at('hero', fx, heroY, big * (0.2 + 0.8 * back) * HERO_EDGE);
    }
    behind.forEach(([x, y, size]) => drawEnergySprite(ctx, x, y, size));
    const calm = Math.max(0, Math.min(1, (time - CALM_AT) / CALM_FOR));
    if (0 < rise) paintEnergyOrb(ctx, fx, heroY, big * (0.2 + 0.8 * back) * (1 + 0.07 * kick + 0.09 * beat), time, { charge: 1, ribbons: 1 - (1 - CALM_RIBBONS) * calm * calm * (3 - 2 * calm) });
    front.forEach(([x, y, size]) => drawEnergySprite(ctx, x, y, size));
    flying.forEach(({ x, y, size, alpha }) => {
      ctx.globalAlpha = alpha;
      drawEnergySprite(ctx, x, y, size);
    });
    ctx.globalAlpha = 1;

    ctx.lineWidth = 2;
    for (let i = 0; i < XP_FLIGHTS; i += 1) {
      const q = (time - (FLY + i * FLY_GAP + flightOf(i))) / 0.24;
      const to = targets.current[i];
      if (!to || q < 0 || q >= 1) continue;
      ctx.globalAlpha = 1 - q;
      ctx.strokeStyle = ink.current;
      ctx.beginPath();
      // a small ring at the icon end, clear of the digits
      ctx.arc(to.x, to.y, 4 + 7 * (1 - (1 - q) ** 3), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    while (arrived.current < XP_FLIGHTS && time >= FLY + arrived.current * FLY_GAP + flightOf(arrived.current)) {
      onArrive(arrived.current);
      arrived.current += 1;
    }
  });
  return <canvas ref={ref} className="pointer-events-none fixed inset-0 h-full w-full" style={{ zIndex: 20 }} aria-hidden="true" />;
};

/** XP landing on the result: energy rushes in, pops into a ring and scatters. */
export const XpBurst: React.FC<{ className?: string; color: string }> = ({ className, color }) => {
  const HIT = 0.57;
  const inbound = useRef(Array.from({ length: 14 }, (_, i) => ({
    angle: (i / 14) * Math.PI * 2 + Math.random() * 0.4 - 0.2, far: 210 + Math.random() * 75, late: (i % 5) * 0.033,
  })));
  const ref = useCanvas((ctx, time, w, h) => {
    ctx.scale(w / 600, h / 600); // drawn on a 600 x 600 stage
    const c = 300;
    if (time < HIT) {
      inbound.current.forEach((p, i) => {
        const u = Math.max(0, Math.min(1, (time - p.late) / (HIT - p.late)));
        if (!u) return;
        const left = p.far * (1 - u ** 3);
        const bend = Math.sin(u * Math.PI) * 70;
        ctx.globalAlpha = Math.min(1, u * 4);
        drawEnergySprite(ctx, c + Math.cos(p.angle) * left - Math.sin(p.angle) * bend,
          c + Math.sin(p.angle) * left + Math.cos(p.angle) * bend, 17 + (i % 4) * 3);
      });
      return;
    }
    const t = time - HIT;
    if (t >= 0.5) return false;
    const out = 1 - t / 0.5;
    ctx.globalAlpha = out;
    ctx.lineWidth = 10;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(c, c, 15 + 225 * (1 - out ** 3), 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.2;
      const d = ((1 - Math.exp(-5 * t)) / 5) * (700 + (i % 3) * 160);
      drawEnergySprite(ctx, c + Math.cos(a) * d, c + Math.sin(a) * d + 300 * t * t, 10 + (i % 3) * 3);
    }
  });
  return (
    <div className={className}>
      <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" />
    </div>
  );
};
