// The reward stage's engine (owner, 2026-12-14: "real, heavy, layered animation, not tweaks").
// One clock drives everything a reward beat shows:
//
//   timeline   cues fired from the frame loop (state, sound and haptic of a beat land in the frame
//              its motion starts in), with a timer behind them so a throttled tab still gets them
//   springs    mass / stiffness / damping integrated per frame; nothing here has a duration
//   camera     a push-in and a decaying shake on the world layers only (never the UI), 6 px at most
//   hero rig   the midground object: squash and stretch that keeps its volume, a tilt that
//              overshoots, a hop under gravity that lands with weight, and the parts that hang off
//              it (a lid, a lock) trailing on looser springs
//   plate      the light behind the hero: flares on an impact, decays to a low resting level
//   particles  coins, sparks and shards with depth: sorted, split behind and in front of the hero,
//              stretched along their velocity (motion blur), bouncing on the ground, and never
//              drawn within CLEAR_PX of a total or a headline
//
// Plain TypeScript, no React: Stage.tsx binds it to the DOM. Transforms, opacity and two small
// canvases only; nothing here reads layout per frame (the clear zones are measured 20 times a second while something flies).
import { motionValue, type MotionValue } from 'motion/react';
import { CLEAR_PX, textBox, type Box } from '../clearPath';
import { fxProbe, type FxPoint } from '../fxProbe';
import { traceImpact } from '../impactTrace';

// ── Springs ────────────────────────────────────────────────────────────────
export interface SpringSpec { mass: number; stiffness: number; damping: number }

/** Tuned by eye against the 50 ms contact sheets. Damping ratio = damping / (2 * sqrt(stiffness * mass)). */
export const SPRINGS = {
  /** Squash and stretch of a heavy body: 0.28 s period, ratio 0.33 (two visible rebounds). */
  squash: { mass: 1, stiffness: 520, damping: 15 },
  /** Its tilt: slower and looser, so the rotation overshoots and comes back (0.47 s, ratio 0.28). */
  tilt: { mass: 1.2, stiffness: 210, damping: 9 },
  /** A lid on its hinge: light, lags the body and wobbles after it (0.4 s, ratio 0.27). */
  lid: { mass: 0.5, stiffness: 120, damping: 4.2 },
  /** Something that hangs (the lock): a pendulum that keeps swinging a little (0.5 s, ratio 0.16). */
  hang: { mass: 0.4, stiffness: 60, damping: 1.6 },
  /** The camera's push-in and directional punch: nearly critical, no wobble of the whole world. */
  camera: { mass: 1, stiffness: 170, damping: 24 },
  /** The light plate: one soft overshoot (ratio 0.59). */
  plate: { mass: 1, stiffness: 140, damping: 14 },
  /** A thing that rises and seats itself with weight (a reward out of a chest): 0.5 s, ratio 0.45. */
  rise: { mass: 1.3, stiffness: 200, damping: 14.5 },
} as const satisfies Record<string, SpringSpec>;

/** A damped spring, integrated in 4 ms steps (semi-implicit Euler: stable for every preset above). */
export class Spring {
  x: number;
  v = 0;
  target: number;
  constructor(public spec: SpringSpec, x = 0) { this.x = x; this.target = x; }
  step(dt: number): void {
    const { mass, stiffness, damping } = this.spec;
    let left = dt;
    while (left > 1e-6) {
      const h = Math.min(left, 0.004);
      this.v += ((-stiffness * (this.x - this.target) - damping * this.v) / mass) * h;
      this.x += this.v * h;
      left -= h;
    }
  }
  kick(v: number): void { this.v += v; }
  snap(x = this.target): void { this.x = x; this.target = x; this.v = 0; }
  resting(eps = 0.0005): boolean { return Math.abs(this.v) < eps * 40 && Math.abs(this.x - this.target) < eps; }
}

// ── Camera ─────────────────────────────────────────────────────────────────
/** The most the camera ever moves the world, in px (owner: "subtle, <= 6 px"). */
export const CAMERA_MAX_PX = 6;
/** Trauma lost per second: a full shake is over in about 0.55 s. */
const TRAUMA_DECAY = 1.8;

