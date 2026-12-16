#!/usr/bin/env node
// Fitty's voice clips from one take per moment (lead, 2026-12-17: the voice is generated in Google
// AI Studio TTS, voice "Mako", 24 kHz mono 16-bit WAV; one WAV per moment holds that moment's lines
// read in order, with a clear pause between lines).
//
//   npm run voice:ingest -- <take.wav> <moment>     split, trim, level and write the clips
//   npm run voice:ingest -- --check [moment]        list every line whose clip is missing or out of spec
//
// Ingest:
//   1. ffmpeg silencedetect splits the take on its pauses (a pause is >= --gap s, default 0.6, under
//      --noise dB, default -40); a sound shorter than 60 ms is a click and is ignored;
//   2. REFUSES (exit 2, nothing written) when the number of spoken parts is not the number of lines
//      in VOICE_LINES[moment] (src/components/fitty/voice/voiceLines.ts), and prints every part's
//      start and length so the take can be fixed;
//   3. each part keeps 30 ms of its silence at each end, with a 10 ms fade in and out;
//   4. loudness: ffmpeg loudnorm, two passes (measure, then a linear gain to I -16 LUFS, TP -1.5 dBTP),
//      so every clip of every moment plays at the same level;
//   5. REFUSES (exit 3, nothing written) when a clip is longer than its line's maxSec + 0.3 s;
//   6. writes public/sounds/voice/<moment>/<id>.mp3 (libmp3lame, mono, 24 kHz, 64 kbps), where the
//      app's voice player (src/components/fitty/voice/voicePlayer.ts) finds them.
// --check: every line of every moment (or one moment): missing file, too long, loudness off -16 LUFS
// by more than 1 LU, true peak over -1 dBTP, or not mono. Exit 1 when any line is listed.
//
// Options: --out <dir> (default public/sounds/voice), --ffmpeg <exe> (or $FFMPEG), --gap s, --noise dB,
// --bank <file.json> (a { moment: [{ id, maxSec }] } stand-in for voiceLines.ts, for the proof).

import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const TARGET_I = -16;
const TARGET_TP = -1.5;
const LU_TOL = 1;
const TP_MAX = -1;
const LEN_SLACK = 0.3;
const PAD = 0.03;
const FADE = 0.01;
const MIN_PART = 0.06;
const RATE = 24000;
const BITRATE = '64k';

// -- arguments --
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); if (i < 0) return def; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const flag = (name) => { const i = argv.indexOf(`--${name}`); if (i < 0) return false; argv.splice(i, 1); return true; };
const DEFAULT_FFMPEG = 'C:/Users/Yugentiran/AppData/Local/Temp/claude/s/671263973806/scratchpad/judge/ffmpeg.exe';
const FFMPEG = opt('ffmpeg', process.env.FFMPEG || (existsSync(DEFAULT_FFMPEG) ? DEFAULT_FFMPEG : 'ffmpeg'));
const OUT = opt('out', 'public/sounds/voice');
const GAP = Number(opt('gap', '0.6'));
const NOISE = Number(opt('noise', '-40'));
const BANK = opt('bank', null);
const CHECK = flag('check');

const die = (code, msg) => { console.error(msg); process.exit(code); };

// -- the line bank: voiceLines.ts through Vite, as the app and proof:voiceplayer load it --
const loadBank = async () => {
  if (BANK) return JSON.parse(readFileSync(BANK, 'utf8'));
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: false, root: process.cwd(), appType: 'custom', logLevel: 'silent',
    cacheDir: join(tmpdir(), 'ff-voiceingest-vite'),
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [], entries: [] },
  });
  try {
    const mod = await vite.ssrLoadModule('/src/components/fitty/voice/voiceLines.ts');
    return JSON.parse(JSON.stringify(mod.VOICE_LINES));
  } finally { await vite.close(); }
};

