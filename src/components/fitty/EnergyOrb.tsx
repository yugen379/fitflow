// avoid-ai-design-ignore: M1 M4 (the glow and pulse are the owner's own XP art)
// The XP "energy", drawn in code from the owner's artwork: a lime sphere with a
// white-hot bolt, glossy ribbon loops orbiting it in fake 3D, emerald shards and
// lime motes. Everything is worked out from the clock, so there is no particle
// state. Three ways to use it: paintEnergyOrb (inside a caller's own loop),
// <EnergyOrb> (the hero, its own loop), drawEnergySprite / <EnergyIcon> (small).
import React, { useEffect, useId, useRef, useState } from 'react';

const TAU = Math.PI * 2;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** A repeatable "random" number in 0..1. */
const noise = (n: number): number => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

type XY = [number, number];

const line = (g: CanvasRenderingContext2D, pts: XY[], close = false): void => {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (close) g.closePath();
};

// ── Ribbons ────────────────────────────────────────────────────────────────
// Each is a tilted circle round the sphere. Its near half (u in 0..PI) is drawn
// in front of the sphere and its far half behind it.
const RIBBONS = [
  { radius: 1.72, lean: 0.4, roll: -0.66, width: 0.2, speed: 1.15, phase: 0 },
  { radius: 1.95, lean: 0.27, roll: 0.2, width: 0.17, speed: -0.85, phase: 2.1 },
  { radius: 1.5, lean: 0.62, roll: 0.82, width: 0.14, speed: 1.4, phase: 4.2 },
  { radius: 2.14, lean: 0.2, roll: -0.1, width: 0.11, speed: -0.6, phase: 1.2 },
] as const;
const SEGMENTS = 44; // even, so the front and back halves split exactly

/** `thick` is where round the loop the broad, glossy stretch is now. */
interface Band { outer: XY[]; inner: XY[]; mid: XY[]; thick: number }

const bandsAt = (r: number, t: number): Band[] =>
  RIBBONS.map((ring) => {
    const lean = ring.lean + 0.12 * Math.sin(t * 0.9 + ring.phase);
    const roll = ring.roll + 0.2 * Math.sin(t * ring.speed * 0.55 + ring.phase);
    const cl = Math.cos(lean);
    const sl = Math.sin(lean);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const project = (u: number, radius: number, lift: number): XY => {
      const x = radius * Math.cos(u);
      const z = radius * Math.sin(u);
      const y = lift * cl + z * sl;
      const near = 1 + (0.1 * (z * cl - lift * sl)) / ring.radius;
      return [(x * cr - y * sr) * r * near, (x * sr + y * cr) * r * near];
    };
    const thick = t * ring.speed * 2.2 + ring.phase;
    const band: Band = { outer: [], inner: [], mid: [], thick };
    for (let i = 0; i <= SEGMENTS; i += 1) {
      const u = (i / SEGMENTS) * TAU;
      // a thick stretch travels round the loop, and the band twists as it goes
      const half = (ring.width / 2) * (0.4 + 0.6 * (0.5 + 0.5 * Math.cos(u - thick)));
      const twist = 1.1 * Math.sin(u + t * ring.speed + ring.phase);
      const out = Math.sin(twist) * half;
      const lift = Math.cos(twist) * half;
      band.outer.push(project(u, ring.radius + out, lift));
      band.inner.push(project(u, ring.radius - out, -lift));
      band.mid.push(project(u, ring.radius, 0));
    }
    return band;
  });

