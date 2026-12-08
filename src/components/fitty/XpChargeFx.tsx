// avoid-ai-design-ignore: M1 M4 (the energy glow and spring-like pops are the
// owner's own art and brief: Duolingo-grade reward motion)
// Pieces of the XP recharge: the beat times, easing, and the one canvas that draws
// lightning, the energy orb and its small energy balls. Everything on the canvas
// is worked out from the clock, so there is no particle state to clean up.
import { drawEnergySprite, paintEnergyOrb } from './EnergyOrb';

export const LIME = '#CCFF00';

/** Milliseconds from the start. The picture, sound and buzz all read these. */
export const BEAT = {
  inEnd: 420,
  land: 340,
  battery: 520,
  batteryLand: 900,
  charge: 1050,
  pop: 1750,
  orbs: 1850,
  fly: 2080,
  flyEnd: 2540,
  exit: 2300,
  exitEnd: 2620,
  done: 2850,
} as const;

export const ORB_GAP = 55;
export const ORB_FLIGHT = 420;
export const MAX_STEPS = 6;

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const span = (ms: number, from: number, to: number): number => clamp01((ms - from) / (to - from));
export const outCubic = (p: number): number => 1 - (1 - p) ** 3;
export const inCubic = (p: number): number => p * p * p;
export const inOut = (p: number): number => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
export const backOut = (p: number, s: number): number => 1 + (s + 1) * (p - 1) ** 3 + s * (p - 1) ** 2;
/** 1 at the moment of a hit, easing to 0 over `length` ms; 0 before the hit. */
export const hit = (ms: number, at: number, length: number): number => (ms < at || ms >= at + length ? 0 : (1 - (ms - at) / length) ** 2);

export interface Point { x: number; y: number }

/** A repeatable "random" number in 0..1, so a bolt holds its shape between redraws. */
const noise = (n: number): number => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

const curve = (a: Point, c: Point, b: Point, p: number): Point => ({
  x: (1 - p) ** 2 * a.x + 2 * (1 - p) * p * c.x + p * p * b.x,
  y: (1 - p) ** 2 * a.y + 2 * (1 - p) * p * c.y + p * p * b.y,
});

const trace = (g: CanvasRenderingContext2D, pts: Point[]): void => {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  g.stroke();
};

// No shadowBlur (slow on Android): a wide faint stroke under a bright core.
const glowStroke = (g: CanvasRenderingContext2D, pts: Point[], width: number): void => {
  g.strokeStyle = 'rgba(204,255,0,0.28)';
  g.lineWidth = width * 3.2;
  trace(g, pts);
  g.strokeStyle = '#E6FF3D';
  g.lineWidth = width;
  trace(g, pts);
  g.strokeStyle = '#FDFFE0';
  g.lineWidth = width * 0.34;
  trace(g, pts);
};

const jagged = (from: Point, bend: Point, to: Point, seed: number, rough: number): Point[] => {
  const parts = 8;
  const pts: Point[] = [];
  for (let i = 0; i <= parts; i += 1) {
    const p = curve(from, bend, to, i / parts);
    const wild = i === 0 || i === parts ? 0 : rough * (i % 2 ? 1 : -1) * (0.35 + noise(seed + i));
    pts.push({ x: p.x + wild, y: p.y + (noise(seed + i + 40) - 0.5) * (i === 0 || i === parts ? 0 : rough) });
  }
  return pts;
};

/** The hero orb as it is this frame. */
export interface OrbPose {
  x: number;
  y: number;
  r: number;
  /** Degrees. */
  turn: number;
  wide: number;
  tall: number;
  alpha: number;
  charge: number;
}

export interface Scene {
  ms: number;
  /** Fitty's fingertip now. */
  tip: Point;
  orb: OrbPose;
  /** Where the orb rests, and its full radius there. */
  home: Point;
  base: number;
  /** The XP counter, once measured. */
  target: Point | null;
  orbs: number;
  /** When the latest charge pulse hit. */
  pulseAt: number;
  /** Reduced motion: only the orb, held. */
  still: boolean;
}

const drawOrb = (g: CanvasRenderingContext2D, orb: OrbPose, seconds: number): void => {
  if (orb.alpha <= 0 || orb.r <= 0) return;
  g.save();
  g.globalAlpha = orb.alpha;
  g.translate(orb.x, orb.y);
  g.rotate((orb.turn * Math.PI) / 180);
  g.scale(orb.wide, orb.tall);
  paintEnergyOrb(g, 0, 0, orb.r, seconds, { charge: orb.charge });
  g.restore();
};