// -- ffmpeg helpers --
const ff = (args) => {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostdin', ...args], { encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.error) die(4, `ffmpeg could not start (${FFMPEG}): ${r.error.message}`);
  if (r.status !== 0) die(4, `ffmpeg failed: ${args.join(' ')}\n${(r.stderr || '').split('\n').slice(-8).join('\n')}`);
  return r.stderr || '';
};
const durationOf = (file) => {
  // decode to the end: the last time= is the real length (mp3 headers can be off)
  const err = ff(['-i', file, '-f', 'null', '-']);
  const times = [...err.matchAll(/time=(\d+):(\d+):([\d.]+)/g)];
  const m = times[times.length - 1];
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
};
/** Integrated loudness (LUFS), true peak (dBTP) and channel count of a file (ebur128). */
const measure = (file, chain = '') => {
  const err = ff(['-i', file, '-af', `${chain ? `${chain},` : ''}ebur128=peak=true`, '-f', 'null', '-']);
  const sum = err.slice(err.lastIndexOf('Summary:'));
  const I = Number((sum.match(/I:\s+(-?[\d.]+|-inf) LUFS/) || [])[1]);
  const TP = Number((sum.match(/Peak:\s+(-?[\d.]+|-inf) dBFS/) || [])[1]);
  const mono = /Audio:[^\n]*\bmono\b/.test(err);
  return { I, TP, mono };
};

/** The silences of a take at least `d` s long, and its length. */
const silencesOf = (wav, d) => {
  const err = ff(['-i', wav, '-af', `silencedetect=noise=${NOISE}dB:d=${d}`, '-f', 'null', '-']);
  const dm = err.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
  const total = dm ? Number(dm[1]) * 3600 + Number(dm[2]) * 60 + Number(dm[3]) : durationOf(wav);
  const silences = [];
  let open = null;
  for (const line of err.split('\n')) {
    const s = line.match(/silence_start:\s*(-?[\d.]+)/);
    const e = line.match(/silence_end:\s*(-?[\d.]+)/);
    if (s) open = Math.max(0, Number(s[1]));
    if (e && open !== null) { silences.push([open, Math.min(total, Number(e[1]))]); open = null; }
  }
  if (open !== null) silences.push([open, total]);
  return { silences, total };
};

/** The spoken parts of a take: [start, end] in seconds, split on pauses of GAP s, each end pulled in to its first / last sound. */
const partsOf = (wav) => {
  const { silences, total } = silencesOf(wav, GAP);
  const parts = [];
  let at = 0;
  for (const [s, e] of silences) { if (s - at >= MIN_PART) parts.push([at, s]); at = Math.max(at, e); }
  if (total - at >= MIN_PART) parts.push([at, total]);
  // a short silence at the very start or end of a part (under GAP, so not a split) is still trimmed
  const fine = silencesOf(wav, 0.02).silences;
  const EPS = 0.002;
  const tight = parts.map(([a, b]) => {
    for (const [s, e] of fine) if (s <= a + EPS && e > a) a = e;
    for (const [s, e] of fine) if (e >= b - EPS && s < b) b = s;
    return [a, b];
  }).filter(([a, b]) => b - a >= MIN_PART);
  return { parts: tight, total };
};

const fmt = (n) => n.toFixed(2);

// -- --check --
const check = async () => {
  const bank = await loadBank();
  const only = argv[0];
  const moments = only ? [only] : Object.keys(bank);
  if (only && !bank[only]) die(1, `unknown moment "${only}" (moments: ${Object.keys(bank).join(', ')})`);
  let bad = 0, good = 0;
  for (const moment of moments) {
    for (const line of bank[moment]) {
      const file = join(OUT, moment, `${line.id}.mp3`);
      const why = [];
      if (!existsSync(file)) why.push('missing');
      else {
        const len = durationOf(file);
        const m = measure(file);
        if (len > line.maxSec + LEN_SLACK) why.push(`too long ${fmt(len)} s > ${line.maxSec} + ${LEN_SLACK} s`);
        if (!(Math.abs(m.I - TARGET_I) <= LU_TOL)) why.push(`loudness ${m.I} LUFS (want ${TARGET_I} +-${LU_TOL})`);
        if (!(m.TP <= TP_MAX)) why.push(`true peak ${m.TP} dBTP (want <= ${TP_MAX})`);
        if (!m.mono) why.push('not mono');
      }
      if (why.length) { bad += 1; console.log(`  ${moment}/${line.id}: ${why.join('; ')}`); } else good += 1;
    }
  }
  console.log(`${good} clip(s) in spec, ${bad} line(s) listed`);
  process.exit(bad ? 1 : 0);
};

