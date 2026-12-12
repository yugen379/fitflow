// Short synthesised sounds for the reward screens: no files, no licensing.
// They follow the same mute switch as the victory clip.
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
  if (ctx || !soundWanted()) return;
  try { ctx = new AudioContext(); } catch { /* no audio on this device */ }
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
  pop: (step: number) => tone(SCALE[Math.min(step, SCALE.length - 1)], 0, 0.16, 'triangle', 0.16),
  /** Chest taps: each one 10% higher than the last, to build up to the opening. */
  tap: (n: number) => { tone(220 * 1.1 ** n, 0, 0.12, 'square', 0.09, 140 * 1.1 ** n); },
  fill: () => tone(300, 0, 0.45, 'sine', 0.12, 900),
  chime: () => { [0, 1, 2, 3].forEach((i) => tone(SCALE[i], i * 0.07, 0.4, 'triangle', 0.13)); },
  shake: () => { [0, 0.09, 0.18, 0.27].forEach((at) => tone(140, at, 0.07, 'square', 0.07)); },
  /** A lightning strike: a hard downward snap. */
  zap: () => { tone(1800, 0, 0.09, 'sawtooth', 0.09, 180); tone(900, 0.05, 0.12, 'square', 0.06, 120); },
  /** One pulse of the battery charging; call with a rising n. */
  charge: (n: number) => { tone(180 * 1.12 ** n, 0, 0.11, 'sawtooth', 0.07, 360 * 1.12 ** n); },
  /** An XP orb arriving at the counter. */
  orb: (n: number) => tone(880 * 1.06 ** n, 0, 0.09, 'sine', 0.13, 1320 * 1.06 ** n),
  /** The chest jumps up a rarity; level 1 or 2. */
  upgrade: (level: number) => { [0, 2, 4].forEach((i, k) => tone(SCALE[i] * (1 + 0.25 * level), k * 0.05, 0.28, 'triangle', 0.14)); },
  /** The streak catching fire. */
  ignite: () => { tone(90, 0, 0.5, 'sawtooth', 0.1, 520); tone(520, 0.18, 0.45, 'triangle', 0.12, 1040); },
  stickerIn: () => { tone(360, 0, 0.14, 'sine', 0.12, 760); },
  stickerOut: () => { tone(620, 0, 0.12, 'sine', 0.07, 300); },
  /** The Grand Chest's drumroll: one burst of fast hits per rattle, each higher (n = 0, 1, 2). */
  drumroll: (n: number) => {
    for (let k = 0; k < 6; k += 1) tone(110 * 1.18 ** n + k * 6, k * 0.045, 0.05, 'square', 0.05 + n * 0.02, 70 * 1.18 ** n);
  },
  /** The Grand Chest's lid blasting off: a deep thump under a rising sparkle. */
  blast: () => {
    tone(70, 0, 0.6, 'sawtooth', 0.14, 30);
    tone(240, 0.02, 0.5, 'triangle', 0.1, 960);
    [2, 3, 4, 5, 6].forEach((n, i) => tone(SCALE[n], 0.12 + i * 0.05, 0.45, 'triangle', 0.12));
  },
  open: () => {
    tone(220, 0, 0.35, 'sawtooth', 0.08, 880);
    [3, 4, 5, 6].forEach((n, i) => tone(SCALE[n], 0.16 + i * 0.06, 0.5, 'triangle', 0.14));
  },
};
