// Form check photo review: parsing, the on-device fallback, the capture moment
// and the XP it is worth.
//
// Pure and Firebase-free: geminiService (which must stay Firebase-free) and the
// proof harness (scripts/session-proof.mjs) both import it.
//
// The pipeline: the camera is open, MediaPipe measures every frame
// (formRules.ts); at the bottom of a rep this module says "now", one still is
// taken, downscaled, and sent once with the measurements to Gemini through the
// geminiProxy function. The answer is parsed here. If the AI cannot answer
// (offline, quota, an older server), the review is built from the measured
// frames instead, so the user always gets one.

import { classifyMovement, type FormVerdict, type Movement } from './formRules';
import { msg } from '../i18n/i18n';

export type ReviewSource = 'ai' | 'device';

export interface FormReview {
  /** 0-10. 0 means nobody was in the photo: no XP, ask for a retake. */
  score: number;
  /** What is already good, 0-3 items. */
  good: string[];
  /** Concrete cues to improve, 0-3 items. */
  improve: string[];
  /** 'ai' text is already in the user's language; 'device' text is an English key for tDyn(). */
  source: ReviewSource;
}

// ---------------------------------------------------------------------------
// XP. Must match functions/src/xp.ts (FORM_XP there); the proof compares them.
// ---------------------------------------------------------------------------
export const FORM_XP = { base: 10, bonus: 5, bonusAt: 8, maxPerWorkout: 3 } as const;

/** XP one finished form check is worth. Nothing for an empty photo. */
export const formCheckXp = (score: number): number => {
  if (!Number.isFinite(score) || score <= 0) return 0;
  return FORM_XP.base + (score >= FORM_XP.bonusAt ? FORM_XP.bonus : 0);
};

/** XP for a session's form checks, counted the way the server counts them. */
export const sessionFormXp = (checks: ReadonlyArray<{ avgRating: number }>): number =>
  checks.filter((c) => Number(c.avgRating) > 0).slice(0, FORM_XP.maxPerWorkout)
    .reduce((n, c) => n + formCheckXp(Number(c.avgRating)), 0);

/**
 * The score one opening of the camera is saved (and paid) with: the average of
 * its scored photos, to one decimal. The review sheet shows XP from this same
 * number, so what it promises is what the server pays.
 */
export const averageReviewScore = (reviews: ReadonlyArray<{ score: number }>): number => {
  const scored = reviews.filter((r) => r.score > 0);
  if (!scored.length) return 0;
  return Math.round((scored.reduce((a, r) => a + r.score, 0) / scored.length) * 10) / 10;
};

// ---------------------------------------------------------------------------
// Which exercises the camera can judge.
// ---------------------------------------------------------------------------

/** A move the on-device rules know (squat, push-up, lunge, plank ...). */
export const isCameraSuitable = (exerciseName: string | null | undefined): boolean =>
  !!exerciseName && classifyMovement(exerciseName) !== 'generic';

// ---------------------------------------------------------------------------
// Parsing the AI answer.
// ---------------------------------------------------------------------------

const MAX_ITEM = 120;
const cleanList = (v: unknown): string[] => {
  if (!Array.isArray(v)) return typeof v === 'string' && v.trim() ? [v.trim().slice(0, MAX_ITEM)] : [];
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== 'string') continue;
    const s = item.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM);
    if (s && !out.includes(s)) out.push(s);
    if (out.length === 3) break;
  }
  return out;
};

/**
 * The proxy's `reviewFormPhoto` answer -> a FormReview, or null when it is not
 * one (a fallback shape, an error body, a model that ignored the format).
 * Accepts a JSON string too (the direct-model path returns text).
 */
