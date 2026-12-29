import React, { useLayoutEffect } from 'react';

/**
 * The splash stays until the first real screen has drawn itself (2026-12-29). It used to leave at about 1.1 s, onto a loading bar, then
 * grey boxes, then Home, whose first drawing made the phone's graphics driver prepare some 60 new programs in one go: a freeze of
 * about 450 ms in plain sight, at every start. Now that happens behind the splash.
 */
let isUp = false;
let up: () => void = () => {};
const shown = new Promise<void>((done) => { up = () => { if (!isUp) performance.mark('ff-first-screen'); isUp = true; done(); }; });
export const firstScreenIsUp = (): boolean => isUp;
export const firstScreenShown = (): Promise<void> => shown;

/** Put beside a page (inside its Suspense): says the page itself is there, not its placeholder. */
export const FirstScreenUp: React.FC = () => {
  useLayoutEffect(() => { up(); }, []);
  return null;
};

/** Frames this short, this many in a row: the first drawing is over. */
const SMOOTH_MS = 40;
const SMOOTH_FRAMES = 5;
const DRAW_MIN_MS = 250;
const DRAW_CAP_MS = 400;

/** After the first screen is there and its drawing has calmed down. The caller holds the overall limit. */
export const firstScreenDrawn = async (): Promise<void> => {
  await shown;
  await new Promise<void>((done) => {
    const cap = window.setTimeout(done, DRAW_CAP_MS);
    const t0 = performance.now();
    let last = t0;
    let smooth = 0;
    const frame = (now: number) => {
      smooth = now - last < SMOOTH_MS ? smooth + 1 : 0;
      last = now;
      if (smooth >= SMOOTH_FRAMES && now - t0 >= DRAW_MIN_MS) { window.clearTimeout(cap); done(); return; }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
};
