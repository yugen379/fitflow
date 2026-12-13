// One confetti cannon for the Grand Finale, drawn in a web worker (perf, 2026-12-13).
// canvas-confetti on the main thread cost the Grand Finale's lockup a 400+ ms freeze on a
// 4x-throttled CPU (140 + 5 x 46 particles while the badges fly in). With an
// OffscreenCanvas the particles are drawn off the main thread; devices without one fall
// back to the ordinary cannon. CSP: worker-src 'self' blob: (index.html) allows it.
import confetti from 'canvas-confetti';
import { fxProbe } from './fxProbe';

type Fire = (opts?: confetti.Options) => unknown;
let cannon: Fire | null = null;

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
    const alpha = () => { const m = /rgba\([^)]*,\s*([\d.]+)\)/.exec(String(g.fillStyle)); return m ? Number(m[1]) : 1; };
    const ellipse = g.ellipse.bind(g);
    g.ellipse = (x: number, y: number, rx: number, ry: number, ...rest: [number, number, number, boolean?]) => {
      probe({ src: 'confetti', x, y, r: Math.max(rx, ry), a: alpha() });
      ellipse(x, y, rx, ry, ...rest);
    };
    const moveTo = g.moveTo.bind(g);
    // a square piece: from its corner, about 10 px x its scalar across
    g.moveTo = (x: number, y: number) => { probe({ src: 'confetti', x: x + 5, y: y + 5, r: 10, a: alpha() }); moveTo(x, y); };
  }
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
    return confetti.create(canvas, { resize: true, useWorker: true, disableForReducedMotion: true });
  } catch {
    return confetti;
  }
};

/** Fires confetti, off the main thread where the device allows it. */
export const fireConfetti = (opts: confetti.Options): void => {
  cannon ??= make();
  void cannon(opts);
};

/** Sets the cannon up ahead of time, so the first shot is not paid mid-animation. */
export const warmConfetti = (): void => { cannon ??= make(); };