export const parseFormReview = (raw: unknown): FormReview | null => {
  let obj: any = raw;
  if (typeof raw === 'string') {
    const text = raw.replace(/```(?:json)?/gi, '').trim();
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try { obj = JSON.parse(text.slice(start, end + 1)); } catch { return null; }
  }
  if (!obj || typeof obj !== 'object') return null;
  const n = Number(obj.score ?? obj.rating);
  if (!Number.isFinite(n)) return null;
  const score = Math.max(0, Math.min(10, Math.round(n)));
  const good = cleanList(obj.good);
  const improve = cleanList(obj.improve);
  // No lines at all is the server's "no answer" fallback, not a review.
  if (good.length === 0 && improve.length === 0) return null;
  return { score, good, improve, source: 'ai' };
};

/**
 * The older `analyzeFormFrame` answer (rating, status, one cue), which every
 * deployed server already has. Used when the server predates reviewFormPhoto.
 */
export const reviewFromFrameFeedback = (fb: unknown): FormReview | null => {
  if (!fb || typeof fb !== 'object') return null;
  const f = fb as { rating?: unknown; status?: unknown; cue?: unknown; details?: unknown };
  const n = Number(f.rating);
  if (!Number.isFinite(n)) return null;
  const score = Math.max(0, Math.min(10, Math.round(n)));
  const cue = typeof f.cue === 'string' ? f.cue.trim().slice(0, MAX_ITEM) : '';
  const details = typeof f.details === 'string' ? f.details.trim().slice(0, MAX_ITEM) : '';
  if (score === 0) return { score: 0, good: [], improve: cue ? [cue] : [], source: 'ai' };
  if (f.status === 'good') return { score, good: cleanList([cue, details]), improve: [], source: 'ai' };
  return { score, good: [], improve: cleanList([cue, details]), source: 'ai' };
};

// ---------------------------------------------------------------------------
// The on-device review, from measured frames (formRules.ts).
// ---------------------------------------------------------------------------

/**
 * What formRules actually checks for each movement, and the "already good"
 * line to show when none of that check's cues fired. The cue strings are the
 * exact msg() keys formRules emits (proof:session keeps them in step).
 */
const CHECKS: Record<Movement, { good: string; cues: string[] }[]> = {
  squat: [
    { good: msg('Knees tracked over your toes.'), cues: ['Push your knees out.', 'Knees out, track over your toes.'] },
    { good: msg('Good depth at the bottom.'), cues: ['Sit deeper — hips to parallel.'] },
    { good: msg('Chest stayed tall.'), cues: ['Chest up — you are folding forward.', 'Keep your chest tall.'] },
  ],
  lunge: [
    { good: msg('Knees tracked over your toes.'), cues: ['Push your knees out.', 'Knees out, track over your toes.'] },
    { good: msg('Front shin stayed upright.'), cues: ['Knee is past your toes — shorten the step.'] },
  ],
  deadlift: [
    { good: msg('Clean hip hinge.'), cues: ['Hips back, not down — this is a hinge.'] },
    { good: msg('The bar stayed close to your legs.'), cues: ['Keep the bar against your legs.'] },
    { good: msg('Knees tracked over your toes.'), cues: ['Push your knees out.', 'Knees out, track over your toes.'] },
  ],
  press_horizontal: [
    { good: msg('Elbows stayed at a safe angle.'), cues: ['Tuck your elbows — about 45 degrees.', 'Elbows in a little.'] },
  ],
  press_vertical: [
    { good: msg('Ribs down, no leaning back.'), cues: ['Stop leaning back — brace your ribs down.'] },
    { good: msg('You finished over your shoulders.'), cues: ['Finish with the bar over your shoulders.'] },
  ],
  row: [
    { good: msg('Your torso stayed still.'), cues: ['Stop rocking — keep your torso still.'] },
  ],
  curl: [
    { good: msg('Elbows stayed pinned.'), cues: ['Pin your elbow to your side.'] },
    { good: msg('No swinging.'), cues: ['Stop swinging — no body english.'] },
  ],
  plank: [
    { good: msg('Straight line from shoulders to ankles.'), cues: ['Hips are sagging — squeeze your glutes.', 'Drop your hips — you are piking up.'] },
  ],
  generic: [
    { good: msg('Your torso stayed steady.'), cues: ['Keep your torso steadier.'] },
  ],
};

/** Every cue string the review knows (the proof checks formRules emits only these). */
export const KNOWN_CUES: readonly string[] = [...new Set(Object.values(CHECKS).flatMap((c) => c.flatMap((x) => x.cues)))];

export interface MeasuredSample { status: FormVerdict['status']; score: number; cue?: string }

/**
 * A review built only from what the phone measured. Improve = the cues that
 * fired most often; good = the checks that ran and never fired. Null when
 * nothing was measured (no body in view, or no pose model on this device).
 */
export const deviceReview = (samples: ReadonlyArray<MeasuredSample>, exerciseName: string): FormReview | null => {
  if (!samples.length) return null;
  const avg = samples.reduce((a, s) => a + s.score, 0) / samples.length;
  const counts = new Map<string, number>();
  for (const s of samples) if (s.cue) counts.set(s.cue, (counts.get(s.cue) ?? 0) + 1);
  // A cue seen on one stray frame out of a hundred is noise, not a habit.
  const floor = Math.max(1, Math.round(samples.length * 0.08));
  const improve = [...counts.entries()].filter(([, c]) => c >= floor)
    .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([cue]) => cue);
  const fired = new Set(improve);
  const good = CHECKS[classifyMovement(exerciseName)]
    .filter((c) => !c.cues.some((cue) => fired.has(cue)))
    .map((c) => c.good).slice(0, 3);
  return { score: Math.max(1, Math.min(10, Math.round(avg / 10))), good, improve, source: 'device' };
};

/**
 * The AI review, topped up from the measured one: an AI answer with no
 * "what's good" line borrows the measured positives (they are true), and vice
 * versa for cues. The AI keeps its score.
 */
export const mergeReviews = (ai: FormReview | null, device: FormReview | null): FormReview | null => {
  if (!ai) return device;
  // The model saw nobody but the phone measured a body: trust the measurement.
  if (ai.score === 0) return device ?? ai;
  if (!device) return ai;
  // Borrowed lines are English keys; the sheet runs every line through tDyn,
  // which leaves the model's (already translated) sentences untouched.
  return {
    ...ai,
    good: ai.good.length ? ai.good : device.good,
    improve: ai.improve.length ? ai.improve : device.improve,
  };
};

/** Short pose description sent with the photo, so the model knows what was measured. */
export const poseSummary = (exerciseName: string, v: FormVerdict | null): string => {
  const parts = [`movement=${classifyMovement(exerciseName)}`];
  if (v) {
    for (const [k, val] of Object.entries(v.metrics)) parts.push(`${k}=${val}`);
    if (v.issues.length) parts.push(`flags=${v.issues.map((i) => i.cue).join(' | ')}`);
  } else {
    parts.push('no pose measured');
  }
  return parts.join('; ').slice(0, 400);
};

// ---------------------------------------------------------------------------
// The capture moment: the bottom of a rep.
// ---------------------------------------------------------------------------

/** The joint angle that goes down and back up through one rep of each movement. */
const KEY_METRIC: Record<Movement, string | null> = {
  squat: 'kneeAngle',
  lunge: 'kneeAngle',
  deadlift: 'hipAngle',
  press_horizontal: 'elbowAngle',
  press_vertical: 'elbowAngle',
  row: 'elbowAngle',
  curl: 'elbowAngle',
  plank: null,   // a hold: any steady moment is "mid-rep"
  generic: null,
};

/** Degrees the key angle must travel before a turn counts as the bottom of a rep. */
export const REP_TRAVEL_DEG = 25;
/** Degrees back up from the lowest point that confirm the rep has turned. */
export const REP_TURN_DEG = 6;
/** A hold (plank) or an unknown move: shoot after this long in steady view. */
export const HOLD_MS = 1500;

/**
 * Feed it each measured frame; it answers true once, at the bottom of a rep
 * (the key angle travelled down at least REP_TRAVEL_DEG and has started back
 * up), or after HOLD_MS of continuous view for a hold. `reset()` re-arms it.
 */
export const createRepCapture = (exerciseName: string) => {
  const key = KEY_METRIC[classifyMovement(exerciseName)];
  let top = -Infinity;
  let bottom = Infinity;
  let seenSince: number | null = null;
  let fired = false;
  return {
    feed(metrics: Record<string, number> | null, now: number): boolean {
      if (fired) return false;
      if (!metrics) { seenSince = null; return false; }
      if (!key) {
        seenSince ??= now;
        if (now - seenSince >= HOLD_MS) { fired = true; return true; }
        return false;
      }
      const a = metrics[key];
      if (!Number.isFinite(a)) return false;
      if (a > top) { top = a; bottom = a; }
      if (a < bottom) bottom = a;
      if (top - bottom >= REP_TRAVEL_DEG && a - bottom >= REP_TURN_DEG) { fired = true; return true; }
      return false;
    },
    reset(): void { top = -Infinity; bottom = Infinity; seenSince = null; fired = false; },
    get fired(): boolean { return fired; },
  };
};

/** Longest the camera waits for a rep before taking the photo anyway. */
export const CAPTURE_FALLBACK_MS = 6000;
/** Without a pose model there is nothing to wait for: shoot this long after the countdown. */
export const NO_POSE_CAPTURE_MS = 1500;
/** Long edge of the photo sent for review. ~40-70 KB as JPEG. */
export const REVIEW_PHOTO_PX = 512;
export const REVIEW_PHOTO_QUALITY = 0.7;