const ribbons = (g: CanvasRenderingContext2D, bands: Band[], front: boolean, r: number, alpha: number): void => {
  const from = front ? 0 : SEGMENTS / 2;
  const to = from + SEGMENTS / 2;
  bands.forEach((band) => {
    g.globalAlpha = alpha * (front ? 0.95 : 0.7);
    g.fillStyle = front ? '#9BE600' : '#57A800';
    g.beginPath();
    for (let i = from; i < to; i += 1) {
      const quad: XY[] = [band.outer[i], band.outer[i + 1], band.inner[i + 1], band.inner[i]];
      let area = 0;
      for (let k = 0; k < 4; k += 1) area += quad[k][0] * quad[(k + 1) % 4][1] - quad[(k + 1) % 4][0] * quad[k][1];
      if (area < 0) quad.reverse(); // one winding, so a twist never cuts a hole
      quad.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    }
    g.fill();

    g.lineWidth = Math.max(0.6, r * 0.026);
    g.strokeStyle = front ? '#E9FF8C' : '#9BD62E';
    line(g, band.outer.slice(from, to + 1));
    g.stroke();
    g.strokeStyle = front ? '#CCFF00' : '#6FBF00';
    line(g, band.inner.slice(from, to + 1));
    g.stroke();

    // the gloss streak running along the loop
    const at = ((band.thick % TAU) + TAU) % TAU;
    const head = (Math.round((at / TAU) * SEGMENTS) + SEGMENTS - 2) % SEGMENTS;
    g.strokeStyle = '#FFFFFF';
    g.lineWidth = Math.max(0.6, r * 0.036);
    g.globalAlpha = alpha * (front ? 0.85 : 0.3);
    g.beginPath();
    let drawing = false;
    for (let k = 0; k <= 5; k += 1) {
      const i = (head + k) % SEGMENTS;
      if (i < from || i > to) { drawing = false; continue; }
      if (drawing) g.lineTo(...band.mid[i]); else g.moveTo(...band.mid[i]);
      drawing = true;
    }
    g.stroke();
  });
};

// ── Sphere, bolt, arcs ─────────────────────────────────────────────────────
const BOLT: XY[] = [[0.2, -0.76], [-0.4, 0.12], [-0.07, 0.09], [-0.24, 0.76], [0.42, -0.12], [0.07, -0.09]];

const halo = (g: CanvasRenderingContext2D, r: number, reach: number, strength: number): void => {
  const glow = g.createRadialGradient(0, 0, r * 0.6, 0, 0, r * reach);
  glow.addColorStop(0, `rgba(204,255,0,${strength})`);
  glow.addColorStop(0.35, `rgba(150,235,0,${strength * 0.45})`);
  glow.addColorStop(1, 'rgba(120,220,0,0)');
  g.fillStyle = glow;
  g.beginPath();
  g.arc(0, 0, r * reach, 0, TAU);
  g.fill();
};

const sphere = (g: CanvasRenderingContext2D, r: number, t: number, charge: number, alpha: number): void => {
  g.globalAlpha = alpha;
  const body = g.createRadialGradient(-r * 0.08, -r * 0.06, 0, 0, 0, r);
  body.addColorStop(0, '#F6FFD0');
  body.addColorStop(0.24, '#D6FF2E');
  body.addColorStop(0.52, '#8BE800');
  body.addColorStop(0.8, '#3CAE00');
  body.addColorStop(0.92, '#2C8C00');
  body.addColorStop(1, '#8EE000');
  g.fillStyle = body;
  g.beginPath();
  g.arc(0, 0, r, 0, TAU);
  g.fill();

  // light streaks from the core
  g.fillStyle = '#F4FFC2';
  for (let i = 0; i < 11; i += 1) {
    const a = (i / 11) * TAU + t * 0.25 + noise(i) * 0.4;
    const reach = r * (0.68 + 0.26 * noise(i + 4));
    g.globalAlpha = alpha * (0.1 + 0.22 * charge) * (0.6 + 0.4 * Math.sin(t * 3 + i * 2));
    line(g, [
      [Math.cos(a) * reach, Math.sin(a) * reach],
      [Math.cos(a + 1.4) * r * 0.07, Math.sin(a + 1.4) * r * 0.07],
      [Math.cos(a - 1.4) * r * 0.07, Math.sin(a - 1.4) * r * 0.07],
    ], true);
    g.fill();
  }

  g.globalAlpha = alpha * 0.85;
  g.strokeStyle = '#E4FF7A';
  g.lineWidth = Math.max(0.8, r * 0.03);
  g.beginPath();
  g.arc(0, 0, r * 0.975, 0, TAU);
  g.stroke();
};

