/**
 * Warm-ups one at a time (2026-12-29). Several started from one timer run back to back, and the page draws nothing until the last
 * one is done. Here each waits for a drawn frame and a spare moment, so the page can draw and answer a touch between them.
 */
const wait = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

/** After the next frame has been drawn. A hidden page draws none, so it goes on after `capMs` in any case. */
export const afterPaint = (capMs = 120): Promise<void> => new Promise((done) => {
  const cap = setTimeout(done, capMs);
  // a task started inside the frame runs once that frame has been handed over
  requestAnimationFrame(() => { setTimeout(() => { clearTimeout(cap); done(); }, 0); });
});

/** A drawn frame, then a spare moment (or `timeout` ms, on a page that never has one). */
export const idleSlice = async (timeout = 1000): Promise<void> => {
  await afterPaint();
  await new Promise<void>((done) => {
    const ric = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(() => done(), { timeout }); else setTimeout(done, 50);
  });
};

/** How often a held queue looks again, and the longest one job may keep the next one waiting (it carries on by itself). */
const HELD_MS = 500;
const JOB_CAP_MS = 4000;

export interface QueueRules {
  /** True: wait (a celebration is on screen). Nothing is dropped, the queue goes on afterwards. */
  held?: () => boolean;
  /** True: the owner has gone, end here. */
  stopped?: () => boolean;
}

/** A spare moment in which the queue is not held. False: stopped. */
export const nextTurn = async ({ held, stopped }: QueueRules = {}): Promise<boolean> => {
  await idleSlice();
  while (!stopped?.() && held?.()) { await wait(HELD_MS); await idleSlice(); }
  return !stopped?.();
};

/** Runs the jobs in order, each in its own spare moment. One that fails never stops the others. */
export const runInTurn = async (jobs: ReadonlyArray<() => unknown>, rules: QueueRules = {}): Promise<void> => {
  for (const job of jobs) {
    if (!(await nextTurn(rules))) return;
    try { await Promise.race([Promise.resolve(job()), wait(JOB_CAP_MS)]); } catch { /* a warm-up only: the real use does it again */ }
  }
};