export class Camera {
  readonly x = motionValue(0);
  readonly y = motionValue(0);
  readonly scale = motionValue(1);
  readonly rotate = motionValue(0);
  private trauma = 0;
  private readonly zoom = new Spring(SPRINGS.camera);
  private readonly px = new Spring(SPRINGS.camera);
  private readonly py = new Spring(SPRINGS.camera);
  private seed = 0;
  /** Adds to the shake (0-1). It decays by itself; shake = trauma squared, so small hits stay small. */
  shake(amount: number): void { this.trauma = Math.min(1, this.trauma + amount); this.seed += 1.7; }
  /** A directional hit (a landing pushes the world down, then it comes back): velocity in px/s. */
  punch(vx: number, vy: number): void { this.px.kick(vx); this.py.kick(vy); }
  /** The push-in: 0.04 is 4% closer. Held until set back to 0. */
  push(amount: number): void { this.zoom.target = amount; }
  active(): boolean { return this.trauma > 0 || !this.zoom.resting() || !this.px.resting(0.01) || !this.py.resting(0.01); }
  reset(): void { this.trauma = 0; this.zoom.snap(0); this.px.snap(0); this.py.snap(0); this.write(0); }
  tick(dt: number, t: number): void {
    this.zoom.step(dt); this.px.step(dt); this.py.step(dt);
    this.trauma = Math.max(0, this.trauma - TRAUMA_DECAY * dt);
    this.write(t);
  }
  private write(t: number): void {
    const s = this.trauma * this.trauma;
    // two sines per axis at unrelated rates: smooth, never a repeating pattern inside one shake
    const nx = (Math.sin(t * 61 + this.seed) + 0.6 * Math.sin(t * 37.3 + this.seed * 2.1)) / 1.6;
    const ny = (Math.sin(t * 53 + this.seed * 1.3 + 2) + 0.6 * Math.sin(t * 41.7 + this.seed * 0.7)) / 1.6;
    let x = this.px.x + nx * s * CAMERA_MAX_PX;
    let y = this.py.x + ny * s * CAMERA_MAX_PX;
    const len = Math.hypot(x, y);
    if (len > CAMERA_MAX_PX) { x *= CAMERA_MAX_PX / len; y *= CAMERA_MAX_PX / len; }
    this.x.set(Math.round(x * 10) / 10);
    this.y.set(Math.round(y * 10) / 10);
    this.scale.set(1 + this.zoom.x);
    this.rotate.set(Math.round(nx * s * 0.7 * 100) / 100);
  }
}

// ── Hero rig ───────────────────────────────────────────────────────────────
/** Gravity on a hop, px/s². */
const GRAVITY = 2600;

/** The parts that hang off the hero, written by the owner of the DOM (degrees). */
export type Secondary = (lidDeg: number, hangDeg: number) => void;

export class HeroRig {
  readonly y = motionValue(0);
  readonly scaleX = motionValue(1);
  readonly scaleY = motionValue(1);
  readonly rotate = motionValue(0);
  private readonly stretch = new Spring(SPRINGS.squash);
  private readonly tilt = new Spring(SPRINGS.tilt);
  private readonly lid = new Spring(SPRINGS.lid);
  private readonly hang = new Spring(SPRINGS.hang);
  private lift = 0;      // px above the ground (>= 0)
  private vy = 0;        // px/s, up is positive
  private wasTiltV = 0;
  private dirty = true;
  secondary: Secondary | null = null;

