// Reward-screen sounds. Sixteen real UI sounds from Pixabay (public/sounds, licences in
// public/sounds/LICENSES.md) are decoded once into AudioBuffers by warmSfx, so a play is a
// buffer start with no fetch or decode. Until a file is ready, or if it fails to load, the
// short synthesised version plays instead. All follow the same mute switch as the victory clip.
import { holdVoice, playVoice } from './voiceChannel';
import { unlockWithTouch, wake } from '../../lib/audioUnlock';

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
unlockWithTouch(() => ctx);

/** Builds the audio engine ahead of time (perf, 2026-12-13): creating it is the slowest part
 *  of the first sound (100+ ms on a mid phone), and it used to happen mid-animation. */
export const warmSfx = (): void => {
  if (!soundWanted()) return;
  if (!ctx) { try { ctx = new AudioContext(); } catch { return; /* no audio on this device */ } }
  loadSamples();
};

// ── The sound files ────────────────────────────────────────────────────────
// gain: levels the files to one loudness (measured RMS -17 to -26 dB) and sits them with the
// synth; offset: skips a quiet lead-in so the hit lands on the animation frame; max: cut (with a
// short fade) so a long tail never runs into the next screen.
// The ten added 2026-12-13 were trimmed to their onset, peak-normalised to -3 dBFS and saved as
// mono 96 kbps, so their gain alone puts them at the level of the first six (about -21 dB).
// 2026-12-14 (scripts/sfx-master.mjs, npm run proof:sfxsync): every file peaks at or under -3 dBFS
// and its tail (its hit to -50 dBFS; perfect_day, a fanfare, from its last note) is under 500 ms;
// card_pop was re-normalised from 0 dBFS (x0.695), so its gain went 0.42 -> 0.6 to keep its level.
// flame_ignite's whoosh peaks 434 ms in: its offset skips to 34 ms before that peak, so the catch
// lands on the flame's stretch; boost_power and badge_clang skip a little more of their lead-in.
export type SampleName = 'card_pop' | 'flame_ignite' | 'badge_clang' | 'chest_shake' | 'chest_open' | 'energy_collect'
  | 'fitty_launch' | 'fitty_land' | 'fitty_hop' | 'hero_sparkle' | 'league_surge' | 'boost_power'
  | 'firework_pop' | 'odometer_tick' | 'combo_stamp' | 'perfect_day';
const SAMPLE: Record<SampleName, { gain: number; offset: number; max: number }> = {
  card_pop: { gain: 0.6, offset: 0.015, max: 0.45 },
  flame_ignite: { gain: 0.5, offset: 0.4, max: 0.85 },
  badge_clang: { gain: 0.95, offset: 0.03, max: 1.35 },
  chest_shake: { gain: 0.62, offset: 0.03, max: 1.0 },
  chest_open: { gain: 0.8, offset: 0.015, max: 2.0 },
  energy_collect: { gain: 0.42, offset: 0.02, max: 0.85 },
  fitty_launch: { gain: 0.6, offset: 0, max: 0.42 },
  fitty_land: { gain: 0.8, offset: 0, max: 0.42 },
  fitty_hop: { gain: 0.5, offset: 0, max: 0.5 },
  hero_sparkle: { gain: 0.6, offset: 0, max: 0.9 },
  league_surge: { gain: 0.55, offset: 0, max: 1.25 },
  boost_power: { gain: 0.55, offset: 0.025, max: 0.75 },
  firework_pop: { gain: 0.45, offset: 0, max: 0.45 },
  odometer_tick: { gain: 0.45, offset: 0, max: 0.07 },
  combo_stamp: { gain: 0.85, offset: 0.02, max: 0.32 },
  perfect_day: { gain: 0.6, offset: 0, max: 1.8 },
};
const buffers: Partial<Record<SampleName, AudioBuffer>> = {};
let loading: Promise<void> | null = null;

