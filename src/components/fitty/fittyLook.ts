// Where the live Fitty (FittyLive, rig public/animations/fitty_live.riv) looks. Pure, so a proof can import it.
//
// The rig's look inputs: lookX -1 = left, +1 = right; lookY -1 = eyes UP, +1 = eyes DOWN (its joystick: lookY -1 moves
// the Eyes group 12.2 px higher). Checked frame by frame on the rig (judge_panel/live_touch/look/size400b). Until
// 2026-12-18 FittyLive used + as up, so a finger above his head made him look down, and his tired and sleepy poses
// looked up (owner approval 2026-12-18, item 3; proof:look).

/** lookY's sign for "up" on fitty_live.riv. */
export const LOOK_UP = -1;
/** lookY's sign for "down". */
export const LOOK_DOWN = -LOOK_UP;

/** Low Flow rest: head and eyes droop down (dim and tired, never dead: CLAUDE.md s5). */
export const TIRED_LOOK_Y = LOOK_DOWN * 0.45;
/** Asleep after time alone: droops lower. */
export const NAP_LOOK_Y = LOOK_DOWN * 0.55;
/** Woken: a short glance up at you. */
export const WAKE_LOOK_Y = LOOK_UP * 0.2;

const clamp = (v: number, lim: number): number => Math.max(-lim, Math.min(lim, v));

export interface LookBox { left: number; top: number; width: number; height: number }

/** The look toward a point on screen (a finger), from his head (about a third down his box). `capX` / `capY` limit it. */
export const lookToward = (clientX: number, clientY: number, box: LookBox, capX = 1, capY = 1): { x: number; y: number } => {
  const reach = Math.max(box.width, 260);
  const x = clamp((clientX - (box.left + box.width / 2)) / reach, Math.min(1, capX));
  // a finger ABOVE his head (clientY smaller) is "up": LOOK_UP
  const y = clamp(LOOK_UP * ((box.top + box.height * 0.3) - clientY) / reach, Math.min(1, capY));
  return { x, y };
};