  /** Anticipation: hold a crouch (0.08 = 8% shorter, wider to keep its volume). 0 lets go. */
  crouch(amount: number): void { this.stretch.target = -amount; this.dirty = true; }
  /** An impulse: stretch (per second, positive is taller), tilt (deg/s), hop (px/s up), and the loose parts. */
  hit(o: { stretch?: number; tilt?: number; hop?: number; lid?: number; hang?: number }): void {
    if (o.stretch) this.stretch.kick(o.stretch);
    if (o.tilt) this.tilt.kick(o.tilt);
    if (o.hop) this.vy += o.hop;
    if (o.lid) this.lid.kick(o.lid);
    if (o.hang) this.hang.kick(o.hang);
    this.dirty = true;
  }
  /** Writes its pose on the next frame (binds the loose parts ahead of the first beat). */
  prime(): void { this.dirty = true; }
  active(): boolean {
    return this.dirty || this.lift > 0 || this.vy !== 0 || !this.stretch.resting() || !this.tilt.resting(0.01) || !this.lid.resting(0.01) || !this.hang.resting(0.02);
  }
  reset(): void {
    this.stretch.snap(0); this.tilt.snap(0); this.lid.snap(0); this.hang.snap(0);
    this.lift = 0; this.vy = 0; this.wasTiltV = 0;
    this.write();
  }
  tick(dt: number): void {
    // the hop: ballistic, and the landing turns its speed into a squash (the weight of the thing)
    if (this.lift > 0 || this.vy > 0) {
      this.vy -= GRAVITY * dt;
      this.lift += this.vy * dt;
      if (this.lift <= 0) {
        const impact = -this.vy;
        this.lift = 0;
        this.stretch.kick(-impact * 0.011);
        this.lid.kick(impact * 0.5);
        this.hang.kick(impact * 0.35 * (this.tilt.x >= 0 ? 1 : -1));
        // one small rebound, then it stays down
        this.vy = impact > 220 ? impact * 0.22 : 0;
      }
    }
    this.stretch.step(dt); this.tilt.step(dt);
    // the loose parts are dragged by the body: a sudden turn leaves them behind, then they catch up and overshoot
    const dv = this.tilt.v - this.wasTiltV;
    this.wasTiltV = this.tilt.v;
    this.lid.kick(-dv * 0.55);
    this.hang.kick(-dv * 0.9);
    this.lid.step(dt); this.hang.step(dt);
    this.write();
  }
  private write(): void {
    this.dirty = false;
    const s = Math.max(-0.4, Math.min(0.5, this.stretch.x));
    this.scaleY.set(1 + s);
    // volume kept: what it loses in height it gains in width (a little less than 1/s, like a solid)
    this.scaleX.set(1 / (1 + s) ** 0.62);
    this.rotate.set(this.tilt.x);
    this.y.set(-this.lift);
    this.secondary?.(this.lid.x, this.hang.x);
  }
}

// ── Light plate ────────────────────────────────────────────────────────────
export class Plate {
  readonly opacity = motionValue(0);
  readonly scale = motionValue(0.7);
  readonly rotate = motionValue(0);
  readonly rotateBack = motionValue(0);
  private readonly level = new Spring(SPRINGS.plate);
  private angle = 0;
  /** Its resting brightness (0-1). */
  rest(level: number): void { this.level.target = level; }
  /** An impact: it flares past its resting level and falls back. */
  flare(amount: number): void { this.level.kick(amount * 9); }
  active(): boolean { return this.level.target > 0.001 || !this.level.resting(); }
  snap(level: number): void { this.level.snap(level); this.write(); }
  tick(dt: number): void {
    this.level.step(dt);
    // the rays turn faster while the light is strong
    this.angle += dt * (5 + 22 * Math.max(0, this.level.x));
    this.write();
  }
  private write(): void {
    const l = Math.max(0, this.level.x);
    this.opacity.set(Math.min(1, l));
    this.scale.set(0.72 + 0.34 * Math.min(1.5, l));
    this.rotate.set(this.angle);
    this.rotateBack.set(-this.angle * 0.6);
  }
}

// ── Particles ──────────────────────────────────────────────────────────────
export type ParticleKind = 'spark' | 'coin' | 'shard' | 'mote';
export interface Burst {
  kind: ParticleKind;
  n: number;
  /** Where from, in the world's own px. */
  x: number; y: number;
  /** Direction (radians; -PI/2 is up) and the fan around it. */
  angle?: number; spread?: number;
  speed: readonly [number, number];
  size: readonly [number, number];
  colors: ReadonlyArray<string>;
  life?: readonly [number, number];
  /** px/s² (default 1500); drag per second (default 1.2). */
  gravity?: number; drag?: number;
  /** Depth: under DEPTH_SPLIT it is drawn behind the hero, smaller and dimmer. */
  z?: readonly [number, number];
  /** How much speed a bounce keeps (0 = it dies on the ground). */
  bounce?: number;
  /** Scatter of the starting point, px. */
  scatter?: number;
}
interface Particle {
  kind: ParticleKind; x: number; y: number; vx: number; vy: number; z: number; size: number; color: string;
  life: number; age: number; spin: number; vspin: number; tumble: number; vtumble: number;
  g: number; drag: number; bounce: number; hits: number;
  /** The burst it came from (the sound-sync proof times each burst by the frame its first particle is drawn). */
  bid: number;
}
/** Particles nearer than this are drawn in front of the hero, the rest behind it. */
export const DEPTH_SPLIT = 0.92;
/** The shutter: a particle is stretched over where it was this long ago (s). */
const SHUTTER = 0.03;
/** A particle fades in over this many px outside a clear zone, and is not drawn inside one. */
const ZONE_FADE_PX = 16;
// 20 times a second while something flies: a total that rises or counts in mid-burst is never out of date by more than 3 frames
const ZONE_EVERY_S = 0.05;
/** Kept on top of CLEAR_PX: the canvas moves with the camera (up to 6 px of shake and a 4.5% push-in) between two readings of the zones. */
const CAMERA_SLACK_PX = 10;
/** How far an edge of a total that has just appeared may still grow before the next reading. */
const POP_PX = 12;
const MAX_PARTICLES = 160;
const PARTICLE_DPR = 1.5;