// ── Variation (owner, 2026-12-17: "2-3 versions of every sound, picked at random with slight pitch
// changes so they never sound robotic") ─────────────────────────────────────────────────────────
// Every play of a file is one of three takes made from the same file: the plain take; a take a
// little lower, softer and darker; a take a little higher, brighter in level, thinner in the low end
// and (when the file has a lead-in) starting a little later in it. A sound never plays the same take
// twice in a row. The pitch step is a playbackRate change, which moves the hit inside the file, so
// the start is shifted to keep the HIT on the same moment as the plain take (the moment the picture
// lands on, proof:sfxsync); proof:sfxvariety checks the hit, the ranges and the no-repeat rule.
type Colour = 'none' | 'dark' | 'thin';
/** rate: -1, 0 or +1 times the sound's JITTER; db: level change; skip: 1 = start later in the lead-in. */
const VARIANTS: ReadonlyArray<{ rate: number; db: number; colour: Colour; skip: number }> = [
  { rate: 0, db: 0, colour: 'none', skip: 0 },
  { rate: -1, db: -1.2, colour: 'dark', skip: 0 },
  { rate: 1, db: 0.8, colour: 'thin', skip: 1 },
];
/** Pitch spread (fraction of the rate) per sound. Sounds a caller pitches up step by step (a cascade,
 *  an odometer, a chest's rising taps) get a spread under half their step, so a ladder still climbs. */
const DEFAULT_JITTER = 0.035;
const JITTER: Partial<Record<SampleName, number>> = {
  odometer_tick: 0.006, // tick() +2% per step up to 15
  energy_collect: 0.012, // orb() +4% per step up to 10
  card_pop: 0.018, // pop() +6% per step up to 8
  combo_stamp: 0.02, // upgrade() +6%, comboStamp() -5% per level
  chest_shake: 0.03, // tap() +8%, drumroll() +10% per step
  firework_pop: 0.025, // fireworkPop() +6% per n
};
/** Where each file's hit is (s into the file): the first sample at -6 dB of the peak of the slice it plays (as proof:sfxsync measures it). */
const hitAt: Partial<Record<SampleName, number>> = {};
const lastVariant: Partial<Record<SampleName, number>> = {};
const findHit = (name: SampleName, buf: AudioBuffer): number => {
  const { offset, max } = SAMPLE[name];
  const from = Math.floor(offset * buf.sampleRate);
  const to = Math.min(buf.length, Math.ceil((offset + max) * buf.sampleRate));
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  const amp = (i: number): number => { let a = 0; for (const ch of chans) a = Math.max(a, Math.abs(ch[i])); return a; };
  let peak = 0;
  for (let i = from; i < to; i += 1) peak = Math.max(peak, amp(i));
  for (let i = from; i < to; i += 1) if (amp(i) >= peak / 2) return i / buf.sampleRate;
  return offset;
};
/** A random take for this sound, never the one it played last. */
const pickVariant = (name: SampleName): number => {
  const last = lastVariant[name];
  const choices = VARIANTS.map((_, i) => i).filter((i) => i !== last);
  const pick = choices[Math.floor(Math.random() * choices.length)];
  lastVariant[name] = pick;
  return pick;
};

