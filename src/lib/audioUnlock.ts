/**
 * Sound on iPhone (owner, 2027-01-01: "and sounds. The celebration voices").
 *
 * Safari only lets a page make sound from inside a tap. The app's sound engines are built ahead of
 * time, a few seconds after launch, so there they started asleep, and the resume() at the first
 * celebration came from a timer: refused, every sound silent. A phone call or the lock screen also
 * leaves an engine "interrupted" on iOS, which nothing woke up again.
 *
 * So every touch wakes whatever engine is not running. It costs one property read per touch.
 */
type Engine = () => AudioContext | null;
const engines = new Set<Engine>();

/** Wakes the engine if it is asleep ('suspended') or was cut off by the phone ('interrupted', iOS only). */
export const wake = (ctx: AudioContext): void => {
  if (ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
};

const wakeAll = (): void => {
  engines.forEach((engine) => { const ctx = engine(); if (ctx) wake(ctx); });
};

let listening = false;
/** `engine` hands over its AudioContext, or null before it has one. */
export const unlockWithTouch = (engine: Engine): void => {
  engines.add(engine);
  if (listening || typeof window === 'undefined' || !window.addEventListener) return;
  listening = true;
  // Safari counts the END of a touch as the gesture, not its start.
  for (const type of ['touchend', 'pointerup', 'click', 'keydown']) {
    window.addEventListener(type, wakeAll, { capture: true, passive: true });
  }
};