interface Layer { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; bleed: number; w: number; h: number; dirty: boolean }

/** A small seeded generator: the same burst every time, so a capture can be compared with the last. */
const rng = (seed: number) => () => {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export class Particles {
  private list: Particle[] = [];
  private readonly layers: { back: Layer | null; front: Layer | null } = { back: null, front: null };
  private zones: Box[] = [];
  /** Each total's last reading: how far an edge moved since then is how far it may move before the next one. */
  private lastBox = new Map<Element, Box>();
  private zoneAge = Infinity;
  private readonly rand = rng(20261214);
  private bursts = 0;
  private readonly drawn = new Set<number>();
  /** The ground line, in world px (null: nothing to land on). */
  ground: number | null = null;
  /** The text nothing may cross: measured in the world's own space. */
  clear: () => ReadonlyArray<Element | null> = () => [];

  attach(depth: 'back' | 'front', canvas: HTMLCanvasElement | null, bleed: number): void {
    const ctx = canvas?.getContext('2d') ?? null;
    this.layers[depth] = canvas && ctx ? { canvas, ctx, bleed, w: 0, h: 0, dirty: false } : null;
    const l = this.layers[depth];
    if (l) this.size(l);
  }
  /** Sized once, when it mounts (never in the frame of a burst). 1.5x at most: these are blurred streaks, not type. */
  private size(l: Layer): void {
    const dpr = Math.min(PARTICLE_DPR, window.devicePixelRatio || 1);
    l.w = l.canvas.clientWidth; l.h = l.canvas.clientHeight;
    l.canvas.width = Math.round(l.w * dpr); l.canvas.height = Math.round(l.h * dpr);
  }
  active(): boolean { return this.list.length > 0 || !!this.layers.back?.dirty || !!this.layers.front?.dirty; }
  wipe(): void { this.list = []; }

  burst(b: Burst): void {
    const r = this.rand;
    const pick = (range: readonly [number, number]) => range[0] + (range[1] - range[0]) * r();
    this.bursts += 1;
    const bid = this.bursts;
    for (let i = 0; i < b.n && this.list.length < MAX_PARTICLES; i += 1) {
      const a = (b.angle ?? -Math.PI / 2) + (r() - 0.5) * (b.spread ?? Math.PI * 2);
      const z = pick(b.z ?? [0.7, 1.3]);
      // nearer particles are bigger and cross the screen faster (parallax)
      const v = pick(b.speed) * (0.65 + 0.35 * z);
      const sc = b.scatter ?? 0;
      this.list.push({
        kind: b.kind, z, color: b.colors[Math.floor(r() * b.colors.length) % b.colors.length],
        x: b.x + (r() - 0.5) * sc, y: b.y + (r() - 0.5) * sc * 0.5,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        size: pick(b.size) * z, life: pick(b.life ?? [0.7, 1.1]), age: 0,
        spin: r() * Math.PI * 2, vspin: (r() - 0.5) * 16, tumble: r() * Math.PI * 2, vtumble: 6 + r() * 12,
        g: b.gravity ?? 1500, drag: b.drag ?? 1.2, bounce: b.bounce ?? 0, hits: 0, bid,
      });
    }
    // painted back to front; depth never changes, so the order is set once per burst
    this.list.sort((p, q) => p.z - q.z);
    this.zoneAge = Infinity;
  }

  tick(dt: number): void {
    if (!this.list.length) { this.paint(); return; }
    const ground = this.ground;
    for (const p of this.list) {
      p.age += dt;
      p.vy += p.g * dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy *= k;
      // a shard flutters: it slides sideways as it tumbles
      if (p.kind === 'shard') p.vx += Math.cos(p.tumble) * 90 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.spin += p.vspin * dt; p.tumble += p.vtumble * dt;
      if (ground !== null && p.bounce > 0 && p.y > ground && p.vy > 0) {
        p.y = ground;
        p.hits += 1;
        if (p.vy < 90 || p.hits > 3) { p.vy = 0; p.vx *= 0.4; p.g = 0; p.vspin = 0; p.vtumble = 0; p.life = Math.min(p.life, p.age + 0.28); } else {
          p.vy *= -p.bounce; p.vx *= 0.72; p.vspin *= 0.6;
        }
      }
    }
    this.list = this.list.filter((p) => p.age < p.life);
    this.zoneAge += dt;
    if (this.zoneAge >= ZONE_EVERY_S) this.measure();
    this.paint();
  }

  /** The clear zones, in world px: read 20 times a second while something is flying. */
  private measure(): void {
    this.zoneAge = 0;
    const l = this.layers.front ?? this.layers.back;
    if (!l) { this.zones = []; this.lastBox.clear(); return; }
    const own = l.canvas.getBoundingClientRect();
    const zones: Box[] = [];
    const seen = new Map<Element, Box>();
    for (const el of this.clear()) {
      const b = textBox(el);
      if (!b || !el) continue;
      const now = { left: b.left - own.left - l.bleed, right: b.right - own.left - l.bleed, top: b.top - own.top - l.bleed, bottom: b.bottom - own.top - l.bleed };
      // just appeared: it pops up in size, and there is no earlier reading to go by
      const was = this.lastBox.get(el) ?? { left: now.left + POP_PX, right: now.right - POP_PX, top: now.top + POP_PX, bottom: now.bottom - POP_PX };
      seen.set(el, now);
      zones.push({
        left: now.left - Math.max(0, was.left - now.left), right: now.right + Math.max(0, now.right - was.right),
        top: now.top - Math.max(0, was.top - now.top), bottom: now.bottom + Math.max(0, now.bottom - was.bottom),
      });
    }
    this.zones = zones;
    this.lastBox = seen;
  }

  /** 1 in the open, 0 within CLEAR_PX of any text (edge to edge). */
  private room(x: number, y: number, r: number): number {
    let k = 1;
    for (const b of this.zones) {
      const dx = Math.max(b.left - x, 0, x - b.right);
      const dy = Math.max(b.top - y, 0, y - b.bottom);
      const d = Math.hypot(dx, dy) - r - CLEAR_PX - CAMERA_SLACK_PX;
      if (d <= 0) return 0;
      if (d < ZONE_FADE_PX) k = Math.min(k, d / ZONE_FADE_PX);
    }
    return k;
  }

  private paint(): void {
    for (const depth of ['back', 'front'] as const) {
      const l = this.layers[depth];
      if (!l) continue;
      const mine = this.list.filter((p) => (p.z < DEPTH_SPLIT) === (depth === 'back'));
      if (!mine.length && !l.dirty) continue;
      const dpr = Math.min(PARTICLE_DPR, window.devicePixelRatio || 1);
      if (!l.w) this.size(l);
      const g = l.ctx;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, l.w, l.h);
      l.dirty = mine.length > 0;
      if (!mine.length) continue;
      g.translate(l.bleed, l.bleed);
      g.lineCap = 'round';
      // dev only, and only while the evidence harness listens: where each particle is painted, in viewport px
      this.probe = fxProbe();
      if (this.probe) { const own = l.canvas.getBoundingClientRect(); this.probeX = own.left + l.bleed; this.probeY = own.top + l.bleed; }
      for (const p of mine) this.draw(g, p);
      g.globalAlpha = 1;
    }
  }

  private probe: ((p: FxPoint) => void) | null = null;
  private probeX = 0;
  private probeY = 0;

  private draw(g: CanvasRenderingContext2D, p: Particle): void {
    // its streak reaches back along its way by one shutter: the whole of it, head, middle and tail, keeps clear
    const v = Math.hypot(p.vx, p.vy);
    const back = Math.min(v * SHUTTER, 44 * p.z);
    const streak = v > 0 && (p.kind === 'spark' || (back > p.size * 1.2 && p.kind !== 'mote'));
    let room = this.room(p.x, p.y, p.size);
    if (room > 0 && streak) {
      const ux = (p.vx / v) * back; const uy = (p.vy / v) * back;
      room = Math.min(room, this.room(p.x - ux / 2, p.y - uy / 2, p.size), this.room(p.x - ux, p.y - uy, p.size));
    }
    if (room <= 0) return;
    const fade = Math.min(1, (p.life - p.age) / 0.22) * Math.min(1, p.age / 0.03 + 0.4);
    // depth: what is behind is dimmer
    const a = room * fade * (p.z < DEPTH_SPLIT ? 0.62 : 1);
    if (a <= 0.01) return;
    // dev only: the frame a burst is first seen (scripts/sfx-sync-proof.mjs times its sound and tap on it)
    if (import.meta.env.DEV && !this.drawn.has(p.bid)) { this.drawn.add(p.bid); traceImpact('paint', 'burst', { kind: p.kind, n: this.list.filter((q) => q.bid === p.bid).length }); }
    // motion blur: stretched back along its own velocity, by one shutter
    const speed = Math.hypot(p.vx, p.vy);
    const reach = Math.min(speed * SHUTTER, 44 * p.z);
    const tx = speed ? p.x - (p.vx / speed) * reach : p.x;
    const ty = speed ? p.y - (p.vy / speed) * reach : p.y;
    const blurred = reach > p.size * 1.2;
    if (this.probe) {
      // its head, and its streak (when one is drawn) at the middle and the tail
      const src = `stage-${p.kind}`;
      this.probe({ src, x: p.x + this.probeX, y: p.y + this.probeY, r: p.size, a });
      if (p.kind === 'spark' || (blurred && p.kind !== 'mote')) {
        this.probe({ src, x: (p.x + tx) / 2 + this.probeX, y: (p.y + ty) / 2 + this.probeY, r: p.size * 0.85, a: a * 0.4 });
        this.probe({ src, x: tx + this.probeX, y: ty + this.probeY, r: p.size * 0.85, a: a * 0.4 });
      }
    }
    if (p.kind === 'spark') {
      g.strokeStyle = p.color;
      g.lineWidth = p.size;
      g.globalAlpha = a * 0.4;
      g.beginPath(); g.moveTo(tx, ty); g.lineTo(p.x, p.y); g.stroke();
      g.globalAlpha = a;
      g.lineWidth = p.size * 0.8;
      g.beginPath(); g.moveTo(p.x + (tx - p.x) * 0.4, p.y + (ty - p.y) * 0.4); g.lineTo(p.x, p.y); g.stroke();
      return;
    }
    if (p.kind === 'mote') {
      g.globalAlpha = a * 0.8;
      g.fillStyle = p.color;
      g.beginPath(); g.ellipse(p.x, p.y, p.size, p.size, 0, 0, Math.PI * 2); g.fill();
      return;
    }
    if (blurred) {
      g.globalAlpha = a * 0.32;
      g.strokeStyle = p.color;
      g.lineWidth = p.size * (p.kind === 'coin' ? 1.7 : 1);
      g.beginPath(); g.moveTo(tx, ty); g.lineTo(p.x, p.y); g.stroke();
    }
    g.globalAlpha = a;
    if (p.kind === 'coin') {
      // a disc spinning about its upright axis: it thins to an edge and widens again
      const face = Math.cos(p.spin);
      const rx = p.size * Math.max(0.2, Math.abs(face));
      g.fillStyle = COIN_RIM;
      g.beginPath(); g.ellipse(p.x, p.y + p.size * 0.12, rx, p.size, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = p.color;
      g.beginPath(); g.ellipse(p.x, p.y, rx, p.size, 0, 0, Math.PI * 2); g.fill();
      if (Math.abs(face) > 0.45) {
        g.fillStyle = COIN_SHINE;
        g.beginPath(); g.ellipse(p.x - rx * 0.3, p.y - p.size * 0.32, rx * 0.3, p.size * 0.22, 0, 0, Math.PI * 2); g.fill();
      }
      return;
    }
    // a shard: a strip of foil turning in the air
    const flip = Math.cos(p.tumble);
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.spin);
    g.scale(1, Math.abs(flip) < 0.15 ? 0.15 : flip);
    g.fillStyle = p.color;
    g.fillRect(-p.size * 0.5, -p.size * 0.85, p.size, p.size * 1.7);
    g.restore();
  }
}
/** A coin's edge and its glint (the gold token, darker and lighter). */
const COIN_RIM = '#A86A00';
const COIN_SHINE = '#FFE9A6';