const loadSamples = (): void => {
  if (loading || !ctx) return;
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/');
  loading = Promise.all((Object.keys(SAMPLE) as SampleName[]).map((name) =>
    fetch(`${base}sounds/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((data) => ctx!.decodeAudioData(data))
      .then((buf) => { hitAt[name] = findHit(name, buf); buffers[name] = buf; })
      .catch(() => { /* this one keeps its synth fallback */ }))).then(() => {});
};
/** When every sound file is decoded, or has given up (its synth plays). At once when muted or not started. */
export const sfxReady = (): Promise<void> => loading ?? Promise.resolve();

/** Plays a decoded file now (cut at `cut` s when given). False when it is not ready, so the caller plays its synth. */
/**
 * Cues that land on one frame (a busy phone can hold several back, then start them together):
 * the same file twice on one frame is heard as one sound, so the second is not started; from the
 * third layer on, each new sound is ducked, so the stack stays under -1 dBFS on the bus (proof:sfxsync).
 */
const SAME_FRAME_MS = 10;
const recent: Array<{ name: SampleName; at: number }> = [];
const stackGain = (name: SampleName): number | null => {
  const at = performance.now();
  for (let i = recent.length - 1; i >= 0; i -= 1) if (at - recent[i].at > SAME_FRAME_MS) recent.splice(i, 1);
  if (recent.some((r) => r.name === name)) return null;
  const others = recent.length;
  recent.push({ name, at });
  return others >= 2 ? 1 / (1 + 0.4 * (others - 1)) : 1;
};

/** `skip` (s): start this much further into the file than its usual offset (a cue that must peak sooner). */
const sample = (name: SampleName, rate = 1, level = 1, cut?: number, skip = 0): boolean => {
  if (!soundWanted()) return true; // muted: nothing at all, not even the fallback
  const buf = buffers[name];
  if (!buf || !ctx) { warmSfx(); return false; }
  try {
    wake(ctx);
    const stack = stackGain(name);
    if (stack === null) return true;
    level *= stack;
    const { gain: fileGain, max } = SAMPLE[name];
    // skip (step 1-B): a cue that must peak sooner starts further into the file
    const base = SAMPLE[name].offset + Math.max(0, skip);
    // this play's take (see VARIANTS): its rate, level and colour
    const v = VARIANTS[pickVariant(name)];
    const r = rate * (1 + v.rate * (JITTER[name] ?? DEFAULT_JITTER));
    const gain = fileGain * 10 ** (v.db / 20);
    // Keep the hit on time: the plain take's hit is heard (hit - base) / rate after the call. This take
    // may skip a little more of the lead-in, then starts later (or further into the file) so its hit,
    // at its own rate, is heard at that same moment.
    const hit = Math.max(hitAt[name] ?? base, base); // skipped past the hit: it is heard at once
    const due = (hit - base) / rate;
    let offset = base + v.skip * Math.min(0.02, Math.max(0, (hit - base - 0.006) / 2));
    let delay = due - (hit - offset) / r;
    if (delay < 0) { offset = hit - due * r; delay = 0; }
    const end = base + Math.min(cut ?? max, max, buf.duration - base); // where the plain take is cut, in the file
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = r;
    const g = ctx.createGain();
    const now = ctx.currentTime + delay;
    const len = (end - offset) / r;
    // a slice that starts well inside its sound fades in over 4 ms, so it never clicks
    if (offset >= 0.05) { g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(gain * level, now + 0.004); } else g.gain.setValueAtTime(gain * level, now);
    g.gain.setValueAtTime(gain * level, now + Math.max(0, len - Math.min(0.12, len * 0.4)));
    g.gain.linearRampToValueAtTime(0.0001, now + len);
    src.connect(g);
    if (v.colour === 'none') g.connect(ctx.destination);
    else {
      // a light colour: a gentle top cut (dark) or a small low-shelf dip (thin); neither boosts, so the peak never rises
      const f = ctx.createBiquadFilter();
      if (v.colour === 'dark') { f.type = 'lowpass'; f.frequency.value = 6500; f.Q.value = 0.5; } else { f.type = 'lowshelf'; f.frequency.value = 220; f.gain.value = -2.5; }
      g.connect(f).connect(ctx.destination);
    }
    src.start(now, offset);
    src.stop(now + len + 0.02);
    return true;
  } catch { return false; }
};

const tone = (freq: number, at: number, length: number, type: OscillatorType, level: number, to?: number): void => {
  if (!soundWanted()) return;
  try {
    ctx ??= new AudioContext();
    wake(ctx);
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

/**
 * A voice clip through the sound engine, for when the phone refused to play it as a media element
 * (Safari on iPhone: only from inside a tap; the engine is awake since the last touch). It is the
 * one voice too. Returns a stop function.
 */
export const speakThroughEngine = (src: string, onEnd?: () => void): (() => void) => {
  warmSfx();
  const c = ctx;
  let node: AudioBufferSourceNode | null = null;
  let over = false;
  const end = () => { if (over) return; over = true; letGo(); onEnd?.(); };
  const stop = () => { try { node?.stop(); } catch { /* not started */ } end(); };
  const letGo = holdVoice(stop);
  if (!c || c.state !== 'running') { end(); return stop; }
  fetch(src).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((d) => c.decodeAudioData(d)).then((buf) => {
    if (over) return;
    node = c.createBufferSource();
    node.buffer = buf;
    node.onended = end;
    node.connect(c.destination);
    node.start();
  }).catch(end);
  return stop;
};

/** Fitty speaks, as the one voice (any other voice stops). Returns a stop function, so a closed screen goes quiet. */
export const say = (src: string, delayMs = 0, onEnd?: () => void): (() => void) => {
  if (!soundWanted()) return () => {};
  let audio: HTMLAudioElement | null = null;
  let quiet: (() => void) | null = null;
  let left = false;
  const timer = window.setTimeout(() => {
    audio = new Audio(src);
    audio.onended = () => onEnd?.();
    // refused as a media element: the sound engine says it
    playVoice(audio).catch(() => { if (left) onEnd?.(); else quiet = speakThroughEngine(src, onEnd); });
  }, delayMs);
  return () => { left = true; window.clearTimeout(timer); audio?.pause(); quiet?.(); onEnd?.(); };
};

/** One of the sound files by name, at `level` (live Fitty's reaction cues). Muted: nothing. Not ready yet: silent (no synth). */
export const cue = (name: SampleName, level = 1): void => { sample(name, 1, level); };

/** The live Fitty's sound (liveSfx) uses this same engine and these same decoded files: one AudioContext in the app.
 *  Builds and warms it (null while all sound is off, or with no audio on the device). */
export const sfxEngine = (): AudioContext | null => { warmSfx(); return ctx; };
/** A decoded file with its level, lead-in offset, cut length and hit (s into the file), or null before it has loaded. */
export const sampleFor = (name: SampleName): { buf: AudioBuffer; gain: number; offset: number; max: number; hit: number } | null => {
  const buf = buffers[name];
  return buf ? { buf, ...SAMPLE[name], hit: hitAt[name] ?? SAMPLE[name].offset } : null;
};

const SCALE = [523.25, 659.25, 783.99, 1046.5, 1174.66, 1318.51, 1567.98];

/** sfx.thump() (fitty_land at 0.7x) is heard about this long after it starts: a cue that must be heard on a frame starts it this much earlier.
 *  (40 ms left both chest landings 17-51 ms early on the drawn touchdown; proof:sfxsync.) */
export const THUMP_LEAD_MS = 20;
/** chest_open's lid hit is heard about this long after sfx.open() starts it: the lid's heavy tap waits this long. */
export const OPEN_TAP_MS = 50;

export const sfx = {
  /** One note per item landing, each higher than the last. */
  pop: (step: number) => {
    if (!sample('card_pop', 1 + 0.06 * Math.min(step, 8))) tone(SCALE[Math.min(step, SCALE.length - 1)], 0, 0.16, 'triangle', 0.16);
  },
  /** Fitty lands: a short low thud. soft is the small second landing into his hero pose, so it
   *  also carries the hero sparkle (it is only called at that frame). */
  /** A heavy prop (a chest) touching down: a low thump under the bright pop that is played with it. */
  thump: () => { if (!sample('fitty_land', 0.9, 0.7)) tone(120, 0, 0.14, 'sine', 0.12, 50); },
  land: (soft = false) => {
    if (soft) {
      if (!sample('fitty_land', 1.12, 0.6)) tone(190, 0, 0.1, 'sine', 0.09, 90);
      sample('hero_sparkle', 1, 0.75);
      return;
    }
    if (!sample('fitty_land')) tone(150, 0, 0.15, 'sine', 0.16, 56);
  },
  /** Chest taps: each one 10% higher than the last, to build up to the opening. */
  tap: (n: number) => { if (!sample('chest_shake', 1 + 0.08 * n, 0.8 + 0.1 * n)) tone(220 * 1.1 ** n, 0, 0.12, 'square', 0.09, 140 * 1.1 ** n); },
  /** A bar filling (quest tasks every 480 ms, the league climb): a rising power-up, cut short. */
  fill: () => { if (!sample('boost_power', 1, 0.8, 0.4)) tone(300, 0, 0.45, 'sine', 0.12, 900); },
  /** The general reward ding (XP in, quest done, crown, league crossed); quiet, as it often shares a frame. */
  chime: () => { if (!sample('hero_sparkle', 1.06, 0.7)) [0, 1, 2, 3].forEach((i) => tone(SCALE[i], i * 0.07, 0.4, 'triangle', 0.13)); },
  shake: () => { if (!sample('chest_shake')) [0, 0.09, 0.18, 0.27].forEach((at) => tone(140, at, 0.07, 'square', 0.07)); },
  /** A lightning strike: a hard downward snap. */
  zap: () => {
    if (sample('firework_pop', 1.15, 0.85)) return;
    tone(1800, 0, 0.09, 'sawtooth', 0.09, 180); tone(900, 0.05, 0.12, 'square', 0.06, 120);
  },
  /** One pulse of the battery charging; call with a rising n. A short click, as the pulses come fast. */
  charge: (n: number) => { if (!sample('odometer_tick', 1 + 0.06 * Math.min(n, 12), 1.2)) tone(180 * 1.12 ** n, 0, 0.11, 'sawtooth', 0.07, 360 * 1.12 ** n); },
  /** An XP orb arriving at the counter. */
  orb: (n: number) => { if (!sample('energy_collect', 1 + 0.04 * Math.min(n, 10))) tone(880 * 1.06 ** n, 0, 0.09, 'sine', 0.13, 1320 * 1.06 ** n); },
  /** The chest jumps up a rarity; level 1 or 2. */
  upgrade: (level: number) => {
    if (sample('combo_stamp', 1 + 0.06 * level, 0.9 + 0.1 * level)) return;
    [0, 2, 4].forEach((i, k) => tone(SCALE[i] * (1 + 0.25 * level), k * 0.05, 0.28, 'triangle', 0.14));
  },
  /** The streak catching fire. */
  ignite: (skip = 0) => { if (!sample('flame_ignite', 1, 1, undefined, skip)) { tone(90, 0, 0.5, 'sawtooth', 0.1, 520); tone(520, 0.18, 0.45, 'triangle', 0.12, 1040); } },
  stickerIn: () => { if (!sample('fitty_launch', 1.1, 0.7)) tone(360, 0, 0.14, 'sine', 0.12, 760); },
  stickerOut: () => { if (!sample('fitty_launch', 0.85, 0.45)) tone(620, 0, 0.12, 'sine', 0.07, 300); },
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
  flameIgnite: (skip = 0): void => sfx.ignite(skip),
  /** A badge revealed or evolved. */
  badgeClang: (): void => { if (!sample('badge_clang')) sfx.upgrade(1); },
  /** One chest rattle; n = 0, 1, 2 builds up. */
  chestShake: (n = 0): void => sfx.drumroll(n),
  /** The chest lid bursting open. */
  chestOpen: (): void => sfx.open(),
  /** One energy ball landing in the meter; n climbs per ball. */
  energyCollect: (n = 0): void => sfx.orb(n),
  // Moments added 2026-12-13, each with its own file; a screen calls them through sfxOr(name, …).
  /** Fitty leaves the ground: a soft whoosh. */
  launch: (): void => { if (!sample('fitty_launch')) tone(260, 0, 0.22, 'sine', 0.08, 720); },
  /** Fitty's small rebound hop off the ground. */
  hop: (): void => { if (!sample('fitty_hop')) tone(330, 0, 0.16, 'sine', 0.1, 660); },
  /** Fitty settles into his hero pose: a short sparkle. */
  heroPose: (): void => { if (!sample('hero_sparkle')) [3, 4, 5].forEach((n, i) => tone(SCALE[n], i * 0.05, 0.3, 'triangle', 0.1)); },
  /** The x5 / x10 combo stamp slamming down; level 0, 1, 2 gets heavier. */
  comboStamp: (level = 0): void => {
    if (!sample('combo_stamp', 1 - 0.05 * level, 1 + 0.1 * level)) tone(120, 0, 0.16, 'square', 0.1, 50);
  },
  /** Promoted to a new league: the rising surge. */
  leagueSurge: (): void => { if (!sample('league_surge')) [0, 2, 4, 6].forEach((n, i) => tone(SCALE[n], i * 0.08, 0.4, 'triangle', 0.13)); },
  /** The 2x boost switching on. */
  boost: (): void => { if (!sample('boost_power')) tone(200, 0, 0.5, 'sawtooth', 0.08, 900); },
  /** One light firework burst; n varies the pitch a little so a volley does not repeat. */
  fireworkPop: (n = 0): void => { if (!sample('firework_pop', 0.94 + 0.06 * (n % 3), 0.8)) tone(900, 0, 0.12, 'triangle', 0.06, 200); },
  /** A digit place of an odometer starts to roll (one tick per place per run of counting, on the frame it changes). */
  tick: (n = 0): void => {
    if (!sample('odometer_tick', 1 + 0.02 * Math.min(n, 15))) tone(1400, 0, 0.03, 'square', 0.04);
  },
  /** The Perfect Day fanfare (under 2 s). */
  perfectDay: (): void => { if (!sample('perfect_day')) [0, 2, 4, 6].forEach((n, i) => tone(SCALE[n], i * 0.1, 0.5, 'triangle', 0.13)); },
};
