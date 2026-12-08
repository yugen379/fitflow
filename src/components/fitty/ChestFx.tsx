// The chest's particles: idle twinkles and the swoosh of a rarity upgrade, and the
// green XP crystals that fountain into a pile and then fly into the counter. Plus
// the XP burst on the result screen. Canvas only: no library, no files.
import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { xpAnchorRect } from './xpAnchor';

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

const crystal = (ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) =>
  shape(ctx, color, [[x, y - s * 1.5], [x + s * 0.75, y - s * 0.2], [x, y + s * 1.2], [x - s * 0.75, y - s * 0.2]]);

/** A four-point twinkle. */
const star = (ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) => {
  const n = s * 0.24;
  shape(ctx, color, [[x, y - s], [x + n, y - n], [x + s, y], [x + n, y + n], [x, y + s], [x - n, y + n], [x - s, y], [x - n, y - n]]);
};

/** One XP: a faceted green orb. */
const orb = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, turn: number) => {
  const p = Array.from({ length: 6 }, (_, i) => {
    const a = turn + (i / 6) * Math.PI * 2 - Math.PI / 2;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r] as const;
  });
  shape(ctx, '#8CCB00', p);
  shape(ctx, '#CCFF00', [p[5], p[0], p[1], [x, y]]);
  shape(ctx, '#5C8A00', [p[2], p[3], p[4], [x, y]]);
  shape(ctx, '#F4FFC2', [[x - r * 0.46, y - r * 0.28], [x - r * 0.08, y - r * 0.56], [x - r * 0.04, y - r * 0.22]]);
};

const TWINKLES = [
  [0.14, 0.28], [0.84, 0.2], [0.9, 0.55], [0.1, 0.62], [0.24, 0.12],
  [0.7, 0.1], [0.8, 0.8], [0.18, 0.84], [0.05, 0.45], [0.95, 0.36],
] as const;
const SWOOSH = 0.55;