const bolt = (g: CanvasRenderingContext2D, r: number, t: number, charge: number, alpha: number): void => {
  const flicker = noise(Math.floor(t * 17)) > 0.82 ? 0.45 : 1;
  const size = r * (0.9 + 0.1 * charge);
  const pts = BOLT.map(([x, y]) => [x * size, y * size] as XY);
  g.lineJoin = 'round';
  line(g, pts, true);
  g.globalAlpha = alpha * flicker * 0.35;
  g.strokeStyle = '#F0FF96';
  g.lineWidth = r * 0.22;
  g.stroke();
  g.globalAlpha = alpha * flicker * 0.7;
  g.strokeStyle = '#FAFFD2';
  g.lineWidth = r * 0.08;
  g.stroke();
  g.globalAlpha = alpha * (0.82 + 0.18 * flicker);
  g.fillStyle = '#FFFFF4';
  g.fill();
};

const gloss = (g: CanvasRenderingContext2D, r: number, alpha: number): void => {
  g.globalAlpha = alpha;
  const shine = g.createLinearGradient(-r * 0.55, -r * 0.8, -r * 0.15, -r * 0.3);
  shine.addColorStop(0, 'rgba(255,255,255,0.85)');
  shine.addColorStop(1, 'rgba(255,255,255,0.06)');
  g.fillStyle = shine;
  g.beginPath();
  g.ellipse(-r * 0.38, -r * 0.57, r * 0.33, r * 0.2, -0.55, 0, TAU);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.8)';
  g.beginPath();
  g.arc(-r * 0.7, -r * 0.25, r * 0.055, 0, TAU);
  g.fill();
};

/** Short crackles that jump off the surface; a new shape about 11 times a second. */
const arcs = (g: CanvasRenderingContext2D, r: number, t: number, charge: number, alpha: number): void => {
  const beat = Math.floor(t * 11);
  const count = 3 + Math.round(charge * 3);
  g.lineCap = 'round';
  g.lineJoin = 'miter';
  g.miterLimit = 2;
  for (let i = 0; i < count; i += 1) {
    const seed = beat * 13 + i * 31;
    if (noise(seed) < 0.28) continue;
    const start = noise(seed + 1) * TAU;
    const turn = (noise(seed + 2) - 0.5) * 0.9;
    const reach = 1.14 + noise(seed + 3) * 0.28 * (0.5 + charge);
    const pts: XY[] = [];
    for (let k = 0; k <= 4; k += 1) {
      const p = k / 4;
      const a = start + turn * p + (k && k < 4 ? (noise(seed + k * 5) - 0.5) * 0.34 : 0);
      const d = r * (0.72 + (reach - 0.72) * p);
      pts.push([Math.cos(a) * d, Math.sin(a) * d]);
    }
    line(g, pts);
    g.globalAlpha = alpha * 0.35;
    g.strokeStyle = '#CCFF00';
    g.lineWidth = Math.max(1.4, r * 0.1);
    g.stroke();
    g.globalAlpha = alpha;
    g.strokeStyle = '#FBFFE0';
    g.lineWidth = Math.max(0.7, r * 0.028);
    g.stroke();
  }
};

