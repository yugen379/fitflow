#!/usr/bin/env node
// Masters the reward sounds in public/sounds to the sound-sync rules (docs/SFX_SYNC.md):
//   peak at or under -1 dBFS once decoded (normalised to -3 dBFS before MP3 encoding, which overshoots),
//   audible tail under 500 ms: from its hit (the first sample at -6 dB of its peak, the moment that is
//   synced to the picture) to the last sample above -50 dBFS. The one exception, MULTI_HIT, is a
//   fanfare of several notes (perfect_day): its tail runs from its LAST hit, so its notes survive.
// A file that already passes is left alone. One that fails is decoded to float PCM, faded out
// with a raised-cosine curve from FADE_FROM_S after its hit to FADE_TO_S after it (then cut),
// lowered to -3 dBFS if it was louder, and re-encoded as MP3 with its own channels and sample rate.
// Its lead-in is never touched, so the hit stays where the app's offsets expect it.
//
// Needs an ffmpeg binary (not a project dependency): FFMPEG=path/to/ffmpeg node scripts/sfx-master.mjs [names...]
// Then run npm run proof:sfxsync, which re-measures every file with the browser's own decoder.
import { execFileSync } from 'node:child_process';
import { readdirSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const DIR = process.env.SFX_DIR || 'public/sounds';
const TAIL_MAX_S = 0.46;   // a tail this long or longer is cut (the rule is 0.5 s)
const FADE_FROM_S = 0.2;   // the fade starts this long after the hit
const FADE_TO_S = 0.44;    // and reaches silence here
const TARGET_PEAK = 10 ** (-3 / 20);
const CEILING = 10 ** (-1.5 / 20);
const FLOOR = 10 ** (-50 / 20);
/** Fanfares of several notes: measured and cut from their last hit, not their first. */
const MULTI_HIT = new Set(['perfect_day']);

const info = (file) => {
  let text = '';
  // ffmpeg -i with no output exits 1 and prints the stream line on stderr
  try { execFileSync(FFMPEG, ['-hide_banner', '-i', file], { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { text = String(e.stderr ?? ''); }
  const m = text.match(/Audio: mp3[^,]*, (\d+) Hz, (mono|stereo)/);
  if (!m) throw new Error(`cannot read ${file}`);
  return { rate: Number(m[1]), channels: m[2] === 'mono' ? 1 : 2 };
};
const decode = (file, { rate, channels }) => {
  const buf = execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', file, '-f', 'f32le', '-ac', String(channels), '-ar', String(rate), 'pipe:1'], { maxBuffer: 1 << 28 });
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
};
const measure = (pcm, channels, rate) => {
  const n = pcm.length / channels;
  let peak = 0; let peakAt = 0; let last = 0; let lastHit = 0; let hit = -1;
  for (let i = 0; i < n; i += 1) {
    let a = 0;
    for (let c = 0; c < channels; c += 1) a = Math.max(a, Math.abs(pcm[i * channels + c]));
    if (a > peak) { peak = a; peakAt = i; }
    if (a >= FLOOR) last = i;
  }
  for (let i = 0; i < n; i += 1) {
    let a = 0;
    for (let c = 0; c < channels; c += 1) a = Math.max(a, Math.abs(pcm[i * channels + c]));
    if (a >= peak / 2) { if (hit < 0) hit = i; lastHit = i; }
  }
  return { peak, peakAt, hit, lastHit, fromHitS: Math.max(0, last - hit) / rate, releaseS: Math.max(0, last - lastHit) / rate, n };
};

const names = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(DIR).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4));
for (const name of names) {
  const file = `${DIR}/${name}.mp3`;
  const fmt = info(file);
  const pcm = decode(file, fmt);
  const m = measure(pcm, fmt.channels, fmt.rate);
  const multi = MULTI_HIT.has(name);
  m.tailS = multi ? m.releaseS : m.fromHitS;
  const anchor = multi ? m.lastHit : m.hit;
  const longTail = m.tailS >= TAIL_MAX_S;
  const loud = m.peak > CEILING;
  if (!longTail && !loud) { console.log(`${name}: ok (peak ${(20 * Math.log10(m.peak)).toFixed(2)} dBFS, tail ${Math.round(m.tailS * 1000)} ms)`); continue; }
  let frames = m.n;
  if (longTail) {
    const a = anchor + Math.round(FADE_FROM_S * fmt.rate);
    const b = anchor + Math.round(FADE_TO_S * fmt.rate);
    for (let i = a; i < m.n; i += 1) {
      const k = i >= b ? 0 : 0.5 * (1 + Math.cos((Math.PI * (i - a)) / (b - a)));
      for (let c = 0; c < fmt.channels; c += 1) pcm[i * fmt.channels + c] *= k;
    }
    frames = Math.min(m.n, b + Math.round(0.01 * fmt.rate));
  }
  const gain = m.peak > TARGET_PEAK ? TARGET_PEAK / m.peak : 1;
  const out = new Float32Array(frames * fmt.channels);
  for (let i = 0; i < out.length; i += 1) out[i] = pcm[i] * gain;
  const raw = `${DIR}/.${name}.f32`;
  writeFileSync(raw, Buffer.from(out.buffer));
  const tmp = `${DIR}/.${name}.mp3`;
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'f32le', '-ac', String(fmt.channels), '-ar', String(fmt.rate), '-i', raw,
    '-c:a', 'libmp3lame', '-b:a', fmt.channels === 1 ? '96k' : '160k', tmp]);
  renameSync(tmp, file);
  unlinkSync(raw);
  const after = measure(decode(file, fmt), fmt.channels, fmt.rate);
  after.tailS = multi ? after.releaseS : after.fromHitS;
  console.log(`${name}: ${longTail ? `tail ${Math.round(m.tailS * 1000)} -> ${Math.round(after.tailS * 1000)} ms` : 'tail ok'}, peak ${(20 * Math.log10(m.peak)).toFixed(2)} -> ${(20 * Math.log10(after.peak)).toFixed(2)} dBFS${gain !== 1 ? ` (gain x${gain.toFixed(3)}: raise its SAMPLE gain by 1/${gain.toFixed(3)} to keep its level)` : ''}`);
}
