// Fitty's voice, timed to his motion, with Duo-style variety (owner, 2026-12-17: "many lines per
// moment, picked at random, never the same line twice in a row"; the owner records the clips later).
//
// sayMoment(moment, { delayMs }) plays one recorded line of that moment `delayMs` after the call:
//  - only lines whose file exists (public/sounds/voice/<moment>/<id>.mp3, see voiceLines.ts). Each
//    file is probed once per session with a HEAD request and the answer cached; a missing file (a
//    404, or the index.html a hosting rewrite serves for any unknown path) is skipped silently;
//  - never the same id twice in a row per moment (the last id is kept in localStorage);
//  - no recording yet for that moment: the old clip plays (goodjob for workout / meal / steps / tap,
//    champ for streak / chest / finale / levelup / comeback), or nothing when the caller says so;
//  - the app's one sound switch (winSfx soundWanted) is honoured, as winSfx's say() does; device
//    mute is the media volume the OS applies to every <audio>;
//  - one voice at a time, app-wide: it takes voiceChannel's one voice (as say() does via playVoice),
//    so a new line stops whatever voice was speaking (a sticker, the welcome video, an older line);
//  - each clip is a preloaded <audio> element kept per file (warmVoice), so a start is a play() on
//    buffered audio, not a fetch: it lands on the animation frame it was timed to (proof:voiceplayer).
// It is an <audio> element, not a Web Audio buffer, because voiceChannel (the one-voice rule) works
// on media elements; winSfx's say() makes a fresh Audio per call, which fetches and decodes late.
import { soundWanted, speakThroughEngine } from '../winSfx';
import { speakThrough, takeVoice } from '../voiceChannel';
import { SPOKEN_MS } from './spokenMs';
import { PHRASE_MS } from './phraseMs';
import { VOICE_LINES, voiceClipPath, type VoiceMoment } from './voiceLines';
import { nextTurn, type QueueRules } from '../../../lib/idleQueue';
import goodJobVoice from '../../../assets/fitty/voice/goodjob.mp3';
import champVoice from '../../../assets/fitty/voice/champ.mp3';

export type { VoiceMoment } from './voiceLines';
export type VoiceFallback = 'goodjob' | 'champ' | false;

const FALLBACK: Record<VoiceMoment, Exclude<VoiceFallback, false>> = {
  workout: 'goodjob', meal: 'goodjob', steps: 'goodjob', tap: 'goodjob',
  streak: 'champ', chestwait: 'champ', chest: 'champ', finale: 'champ', levelup: 'champ', comeback: 'champ',
};
const FALLBACK_SRC: Record<Exclude<VoiceFallback, false>, string> = { goodjob: goodJobVoice, champ: champVoice };
const LAST_KEY = (moment: VoiceMoment) => `ff_voice_last_${moment}`;
const noop = (): void => {};

const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/');
const urlOf = (moment: VoiceMoment, id: string): string => {
  const p = voiceClipPath(moment, id);
  return p.startsWith('/') ? base + p.slice(1) : p;
};

// -- Which files exist (probed once, cached for the session) --
const known = new Map<string, boolean>();
const probing = new Map<string, Promise<boolean>>();

const fileExists = async (url: string): Promise<boolean> => {
  try {
    let r = await fetch(url, { method: 'HEAD', cache: 'no-cache' });
    if (r.status === 405 || r.status === 501) r = await fetch(url, { cache: 'no-cache' });
    // a hosting rewrite answers an unknown path with index.html and a 200: that is not a clip
    return r.ok && !/text\/html/i.test(r.headers.get('content-type') ?? '');
  } catch { return false; }
};

const probe = (url: string): Promise<boolean> => {
  const had = probing.get(url);
  if (had) return had;
  const p = fileExists(url).then((ok) => { known.set(url, ok); return ok; });
  probing.set(url, p);
  return p;
};

// -- Preloaded clips, one element per file --
const elements = new Map<string, HTMLAudioElement>();
const ready = new Map<string, Promise<void>>();