/** Around the closed chest. Each time `level` goes up, a ring whips round it. */
export const ChestTwinkles: React.FC<{ level: number }> = ({ level }) => {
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
      star(ctx, px * w, py * h, (4 + (i % 3) * 3) * k, i % 3 ? '#FFFFFF' : '#CCFF00');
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

// The pile, bottom row first: x in orb radii, row number. The last ones are on top.
const PILE = [
  [-3.4, 0], [-1.7, 0], [0, 0], [1.7, 0], [3.4, 0],
  [-2.5, 1], [-0.8, 1], [0.9, 1], [2.55, 1],
  [-1.65, 2], [0.05, 2], [1.7, 2],
  [-0.8, 3], [0.85, 3],
] as const;
/** How many of the pile fly on into the counter; the rest stay. */
export const XP_FLIGHTS = 8;
const FIRST_LAUNCH = 0.08;
const LAUNCH_GAP = 0.055;
const RISE = 0.7;
const FLY_AT = 1.65;
const FLY_GAP = 0.1;
const FLIGHT = 0.45;

/**
 * Full screen. The crystals shoot up one by one, settle into a pile on `floor`,
 * then the top ones arc into the XP counter, reporting each arrival.
 */
export const XpFountain: React.FC<{
  floor: React.RefObject<HTMLElement | null>;
  counter: React.RefObject<HTMLElement | null>;
  onArrive: (n: number) => void;
}> = ({ floor, counter, onArrive }) => {
  const arrived = useRef(0);
  const targets = useRef<Array<{ x: number; y: number }>>([]);
  const ref = useCanvas((ctx, time, w, h, canvas) => {
    const box = canvas.getBoundingClientRect();
    const ground = floor.current?.getBoundingClientRect();
    const fx = ground ? ground.left - box.left : w / 2;
    const fy = ground ? ground.top - box.top : h * 0.62;
    const r = Math.max(13, Math.min(22, w * 0.052));
    const jump = Math.min(240, h * 0.28);

    // the shadow grows with the pile and gives a little under each landing
    let landed = 0;
    let thump = 0;
    PILE.forEach((_, i) => {
      const since = time - (FIRST_LAUNCH + i * LAUNCH_GAP + RISE);
      if (since < 0) return;
      landed += 1;
      thump = Math.max(thump, Math.exp(-14 * since));
    });
    const wide = r * (1.6 + (landed / PILE.length) * 3.4) * (1 + thump * 0.08);
    ctx.fillStyle = 'rgba(204,255,0,0.14)';
    ctx.beginPath();
    ctx.ellipse(fx, fy + r * 0.2, wide, wide * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();

    const flying: Array<readonly [number, number, number, number]> = [];
    PILE.forEach(([col, row], i) => {
      const t = time - (FIRST_LAUNCH + i * LAUNCH_GAP);
      if (t < 0) return;
      const slotX = fx + col * r;
      const slotY = fy - r * (0.85 + row * 1.4);
      const lean = ((i * 7) % 5 - 2) * 0.13;
      const n = PILE.length - 1 - i; // flight number: the top of the pile leaves first
      const gone = time - (FLY_AT + n * FLY_GAP);
      if (n < XP_FLIGHTS && gone >= 0) {
        if (gone >= FLIGHT) return;
        if (!targets.current[n]) {
          // measured as it takes off; a hidden copy of the anchor has no size
          const anchor = xpAnchorRect();
          const to = anchor && anchor.width ? anchor : counter.current?.getBoundingClientRect();
          targets.current[n] = to
            ? { x: to.left + to.width / 2 - box.left, y: to.top + to.height / 2 - box.top }
            : { x: w - 40, y: 40 };
        }
        const to = targets.current[n];
        const u = gone / FLIGHT;
        const e = u * u * (1.8 - 0.8 * u);
        const bendX = slotX + (n % 2 ? 1 : -1) * w * 0.26;
        const bendY = slotY - h * 0.1;
        flying.push([
          (1 - e) ** 2 * slotX + 2 * (1 - e) * e * bendX + e * e * to.x,
          (1 - e) ** 2 * slotY + 2 * (1 - e) * e * bendY + e * e * to.y,
          r * (1 - 0.45 * e), lean + u * 5,
        ]);
        return;
      }
      if (t < RISE) {
        const u = t / RISE;
        orb(ctx, fx + (slotX - fx) * u, fy + (slotY - fy) * u - jump * 4 * u * (1 - u), r, lean + (1 - u) * 4);
        return;
      }
      const rest = t - RISE;
      const bounce = rest < 0.4 ? Math.abs(Math.sin(rest * Math.PI * 5)) * r * 0.7 * Math.exp(-9 * rest) : 0;
      orb(ctx, slotX, slotY - bounce, r, lean);
    });
    flying.forEach(([x, y, size, turn]) => orb(ctx, x, y, size, turn));

    while (arrived.current < XP_FLIGHTS && time >= FLY_AT + arrived.current * FLY_GAP + FLIGHT) {
      onArrive(arrived.current);
      arrived.current += 1;
    }
    return arrived.current < XP_FLIGHTS;
  });
  return <canvas ref={ref} className="pointer-events-none fixed inset-0 h-full w-full" style={{ zIndex: 20 }} aria-hidden="true" />;
};

/** XP landing on the result: crystals rush in, pop into a ring and scatter. */
export const XpBurst: React.FC<{ className?: string }> = ({ className }) => {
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
        crystal(ctx, c + Math.cos(p.angle) * left - Math.sin(p.angle) * bend,
          c + Math.sin(p.angle) * left + Math.cos(p.angle) * bend, 11 + (i % 4) * 2, i % 3 ? '#FFB800' : '#CCFF00');
      });
      return;
    }
    const t = time - HIT;
    if (t >= 0.5) return false;
    const out = 1 - t / 0.5;
    ctx.globalAlpha = out;
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#FFB800';
    ctx.beginPath();
    ctx.arc(c, c, 15 + 225 * (1 - out ** 3), 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.2;
      const d = ((1 - Math.exp(-5 * t)) / 5) * (700 + (i % 3) * 160);
      crystal(ctx, c + Math.cos(a) * d, c + Math.sin(a) * d + 300 * t * t, 6 + (i % 3) * 2, '#FFF1B8');
    }
  });
  return (
    <div className={className}>
      <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" />
    </div>
  );
};
