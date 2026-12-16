// UI sounds (owner 2026-12-17: "a sound on every button and reward moment ... still honours mute").
//
// One delegated click listener gives every button, tab, switch and link a short sound, so no
// screen has to opt in. A screen can still choose: data-sfx="log" (or any UiSound name) picks
// the sound, data-sfx="none" silences a button and everything inside it.
//
// Rules (CLAUDE.md s5, "UI SFX stay crisp and short, honour device mute, one-tap SFX toggle"):
// - every sound is one source, under 120 ms from start to stop, and quieter than any
//   celebration sound (peak about 0.11 against the celebrations' 0.13 to 0.67);
// - the one switch is the reward-sound switch (winSfx SOUND_KEY, Settings > Display > Sounds);
// - at most one UI sound per 60 ms (a double tap is one sound); a confirmation that lands
//   inside that window waits for it to end instead of being lost;
// - the sound plays on `click`, never on pointerdown, so a scroll that starts on a button is
//   silent; synthetic clicks (code calling .click()) are silent, so nothing sounds on page load;
// - no audio engine is made before the first real touch or key;
// - celebration screens play their own sounds: taps inside them, and any UI sound while a
//   full-screen win is open, stay silent.
// Built on winSfx (its switch and its odometer_tick file); winSfx itself is not changed.
// Device mute: on iPhone, Web Audio follows the ring/silent switch; on Android it plays on the
// media stream, so the media volume governs it (the page cannot read the ringer mode).
import { soundWanted, type SampleName } from '../components/fitty/winSfx';
import { isVictoryOpen } from '../components/fitty/fittyVictory';

export type UiSound = 'tap' | 'toggle' | 'success' | 'error' | 'log' | 'nav';
const KINDS: readonly UiSound[] = ['tap', 'toggle', 'success', 'error', 'log', 'nav'];
const isUiSound = (v: unknown): v is UiSound => typeof v === 'string' && (KINDS as readonly string[]).includes(v);

/** Gap under which a second UI sound is not started. */
export const UI_SFX_GAP_MS = 60;
/** Longest a UI sound may run, start to stop. */
export const UI_SFX_MAX_S = 0.12;

/** Subtrees that play their own sounds (celebrations, Fitty's own reactions). */
const OWN_SOUND = [
  '[data-testid="fitty-victory"]', '[data-testid="grand-finale"]', '[data-testid="win-chest"]',
  '[data-testid="grand-chest"]', '[data-testid="fitty-sticker"]', '[data-testid="fitty-live"]',
  '[data-testid="fitty-welcome"]', '[data-testid="fitty-intro"]', '[data-testid="fitty-cinematic"]',
  '[data-sfx="none"]',
].join(',');
const TARGET = 'button, a[href], [role="button"], [role="tab"], [role="radio"], [role="switch"], [role="checkbox"], [role="menuitem"], input[type="checkbox"], input[type="radio"], summary, [data-sfx]';

// ── Test hooks: only in the emulator build (the constant folds away in a release build) ──
type Flags = { off?: boolean; noThrottle?: boolean; noExclude?: boolean; ignoreMute?: boolean; pointerdown?: boolean; allowUntrusted?: boolean; ignoreSfxAttr?: boolean };
type TestHook = { flags: Flags; log: Array<{ kind: UiSound; at: number; via: string }>; skips: string[]; ctx: AudioContext | null; play?: (kind: UiSound, via?: string) => void };
const hook = (): TestHook | null => {
  if (import.meta.env.VITE_USE_EMULATORS !== 'true') return null;
  const w = window as unknown as { __uiSfx?: TestHook; __uiSfxFlags?: Flags };
  w.__uiSfx ??= { flags: w.__uiSfxFlags ?? {}, log: [], skips: [], ctx: null };
  return w.__uiSfx;
};
const flags = (): Flags => hook()?.flags ?? {};

// ── The sounds ───────────────────────────────────────────────────────────────
// file: a winSfx sound file cut short; synth: one oscillator, its pitch path in Hz over `len` s.
type Voice = {
  len: number; level: number; type: OscillatorType; pitch: Array<[number, number]>;
  file?: { name: SampleName; rate: number; gain: number };
};
const VOICES: Record<UiSound, Voice> = {
  // the odometer tick (a 70 ms click file); its synth stand-in is a 35 ms high blip
  tap: { len: 0.045, level: 0.05, type: 'sine', pitch: [[0, 1800], [0.035, 1200]], file: { name: 'odometer_tick', rate: 1, gain: 0.16 } },
  nav: { len: 0.06, level: 0.05, type: 'triangle', pitch: [[0, 1100], [0.05, 900]], file: { name: 'odometer_tick', rate: 0.8, gain: 0.16 } },
  // a short rising flick
  toggle: { len: 0.07, level: 0.06, type: 'triangle', pitch: [[0, 880], [0.06, 1320]] },
  // two quick notes up (C6 -> G6)
  success: { len: 0.1, level: 0.07, type: 'sine', pitch: [[0, 1046.5], [0.045, 1568]] },
  // three quick notes up (G5 -> B5 -> E6): a drop going in
  log: { len: 0.11, level: 0.08, type: 'sine', pitch: [[0, 784], [0.035, 988], [0.07, 1318.5]] },
  // two notes down, soft and low (E4 -> B3): never a buzzer
  error: { len: 0.11, level: 0.07, type: 'triangle', pitch: [[0, 329.6], [0.055, 246.9]] },
};