// -- ingest --
const ingest = async () => {
  const [wav, moment] = argv;
  if (!wav || !moment) die(1, 'usage: voice-ingest <take.wav> <moment>   |   voice-ingest --check [moment]');
  if (!existsSync(wav)) die(1, `no such file: ${wav}`);
  const bank = await loadBank();
  const lines = bank[moment];
  if (!lines) die(1, `unknown moment "${moment}" (moments: ${Object.keys(bank).join(', ')})`);

  const { parts, total } = partsOf(wav);
  console.log(`${wav}: ${fmt(total)} s, ${parts.length} spoken part(s) for ${lines.length} line(s) of "${moment}"`);
  parts.forEach(([s, e], i) => console.log(`  part ${i + 1}: at ${fmt(s)} s, ${fmt(e - s)} s${lines[i] ? `  -> ${lines[i].id} (max ${lines[i].maxSec} s)` : '  -> (no line)'}`));
  if (parts.length !== lines.length) {
    die(2, `REFUSED: ${parts.length} spoken part(s) but ${lines.length} line(s) in VOICE_LINES.${moment} (${lines.map((l) => l.id).join(', ')}).\n`
      + `Fix the take: one line per part, in order, with a pause of at least ${GAP} s between lines and none that long inside a line (or pass --gap).`);
  }

  const work = join(tmpdir(), `ff-voiceingest-${process.pid}`);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const made = [];
  const problems = [];
  try {
    lines.forEach((line, i) => {
      const [s, e] = parts[i];
      const from = Math.max(0, s - PAD), to = Math.min(total, e + PAD), len = to - from;
      const cut = `atrim=start=${from.toFixed(4)}:end=${to.toFixed(4)},asetpts=PTS-STARTPTS,`
        + `afade=t=in:st=0:d=${FADE},afade=t=out:st=${Math.max(0, len - FADE).toFixed(4)}:d=${FADE}`;
      // pass 1: measure
      const err1 = ff(['-i', wav, '-af', `${cut},loudnorm=I=${TARGET_I}:TP=${TARGET_TP}:LRA=11:print_format=json`, '-f', 'null', '-']);
      const js = JSON.parse(err1.slice(err1.lastIndexOf('{'), err1.lastIndexOf('}') + 1));
      // pass 2: the measured values, linear gain
      const norm = `loudnorm=I=${TARGET_I}:TP=${TARGET_TP}:LRA=11:measured_I=${js.input_i}:measured_TP=${js.input_tp}`
        + `:measured_LRA=${js.input_lra}:measured_thresh=${js.input_thresh}:offset=${js.target_offset}:linear=true:print_format=summary`;
      const out = join(work, `${line.id}.mp3`);
      ff(['-y', '-i', wav, '-af', `${cut},${norm}`, '-ar', String(RATE), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', BITRATE, out]);
      const got = durationOf(out);
      const m = measure(out);
      console.log(`  ${line.id}.mp3: ${fmt(got)} s, ${m.I} LUFS, peak ${m.TP} dBTP (was ${js.input_i} LUFS)`);
      if (got > line.maxSec + LEN_SLACK) problems.push(`${line.id} is ${fmt(got)} s, over its maxSec ${line.maxSec} + ${LEN_SLACK} s`);
      made.push([out, line.id]);
    });
    if (problems.length) {
      rmSync(work, { recursive: true, force: true });
      die(3, `REFUSED (nothing written): ${problems.join('; ')}. Re-read those lines shorter, or raise maxSec in voiceLines.ts.`);
    }
    const dir = join(OUT, moment);
    mkdirSync(dir, { recursive: true });
    for (const [file, id] of made) copyFileSync(file, join(dir, `${id}.mp3`));
    console.log(`wrote ${made.length} clip(s) to ${dir}`);
  } finally { rmSync(work, { recursive: true, force: true }); }
};

if (!existsSync(FFMPEG) && FFMPEG !== 'ffmpeg') die(4, `ffmpeg not found: ${FFMPEG}`);
try { execFileSync(FFMPEG, ['-version'], { stdio: 'ignore' }); } catch { die(4, `ffmpeg not runnable: ${FFMPEG}`); }
await (CHECK ? check() : ingest());
