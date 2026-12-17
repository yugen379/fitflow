// Where Fitty's recorded lines land, and the gates for the small inline ones on Home (owner /goal item 5,
// 2026-12-17: "Duo's reactions have voice and sound effects timed to the motion. Fitty's are silent").
//
// A line starts just AFTER the reaction's hit (the landing, the stamp, the lid), never over it: each
// screen times its line as <its own hit cue> + VOICE_AFTER_HIT_MS (scripts/voice-wire-proof.mjs reads
// the same constants). No imports: fittyVictory.ts (kept dependency-free) arms the meal line from here.

/** A line starts this long after the hit it answers, so the hit is heard first. */
export const VOICE_AFTER_HIT_MS = 150;

// ── Meal: once per log action, at most once per MEAL_GAP_MS ──
// The log screens call celebrateTask('meal') once per action (a multi-item log too) and never on an
// offline replay: that call arms the line. Home's Fitty says it with the nod the log gets (his point),
// whenever that nod really plays (Home may be behind another tab until then).
/** An armed meal line older than this is dropped (the nod it was for never played). */
export const MEAL_ARM_MS = 10 * 60_000;
/** Two meal lines are at least this far apart. */
export const MEAL_GAP_MS = 20_000;
let mealArmedAt = 0;
let lastMealLine = -Infinity;

/** A meal was just logged (one call per log action). */
export const armMealVoice = (): void => { mealArmedAt = Date.now(); };

/** Home's nod for a log is starting: true when it should say a meal line now (consumes the arm). */
export const takeMealVoice = (): boolean => {
  const now = Date.now();
  const armed = mealArmedAt > 0 && now - mealArmedAt <= MEAL_ARM_MS;
  mealArmedAt = 0;
  if (!armed || now - lastMealLine < MEAL_GAP_MS) return false;
  lastMealLine = now;
  return true;
};

// ── Tap: about one tap in three, at most one line per TAP_GAP_MS ──
/** Taps 1, 1 + TAP_EVERY, 1 + 2 * TAP_EVERY ... may speak (a counter, so it is the same every time). */
export const TAP_EVERY = 3;
export const TAP_GAP_MS = 8000;
let taps = 0;
let lastTapLine = -Infinity;

/** Fitty was tapped: true when this tap may get a line (counts the tap). */
export const tapMaySpeak = (): boolean => {
  taps += 1;
  return (taps - 1) % TAP_EVERY === 0 && Date.now() - lastTapLine >= TAP_GAP_MS;
};

/** A tap line was started. */
export const tapSpoke = (): void => { lastTapLine = Date.now(); };
