// One confetti cannon for the Grand Finale, drawn in a web worker (perf, 2026-12-13).
// canvas-confetti on the main thread cost the Grand Finale's lockup a 400+ ms freeze on a
// 4x-throttled CPU (140 + 5 x 46 particles while the badges fly in). With an
// OffscreenCanvas the particles are drawn off the main thread; devices without one fall
// back to the ordinary cannon. CSP: worker-src 'self' blob: (index.html) allows it.
import confetti from 'canvas-confetti';

type Fire = (opts?: confetti.Options) => unknown;
let cannon: Fire | null = null;

const make = (): Fire => {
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