let ctx: AudioContext | null = null;
let gestured = false;
const buffers: Partial<Record<SampleName, AudioBuffer>> = {};
let loading = false;
const loadFiles = (): void => {
  if (loading || !ctx) return;
  loading = true;
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/');
  const names = [...new Set(Object.values(VOICES).map((v) => v.file?.name).filter(Boolean))] as SampleName[];
  names.forEach((name) => {
    fetch(`${base}sounds/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((data) => ctx!.decodeAudioData(data))
      .then((buf) => { buffers[name] = buf; })
      .catch(() => { /* the synth stand-in plays */ });
  });
};

/** Schedules one UI sound on `on` at time `at`. Exported so proof:uisfx can render it offline and measure it. */
export const scheduleUiSound = (on: BaseAudioContext, kind: UiSound, at: number, buffer?: AudioBuffer): void => {
  const v = VOICES[kind];
  const g = on.createGain();
  g.connect(on.destination);
  if (v.file && buffer) {
    const src = on.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = v.file.rate;
    const len = Math.min(v.len, buffer.duration / v.file.rate);
    g.gain.setValueAtTime(v.file.gain, at);
    g.gain.setValueAtTime(v.file.gain, at + len * 0.6);
    g.gain.linearRampToValueAtTime(0.0001, at + len);
    src.connect(g);
    src.start(at);
    src.stop(at + len + 0.005);
    return;
  }
  const osc = on.createOscillator();
  osc.type = v.type;
  v.pitch.forEach(([t, f], i) => {
    if (i === 0) osc.frequency.setValueAtTime(f, at + t);
    else osc.frequency.exponentialRampToValueAtTime(f, at + t);
  });
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(v.level, at + 0.004);
  g.gain.setValueAtTime(v.level, at + v.len * 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, at + v.len);
  osc.connect(g);
  osc.start(at);
  osc.stop(at + v.len + 0.005);
};

let lastAt = -Infinity;
let pending: number | null = null;

const start = (kind: UiSound, via: string): void => {
  lastAt = performance.now();
  try {
    if (!ctx) { ctx = new AudioContext(); loadFiles(); }
    const h = hook();
    if (h) h.ctx = ctx;
    if (ctx.state === 'suspended') void ctx.resume();
    const name = VOICES[kind].file?.name;
    scheduleUiSound(ctx, kind, ctx.currentTime, name ? buffers[name] : undefined);
    h?.log.push({ kind, at: lastAt, via });
  } catch { /* no audio on this device */ }
};

const blocked = (): string => {
  if (flags().off) return 'off';
  if (!gestured) return 'no touch yet'; // nothing before the user has touched the app
  if (!flags().ignoreMute && !soundWanted()) return 'sound switched off';
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return 'page hidden';
  if (!flags().noExclude && isVictoryOpen()) return 'win screen open';
  return '';
};
const allowed = (): boolean => {
  const why = blocked();
  if (why) hook()?.skips.push(why);
  return !why;
};

/**
 * Plays one UI sound. A tap (tap, nav, toggle) inside the 60 ms gap is dropped; a confirmation
 * (success, log, error) waits for the gap to end. Off, muted, before the first touch, or while
 * a full-screen win is playing: nothing.
 */
export const uiSound = (kind: UiSound, via = 'code'): void => {
  if (!allowed()) return;
  const since = performance.now() - lastAt;
  if (since < UI_SFX_GAP_MS && !flags().noThrottle) {
    if (kind === 'tap' || kind === 'nav' || kind === 'toggle') return;
    if (pending !== null) window.clearTimeout(pending);
    pending = window.setTimeout(() => { pending = null; if (allowed()) start(kind, via); }, UI_SFX_GAP_MS - since);
    return;
  }
  start(kind, via);
};

/** Which sound a tapped element makes, or null when it makes none. */
export const uiSoundFor = (target: Element | null): UiSound | null => {
  const el = target?.closest(TARGET);
  if (!el) return null;
  if (!flags().noExclude && el.closest(OWN_SOUND)) return null;
  if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true') return null;
  const own = flags().ignoreSfxAttr ? null : el.closest('[data-sfx]')?.getAttribute('data-sfx');
  if (isUiSound(own)) return own;
  if (el.closest('#bottom-nav')) return 'nav';
  const role = el.getAttribute('role');
  if (role === 'switch' || role === 'radio' || role === 'checkbox' || role === 'tab' || el.hasAttribute('aria-pressed')
    || (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio'))) return 'toggle';
  return 'tap';
};

let installed = false;
/** Starts the delegated listener (once, from main.tsx). */
export const installUiSfx = (): void => {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const h = hook();
  if (h) h.play = uiSound;
  const onTap = (e: Event) => {
    if (!e.isTrusted && !flags().allowUntrusted) return;
    if (flags().allowUntrusted) gestured = true;
    const kind = uiSoundFor(e.target as Element | null);
    if (kind) uiSound(kind, e.type);
  };
  const touched = (e: Event) => {
    if (e.isTrusted) gestured = true;
    if (e.type === 'pointerdown' && flags().pointerdown) onTap(e); // proof:uisfx control only: the build that sounded on a scroll
  };
  document.addEventListener('pointerdown', touched, { capture: true, passive: true });
  document.addEventListener('keydown', touched, { capture: true, passive: true });
  document.addEventListener('click', (e) => { if (!flags().pointerdown) onTap(e); }, { capture: true, passive: true });
};