export const drawScene = (g: CanvasRenderingContext2D, width: number, height: number, s: Scene): void => {
  const { ms, tip, orb, home, target } = s;
  g.clearRect(0, 0, width, height);
  if (s.still) {
    drawOrb(g, orb, 1.3);
    return;
  }
  const w = s.base * 2.8;
  const charging = ms >= BEAT.charge && ms < BEAT.pop;
  const seed = Math.floor(ms / 48) * 17; // a new bolt shape every 48ms
  const kick = charging ? hit(ms, s.pulseAt, 140) : 0;

  if (charging) {
    // jagged splash behind the orb
    g.fillStyle = `rgba(230,255,61,${0.1 + 0.24 * kick})`;
    g.beginPath();
    for (let i = 0; i < 18; i += 1) {
      const angle = (i / 18) * Math.PI * 2;
      const reach = (i % 2 ? 0.6 : 0.78 + 0.2 * noise(seed + i)) * (1 + 0.16 * kick);
      const x = home.x + Math.cos(angle) * w * reach;
      const y = home.y + Math.sin(angle) * w * reach * 0.78;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
    g.fill();
  }

  drawOrb(g, orb, ms / 1000);

  g.lineCap = 'round';
  g.lineJoin = 'miter';
  g.miterLimit = 2; // sharp jags, without long spikes on the wide halo

  if (charging) {
    const end = { x: orb.x, y: orb.y - orb.r * 0.9 };
    const bend = { x: Math.max(tip.x, end.x) + 48, y: tip.y - 6 };
    const main = jagged(tip, bend, end, seed, 13);
    glowStroke(g, main, 4.5 + 3 * kick);
    glowStroke(g, jagged(tip, { x: bend.x - 70, y: bend.y + 50 }, { x: end.x - orb.r * 0.7, y: end.y + orb.r * 0.4 }, seed + 91, 9), 2);
    // forks off the main bolt
    [2, 5].forEach((i) => {
      const from = main[i];
      const to = { x: from.x + (noise(seed + i * 7) - 0.3) * 70, y: from.y + 18 + noise(seed + i * 11) * 30 };
      glowStroke(g, jagged(from, { x: (from.x + to.x) / 2 + 8, y: (from.y + to.y) / 2 }, to, seed + i * 13, 6), 1.4);
    });
    drawEnergySprite(g, tip.x, tip.y, 7 + 6 * kick);
  }

  // the final pop: a ring and a shower of small energy
  const after = ms - BEAT.pop;
  if (after >= 0 && after < 600) {
    const p = after / 600;
    g.strokeStyle = `rgba(204,255,0,${(1 - p) * 0.8})`;
    g.lineWidth = 1 + 7 * (1 - p);
    g.beginPath();
    g.arc(home.x, home.y, w * (0.5 + 0.75 * outCubic(p)), 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1 - inCubic(p);
    for (let i = 0; i < 22; i += 1) {
      const angle = (i / 22) * Math.PI * 2 + noise(i) * 0.5;
      const far = w * (0.5 + (0.5 + noise(i + 5) * 0.7) * outCubic(p));
      drawEnergySprite(
        g,
        home.x + Math.cos(angle) * far,
        home.y + Math.sin(angle) * far * 0.85 + 60 * p * p,
        (3.5 + noise(i + 9) * 5) * (1 - 0.6 * p),
      );
    }
    g.globalAlpha = 1;
  }

  if (!target) return;
  for (let i = 0; i < s.orbs; i += 1) {
    const start = BEAT.orbs + i * ORB_GAP;
    const p = span(ms, start, start + ORB_FLIGHT);
    if (p > 0 && p < 1) {
      const from = { x: home.x + (noise(i + 2) - 0.5) * w * 0.6, y: home.y - s.base * 0.4 };
      const bend = { x: from.x + (i % 2 ? 1 : -0.4) * (50 + noise(i + 20) * 70), y: (from.y + target.y) / 2 + (noise(i + 33) - 0.5) * 80 };
      // three fading echoes make the trail
      for (let k = 3; k >= 0; k -= 1) {
        const at = curve(from, bend, target, inOut(clamp01(p - k * 0.05)));
        g.globalAlpha = k ? 0.4 - k * 0.09 : 1;
        drawEnergySprite(g, at.x, at.y, 10 - k * 1.7);
      }
      g.globalAlpha = 1;
    }
    const arrived = ms - start - ORB_FLIGHT;
    if (arrived >= 0 && arrived < 240) {
      const q = arrived / 240;
      g.strokeStyle = `rgba(204,255,0,${1 - q})`;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(target.x, target.y, 10 + 24 * outCubic(q), 0, Math.PI * 2);
      g.stroke();
    }
  }
};
