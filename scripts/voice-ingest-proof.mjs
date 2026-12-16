#!/usr/bin/env node
// Proof for scripts/voice-ingest.mjs (lead, 2026-12-17: Fitty's voice comes from one AI Studio TTS
// take per moment; the ingest splits it into one clip per line).
//
// A test take is synthesised with ffmpeg (24 kHz mono 16-bit WAV, like AI Studio's): four "lines"
// of tone at very different levels (about 25 dB apart), 0.8 s pauses between them, short silence
// at both ends, and line 3 made of two tones with a 0.25 s gap inside it (a breath inside a line
// must not split it). Checks:
//   1. split: four clips, each the line's length + 2 x 30 ms (+-50 ms), written where the player looks;
//   2. count mismatch (3 or 5 lines for 4 parts): refused (exit 2), every part's length printed,
//      nothing written;
//   3. loudness: every clip within +-1 LU of -16 LUFS (and so of each other), true peak <= -1 dBTP,
//      though the take's lines differ by > 20 LU;
//   4. length cap: a line longer than its maxSec + 0.3 s is refused (exit 3), nothing written;
//   5. --check: in spec -> exit 0; a deleted clip and an un-levelled clip are both listed, exit 1;
//   6. the real line bank (voiceLines.ts, loaded through Vite) drives an ingest end to end.
// CONTROLS: the same checks on copies of the script with one guard taken out (count refusal,
// loudnorm, length cap); each must FAIL.
//
//   node scripts/voice-ingest-proof.mjs     (npm run proof:voiceingest)

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const fails = [];
const check = (name, cond, detail = '') => {
  if (cond) pass += 1; else { fail += 1; fails.push(name); }
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const section = (s) => console.log(`\n${C.b}${s}${C.x}`);

const DEFAULT_FFMPEG = 'C:/Users/Yugentiran/AppData/Local/Temp/claude/s/671263973806/scratchpad/judge/ffmpeg.exe';
const FFMPEG = process.env.FFMPEG || (existsSync(DEFAULT_FFMPEG) ? DEFAULT_FFMPEG : 'ffmpeg');
const SCRIPT = 'scripts/voice-ingest.mjs';
const WORK = join(tmpdir(), `ff-voiceingest-proof-${process.pid}`);
rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });

