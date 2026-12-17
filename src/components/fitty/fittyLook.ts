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

// ── Live touches (owner-approved demo zz-preview/fitty-live-touch, 2026-12-18 item 4) ──

/** A look toward a finger is capped: the rig's look is a roll of head (±25°) + neck (±12°), so full corner values tilt
 *  his head ~37° (judge_panel/live_touch/look/size400b); 0.6 / 0.45 still reads clearly as "looking there". */
export const LOOK_CAP_X = 0.6;
export const LOOK_CAP_Y = 0.45;
/** A tap anywhere: he turns to it (spring, ~200 ms to settle) and holds it this long, then looks home. */
export const TAP_HOLD_MS = 1200;
export const TAP_TAU_MS = 70;
/** Home again after a look: a slower spring. */
export const HOME_TAU_MS = 220;
/** A tap on Fitty: the happy eyes last this long. */
export const HAPPY_MS = 700;

/** A scroll: a small glance with the page (it scrolls down: he glances up), `v` the page's speed in px/ms (down > 0). */
export const scrollGlance = (v: number): { x: number; y: number } => ({
  x: clamp(v * 0.05, 0.12),
  y: clamp(LOOK_UP * v * 0.35, 0.4),
});
/** After the scroll stops (160 ms quiet), the glance springs home with this time constant (settled in ~0.6 s). */
export const SCROLL_STOP_MS = 160;
export const SCROLL_HOME_TAU_MS = 260;

export type AwayDepth = 'doze' | 'sleep' | 'deep';
/** Idle on screen this long: he dozes. */
export const IDLE_DOZE_MS = 45_000;
/** Away (app in the background, or closed) this long: doze (10 min, as before), sleep (1 h), deep sleep (1 day). */
export const awayDepth = (goneMs: number): AwayDepth | null =>
  goneMs >= 24 * 3_600_000 ? 'deep' : goneMs >= 3_600_000 ? 'sleep' : goneMs >= 10 * 60_000 ? 'doze' : null;
/** His head droops DOWN as he sleeps deeper; sleep and deep sleep breathe (a slow bob). */
export const sleepLookY = (d: AwayDepth, nowMs: number): number => {
  const droop = d === 'doze' ? 0.35 : d === 'sleep' ? 0.55 : 0.75;
  const per = d === 'deep' ? 4200 : 3200;
  return LOOK_DOWN * droop + (d === 'doze' ? 0 : 0.07 * Math.sin((nowMs / per) * Math.PI * 2));
};
/** The aura dims as he sleeps deeper. */
export const sleepAura = (d: AwayDepth): number => (d === 'doze' ? 0.75 : d === 'sleep' ? 0.55 : 0.4);

/**
 * How long after a touch his poke (react-poke) starts. A tap ON him starts it on the touch, asleep or not (the phone
 * test of 2026-12-18 measured 453 ms: the wake used to wait 450 ms before the poke). A tap elsewhere that wakes him
 * gives his surprise first (wide eyes, the snap up), then the hop.
 */
export const WAKE_HOP_MS = 420;
export const pokeLeadMs = (onFitty: boolean, waking: boolean): number => (onFitty || !waking ? 0 : WAKE_HOP_MS);