const element = (src: string): HTMLAudioElement => {
  let el = elements.get(src);
  if (!el) {
    el = new Audio();
    el.preload = 'auto';
    el.src = src;
    elements.set(src, el);
    speakThrough(el); // followed once for its whole life (playVoice would add listeners on every play)
    const a = el;
    ready.set(src, new Promise<void>((done) => {
      const finish = () => { a.removeEventListener('canplaythrough', finish); a.removeEventListener('error', finish); window.clearTimeout(cap); done(); };
      const cap = window.setTimeout(finish, 4000);
      a.addEventListener('canplaythrough', finish);
      a.addEventListener('error', finish);
    }));
    try { el.load(); } catch { /* no audio on this device */ }
  }
  return el;
};

/** One line: is its file there, and if so buffer it. */
const warmLine = (url: string): Promise<void> => probe(url).then((ok) => { if (!ok) return undefined; element(url); return ready.get(url); });

/**
 * Probes the recorded lines of these moments and preloads the ones that exist, plus each moment's
 * fallback clip. Call it when a screen that will speak mounts, so the first line starts on time.
 * Resolves when the probes are answered and the clips are buffered (or failed). Muted: does nothing.
 */
export const warmVoice = (moments: VoiceMoment[] = Object.keys(VOICE_LINES) as VoiceMoment[], fallback?: VoiceFallback): Promise<void> => {
  if (!soundWanted() || typeof window === 'undefined') return Promise.resolve();
  const jobs: Promise<unknown>[] = [];
  for (const moment of moments) {
    for (const line of VOICE_LINES[moment] ?? []) jobs.push(warmLine(urlOf(moment, line.id)));
    const fb = fallback === undefined ? FALLBACK[moment] : fallback;
    if (fb) { const src = FALLBACK_SRC[fb]; element(src); jobs.push(ready.get(src)!); }
  }
  return Promise.all(jobs).then(noop, noop);
};

/** Lines probed and buffered per spare moment by warmVoiceInTurn. */
const LINES_A_TURN = 3;
/** One such warm-up at a time: Home's and the wins' share the queue, and a line already asked for is skipped. */
let inTurn: Promise<void> = Promise.resolve();
/**
 * warmVoice for a warm-up nobody waits for yet (2026-12-29): the same probes and clips, a few per spare moment instead of
 * a hundred requests and dozens of <audio> elements from one timer. A line that is needed now (sayMoment, a win's own
 * warmVoice) does not wait for this queue.
 */
export const warmVoiceInTurn = (moments: VoiceMoment[], fallback?: VoiceFallback, rules: QueueRules = {}): Promise<void> => {
  const run = async (): Promise<void> => {
    const jobs: Array<() => Promise<void> | undefined> = [];
    for (const moment of moments) {
      const fb = fallback === undefined ? FALLBACK[moment] : fallback;
      if (fb && !elements.has(FALLBACK_SRC[fb])) jobs.push(() => { element(FALLBACK_SRC[fb]); return ready.get(FALLBACK_SRC[fb]); });
      for (const line of VOICE_LINES[moment] ?? []) {
        const url = urlOf(moment, line.id);
        if (!probing.has(url)) jobs.push(() => warmLine(url));
      }
    }
    for (let i = 0; i < jobs.length; i += LINES_A_TURN) {
      if (!(await nextTurn(rules)) || !soundWanted()) return;
      await Promise.all(jobs.slice(i, i + LINES_A_TURN).map((job) => job())).catch(noop);
    }
  };
  inTurn = inTurn.then(run).catch(noop);
  return inTurn;
};

