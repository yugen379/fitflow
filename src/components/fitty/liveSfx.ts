// The live Fitty's sound effects, scheduled on the AUDIO clock (owner-approved demo zz-preview/fitty-live-touch, item 4,
// 2026-12-18).
//
// Why not winSfx.cue(): cue() plays "now", so a reaction's hits used to start from setTimeouts (main-thread jitter), and
// a file not decoded yet played nothing. Here every hit of a reaction is scheduled once, when the rig takes the trigger,
// with AudioBufferSourceNode.start(when): sample-accurate, immune to a busy main thread, and cancellable.
//  - the same files and levels as the celebrations (winSfx: one engine, one set of decoded buffers) plus a few short
//    synths (whoosh, servo clink, doze, wake chirp)
//  - the app's one sound switch (winSfx soundWanted) AND the Fitty SFX switch (FITTY_SFX_KEY, Settings > Sounds): off =
//    no sound effects; his voice stays. Device mute: Android plays Web Audio on the media stream (media volume)
//  - ducked under his voice: the SFX bus drops ~7 dB while a voice line is heard (voiceChannel.voiceBusy), checked only
//    while a hit is pending or sounding (no endless loop on a kept-alive Home)
import { sampleFor, sfxEngine, soundWanted, type SampleName } from './winSfx';
import { voiceBusy } from './voiceChannel';

/** Settings > Sounds: Fitty's sound effects ('off' mutes them; his voice stays). */
export const FITTY_SFX_KEY = 'ff_fitty_sfx';
export const fittySfxWanted = (): boolean => { try { return localStorage.getItem(FITTY_SFX_KEY) !== 'off'; } catch { return true; } };
export const setFittySfxWanted = (on: boolean): void => { try { localStorage.setItem(FITTY_SFX_KEY, on ? 'on' : 'off'); } catch { /* private mode */ } };
/** Both switches on. */
export const fittySfxOn = (): boolean => fittySfxWanted() && soundWanted();

export type LiveSound =
  | 'sparkle' | 'land' | 'thud' | 'launch' | 'hop' | 'stamp' | 'clang' | 'shake' | 'open' | 'collect' | 'surge' | 'boost' | 'pop' | 'flame'
  | 'whoosh' | 'servo' | 'doze' | 'chirp';
type Synth = (c: BaseAudioContext, out: AudioNode, t: number, level: number) => number;
type Def = { file: SampleName; rate?: number; level?: number; max?: number } | { synth: Synth; hit: number };
const DEFS: Record<LiveSound, Def> = {
  sparkle: { file: 'hero_sparkle', level: 0.7, max: 0.45 },
  land: { file: 'fitty_land', level: 0.85 },
  thud: { file: 'fitty_land', rate: 0.9, level: 0.6, max: 0.3 },
  launch: { file: 'fitty_launch', level: 0.7, max: 0.35 },
  hop: { file: 'fitty_hop', level: 0.6, max: 0.35 },
  stamp: { file: 'combo_stamp', level: 0.75 },
  clang: { file: 'badge_clang', level: 0.75, max: 0.6 },
  shake: { file: 'chest_shake', level: 0.7, max: 0.4 },
  open: { file: 'chest_open', level: 0.75, max: 0.7 },
  collect: { file: 'energy_collect', level: 0.8, max: 0.45 },
  surge: { file: 'league_surge', level: 0.7, max: 0.7 },
  boost: { file: 'boost_power', level: 0.7, max: 0.45 },
  pop: { file: 'card_pop', level: 0.55, max: 0.25 },
  flame: { file: 'flame_ignite', level: 0.7, max: 0.45 },
  // synths (no download): `hit` is where the transient the picture lands on is, s into the sound
  whoosh: { hit: 0.09, synth: (c, o, t, lv) => noiseSweep(c, o, t, lv * 0.22, 0.16, 700, 3200) },
  servo: { hit: 0.004, synth: (c, o, t, lv) => servo(c, o, t, lv) },
  doze: { hit: 0.02, synth: (c, o, t, lv) => glide(c, o, t, lv * 0.09, 0.42, 520, 230, 'sine') },
  chirp: { hit: 0.008, synth: (c, o, t, lv) => { glide(c, o, t, lv * 0.11, 0.09, 520, 980, 'triangle'); return glide(c, o, t + 0.07, lv * 0.1, 0.1, 760, 1480, 'triangle'); } },
};

let busCtx: AudioContext | null = null;
let bus: GainNode | null = null;
/** The engine with the live Fitty's duck bus on it, or null (sound off, no audio). Resumes a suspended engine. */
const engine = (): { c: AudioContext; out: GainNode } | null => {
  const c = sfxEngine();
  if (!c) return null;
  if (busCtx !== c || !bus) { busCtx = c; bus = c.createGain(); bus.connect(c.destination); }
  if (c.state === 'suspended') void c.resume().catch(() => {});
  return { c, out: bus };
};

/** Builds the engine and decodes the files ahead of the first reaction (Home mount); a context made without a touch
 *  stays suspended until one (wakeAudio on the first pointerdown). */
export const warmLiveSfx = (): void => { if (fittySfxOn()) engine(); };
/** A trusted touch: lets a suspended engine run. */
export const wakeAudio = (): void => { if (fittySfxOn()) engine(); };

/** Seconds from a sound's start to its hit. */
export const hitOf = (s: LiveSound): number => {
  const d = DEFS[s];
  if ('synth' in d) return d.hit;
  const f = sampleFor(d.file);
  return f ? Math.max(0, f.hit - f.offset) / (d.rate ?? 1) : 0;
};

