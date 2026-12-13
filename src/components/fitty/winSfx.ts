// Reward-screen sounds. Six real UI sounds from Pixabay (public/sounds, licences in
// public/sounds/LICENSES.md) are decoded once into AudioBuffers by warmSfx, so a play is a
// buffer start with no fetch or decode. Until a file is ready, or if it fails to load, the
// short synthesised version plays instead. All follow the same mute switch as the victory clip.
import { playVoice } from './voiceChannel';

export const SOUND_KEY = 'ff_victory_sound';
// Read at most every half second: a drumroll asks for it many times in one frame.
let wanted: { v: boolean; at: number } | null = null;
export const soundWanted = (): boolean => {
  const now = Date.now();
  if (wanted && now - wanted.at < 500) return wanted.v;
  let v = true;
  try { v = localStorage.getItem(SOUND_KEY) !== 'off'; } catch { /* private mode */ }
  wanted = { v, at: now };
  return v;
};

/** The sound switch was flipped: read it again on the next sound. */
export const soundChanged = (): void => { wanted = null; };

let ctx: AudioContext | null = null;

/** Builds the audio engine ahead of time (perf, 2026-12-13): creating it is the slowest part
 *  of the first sound (100+ ms on a mid phone), and it used to happen mid-animation. */
export const warmSfx = (): void => {
  if (!soundWanted()) return;
  if (!ctx) { try { ctx = new AudioContext(); } catch { return; /* no audio on this device */ } }
  loadSamples();
};

// ── The six sound files ────────────────────────────────────────────────────
// gain: levels the files to one loudness (measured RMS -17 to -26 dB) and sits them with the
// synth; offset: skips a quiet lead-in so the hit lands on the animation frame; max: cut (with a
// short fade) so a long tail never runs into the next screen.
type SampleName = 'card_pop' | 'flame_ignite' | 'badge_clang' | 'chest_shake' | 'chest_open' | 'energy_collect';
const SAMPLE: Record<SampleName, { gain: number; offset: number; max: number }> = {
  card_pop: { gain: 0.42, offset: 0.015, max: 0.45 },
  flame_ignite: { gain: 0.5, offset: 0.12, max: 0.85 },
  badge_clang: { gain: 0.95, offset: 0.015, max: 1.35 },
  chest_shake: { gain: 0.62, offset: 0.03, max: 1.0 },
  chest_open: { gain: 0.8, offset: 0.015, max: 2.0 },
  energy_collect: { gain: 0.42, offset: 0.02, max: 0.85 },
};
const buffers: Partial<Record<SampleName, AudioBuffer>> = {};
let loading = false;

