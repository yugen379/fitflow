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

// ── Tap, scroll, left alone, welcome back (demo touch_demo, 2026-12-22) ──

/** His head's centre, as a share of his box's height from its top (Home's hero box has headroom over him). */
export const HEAD_AT = 0.45;
/** Every look while he is awake stays inside LOOK_CAP_X / LOOK_CAP_Y; asleep his head may hang this low (the old deep sleep: 0.82). */
export const NAP_CAP_Y = 0.82;
/** A finger: twice the old gain, so a tap beside him already turns him as far as the cap lets him. */
const FINGER_GAIN = 2;
export const lookAtFinger = (clientX: number, clientY: number, b: LookBox): { x: number; y: number } => {
  // lookToward measures from 30% down the box; his head is at HEAD_AT
  const p = lookToward(clientX, clientY, { left: b.left, top: b.top + b.height * (HEAD_AT - 0.3), width: b.width, height: b.height });
  return { x: clamp(p.x * FINGER_GAIN, LOOK_CAP_X), y: clamp(p.y * FINGER_GAIN, LOOK_CAP_Y) };
};

/** Left alone on screen this long he gets bored: half lids, he looks about. (He falls asleep after FittyHomeTouches AWAY_AFTER_MS.) */
export const BORED_MS = 15_000;
/** react-foryou, 60 fps: his hands meet at his waist by f23 and stay there to f39, then open to you from f46 to f58. Asleep = its clock
 *  slowed to FOLD_RATE and stopped at FOLD_AT_S. */
export const FOLD_AT_S = 33 / 60, FOLD_RATE = 0.45;
/** Asleep and settled he is drawn about 12 times a second: this wait, then the next frame. */
export const NAP_TICK_MS = 66;
/** The wake: the held move runs on at WAKE_RATE, hands open to you, home by WAKE_MS (111 frames). Its hit is his highest point (398-417 ms, measured). */
export const WAKE_RATE = 1.15, WAKE_MS = 1850, WAKE_HIT_MS = 400;
/** Woken from the folded sleep his arms come down slower: from WAKE_TAIL_AT_MS the move runs at WAKE_TAIL_RATE, so it is home later (2300 ms). */
export const WAKE_TAIL_AT_MS = 1150, WAKE_TAIL_RATE = 0.7;
export const WAKE_FOLDED_MS = Math.round(WAKE_TAIL_AT_MS + ((WAKE_MS - WAKE_TAIL_AT_MS) * WAKE_RATE) / WAKE_TAIL_RATE);
/** The tap's answer: rig `hype`, 60 frames, both arms up, two hops. */
export const FLEX_MS = 1050;
/** The tap and the wake: his arms or his head are up this fast, so the camera must be out this fast too. */
export const FAST_CAMERA_IN_MS = 60;
/** Scrolled back to him he throws his arms up at most this often; sooner he only bounces. */
export const GREET_AGAIN_MS = 15_000;
/** After a scroll stops he keeps looking that way this long, then looks home. */
export const SCROLL_HOLD_MS = 420;

/** A spring for his height (1 = his own; shorter is wider). */
export class Squash {
  y = 1;
  v = 0;
  /** Push him down (v < 0) or up. */
  hit(v: number): void { this.v += v; }
  /** One step toward `to`; false once he has settled there (then exactly there, at rest). */
  step(dtMs: number, to: number): boolean {
    let left = Math.min(120, dtMs) / 1000;
    while (left > 0) {
      const h = Math.min(left, 0.008);
      this.v += (-260 * (this.y - to) - 15 * this.v) * h;
      this.y += this.v * h;
      left -= h;
    }
    this.y = Math.max(0.86, Math.min(1.05, this.y));
    if (Math.abs(this.y - to) > 0.0006 || Math.abs(this.v) > 0.004) return true;
    this.y = to; this.v = 0;
    return false;
  }
  get x(): number { return 1 + (1 - this.y) * 0.6; }
}

/** Which scrolls he answers: only ones a person makes (a finger, a wheel or a key moments ago, and the fling after it), in steps of
 *  at least SCROLL_STEP_PX. Small steps add up, so a slow drag still counts; a page that moves by itself never does. */
export const SCROLL_STEP_PX = 6;
const SCROLL_TOUCH_MS = 1200, SCROLL_RIDE_MS = 150;
export class ScrollSteps {
  private from = 0;
  private touchedAt = -Infinity;
  private lastAt = -Infinity;
  /** The page is here now, and nothing is under way (Home shown again). */
  reset(y: number): void { this.from = y; this.lastAt = -Infinity; }
  touch(now: number): void { this.touchedAt = now; }
  /** null: not a person's scroll. 0: theirs, but too small yet. Otherwise px since the last answered step (down > 0). */
  step(y: number, now: number): number | null {
    if (now - this.touchedAt > SCROLL_TOUCH_MS && now - this.lastAt > SCROLL_RIDE_MS) { this.from = y; return null; }
    this.lastAt = now;
    const d = y - this.from;
    if (Math.abs(d) < SCROLL_STEP_PX) return 0;
    this.from = y;
    return d;
  }
}

/** A text field has the focus (the same test as StickerHost). */
export const textFocused = (): boolean => {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) return true;
  return el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'range', 'file', 'submit'].includes((el as HTMLInputElement).type);
};
let coverAt = -Infinity;
let cover = false;
/** A sheet, dialog or full-screen celebration covers the page (the same test as StickerHost; hidden dock tabs have no boxes, so they
 *  do not count). Looked up at most every 200 ms. */
export const coverOpen = (now = performance.now()): boolean => {
  if (now - coverAt < 200) return cover;
  coverAt = now;
  cover = Array.from(document.querySelectorAll('[aria-modal="true"], [role="dialog"], .fixed.inset-0:not(.pointer-events-none)')).some((el) => el.getClientRects().length > 0);
  return cover;
};