/** A recorded line of `moment` whose file exists, never the id played last time; null when none exists (yet). */
const pickLine = (moment: VoiceMoment, fitMs = Infinity): { src: string; maxSec: number } | null => {
  const bank = VOICE_LINES[moment] ?? [];
  let all = bank.filter((l) => known.get(urlOf(moment, l.id)) === true);
  // no answer yet (a slow start): a line with a measured length ships with the app, so it may play instead of being lost
  if (!all.length) all = bank.filter((l) => !known.has(urlOf(moment, l.id)) && l.id in SPOKEN_MS);
  if (!all.length) return null;
  // the lines that end with the move; fewer than two of them: any line (better a long one than the same one every time)
  const fits = all.filter((l) => (SPOKEN_MS[l.id] ?? 0) <= fitMs);
  const avail = fits.length > 1 ? fits : all;
  let last: string | null = null;
  try { last = localStorage.getItem(LAST_KEY(moment)); } catch { /* private mode */ }
  const pool = avail.length > 1 ? avail.filter((l) => l.id !== last) : avail;
  const line = pool[Math.floor(Math.random() * pool.length)];
  try { localStorage.setItem(LAST_KEY(moment), line.id); } catch { /* private mode */ }
  return { src: urlOf(moment, line.id), maxSec: line.maxSec };
};

const fallbackFor = (moment: VoiceMoment, fallback: VoiceFallback | undefined): { src: string; maxSec: number } | null => {
  const fb = fallback === undefined ? FALLBACK[moment] : fallback;
  return fb ? { src: FALLBACK_SRC[fb], maxSec: 0 } : null;
};

// Which call owns an element right now: an older call's stop never silences a newer line on the same file.
const owner = new WeakMap<HTMLAudioElement, number>();
let calls = 0;

export interface SayMomentOptions {
  /** Start this long after the call (timed to the motion). */
  delayMs?: number;
  /** Prefer a line whose words last at most this long (it ends with the motion). */
  fitMs?: number;
  /** Clip to play when the moment has no recording yet: the moment's own (default), another, or false for silence. */
  fallback?: VoiceFallback;
  /** Called when the line ends, is refused, or is stopped (as winSfx say()). */
  onEnd?: () => void;
  /** Called at the start of each phrase of the line, with its number. */
  onPhrase?: (i: number) => void;
}

/** Fitty says a line for `moment`. Returns a stop function, so a closed screen goes quiet. */
export const sayMoment = (moment: VoiceMoment, opts: SayMomentOptions = {}): (() => void) => {
  if (!soundWanted()) return noop;
  void warmVoice([moment], opts.fallback);
  const token = (calls += 1);
  let el: HTMLAudioElement | null = null;
  let cut = 0;
  let ended = false;
  let quiet: (() => void) | null = null;
  const end = () => { if (ended) return; ended = true; window.clearTimeout(cut); opts.onEnd?.(); };
  const timer = window.setTimeout(() => {
    if (!soundWanted()) { end(); return; }
    const clip = pickLine(moment, opts.fitMs) ?? fallbackFor(moment, opts.fallback);
    if (!clip) { end(); return; }
    const a = element(clip.src);
    el = a;
    owner.set(a, token);
    try { a.currentTime = 0; } catch { /* not seekable yet: it starts at 0 anyway */ }
    a.onended = () => { if (owner.get(a) === token) end(); };
    takeVoice(a); // the one voice: whatever was speaking stops now
    a.play().then(() => (PHRASE_MS[clip.src.split('/').pop()?.replace(/\.mp3.*$/, '') ?? ''] ?? []).forEach((ms, i) => window.setTimeout(() => { if (owner.get(a) === token && !a.paused) opts.onPhrase?.(i); }, ms))).catch(() => {
      if (ended || owner.get(a) !== token) { end(); return; }
      quiet = speakThroughEngine(clip.src, end); // refused as a media element (iPhone): the sound engine says it
    });
    // a recorded line never runs past its slot into the next screen
    if (clip.maxSec > 0) cut = window.setTimeout(() => { if (owner.get(a) === token) { a.pause(); quiet?.(); end(); } }, clip.maxSec * 1000 + 150);
  }, Math.max(0, opts.delayMs ?? 0));
  return () => {
    window.clearTimeout(timer);
    if (el && owner.get(el) === token) el.pause();
    quiet?.();
    end();
  };
};