// ── Shards and motes ───────────────────────────────────────────────────────
const debris = (g: CanvasRenderingContext2D, r: number, t: number, alpha: number): void => {
  for (let i = 0; i < 12; i += 1) {
    const life = (t * (0.2 + noise(i) * 0.14) + noise(i + 7)) % 1;
    const a = (i / 12) * TAU + noise(i + 3) * 0.6;
    const d = r * (1.35 + 1.25 * life);
    const s = r * (0.07 + noise(i + 11) * 0.09);
    const turn = a + t * (i % 2 ? 1.1 : -0.8) + i;
    const c = Math.cos(turn);
    const n = Math.sin(turn);
    const at = (x: number, y: number): XY => [Math.cos(a) * d + x * c - y * n, Math.sin(a) * d * 0.85 + x * n + y * c];
    const top = at(0, -s * 1.7);
    const bottom = at(0, s * 1.5);
    g.globalAlpha = alpha * Math.sin(life * Math.PI);
    g.fillStyle = '#0FB36B';
    line(g, [top, at(-s * 0.7, -s * 0.1), bottom], true);
    g.fill();
    g.fillStyle = '#4FF0B4';
    line(g, [top, at(s * 0.7, s * 0.2), bottom], true);
    g.fill();
    g.fillStyle = '#E6FFF5';
    line(g, [top, at(s * 0.3, -s * 0.5), at(0, -s * 0.2)], true);
    g.fill();
  }
  for (let i = 0; i < 18; i += 1) {
    const life = (t * (0.26 + noise(i + 40) * 0.2) + noise(i + 51)) % 1;
    const a = noise(i + 60) * TAU + life * 0.35;
    const d = r * (1.05 + 1.5 * life);
    const s = r * (0.025 + noise(i + 70) * 0.035);
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d * 0.9;
    const fade = alpha * Math.sin(life * Math.PI);
    g.fillStyle = '#CCFF00';
    g.globalAlpha = fade * 0.25;
    g.beginPath();
    g.arc(x, y, s * 2.6, 0, TAU);
    g.fill();
    g.fillStyle = '#F4FFC2';
    g.globalAlpha = fade;
    g.beginPath();
    g.arc(x, y, s, 0, TAU);
    g.fill();
  }
};

export interface EnergyLook {
  /** 0..1: how bright and busy it is. */
  charge?: number;
  /** 0..1: how strong the orbiting ribbons and shards are (1 by default). Lowered once a
   *  reward is readable, so the loops do not keep crossing the chest under it. */
  ribbons?: number;
}

/**
 * One whole frame of the energy, centred on (cx, cy). `r` is the sphere's radius;
 * the ribbons and shards reach about 2.7r. Respects the canvas's current alpha.
 */
export const paintEnergyOrb = (g: CanvasRenderingContext2D, cx: number, cy: number, r: number, t: number, look: EnergyLook = {}): void => {
  if (r <= 0.5) return;
  const charge = clamp01(look.charge ?? 1);
  const breath = Math.sin(t * 2.8);
  const core = r * (1 + 0.025 * breath);
  g.save();
  const alpha = g.globalAlpha;
  g.translate(cx, cy);
  g.lineCap = 'round';

  g.globalAlpha = alpha;
  halo(g, core, 2.1 + 0.12 * breath, 0.16 + 0.38 * charge + 0.05 * breath);
  const bands = bandsAt(r, t);
  const orbit = clamp01(look.ribbons ?? 1);
  const loop = alpha * (0.5 + 0.5 * charge) * orbit;
  ribbons(g, bands, false, r, loop);
  sphere(g, core, t, charge, alpha);
  bolt(g, core, t, charge, alpha);
  gloss(g, core, alpha);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  ribbons(g, bands, true, r, loop);
  arcs(g, core, t, charge, alpha);
  debris(g, r, t, alpha * (0.4 + 0.6 * charge) * orbit);
  g.restore();
};

// ── The small sprite ───────────────────────────────────────────────────────
const SPRITE = 128;
const SPRITE_R = 40;
let sprite: HTMLCanvasElement | null = null;

const makeSprite = (): HTMLCanvasElement | null => {
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE;
  canvas.height = SPRITE;
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.translate(SPRITE / 2, SPRITE / 2);
  halo(g, SPRITE_R, SPRITE / 2 / SPRITE_R, 0.55);
  sphere(g, SPRITE_R, 0, 1, 1);
  bolt(g, SPRITE_R, 0, 1, 1);
  gloss(g, SPRITE_R, 1);
  return canvas;
};

