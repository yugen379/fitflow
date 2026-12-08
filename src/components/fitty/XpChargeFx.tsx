import React from 'react';

// avoid-ai-design-ignore: M1 M4 (the battery glow and spring-like pops are the
// owner's brief: Duolingo-grade reward motion)
// Pieces of the XP recharge: the beat times, easing, the battery, and the one
// canvas that draws lightning, sparks and XP crystals. Everything on the canvas
// is worked out from the clock, so there is no particle state to clean up.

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

const crystal = (g: CanvasRenderingContext2D, x: number, y: number, r: number, turn: number, colour: string): void => {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const at = (dx: number, dy: number) => [x + dx * cos - dy * sin, y + dx * sin + dy * cos] as const;
  g.fillStyle = colour;
  g.beginPath();
  g.moveTo(...at(0, -r * 1.5));
  g.lineTo(...at(r * 0.85, 0));
  g.lineTo(...at(0, r * 1.5));
  g.lineTo(...at(-r * 0.85, 0));
  g.closePath();
  g.fill();
};

export interface Scene {
  ms: number;
  /** Fitty's fingertip now. */
  tip: Point;
  battery: Point;
  batteryW: number;
  batteryH: number;
  /** The XP counter, once measured. */
  target: Point | null;
  orbs: number;
  /** When the latest charge pulse hit. */
  pulseAt: number;
}

export const drawScene = (g: CanvasRenderingContext2D, width: number, height: number, s: Scene): void => {
  const { ms, tip, battery, batteryW: w, batteryH: h, target } = s;
  g.clearRect(0, 0, width, height);
  g.lineCap = 'round';
  g.lineJoin = 'miter';
  g.miterLimit = 2; // sharp jags, without long spikes on the wide halo

  if (ms >= BEAT.charge && ms < BEAT.pop) {
    const seed = Math.floor(ms / 48) * 17; // a new bolt shape every 48ms
    const kick = hit(ms, s.pulseAt, 140);

    // jagged splash behind the battery
    g.fillStyle = `rgba(230,255,61,${0.16 + 0.3 * kick})`;
    g.beginPath();
    for (let i = 0; i < 18; i += 1) {
      const angle = (i / 18) * Math.PI * 2;
      const reach = (i % 2 ? 0.6 : 0.78 + 0.2 * noise(seed + i)) * (1 + 0.16 * kick);
      const x = battery.x + Math.cos(angle) * w * reach;
      const y = battery.y + Math.sin(angle) * w * reach * 0.78;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
    g.fill();

    const end = { x: battery.x, y: battery.y - h * 0.44 };
    const bend = { x: Math.max(tip.x, end.x) + 48, y: tip.y - 6 };
    const main = jagged(tip, bend, end, seed, 13);
    glowStroke(g, main, 4.5 + 3 * kick);
    glowStroke(g, jagged(tip, { x: bend.x - 70, y: bend.y + 50 }, { x: end.x - w * 0.3, y: end.y + 6 }, seed + 91, 9), 2);
    // forks off the main bolt
    [2, 5].forEach((i) => {
      const from = main[i];
      const to = { x: from.x + (noise(seed + i * 7) - 0.3) * 70, y: from.y + 18 + noise(seed + i * 11) * 30 };
      glowStroke(g, jagged(from, { x: (from.x + to.x) / 2 + 8, y: (from.y + to.y) / 2 }, to, seed + i * 13, 6), 1.4);
    });
    crystal(g, tip.x, tip.y, 7 + 6 * kick, ms / 90, '#FDFFE0');
  }

  // the final pop: a ring and a shower of shards
  const after = ms - BEAT.pop;
  if (after >= 0 && after < 600) {
    const p = after / 600;
    g.strokeStyle = `rgba(204,255,0,${(1 - p) * 0.8})`;
    g.lineWidth = 1 + 7 * (1 - p);
    g.beginPath();
    g.arc(battery.x, battery.y, w * (0.5 + 0.75 * outCubic(p)), 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1 - inCubic(p);
    for (let i = 0; i < 26; i += 1) {
      const angle = (i / 26) * Math.PI * 2 + noise(i) * 0.5;
      const far = w * (0.55 + (0.5 + noise(i + 5) * 0.7) * outCubic(p));
      crystal(
        g,
        battery.x + Math.cos(angle) * far,
        battery.y + Math.sin(angle) * far * 0.85 + 60 * p * p,
        (3 + noise(i + 9) * 4) * (1 - 0.6 * p),
        angle + p * 5,
        i % 3 ? LIME : '#FDFFE0',
      );
    }
    g.globalAlpha = 1;
  }

  if (!target) return;
  for (let i = 0; i < s.orbs; i += 1) {
    const start = BEAT.orbs + i * ORB_GAP;
    const p = span(ms, start, start + ORB_FLIGHT);
    if (p > 0 && p < 1) {
      const from = { x: battery.x + (noise(i + 2) - 0.5) * w * 0.6, y: battery.y - h * 0.2 };
      const bend = { x: from.x + (i % 2 ? 1 : -0.4) * (50 + noise(i + 20) * 70), y: (from.y + target.y) / 2 + (noise(i + 33) - 0.5) * 80 };
      // three fading echoes make the trail
      for (let k = 3; k >= 0; k -= 1) {
        const at = curve(from, bend, target, inOut(clamp01(p - k * 0.05)));
        g.globalAlpha = k ? 0.35 - k * 0.08 : 1;
        crystal(g, at.x, at.y, 8 - k * 1.3, p * 6 + i, LIME);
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

interface BatteryProps {
  width: React.CSSProperties['width'];
  fillRef: React.Ref<HTMLSpanElement>;
  numberRef: React.Ref<HTMLSpanElement>;
}

/** Our battery: a lime shell, slanted charge filling from the left, the gain on its face. */
export const Battery: React.FC<BatteryProps> = ({ width, fillRef, numberRef }) => (
  <span className="relative block h-full" style={{ width }}>
    <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ right: 12, border: `5px solid ${LIME}`, borderRadius: 16, background: '#0B1200' }}>
      <span className="absolute overflow-hidden" style={{ inset: 5, borderRadius: 7 }}>
        <span ref={fillRef} className="absolute inset-0 block" style={{ background: LIME, transformOrigin: '0% 50%', transform: 'scaleX(0)' }} />
        <span className="absolute inset-x-0 top-0 block h-[28%]" style={{ background: 'rgba(255,255,255,0.28)' }} />
      </span>
    </span>
    <span className="absolute block" style={{ right: 0, top: '31%', height: '38%', width: 9, background: LIME, borderRadius: '0 6px 6px 0' }} />
    <span className="absolute inset-y-0 left-0 flex items-center justify-center" style={{ right: 12 }}>
      <span
        ref={numberRef}
        className="block font-display font-bold leading-none tabular-nums"
        style={{ color: '#FFFFFF', textShadow: '-2px -2px 0 #0B1200, 2px -2px 0 #0B1200, -2px 2px 0 #0B1200, 2px 2px 0 #0B1200, 0 4px 0 #0B1200' }}
      />
    </span>
  </span>
);
