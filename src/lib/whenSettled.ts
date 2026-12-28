/**
 * Run work that may wait until a just-opened screen has painted and its entrance is over: a fixed pause (the dock tab's
 * 140 ms fade, the Coach's staggered buttons), then the next idle moment. Returns a cancel function for effect cleanup.
 */
const SETTLE_MS = 800;
const IDLE_TIMEOUT_MS = 2000;

export const whenSettled = (fn: () => void): (() => void) => {
  let idle: number | undefined;
  const timer = window.setTimeout(() => {
    if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(() => fn(), { timeout: IDLE_TIMEOUT_MS });
    else fn();
  }, SETTLE_MS);
  return () => {
    window.clearTimeout(timer);
    if (idle !== undefined) window.cancelIdleCallback(idle);
  };
};