// ── The stage ──────────────────────────────────────────────────────────────
interface Cue { at: number; run: () => void; every: number }

export class StageEngine {
  readonly camera = new Camera();
  readonly plate = new Plate();
  readonly particles = new Particles();
  private readonly rigs = new Set<HeroRig>();
  private cues: Cue[] = [];
  private timer = 0;
  private t = 0;
  private wall = performance.now();
  /** Reduced motion, or a skipped screen: no camera, no particles, the rig at rest. Cues still fire. */
  calm: boolean;
  constructor(calm: boolean) { this.calm = calm; }

  rig(): HeroRig { const r = new HeroRig(); this.rigs.add(r); return r; }
  /** The screen is up: its clock starts now (it may have been built, unseen, seconds before). */
  wake(): void { this.wall = performance.now(); }
  /** Seconds on this stage's clock. */
  now(): number { return this.t + (performance.now() - this.wall) / 1000; }

  /** Wall-clock seconds. Cues are due on the wall clock, not on the clamped physics clock: a slow frame
   *  (the first frame of a heavy screen can take 100+ ms) must not leave a cue - and the sound and tap it
   *  carries - late against the DOM, video and drawn animations that run on real time (proof:sfxsync). */
  private wallNow(): number { return performance.now() / 1000; }

  /** A cue on the timeline, `ms` from now (wall clock). Returns its cancel. */
  at(ms: number, run: () => void, every = 0): () => void {
    const cue: Cue = { at: this.wallNow() + ms / 1000, run, every };
    this.cues.push(cue);
    this.arm();
    return () => { this.cues = this.cues.filter((c) => c !== cue); };
  }
  /** A cue that repeats every `ms` (the idle life of a waiting screen). */
  every(ms: number, run: () => void, firstIn = ms): () => void { return this.at(firstIn, run, ms / 1000); }
  /** Drops every pending cue (a skip, an unmount). */
  clear(): void { this.cues = []; window.clearTimeout(this.timer); }

