// Builds public/sounds/ui/*.mp3 from the Kenney "Interface Sounds" pack (CC0).
// node scripts/ui-sfx-master.mjs <folder with the pack's .ogg files>
//
// Each take is cut from its onset to where it falls 50 dB under its peak (capped at the
// kind's limit, with a 15 ms fade so the cut never clicks), mixed to mono 44.1 kHz, levelled
// to one loudness (RMS -25 dBFS over the kept sound; every peak stays at or under -3 dBFS) and saved as
// 96 kbps mp3. uiSfx.ts sets the playback level per kind; proof:uisfx measures the result.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const FF = new URL('../../tools/ffmpeg.exe', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SRC = process.argv[2];
if (!SRC) { console.error('usage: node scripts/ui-sfx-master.mjs <kenney folder>'); process.exit(1); }
const OUT = new URL('../public/sounds/ui/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
mkdirSync(OUT, { recursive: true });

// kind -> [source take, max ms]
export const TAKES = {
  tap: [['click_001', 80], ['click_002', 80], ['click_004', 80]],
  nav: [['select_001', 80], ['select_002', 80], ['select_007', 80]],
  toggle: [['toggle_002', 120], ['toggle_004', 120]],
  success: [['confirmation_001', 250], ['confirmation_003', 250]],
  log: [['pluck_001', 250], ['pluck_002', 250]],
  water: [['drop_001', 250], ['drop_002', 250], ['drop_003', 250]],
  error: [['error_004', 250], ['error_001', 250]],
};

const decode = (file) => {
  const r = spawnSync(FF, ['-v', 'error', '-i', file, '-ac', '1', '-ar', '44100', '-f', 'f32le', '-'], { maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${r.stderr}`);
  return new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length / 4);
};
export const measure = (s) => {
  let peak = 0;
  for (const v of s) peak = Math.max(peak, Math.abs(v));
  const first = s.findIndex((v) => Math.abs(v) > peak * 10 ** (-30 / 20));
  let last = first;
  for (let i = s.length - 1; i >= 0; i--) if (Math.abs(s[i]) > peak * 10 ** (-50 / 20)) { last = i; break; }
  let sq = 0;
  for (let i = first; i <= last; i++) sq += s[i] * s[i];
  return { peak, first, last, ms: ((last - first) / 44.1), rms: Math.sqrt(sq / Math.max(1, last - first + 1)) };
};
const db = (x) => 20 * Math.log10(Math.max(x, 1e-9));

for (const [kind, takes] of Object.entries(TAKES)) {
  takes.forEach(([src, maxMs], n) => {
    const s = decode(`${SRC}/${src}.ogg`);
    const m = measure(s);
    const start = m.first / 44100;
    const len = Math.min(m.ms, maxMs - 5) / 1000;
    const fade = Math.min(0.015, len * 0.3);
    // level: RMS of the kept part to -25 dBFS. Low enough that no take's peak passes -3 dBFS
    // (the spikiest take, click_001, has a 21 dB crest), so every take really is matched.
    let sq = 0; const end = Math.min(m.last, m.first + Math.round(len * 44100));
    for (let i = m.first; i <= end; i++) sq += s[i] * s[i];
    const rms = Math.sqrt(sq / Math.max(1, end - m.first + 1));
    const gainDb = -25 - db(rms);
    if (db(m.peak) + gainDb > -3) throw new Error(`${src}: its peak would pass -3 dBFS at RMS -25`);
    const out = `${OUT}${kind}_${n + 1}.mp3`;
    const r = spawnSync(FF, ['-v', 'error', '-y', '-i', `${SRC}/${src}.ogg`, '-af',
      `atrim=start=${start.toFixed(5)}:duration=${len.toFixed(5)},asetpts=PTS-STARTPTS,afade=t=out:st=${(len - fade).toFixed(5)}:d=${fade.toFixed(5)},volume=${gainDb.toFixed(2)}dB`,
      '-ac', '1', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '96k', out]);
    if (r.status !== 0) throw new Error(`ffmpeg failed on ${src}: ${r.stderr}`);
    const o = measure(decode(out));
    console.log(`${kind}_${n + 1}.mp3 <- ${src}.ogg | length ${o.ms.toFixed(0)} ms (limit ${maxMs}) | onset ${(o.first / 44.1).toFixed(1)} ms | peak ${db(o.peak).toFixed(1)} dBFS | rms ${db(o.rms).toFixed(1)} dBFS`);
  });
}
