// One confetti cannon for the Grand Finale, drawn in a web worker (perf, 2026-12-13).
// canvas-confetti on the main thread cost the Grand Finale's lockup a 400+ ms freeze on a
// 4x-throttled CPU (140 + 5 x 46 particles while the badges fly in). With an
// OffscreenCanvas the particles are drawn off the main thread; devices without one fall
// back to the ordinary cannon. CSP: worker-src 'self' blob: (index.html) allows it.
import confetti from 'canvas-confetti';
import { fxProbe } from './fxProbe';

type Fire = (opts?: confetti.Options) => unknown;
let cannon: Fire | null = null;
/** The cannon's own canvas (null when it fell back to canvas-confetti's shared one). */
let layer: HTMLCanvasElement | null = null;

// ── Keep the numbers clear ──────────────────────────────────────────────
// The confetti layer is above every screen, so a piece that falls across a count or its label
// covers the number the screen is about (Codex r10 evidence: 260+ frames on the Super Streak count
// and the Grand Chest's +100). The layer is masked with a soft hole round each total
// ([data-total]) and its label ([data-total-label]); the pieces fade out as they near one.
/** Clear room round a total (24 px) plus the largest piece's half-width (10 px). */
const HOLE_PX = 34;
/** The hole is an ellipse, solid to 70 % of its radius, fading out to 100 %. */
const HOLE_CORE = 0.7;
/** How often the holes are re-measured while pieces fall. */
const KEEP_EVERY_MS = 80;
type Hole = { cx: number; cy: number; a: number; b: number };
let holes: Hole[] = [];
let painted = '';
const measureHoles = (): Hole[] => {
  const out: Hole[] = [];
  document.querySelectorAll('[data-total], [data-total-label]').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom < 0 || r.top > window.innerHeight) return;
    // the rect grown by HOLE_PX sits inside the ellipse's solid core: its corners land on HOLE_CORE
    const k = Math.SQRT2 / HOLE_CORE;
    out.push({ cx: r.left + r.width / 2, cy: r.top + r.height / 2, a: (r.width / 2 + HOLE_PX) * k, b: (r.height / 2 + HOLE_PX) * k });
  });
  return out;
};
const paintHoles = (c: HTMLCanvasElement) => {
  holes = measureHoles();
  const layers = holes.map((h) => `radial-gradient(closest-side, #000 ${HOLE_CORE * 100}%, transparent) ${Math.round(h.cx - h.a)}px ${Math.round(h.cy - h.b)}px / ${Math.round(h.a * 2)}px ${Math.round(h.b * 2)}px no-repeat`);
  // the solid layer on top takes away the holes beneath it (they add up where two overlap)
  const img = holes.length ? ['linear-gradient(#000, #000)', ...layers].join(', ') : '';
  const op = holes.length ? ['subtract', ...layers.map(() => 'add')].join(', ') : '';
  // the style is only written when a hole moved (a write restyles the layer)
  if (img === painted) return;
  painted = img;
  c.style.setProperty('-webkit-mask', img);
  c.style.setProperty('mask', img);
  c.style.setProperty('mask-composite', op);
};
/** How visible a piece at (x, y) is through the mask: 0 inside a hole's core, 1 outside every hole. */
const seenAt = (x: number, y: number): number => holes.reduce((v, h) => {
  const d = Math.hypot((x - h.cx) / h.a, (y - h.cy) / h.b);
  return Math.min(v, d <= HOLE_CORE ? 0 : d >= 1 ? 1 : (d - HOLE_CORE) / (1 - HOLE_CORE));
}, 1);
let keepUntil = 0;
let keepTimer = 0;
/** Re-measures the holes, every KEEP_EVERY_MS, while pieces may still be falling (the screens move as they cascade in). */
const keepClear = (ms: number) => {
  if (!layer) return;
  keepUntil = Math.max(keepUntil, performance.now() + ms);
  paintHoles(layer);
  if (keepTimer) return;
  // On a timer, not in a frame: a timer runs after the frame has been laid out, so reading the rects costs no
  // layout; in a frame callback it ran after motion's style writes and forced a layout every frame (proof:reward
  // frame timing). 80 ms apart: a total that slides in is at most a few px ahead of its hole, inside the margin.
  keepTimer = window.setInterval(() => {
    if (!layer || performance.now() > keepUntil) { window.clearInterval(keepTimer); keepTimer = 0; return; }
    paintHoles(layer);
  }, KEEP_EVERY_MS);
};

/**
 * Dev only, while the evidence harness listens (fxProbe): the cannon draws on the main thread, on
 * a canvas whose pieces are reported as they are painted (a worker's canvas cannot be seen).
 * canvas-confetti sizes its canvas in CSS px, so its coordinates are the viewport's.
 */
const probeCannon = (probe: NonNullable<ReturnType<typeof fxProbe>>): Fire => {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '170' });
  document.body.appendChild(canvas);
  const g = canvas.getContext('2d');
  if (g) {
    // a piece's alpha as it is seen: its own fade times the keep-clear mask's at that point
    const alpha = (x: number, y: number) => { const m = /rgba\([^)]*,\s*([\d.]+)\)/.exec(String(g.fillStyle)); return (m ? Number(m[1]) : 1) * seenAt(x, y); };
    const ellipse = g.ellipse.bind(g);
    g.ellipse = (x: number, y: number, rx: number, ry: number, ...rest: [number, number, number, boolean?]) => {
      probe({ src: 'confetti', x, y, r: Math.max(rx, ry), a: alpha(x, y) });
      ellipse(x, y, rx, ry, ...rest);
    };
    const moveTo = g.moveTo.bind(g);
    // a square piece: from its corner, about 10 px x its scalar across
    g.moveTo = (x: number, y: number) => { probe({ src: 'confetti', x: x + 5, y: y + 5, r: 10, a: alpha(x + 5, y + 5) }); moveTo(x, y); };
  }
  layer = canvas;
  return confetti.create(canvas, { resize: true, useWorker: false, disableForReducedMotion: true });
};

const make = (): Fire => {
  const probe = fxProbe();
  if (probe) return probeCannon(probe);
  const canOffscreen = typeof window !== 'undefined' && 'OffscreenCanvas' in window
    && typeof HTMLCanvasElement !== 'undefined' && 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
  if (!canOffscreen) return confetti;
  try {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '170' });
    document.body.appendChild(canvas);
    layer = canvas;
    return confetti.create(canvas, { resize: true, useWorker: true, disableForReducedMotion: true });
  } catch {
    return confetti;
  }
};

/** Fires confetti, off the main thread where the device allows it. */
export const fireConfetti = (opts: confetti.Options): void => {
  cannon ??= make();
  // as long as its pieces can live: ticks frames, counted at 8 fps (a busy phone draws them far slower than
  // 60 Hz, and they live longer), and a margin
  keepClear((opts.ticks ?? 200) * 125 + 1000);
  void cannon(opts);
};

/** Sets the cannon up ahead of time, so the first shot is not paid mid-animation. */
export const warmConfetti = (): void => { cannon ??= make(); };