  /** Settles everything at once: the camera level, the rig at rest, nothing in the air. */
  settle(): void {
    this.calm = true;
    this.camera.reset();
    this.rigs.forEach((r) => r.reset());
    this.particles.wipe();
  }
  shake(amount: number): void { if (!this.calm) this.camera.shake(amount); }
  punch(vx: number, vy: number): void { if (!this.calm) this.camera.punch(vx, vy); }
  push(amount: number): void { if (!this.calm) this.camera.push(amount); }
  burst(b: Burst): void { if (!this.calm) this.particles.burst(b); }

  /** One frame: the cues that are due, then every spring, the camera and the particles. */
  tick(dtMs: number): void {
    // a long gap (a hidden tab) is one short step, never a jump
    const dt = Math.min(0.05, Math.max(0, dtMs / 1000));
    this.t += dt;
    this.wall = performance.now();
    this.due();
    if (this.calm) { if (this.plate.active()) this.plate.tick(dt); if (this.particles.active()) this.particles.tick(dt); return; }
    if (this.camera.active()) this.camera.tick(dt, this.t);
    this.rigs.forEach((r) => { if (r.active()) r.tick(dt); });
    if (this.plate.active()) this.plate.tick(dt);
    if (this.particles.active()) this.particles.tick(dt);
  }
  dispose(): void { this.clear(); this.particles.wipe(); this.rigs.clear(); }

  private due(): void {
    if (!this.cues.length) return;
    const now = this.wallNow();
    const run = this.cues.filter((c) => c.at <= now).sort((a, b) => a.at - b.at);
    if (!run.length) return;
    this.cues = this.cues.filter((c) => c.at > now);
    for (const c of run) {
      if (c.every > 0) { c.at = now + c.every; this.cues.push(c); }
      c.run();
    }
    this.arm();
  }
  /** The timer behind the frame loop: a tab that draws no frames still gets its cues. */
  private arm(): void {
    window.clearTimeout(this.timer);
    if (!this.cues.length) return;
    const next = Math.min(...this.cues.map((c) => c.at));
    this.timer = window.setTimeout(() => this.due(), Math.max(0, (next - this.wallNow()) * 1000) + 34);
  }
}

export type { MotionValue };
