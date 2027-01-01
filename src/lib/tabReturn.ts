/**
 * Coming back to a dock tab. React <Activity> runs every effect of the page again when it is shown, so each entrance (rows fading in,
 * rings filling, 91 heatmap squares) played again at every return: half a second to over a second of extra drawing per tap, 10-20 late
 * frames (owner's phone, 2027-01-02). Only the screen the app opens on has an entrance; a tab is simply there.
 * Animations started later (a press, a new number, a win) are untouched.
 */
import { quiet } from './scrolling';

/** Motion's own switch. Loaded on the side: a plain import put the whole library into the app's first file (proof:perf). */
let motion: { skipAnimations?: boolean } = {};
void import('motion/react').then((m) => { motion = m.MotionGlobalConfig; }).catch(() => { /* returns then play their entrances */ });

/** The page's own effects, and the first "is it in view" answers that start the whileInView ones, are all in by then. */
const RETURN_MS = 260;
let timer = 0;
/** Call before the returning page's effects run. */
export const tabReturns = (): void => {
  motion.skipAnimations = true;
  quiet(RETURN_MS);
  window.clearTimeout(timer);
  timer = window.setTimeout(() => { motion.skipAnimations = false; }, RETURN_MS);
};