const loadSamples = (): void => {
  if (loading || !ctx) return;
  loading = true;
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/');
  (Object.keys(SAMPLE) as SampleName[]).forEach((name) => {
    fetch(`${base}sounds/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((data) => ctx!.decodeAudioData(data))
      .then((buf) => { buffers[name] = buf; })
      .catch(() => { /* this one keeps its synth fallback */ });
  });
};

/** Plays a decoded file now. False when it is not ready, so the caller plays its synth. */
const sample = (name: SampleName, rate = 1, level = 1): boolean => {
  if (!soundWanted()) return true; // muted: nothing at all, not even the fallback
  const buf = buffers[name];
  if (!buf || !ctx) { warmSfx(); return false; }
  try {
    if (ctx.state === 'suspended') void ctx.resume();
    const { gain, offset, max } = SAMPLE[name];
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    const now = ctx.currentTime;
    const len = Math.min(max, buf.duration - offset) / rate;
    g.gain.setValueAtTime(gain * level, now);
    g.gain.setValueAtTime(gain * level, now + Math.max(0, len - 0.12));
    g.gain.linearRampToValueAtTime(0.0001, now + len);
    src.connect(g).connect(ctx.destination);
    src.start(now, offset);
    src.stop(now + len + 0.02);
    return true;
  } catch { return false; }
};

const tone = (freq: number, at: number, length: number, type: OscillatorType, level: number, to?: number): void => {
  if (!soundWanted()) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const start = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, start + length);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + length + 0.02);
  } catch { /* no audio on this device */ }
};

/** Fitty speaks, as the one voice (any other voice stops). Returns a stop function, so a closed screen goes quiet. */
export const say = (src: string, delayMs = 0, onEnd?: () => void): (() => void) => {
  if (!soundWanted()) return () => {};
  let audio: HTMLAudioElement | null = null;
  const timer = window.setTimeout(() => {
    audio = new Audio(src);
    audio.onended = () => onEnd?.();
    playVoice(audio).catch(() => onEnd?.()); // sound refused: the picture carries on
  }, delayMs);
  return () => { window.clearTimeout(timer); audio?.pause(); onEnd?.(); };
};

const SCALE = [523.25, 659.25, 783.99, 1046.5, 1174.66, 1318.51, 1567.98];

export const sfx = {
  /** One note per item landing, each higher than the last. */
  pop: (step: number) => {
    if (!sample('card_pop', 1 + 0.06 * Math.min(step, 8))) tone(SCALE[Math.min(step, SCALE.length - 1)], 0, 0.16, 'triangle', 0.16);
  },
  /** Fitty lands: a short low thud (softer for the small second landing). */
  land: (soft = false) => tone(soft ? 190 : 150, 0, soft ? 0.1 : 0.15, 'sine', soft ? 0.09 : 0.16, soft ? 90 : 56),
  /** Chest taps: each one 10% higher than the last, to build up to the opening. */
  tap: (n: number) => { if (!sample('chest_shake', 1 + 0.08 * n, 0.8 + 0.1 * n)) tone(220 * 1.1 ** n, 0, 0.12, 'square', 0.09, 140 * 1.1 ** n); },
  fill: () => tone(300, 0, 0.45, 'sine', 0.12, 900),
  chime: () => { [0, 1, 2, 3].forEach((i) => tone(SCALE[i], i * 0.07, 0.4, 'triangle', 0.13)); },
  shake: () => { if (!sample('chest_shake')) [0, 0.09, 0.18, 0.27].forEach((at) => tone(140, at, 0.07, 'square', 0.07)); },
  /** A lightning strike: a hard downward snap. */
  zap: () => { tone(1800, 0, 0.09, 'sawtooth', 0.09, 180); tone(900, 0.05, 0.12, 'square', 0.06, 120); },
  /** One pulse of the battery charging; call with a rising n. */
  charge: (n: number) => { tone(180 * 1.12 ** n, 0, 0.11, 'sawtooth', 0.07, 360 * 1.12 ** n); },
  /** An XP orb arriving at the counter. */
  orb: (n: number) => { if (!sample('energy_collect', 1 + 0.04 * Math.min(n, 10))) tone(880 * 1.06 ** n, 0, 0.09, 'sine', 0.13, 1320 * 1.06 ** n); },
  /** The chest jumps up a rarity; level 1 or 2. */
  upgrade: (level: number) => { [0, 2, 4].forEach((i, k) => tone(SCALE[i] * (1 + 0.25 * level), k * 0.05, 0.28, 'triangle', 0.14)); },
  /** The streak catching fire. */
  ignite: () => { if (!sample('flame_ignite')) { tone(90, 0, 0.5, 'sawtooth', 0.1, 520); tone(520, 0.18, 0.45, 'triangle', 0.12, 1040); } },
  stickerIn: () => { tone(360, 0, 0.14, 'sine', 0.12, 760); },
  stickerOut: () => { tone(620, 0, 0.12, 'sine', 0.07, 300); },
  /** The Grand Chest's drumroll: one burst of fast hits per rattle, each higher (n = 0, 1, 2). */
  drumroll: (n: number) => {
    if (sample('chest_shake', 1 + 0.1 * n, 0.85 + 0.15 * n)) return;
    for (let k = 0; k < 6; k += 1) tone(110 * 1.18 ** n + k * 6, k * 0.045, 0.05, 'square', 0.05 + n * 0.02, 70 * 1.18 ** n);
  },
  /** The Grand Chest's lid blasting off: a deep thump under a rising sparkle. */
  blast: () => {
    if (sample('chest_open', 1, 1.15)) return;
    tone(70, 0, 0.6, 'sawtooth', 0.14, 30);
    tone(240, 0.02, 0.5, 'triangle', 0.1, 960);
    [2, 3, 4, 5, 6].forEach((n, i) => tone(SCALE[n], 0.12 + i * 0.05, 0.45, 'triangle', 0.12));
  },
  open: () => {
    if (sample('chest_open')) return;
    tone(220, 0, 0.35, 'sawtooth', 0.08, 880);
    [3, 4, 5, 6].forEach((n, i) => tone(SCALE[n], 0.16 + i * 0.06, 0.5, 'triangle', 0.14));
  },
  // The six owner-spec names (2026-12-13), one per moment; the older names above map onto them.
  /** A stat card popping in; step raises the pitch so a cascade climbs. */
  cardPop: (step = 0): void => sfx.pop(step),
  /** The category streak flame catching. */
  flameIgnite: (): void => sfx.ignite(),
  /** A badge revealed or evolved. */
  badgeClang: (): void => { if (!sample('badge_clang')) sfx.upgrade(1); },
  /** One chest rattle; n = 0, 1, 2 builds up. */
  chestShake: (n = 0): void => sfx.drumroll(n),
  /** The chest lid bursting open. */
  chestOpen: (): void => sfx.open(),
  /** One energy ball landing in the meter; n climbs per ball. */
  energyCollect: (n = 0): void => sfx.orb(n),
};