type Live = { at: number; stop: () => void };
const live = new Set<Live>();
let duckTimer = 0;
const duck = (): void => {
  if (duckTimer || typeof window === 'undefined') return;
  duckTimer = window.setInterval(() => {
    if (!bus || !busCtx) return;
    const want = voiceBusy() ? 0.45 : 1;
    if (Math.abs(bus.gain.value - want) > 0.01) bus.gain.setTargetAtTime(want, busCtx.currentTime, 0.03);
    if (!live.size && want === 1) { window.clearInterval(duckTimer); duckTimer = 0; }
  }, 50);
};

/** The engine's time heard at performance time `perf` (ms), or null. Uses the output timestamp (includes the output
 *  latency) when the browser has one. */
export const ctxAtPerf = (perf: number): number | null => {
  const c = busCtx;
  if (!c) return null;
  const ts = c.getOutputTimestamp?.();
  if (ts && ts.contextTime && ts.performanceTime) return ts.contextTime + (perf - ts.performanceTime) / 1000;
  return c.currentTime + (perf - performance.now()) / 1000 - (c.outputLatency || c.baseLatency || 0);
};

/**
 * Plays `s` so its HIT is heard at engine time `hitAt` (null: now). Nothing while either switch is off, while the engine
 * is not running yet (no touch so far), or before its file has loaded.
 */
export const playHitAt = (s: LiveSound, hitAt: number | null, level = 1): boolean => {
  if (!fittySfxOn()) return false;
  const e = engine();
  if (!e || e.c.state !== 'running') return false;
  const { c, out } = e;
  const d = DEFS[s];
  const start = Math.max(c.currentTime + 0.003, (hitAt ?? c.currentTime + 0.003 + hitOf(s)) - hitOf(s));
  try {
    if ('synth' in d) {
      const g = c.createGain();
      g.connect(out);
      const end = d.synth(c, g, start, level);
      const h: Live = { at: start, stop: () => { try { g.gain.cancelScheduledValues(0); g.gain.setValueAtTime(0, c.currentTime); g.disconnect(); } catch { /* gone */ } } };
      live.add(h);
      window.setTimeout(() => { live.delete(h); try { g.disconnect(); } catch { /* gone */ } }, (end - c.currentTime) * 1000 + 300);
    } else {
      const f = sampleFor(d.file);
      if (!f) return false; // not decoded yet: silent
      const rate = d.rate ?? 1, max = Math.min(d.max ?? f.max, f.max, f.buf.duration - f.offset);
      const src = c.createBufferSource();
      src.buffer = f.buf;
      src.playbackRate.value = rate;
      const g = c.createGain();
      const lv = f.gain * (d.level ?? 1) * level, len = max / rate;
      g.gain.setValueAtTime(lv, start);
      g.gain.setValueAtTime(lv, start + Math.max(0, len - Math.min(0.08, len * 0.4)));
      g.gain.linearRampToValueAtTime(0.0001, start + len);
      src.connect(g).connect(out);
      src.start(start, f.offset);
      src.stop(start + len + 0.02);
      const h: Live = { at: start, stop: () => { try { src.stop(); } catch { /* gone */ } } };
      live.add(h);
      src.onended = () => live.delete(h);
    }
    duck();
    return true;
  } catch { return false; }
};

/** Stops every hit that has not started yet (an interrupted reaction). */
export const cancelPending = (): void => {
  const now = busCtx?.currentTime ?? 0;
  for (const h of [...live]) if (h.at > now) { h.stop(); live.delete(h); }
};

// ── synths ──
let noise: AudioBuffer | null = null;
const noiseBuf = (c: BaseAudioContext): AudioBuffer => {
  if (noise && noise.sampleRate === c.sampleRate) return noise;
  noise = c.createBuffer(1, Math.ceil(c.sampleRate * 0.5), c.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
  return noise;
};
/** A short air whoosh: band-passed noise sweeping up, swelling to its peak at ~55% of its length. */
function noiseSweep(c: BaseAudioContext, out: AudioNode, t: number, lv: number, len: number, f0: number, f1: number): number {
  const s = c.createBufferSource(); s.buffer = noiseBuf(c);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4;
  bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + len);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(lv, t + len * 0.55); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(bp).connect(g).connect(out); s.start(t); s.stop(t + len + 0.02);
  return t + len;
}
/** A soft armour/servo clink: two quick metallic partials over a tiny noise click, ~90 ms. */
function servo(c: BaseAudioContext, out: AudioNode, t: number, lv: number): number {
  [[2350, 0.05, 0.06], [3420, 0.035, 0.045]].forEach(([f, l, a]) => {
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.97, t + l);
    const g = c.createGain(); g.gain.setValueAtTime(lv * a, t); g.gain.exponentialRampToValueAtTime(0.0001, t + l);
    o.connect(g).connect(out); o.start(t); o.stop(t + l + 0.01);
  });
  const s = c.createBufferSource(); s.buffer = noiseBuf(c);
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000;
  const g = c.createGain(); g.gain.setValueAtTime(lv * 0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);
  s.connect(hp).connect(g).connect(out); s.start(t); s.stop(t + 0.03);
  return t + 0.09;
}
function glide(c: BaseAudioContext, out: AudioNode, t: number, lv: number, len: number, f0: number, f1: number, type: OscillatorType): number {
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(lv, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.01);
  return t + len;
}