const ff = (args) => {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostdin', ...args], { encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${args.join(' ')}\n${r.stderr}`);
  return r.stderr;
};
const lengthOf = (file) => {
  const t = [...ff(['-i', file, '-f', 'null', '-']).matchAll(/time=(\d+):(\d+):([\d.]+)/g)].pop();
  return Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]);
};
const loudness = (file) => {
  const err = ff(['-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const sum = err.slice(err.lastIndexOf('Summary:'));
  return { I: Number(sum.match(/I:\s+(-?[\d.]+) LUFS/)[1]), TP: Number(sum.match(/Peak:\s+(-?[\d.]+) dBFS/)[1]) };
};

/** A take: [kind, seconds, volume] items, 'tone' or 'gap'; sine's own amplitude is 1/8, so volume 8 = full scale. */
const take = (name, items) => {
  const parts = items.map(([k, d, v], i) => (k === 'gap'
    ? `anullsrc=r=24000:cl=mono:d=${d}[p${i}]`
    : `sine=f=${330 + 110 * (i % 5)}:r=24000:d=${d},volume=${v}[p${i}]`));
  const fc = `${parts.join(';')};${items.map((_, i) => `[p${i}]`).join('')}concat=n=${items.length}:v=0:a=1[o]`;
  const file = join(WORK, `${name}.wav`);
  ff(['-v', 'error', '-y', '-filter_complex', fc, '-map', '[o]', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', file]);
  return file;
};
const bank = (name, moment, lines) => {
  const file = join(WORK, `${name}.json`);
  writeFileSync(file, JSON.stringify({ [moment]: lines }));
  return file;
};
const run = (script, args) => {
  const r = spawnSync(process.execPath, [script, ...args, '--ffmpeg', FFMPEG], { encoding: 'utf8', maxBuffer: 64 << 20 });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const files = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.mp3')).sort() : []);

// The test take: 4 lines; line 3 has a 0.25 s breath inside it.
const LINES = [0.6, 1.2, 0.95, 1.0];
const TAKE = take('take4', [
  ['gap', 0.4], ['tone', 0.6, 0.35], ['gap', 0.8], ['tone', 1.2, 6], ['gap', 0.8],
  ['tone', 0.35, 1.2], ['gap', 0.25], ['tone', 0.35, 1.2], ['gap', 0.8], ['tone', 1.0, 3], ['gap', 0.3],
]);
const IDS = ['proof-a', 'proof-b', 'proof-c', 'proof-d'];
const BANK4 = bank('bank4', 'meal', IDS.map((id) => ({ id, maxSec: 1.5 })));
const BANK3 = bank('bank3', 'meal', IDS.slice(0, 3).map((id) => ({ id, maxSec: 1.5 })));
const BANK5 = bank('bank5', 'meal', [...IDS, 'proof-e'].map((id) => ({ id, maxSec: 1.5 })));
const BANKCAP = bank('bankcap', 'meal', IDS.map((id, i) => ({ id, maxSec: i === 1 ? 0.5 : 1.5 })));

// the take's own lines, measured raw, to show the levelling has work to do
// (where each line sits in the take: 0.4 s lead, 0.8 s pauses, line 3 = 0.35 + 0.25 + 0.35 s)
const rawLevels = [[0.4, 0.6], [1.8, 1.2], [3.8, 0.95], [5.55, 1.0]].map(([from, len]) => {
  const err = ff(['-i', TAKE, '-af', `atrim=start=${from}:end=${from + len},ebur128`, '-f', 'null', '-']);
  const sum = err.slice(err.lastIndexOf('Summary:'));
  return Number(sum.match(/I:\s+(-?[\d.]+) LUFS/)[1]);
});

// -- the scenarios, shared by the real script and the controls --
const scenarioSplit = (script) => {
  const out = join(WORK, `out-split-${Math.random().toString(36).slice(2)}`);
  const r = run(script, [TAKE, 'meal', '--bank', BANK4, '--out', out]);
  const got = files(join(out, 'meal'));
  const lens = got.map((f) => lengthOf(join(out, 'meal', f)));
  const levels = got.map((f) => loudness(join(out, 'meal', f)));
  return { r, out, got, lens, levels };
};
const scenarioCount = (script) => {
  const out3 = join(WORK, `out-c3-${Math.random().toString(36).slice(2)}`);
  const out5 = join(WORK, `out-c5-${Math.random().toString(36).slice(2)}`);
  const r3 = run(script, [TAKE, 'meal', '--bank', BANK3, '--out', out3]);
  const r5 = run(script, [TAKE, 'meal', '--bank', BANK5, '--out', out5]);
  return { r3, r5, w3: files(join(out3, 'meal')).length, w5: files(join(out5, 'meal')).length };
};
const scenarioCap = (script) => {
  const out = join(WORK, `out-cap-${Math.random().toString(36).slice(2)}`);
  const r = run(script, [TAKE, 'meal', '--bank', BANKCAP, '--out', out]);
  return { r, written: files(join(out, 'meal')).length };
};

const splitOk = (s) => s.r.code === 0 && s.got.join() === IDS.map((id) => `${id}.mp3`).sort().join()
  && s.lens.every((l, i) => Math.abs(l - (LINES[i] + 0.06)) <= 0.05);
const countOk = (c) => c.r3.code === 2 && c.r5.code === 2 && c.w3 === 0 && c.w5 === 0
  && /REFUSED/.test(c.r3.out) && (c.r3.out.match(/part \d+: at [\d.]+ s, [\d.]+ s/g) || []).length === 4;
const loudOk = (s) => s.levels.length === 4 && s.levels.every((m) => Math.abs(m.I + 16) <= 1 && m.TP <= -1)
  && Math.max(...s.levels.map((m) => m.I)) - Math.min(...s.levels.map((m) => m.I)) <= 2;
const capOk = (c) => c.r.code === 3 && c.written === 0 && /proof-b/.test(c.r.out);

// copies with one guard taken out (kept next to the real script so its imports resolve)
const MUTATIONS = {
  count: [['if (parts.length !== lines.length) {', 'if (false) {']],
  norm: [['`${cut},${norm}`', '`${cut}`']],
  cap: [['if (got > line.maxSec + LEN_SLACK) problems.push', 'if (false) problems.push']],
};
const mutated = (name) => {
  let src = readFileSync(SCRIPT, 'utf8').replace(/\r\n/g, '\n');
  for (const [from, to] of MUTATIONS[name]) {
    if (!src.includes(from)) throw new Error(`control ${name}: guard not found: ${from}`);
    src = src.split(from).join(to);
  }
  mkdirSync('scripts/.tmp', { recursive: true });
  const file = `scripts/.tmp/voice-ingest.control-${name}.mjs`;
  writeFileSync(file, src);
  return file;
};

try {
  section('Real script');
  const s = scenarioSplit(SCRIPT);
  check('split: 4 clips, each its line + 60 ms (+-50 ms), the breath inside line 3 kept', splitOk(s),
    `exit ${s.r.code}; files ${s.got.join(', ')}; lengths ${s.lens.map((l) => l.toFixed(3)).join(', ')} s vs ${LINES.map((l) => (l + 0.06).toFixed(2)).join(', ')}`);
  const c = scenarioCount(SCRIPT);
  check('count mismatch (3 and 5 lines for 4 parts): refused, part lengths printed, nothing written', countOk(c),
    `exit ${c.r3.code}/${c.r5.code}, written ${c.w3}/${c.w5}; printed: ${(c.r3.out.match(/part \d+: at [\d.]+ s, [\d.]+ s/g) || []).join(' | ')}`);
  check('loudness: every clip -16 +-1 LUFS, true peak <= -1 dBTP', loudOk(s),
    `clips ${s.levels.map((m) => `${m.I}/${m.TP}`).join(', ')} (LUFS/dBTP); raw take lines ${rawLevels.join(', ')} LUFS`);
  check('the take really needed levelling (raw lines > 20 LU apart)', Math.max(...rawLevels) - Math.min(...rawLevels) > 20, `${(Math.max(...rawLevels) - Math.min(...rawLevels)).toFixed(1)} LU`);
  const cap = scenarioCap(SCRIPT);
  check('length cap: a 1.2 s line with maxSec 0.5 is refused, nothing written', capOk(cap), `exit ${cap.r.code}, written ${cap.written}; ${(cap.r.out.match(/REFUSED[^\n]*/) || [''])[0].slice(0, 120)}`);

  // --check: in spec, then one clip deleted and one replaced by an un-levelled copy
  const ok = run(SCRIPT, ['--check', '--bank', BANK4, '--out', s.out]);
  check('--check on the ingested clips: all in spec, exit 0', ok.code === 0, ok.out.trim().split('\n').pop());
  rmSync(join(s.out, 'meal', 'proof-a.mp3'));
  ff(['-v', 'error', '-y', '-i', TAKE, '-af', 'atrim=start=1.8:end=3.0,volume=2', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k', join(s.out, 'meal', 'proof-d.mp3')]);
  const bad = run(SCRIPT, ['--check', '--bank', BANK4, '--out', s.out]);
  check('--check lists the missing and the out-of-spec clip, exit 1', bad.code === 1 && /proof-a: missing/.test(bad.out) && /proof-d: [^\n]*(loudness|true peak)/.test(bad.out) && !/proof-b:/.test(bad.out),
    bad.out.trim().split('\n').join(' | '));

  // the real bank through Vite: as many short lines as VOICE_LINES.meal has
  const real = spawnSync(process.execPath, ['-e', "import('vite').then(async({createServer})=>{const v=await createServer({configFile:false,appType:'custom',logLevel:'silent',server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true,include:[],entries:[]}});const m=await v.ssrLoadModule('/src/components/fitty/voice/voiceLines.ts');console.log(JSON.stringify(m.VOICE_LINES.meal));await v.close();})"], { encoding: 'utf8' });
  const mealLines = JSON.parse(real.stdout.trim().split('\n').pop());
  const items = [['gap', 0.3]];
  mealLines.forEach((l) => { items.push(['tone', Math.min(0.5, l.maxSec), 2]); items.push(['gap', 0.8]); });
  const realTake = take('real', items);
  const realOut = join(WORK, 'out-real');
  const rr = run(SCRIPT, [realTake, 'meal', '--out', realOut]);
  check(`real bank (voiceLines.ts via Vite): ${mealLines.length} meal lines ingested by id`, rr.code === 0 && files(join(realOut, 'meal')).join() === mealLines.map((l) => `${l.id}.mp3`).sort().join(),
    `exit ${rr.code}; ${files(join(realOut, 'meal')).join(', ')}`);

  section('Controls (a guard taken out; each must FAIL)');
  const cc = scenarioCount(mutated('count'));
  check('control count (mismatch accepted) is caught', !countOk(cc), `exit ${cc.r3.code}/${cc.r5.code}, written ${cc.w3}/${cc.w5}`);
  const cn = scenarioSplit(mutated('norm'));
  check('control norm (no loudnorm) is caught', !loudOk(cn), `clips ${cn.levels.map((m) => `${m.I}/${m.TP}`).join(', ')}`);
  const ccap = scenarioCap(mutated('cap'));
  check('control cap (length cap removed) is caught', !capOk(ccap), `exit ${ccap.r.code}, written ${ccap.written}`);
} catch (e) {
  check('proof ran', false, String(e?.stack || e));
} finally {
  rmSync(WORK, { recursive: true, force: true });
  for (const name of Object.keys(MUTATIONS)) rmSync(`scripts/.tmp/voice-ingest.control-${name}.mjs`, { force: true });
}

console.log(`\n${fail ? C.r : C.g}${pass}/${pass + fail} passed${C.x}${fails.length ? ` - failed: ${fails.join('; ')}` : ''}`);
process.exit(fail ? 1 : 0);