/** A small energy ball of radius `r`, for bursts and flights. Painted once, then copied. */
export const drawEnergySprite = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void => {
  sprite = sprite ?? makeSprite();
  if (!sprite || r <= 0) return;
  const side = (r * SPRITE) / SPRITE_R;
  ctx.drawImage(sprite, x - side / 2, y - side / 2, side, side);
};

// ── Components ─────────────────────────────────────────────────────────────
/** The sphere and bolt as a tiny icon, for counters. */
export const EnergyIcon: React.FC<{ size: number; className?: string; style?: React.CSSProperties }> = ({ size, className, style }) => {
  const id = `energy${useId().replace(/:/g, '')}`;
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24" className={className} style={{ flexShrink: 0, ...style }} aria-hidden="true">
      <defs>
        <radialGradient id={id} cx="0.46" cy="0.47" r="0.54">
          <stop offset="0" stopColor="#F6FFD0" />
          <stop offset="0.3" stopColor="#CCFF00" />
          <stop offset="0.7" stopColor="#5CC400" />
          <stop offset="0.92" stopColor="#2C8C00" />
          <stop offset="1" stopColor="#8EE000" />
        </radialGradient>
      </defs>
      <circle r="11.5" fill={`url(#${id})`} />
      <path d="M2.2 -8.4 L-4.4 1.3 L-0.8 1 L-2.6 8.4 L4.6 -1.3 L0.8 -1 Z" fill="#FFFFF4" stroke="#3CAE00" strokeWidth="0.7" strokeLinejoin="round" />
      <ellipse cx="-4.6" cy="-6.2" rx="3.4" ry="1.9" transform="rotate(-35 -4.6 -6.2)" fill="#FFFFFF" opacity="0.65" />
    </svg>
  );
};

const STILL_AT = 1.3;

/**
 * The hero energy. `size` is the whole square, ribbons included. One frame loop,
 * paused while it is out of sight; one still frame for reduced motion. `filter`
 * recolours it for a tier.
 */
// `paused`: holds the last frame and stops the loop (a screen fading it out under a heavier animation).
export const EnergyOrb: React.FC<{ size: number; charge?: number; filter?: string; className?: string; style?: React.CSSProperties; paused?: boolean }> = ({ size, charge = 1, filter, className, style, paused = false }) => {
  const [still] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const ref = useRef<HTMLCanvasElement | null>(null);
  const wanted = useRef(charge);
  wanted.current = charge;
  const redraw = useRef<() => void>(() => {});
  const hold = useRef(paused);
  hold.current = paused;
  const resync = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * ratio);
    canvas.height = Math.round(size * ratio);
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    let t = STILL_AT;
    const draw = () => {
      g.clearRect(0, 0, size, size);
      paintEnergyOrb(g, size / 2, size / 2, size / 5.4, t, { charge: wanted.current });
    };
    redraw.current = draw;
    draw();
    if (still) return;

    let raf = 0;
    let last = 0;
    let seen = true;
    const tick = (now: number) => {
      if (last) t += Math.min(64, now - last) / 1000;
      last = now;
      draw();
      raf = window.requestAnimationFrame(tick);
    };
    const sync = () => {
      const run = seen && !document.hidden && !hold.current;
      if (run && !raf) {
        last = 0;
        raf = window.requestAnimationFrame(tick);
      } else if (!run && raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
    };
    const watcher = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => { seen = entries[entries.length - 1].isIntersecting; sync(); })
      : null;
    watcher?.observe(canvas);
    document.addEventListener('visibilitychange', sync);
    resync.current = sync;
    sync();
    return () => {
      window.cancelAnimationFrame(raf);
      watcher?.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [size, still]);

  useEffect(() => { resync.current(); }, [paused]);
  // a running loop picks the new charge up by itself
  useEffect(() => { if (still) redraw.current(); }, [charge, still]);

  return <canvas ref={ref} className={className} style={{ display: 'block', width: size, height: size, filter, ...style }} aria-hidden="true" />;
};
