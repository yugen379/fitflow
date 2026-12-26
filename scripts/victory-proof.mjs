#!/usr/bin/env node
// Workout-win clip proof: normal speed, the owner's untouched video, one voice at a time.
//
// Owner, 2026-12-12: "when the workout finish, it says you speed up the video. I want it to
// be the normal speed, and I don't want any echo."
//
// Part A (no browser): the clip on disk is the owner's original at 60 fps (25a41db, as long as f39d72d's),
//   10 s long with one audio track, the end still is its own, the haptic cues fit the clip,
//   nothing in Fitty's code changes the playback rate, and every voice goes through the one
//   shared voice channel.
// Part B (installed Chrome, real H.264/AAC decoding, autoplay with sound allowed): the real
//   win sequence runs under React StrictMode while every <video>/<audio> is watched. It
//   fails if the clip plays at any rate but 1, if its length is the sped-up one, if the clip
//   falls back to the still, or if two voices are ever heard at the same moment.
//
// Every check has a CONTROL that proves it can fail.
//
//   node scripts/victory-proof.mjs

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', c: '\x1b[36m', x: '\x1b[0m' };
let passCount = 0;
let failCount = 0;
const check = (name, cond, detail = '') => {
  if (cond) passCount += 1; else failCount += 1;
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};

const CLIP = 'src/assets/fitty/video/fitty-victory-v3.mp4';
const STILL = 'src/assets/fitty/video/fitty-victory-end.webp';
/** git blob ids of the owner's own files, as committed untouched in f39d72d. */
const OWNER_CLIP_BLOB = '06a7969f6ffd31ae5897b2d90c558b81f773cb07';
const OWNER_STILL_BLOB = '4bc71f1f66a3f48be3d9a0a97dff612a14b2ea74';
/** The 60 fps build of that same clip (25a41db, scripts/fitty-smooth-build.mjs from the f39d72d original). */
const SMOOTH_CLIP_BLOB = '3d530de8a765a77ab100f1b4ee73b3227b6705f6';
/** The sped-up re-encode (2a35d05) that the owner rejected: 1.25x, the stand-up at 3x. */
const SPED_COMMIT = '2a35d05';
const MIN_SECONDS = 9.5; // the original is 10.03 s; the sped-up one was 6.8 s

const blobId = (buf) => createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');

// ── a tiny MP4 reader: duration from mvhd, and the handler of every track ──
const boxes = (buf, start, end) => {
  const out = [];
  for (let at = start; at + 8 <= end;) {
    let size = buf.readUInt32BE(at);
    const type = buf.toString('latin1', at + 4, at + 8);
    let head = 8;
    if (size === 1) { size = Number(buf.readBigUInt64BE(at + 8)); head = 16; }
    if (size === 0) size = end - at;
    if (size < head) break;
    out.push({ type, start: at + head, end: at + size });
    at += size;
  }
  return out;
};
const mp4Info = (buf) => {
  const moov = boxes(buf, 0, buf.length).find((b) => b.type === 'moov');
  if (!moov) return null;
  const inMoov = boxes(buf, moov.start, moov.end);
  const mvhd = inMoov.find((b) => b.type === 'mvhd');
  const v = buf[mvhd.start];
  const timescale = v === 1 ? buf.readUInt32BE(mvhd.start + 20) : buf.readUInt32BE(mvhd.start + 12);
  const duration = v === 1 ? Number(buf.readBigUInt64BE(mvhd.start + 24)) : buf.readUInt32BE(mvhd.start + 16);
  const handlers = inMoov.filter((b) => b.type === 'trak').map((trak) => {
    const mdia = boxes(buf, trak.start, trak.end).find((b) => b.type === 'mdia');
    const hdlr = mdia && boxes(buf, mdia.start, mdia.end).find((b) => b.type === 'hdlr');
    return hdlr ? buf.toString('latin1', hdlr.start + 8, hdlr.start + 12) : '?';
  });
  return { seconds: duration / timescale, audioTracks: handlers.filter((h) => h === 'soun').length, videoTracks: handlers.filter((h) => h === 'vide').length };
};
const clipOk = (info) => !!info && info.seconds >= MIN_SECONDS && info.seconds <= 10.5 && info.audioTracks === 1 && info.videoTracks === 1;

const gitBlob = (commit, path) => execFileSync('git', ['show', `${commit}:${path}`], { maxBuffer: 1 << 26 });

console.log(`\n${C.b}${C.c}Part A — the clip on disk and the code that plays it${C.x}\n`);

const clipBuf = readFileSync(CLIP);
const stillBuf = readFileSync(STILL);
const info = mp4Info(clipBuf);
// Owner 2026-12-17 ("make his animation real smooth"): 25a41db rebuilt every clip at 60 fps from the originals in git
// (RIFE in-betweens; the owner's frames kept, same duration, audio copied untouched). The clip must be THAT file, and it
// must still be as long as the owner's original (f39d72d): never a re-timed or sped-up one.
const origBuf = gitBlob('f39d72d', CLIP);
const origInfo = mp4Info(origBuf);
const smoothOk = (buf, i) => blobId(buf) === SMOOTH_CLIP_BLOB && !!i && Math.abs(i.seconds - origInfo.seconds) <= 0.05;
check('clip is the owner\'s original made smooth at 60 fps (blob of 25a41db), as long as the original (f39d72d)', blobId(origBuf) === OWNER_CLIP_BLOB && smoothOk(clipBuf, info),
  `${blobId(clipBuf).slice(0, 12)}; ${info?.seconds.toFixed(3)} s vs the original ${origInfo?.seconds.toFixed(3)} s`);
check(`clip runs ${MIN_SECONDS}-10.5 s (normal speed), one picture and one sound track`, clipOk(info),
  info ? `${info.seconds.toFixed(3)} s, ${info.videoTracks} video, ${info.audioTracks} audio` : 'unreadable');
check('end still is the one made for the original clip (blob of f39d72d)', blobId(stillBuf) === OWNER_STILL_BLOB, blobId(stillBuf).slice(0, 12));

const spedBuf = gitBlob(SPED_COMMIT, CLIP);
const spedInfo = mp4Info(spedBuf);
check('CONTROL: the sped-up clip of 2a35d05 is rejected by the same length and file checks',
  !clipOk(spedInfo) && !smoothOk(spedBuf, spedInfo), `${spedInfo?.seconds.toFixed(3)} s`);
check('CONTROL: any other file in the clip\'s place (the 24 fps original itself) is caught by the file check', !smoothOk(origBuf, origInfo));

const stageSrc = readFileSync('src/components/fitty/FittyVictoryStage.tsx', 'utf8');
const cueTimes = [...(stageSrc.match(/const CUES[\s\S]*?\];/)?.[0] ?? '').matchAll(/\[(\d+(?:\.\d+)?),\s*'/g)].map((m) => Number(m[1]));
const lastCue = Math.max(...cueTimes);
const cuesFit = (seconds) => cueTimes.length >= 8 && lastCue < seconds && lastCue > seconds * 0.75;
check('haptic cues follow the 10 s footage (last cue in the final quarter, none past the end)', cuesFit(info.seconds), `${cueTimes.length} cues, last ${lastCue}s`);
check('CONTROL: the same cues would not fit the 6.8 s sped-up clip', !cuesFit(spedInfo.seconds));
const num = (name) => Number(stageSrc.match(new RegExp(`const ${name} = (\\d+)`))?.[1]);
check('the clip screen stays open past the clip\'s own end (cap > clip length)', num('MAX_OPEN_MS') > info.seconds * 1000 + num('AFTER_VIDEO_MS'), `cap ${num('MAX_OPEN_MS')} ms`);

const fittyDir = 'src/components/fitty';
const fittyFiles = readdirSync(fittyDir).filter((f) => /\.tsx?$/.test(f)).map((f) => ({ f, src: readFileSync(join(fittyDir, f), 'utf8') }));
const rateSetters = (files) => files.flatMap(({ f, src }) => [...src.matchAll(/playbackRate\s*=\s*([^;\n]+)/g)].filter((m) => m[1].trim() !== '1').map(() => f));
check('no Fitty code sets a playback rate other than 1', rateSetters(fittyFiles).length === 0, rateSetters(fittyFiles).join(', '));
check('CONTROL: a 1.25x rate in the stage is caught', rateSetters([{ f: 'x', src: 'v.playbackRate = 1.25;' }]).length === 1);
// Every recorded sound goes through the shared channel: new Audio(...) must be played with playVoice.
const strayVoices = (files) => files.filter(({ src }) => {
  const names = [...src.matchAll(/(\w+)\s*=\s*new Audio\(/g)].map((m) => m[1]);
  return names.some((n) => new RegExp(`\\b${n}\\??\\.play\\(`).test(src) || !new RegExp(`playVoice\\(\\s*[\\w.]*\\b${n}\\b`).test(src));
}).map(({ f }) => f);
check('every recorded voice in Fitty plays through the one voice channel', strayVoices(fittyFiles).length === 0, strayVoices(fittyFiles).join(', '));
check('CONTROL: a bare new Audio(...).play() is caught', strayVoices([{ f: 'x', src: 'const a = new Audio(s); a.play();' }]).length === 1);
check('the win clip takes the voice channel while it plays', /speakThrough\(v,/.test(stageSrc));

// ── Part B ─────────────────────────────────────────────────────────────────
console.log(`\n${C.b}${C.c}Part B — the real win sequence in Chrome, every sound watched${C.x}\n`);

const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { FittyVictoryWatcher } from '/src/components/fitty/FittyVictoryWatcher.tsx';
import { FittySticker } from '/src/components/fitty/FittySticker.tsx';
import { celebrateTask } from '/src/components/fitty/fittyVictory.ts';
import { say } from '/src/components/fitty/winSfx.ts';
import { resolveBack } from '/src/lib/backButton.ts';
import champ from '/src/assets/fitty/voice/champ.mp3';
import goodjob from '/src/assets/fitty/voice/goodjob.mp3';
import clip from '/src/assets/fitty/video/fitty-victory-v3.mp4';
import still from '/src/assets/fitty/video/fitty-victory-end.webp';
const h = React.createElement;
let root = null;
const mount = (el) => { root?.unmount(); const div = document.getElementById('root'); root = createRoot(div); root.render(h(React.StrictMode, null, el)); };
const levels = Array.from({ length: 33 }, () => 0.5);
window.__harness = {
  clip, still, champ,
  watcher: () => mount(h(FittyVictoryWatcher, { uid: 'proof', streak: 3, points: 0 })),
  watcherWithSticker: () => mount(h(React.Fragment, null,
    h(FittySticker, { kind: 'thumbs', line: 'Good job, buddy!', streak: 3, voice: { src: goodjob, levels }, onDone: () => {} }),
    h(FittyVictoryWatcher, { uid: 'proof', streak: 3, points: 0 }))),
  win: (kind) => celebrateTask(kind, kind === 'workout' ? { minutes: 20, kcal: 160, sets: 12 } : { steps: 8000, km: 6, kcal: 300 }),
  shout: () => say(champ),
  // Android Back pressed n times before React can re-render (what a spammed Back does)
  back: (n) => Array.from({ length: n }, () => resolveBack()),
  unmount: () => { root?.unmount(); root = null; },
};
window.__ready = true;
`;

const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="background:#000"><div id="root"></div><script type="module" src="/@id/virtual:victory-harness"></script></body></html>`;

// controls served in place of the real stage: the clip auto-leaving 3 s in (as before b10d307), the summary's line taken out
let stageMode = null;
const STAGE_EDITS = {
  autoLeave: ['    if (!quick) return;\n    const wait = QUICK_MS;', '    const wait = quick ? QUICK_MS : 3000;'],
  silent: ['cheer={!!cat && sound && !clipVoiced}', 'cheer={false}'],
};
const harnessPlugin = {
  name: 'victory-proof-harness',
  enforce: 'pre',
  transform(code, id) {
    if (!stageMode || !/components[\\/]fitty[\\/]FittyVictoryStage\.tsx$/.test(id.split('?')[0])) return null;
    const [from, to] = STAGE_EDITS[stageMode];
    const src = code.replace(/\r\n/g, '\n');
    if (!src.includes(from)) throw new Error(`victory-proof: "${from}" not found in the stage`);
    return src.split(from).join(to);
  },
  // No sign-in in this harness: the win screens run with no profile, as before the profile loads.
  resolveId(source, importer) {
    if (source === 'virtual:victory-harness') return '\0victory-harness';
    if ((/\/hooks\/useAuth(\.tsx)?$/.test(source) && importer && /components[\\/]fitty/.test(importer)) || (source === './useAuth' && /hooks[\\/]useUnits\./.test(importer ?? ''))) return '\0proof-auth';
    return null;
  },
  load(id) {
    if (id === '\0victory-harness') return HARNESS;
    if (id === '\0proof-auth') return 'export const useAuth = () => ({ profile: null, user: null, loading: false });';
    return null;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/victory-harness.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};

// Watches every media element, including new Audio() objects that never join the page.
const WATCH = () => {
  const state = new Map();
  const plays = {};
  const name = (el) => decodeURIComponent((el.currentSrc || el.src || '').split('/').pop().split('?')[0]).replace(/\.[a-z0-9]+$/i, '');
  const hook = (el) => {
    if (state.has(el)) return;
    state.set(el, { playing: false, id: state.size + 1 });
    const set = (v) => () => { state.get(el).playing = v; };
    el.addEventListener('playing', set(true));
    for (const ev of ['pause', 'ended', 'emptied', 'waiting', 'error']) el.addEventListener(ev, set(false));
  };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    hook(this);
    const n = name(this);
    plays[n] = (plays[n] || 0) + 1;
    return play.apply(this, args);
  };
  const log = { max: 0, overlaps: [], heard: {}, rates: [], stages: 0, clipSeen: [], stillSeen: false };
  const sample = () => {
    document.querySelectorAll('video, audio').forEach(hook);
    const loud = [...state.entries()].filter(([el, s]) => s.playing && !el.paused && !el.ended && !el.muted && el.volume > 0);
    loud.forEach(([el, s]) => { const n = name(el); log.heard[n] = log.heard[n] || []; if (!log.heard[n].includes(s.id)) log.heard[n].push(s.id); });
    log.max = Math.max(log.max, loud.length);
    if (loud.length > 1 && log.overlaps.length < 20) log.overlaps.push(loud.map(([el]) => `${name(el)}@${el.currentTime.toFixed(2)}`).join(' + '));
    log.stages = Math.max(log.stages, document.querySelectorAll('[data-testid="fitty-victory"]').length);
    const v = document.querySelector('[data-testid="fitty-victory-video"]');
    if (v && !v.paused && v.currentTime > 0) {
      log.rates.push(v.playbackRate, v.defaultPlaybackRate);
      log.clipSeen.push({ t: v.currentTime, d: v.duration, err: v.error ? v.error.code : null, ready: v.readyState });
    }
    if (document.querySelector('[data-testid="fitty-victory-still"]')) log.stillSeen = true;
  };
  setInterval(sample, 25);
  window.__media = { log, plays, reset: () => { Object.assign(log, { max: 0, overlaps: [], heard: {}, rates: [], stages: 0, clipSeen: [], stillSeen: false }); for (const k in plays) delete plays[k]; } };
};

const vite = await createViteServer({
  server: { port: 54331, host: '127.0.0.1', strictPort: false, hmr: false },
  logLevel: 'silent',
  cacheDir: 'node_modules/.vite-victory',
  optimizeDeps: harnessDeps(HARNESS),
  plugins: [harnessPlugin],
});
await vite.listen();
const addr = vite.httpServer?.address();
const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 54331}`;

const launch = async () => {
  const args = ['--autoplay-policy=no-user-gesture-required'];
  for (const channel of ['chrome', 'msedge']) {
    try { return await chromium.launch({ channel, headless: true, args }); } catch { /* next */ }
  }
  throw new Error('needs an installed Chrome or Edge: the bundled Chromium cannot decode H.264/AAC');
};
const browser = await launch();
await warmPage(browser, `${base}/victory-harness.html`);

const openHarness = async (mode = null) => {
  // re-transform only when the stage served changes (a full re-transform on every page made the later runs slow, and
  // B4's 5 s wait for the quick hit then timed out under load)
  if (mode !== stageMode) { stageMode = mode; vite.moduleGraph.invalidateAll(); }
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // main page only: the app's reCAPTCHA (App Check) adds frames about 2 s in, and a clear() run in one of them wiped the page's own
  // storage, so B4's "already won today" was gone and the full clip came (found 2026-12-25)
  await page.addInitScript(() => { if (window !== window.top) return; try { localStorage.clear(); localStorage.setItem('ff_stickers', 'off'); } catch { /* none */ } });
  await page.addInitScript(WATCH);
  await page.goto(`${base}/victory-harness.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  return { page, errors };
};
const media = (page) => page.evaluate(() => JSON.parse(JSON.stringify({ log: window.__media.log, plays: window.__media.plays })));
const stepIs = (page, step, timeout) => page.waitForSelector(`[data-testid="fitty-victory"][data-step="${step}"]`, { timeout }).then(() => true, () => false);
const heardCount = (m, n) => (m.log.heard[n] ?? []).length;
/** The first win's clip: plays to its own end (>= 9.5 s), is still up 1.5 s after it with CONTINUE enabled, and CONTINUE
 *  then opens the result screen. */
const clipHold = async (page) => {
  const t0 = Date.now();
  const ended = await page.waitForFunction(() => { const v = document.querySelector('[data-testid="fitty-victory-video"]'); return !!v && v.ended; }, null, { timeout: 16000 }).then(() => true, () => false);
  const endMs = Date.now() - t0;
  await page.waitForTimeout(1500);
  const after = await page.evaluate(() => {
    const st = document.querySelector('[data-testid="fitty-victory"]');
    const b = document.querySelector('[data-testid="fitty-victory-cta"]');
    return { step: st?.getAttribute('data-step') ?? 'gone', cta: !!b && !b.disabled };
  });
  let opened = false;
  if (after.step === 'clip' && after.cta) { await page.click('[data-testid="fitty-victory-cta"]'); opened = await stepIs(page, 'summary', 4000); }
  return {
    ok: ended && endMs >= 9500 && after.step === 'clip' && after.cta && opened,
    detail: `clip ${ended ? `ended at ${(endMs / 1000).toFixed(1)} s` : 'never ended'}; 1.5 s later: step ${after.step}, CONTINUE ${after.cta ? 'on' : 'off'}; after CONTINUE: ${opened ? 'result screen' : 'no result screen'}`,
  };
};
/** His line on the result screen: a recorded workout line, or champ when none is recorded (voicePlayer's fallback). */
const lineCount = (m) => Object.entries(m.plays).filter(([n]) => n === 'champ' || n.startsWith('workout-')).reduce((s, [, c]) => s + c, 0);
const lineHeard = (m) => Object.keys(m.log.heard).filter((n) => n === 'champ' || n.startsWith('workout-')).reduce((s, n) => s + heardCount(m, n), 0);
const lineNames = (m) => Object.keys(m.plays).filter((n) => n === 'champ' || n.startsWith('workout-')).join(', ') || 'none';

try {
  // B1. The first workout win of the day, sound on, the win reported twice.
  {
    const { page, errors } = await openHarness();
    await page.evaluate(() => { window.__harness.watcher(); });
    await page.evaluate(() => { window.__harness.win('workout'); window.__harness.win('workout'); });
    // Owner 2026-12-16 (b10d307): the full video waits on its last frame for CONTINUE, it never leaves by itself
    const hold = await clipHold(page);
    const onStats = hold.ok;
    await page.waitForTimeout(2500); // his shout would land 1.05 s in
    const m = await media(page);
    const seen = m.log.clipSeen;
    const dur = seen.length ? seen[seen.length - 1].d : 0;
    check('B1 the clip really plays: decoded, no error, never the still', seen.length > 20 && seen.every((s) => s.err === null && s.ready >= 2) && !m.log.stillSeen,
      `${seen.length} frames sampled, still=${m.log.stillSeen}`);
    check('B1 the clip plays at 1x the whole time (playbackRate and defaultPlaybackRate)', m.log.rates.length > 0 && m.log.rates.every((r) => r === 1),
      `rates seen: ${[...new Set(m.log.rates)].join(', ')}`);
    check(`B1 the clip the phone gets is the full-length one (>= ${MIN_SECONDS} s)`, dur >= MIN_SECONDS, `${dur.toFixed(3)} s`);
    check('B1 the clip runs to its own end, then waits on it for CONTINUE (owner 2026-12-16), and CONTINUE opens the result screen', hold.ok, hold.detail);
    check('B1 his voice in the clip is heard (the watcher can hear sound at all)', heardCount(m, 'fitty-victory-v3') >= 1);
    check('B1 the clip\'s voice is heard from one element only (no double mount)', heardCount(m, 'fitty-victory-v3') === 1, `${heardCount(m, 'fitty-victory-v3')} element(s)`);
    check('B1 no second voice after the clip: no line of his (recorded or champ) is played over a voiced clip', lineCount(m) === 0, `lines played: ${lineNames(m)}`);
    check('B1 never two voices at the same moment', m.log.max === 1, `max at once ${m.log.max}${m.log.overlaps.length ? `: ${m.log.overlaps[0]}` : ''}`);
    check('B1 the win reported twice opens one win screen, never two', m.log.stages === 1, `${m.log.stages} at once`);
    await page.keyboard.press('Escape');
    const gone = await page.waitForSelector('[data-testid="fitty-victory"]', { state: 'detached', timeout: 3000 }).then(() => true, () => false);
    await page.waitForTimeout(800);
    const again = await page.locator('[data-testid="fitty-victory"]').count();
    check('B1 the duplicate report does not replay the win after it closes', gone && again === 0);
    check('B1 zero page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // B2. A voiced sticker is still saying "Good job, buddy!" when the win begins.
  {
    const { page, errors } = await openHarness();
    await page.evaluate(() => { window.__harness.watcherWithSticker(); });
    await page.waitForTimeout(700); // his line starts 0.46 s in and lasts 1.65 s
    await page.evaluate(() => { window.__harness.win('workout'); });
    await stepIs(page, 'clip', 5000);
    await page.waitForTimeout(3500);
    const m = await media(page);
    check('B2 the sticker\'s voice and the clip\'s voice were both started', heardCount(m, 'goodjob') >= 1 && heardCount(m, 'fitty-victory-v3') >= 1,
      `goodjob ${heardCount(m, 'goodjob')}, clip ${heardCount(m, 'fitty-victory-v3')}`);
    check('B2 the clip\'s voice stops the sticker\'s: never two at once', m.log.max === 1, `max at once ${m.log.max}${m.log.overlaps.length ? `: ${m.log.overlaps[0]}` : ''}`);
    check('B2 zero page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // B3. Any voice that starts while the clip is speaking takes over; they never stack.
  {
    const { page, errors } = await openHarness();
    await page.evaluate(() => { window.__harness.watcher(); window.__harness.win('workout'); });
    await stepIs(page, 'clip', 5000);
    await page.waitForTimeout(2500);
    await page.evaluate(() => { window.__harness.shout(); });
    await page.waitForTimeout(2200);
    const m = await media(page);
    check('B3 the shout started while the clip was speaking', heardCount(m, 'champ') === 1 && heardCount(m, 'fitty-victory-v3') === 1);
    check('B3 never two voices at once', m.log.max === 1, `max at once ${m.log.max}${m.log.overlaps.length ? `: ${m.log.overlaps[0]}` : ''}`);
    check('B3 zero page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // B4. A later win the same day: the quick still + muted burst, then his one shout.
  {
    const { page, errors } = await openHarness();
    const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
    await page.evaluate((day) => { localStorage.setItem('ff_win_clip_', day); window.__harness.watcher(); window.__harness.win('workout'); }, today);
    const quick = await page.waitForSelector('[data-quick="true"]', { timeout: 5000 }).then(() => true, () => false);
    const onStats = await stepIs(page, 'summary', 6000);
    await page.waitForTimeout(2500);
    const m = await media(page);
    check('B4 a later win is the quick hit (no full clip)', quick && !m.plays['fitty-victory-v3'] && heardCount(m, 'fitty-victory-v3') === 0, `quick=${quick}`);
    check('B4 the burst is silent', heardCount(m, 'win-burst') === 0);
    // since 7114b96 (2026-12-17) the result screen says one of the owner's recorded workout lines; champ is only the fallback
    check('B4 his line plays exactly once on the result screen (a recorded workout line, champ only if none is recorded)', onStats && lineCount(m) === 1 && lineHeard(m) === 1, `played: ${lineNames(m)} (${lineCount(m)} play(s), heard ${lineHeard(m)})`);
    check('B4 never two voices at once', m.log.max <= 1, `max at once ${m.log.max}`);
    check('B4 zero page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // CONTROLS for B1 and B4: the same runs on a stage that is wrong, each must go red
  {
    const { page } = await openHarness('autoLeave');
    await page.evaluate(() => { window.__harness.watcher(); window.__harness.win('workout'); });
    const hold = await clipHold(page);
    check('CONTROL: a clip that leaves by itself 3 s in (as before b10d307) is caught by the B1 hold check', !hold.ok, hold.detail);
    await page.close();
  }
  {
    const { page } = await openHarness('silent');
    const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
    await page.evaluate((day) => { localStorage.setItem('ff_win_clip_', day); window.__harness.watcher(); window.__harness.win('workout'); }, today);
    const onStats = await stepIs(page, 'summary', 6000);
    await page.waitForTimeout(2500);
    const m = await media(page);
    check('CONTROL: a result screen with his line taken out (a silent celebration) is caught by the B4 line check', !(onStats && lineCount(m) === 1 && lineHeard(m) === 1), `played: ${lineNames(m)}`);
    await page.close();
  }

  // B5. The end still is the clip's own last frame.
  {
    const { page } = await openHarness();
    const spedStill = `data:image/webp;base64,${gitBlob(SPED_COMMIT, STILL).toString('base64')}`;
    const diff = await page.evaluate(async (other) => {
      const W = 90, H = 160;
      const grab = (draw) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); draw(g); return g.getImageData(0, 0, W, H).data; };
      const v = document.createElement('video');
      v.muted = true; v.src = window.__harness.clip; v.preload = 'auto';
      await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = no; });
      v.currentTime = v.duration - 0.04;
      await new Promise((ok) => { v.onseeked = ok; });
      const last = grab((g) => g.drawImage(v, 0, 0, W, H));
      const img = async (src) => { const i = new Image(); i.src = src; await i.decode(); return grab((g) => g.drawImage(i, 0, 0, W, H)); };
      const mad = (a, b) => { let s = 0; for (let i = 0; i < a.length; i += 4) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return s / (a.length / 4) / 3; };
      return { own: mad(last, await img(window.__harness.still)), sped: mad(last, await img(other)) };
    }, spedStill);
    check('B5 the end still matches the restored clip\'s last frame', diff.own < 4, `mean diff ${diff.own.toFixed(2)}/255`);
    check('CONTROL: the sped-up clip\'s still is measurably further from it', diff.sped > diff.own * 1.5, `mean diff ${diff.sped.toFixed(2)}/255`);
    await page.close();
  }

  // B6. Android Back spammed during a celebration (phone review, 2026-12-13): each burst
  // closes the one win that is up, never the next one waiting, and the page is never left blank.
  {
    const { page, errors } = await openHarness();
    await page.evaluate(() => { window.__harness.watcher(); window.__harness.win('workout'); window.__harness.win('steps'); });
    await stepIs(page, 'clip', 5000);
    const kindUp = () => page.evaluate(() => document.querySelector('[data-testid="fitty-victory"]')?.getAttribute('data-kind') ?? null);
    const first = await kindUp();
    const burst1 = await page.evaluate(() => window.__harness.back(3));
    await page.waitForTimeout(600);
    const second = await kindUp();
    check('B6 Back x3 in one burst is consumed by the celebration every time (never minimises the app mid-win)', burst1.every((r) => r === 'handler'), burst1.join(', '));
    check('B6 Back x3 closes only the win that is up: the next win in line still plays', first === 'workout' && second === 'steps', `${first} -> ${second}`);
    await page.evaluate(() => window.__harness.back(3));
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => ({
      stages: document.querySelectorAll('[data-testid="fitty-victory"]').length,
      root: !!document.getElementById('root'), overflow: document.body.style.overflow,
      next: window.__harness.back(1)[0],
    }));
    check('B6 more Back presses close the celebration cleanly: no stage left, the page scrolls again', after.stages === 0 && after.root && after.overflow !== 'hidden', JSON.stringify(after));
    check('B6 with nothing open, Back falls through to the app (router fallback / minimise), not to a dead handler', after.next !== 'handler', after.next);
    check('B6 zero page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // CONTROL for the watcher itself: two sounds played without the channel are seen as two.
  {
    const { page } = await openHarness();
    await page.evaluate(async () => {
      const { champ } = window.__harness;
      const a = new Audio(champ); const b = new Audio(champ);
      await a.play(); await b.play();
    });
    await page.waitForTimeout(400);
    const m = await media(page);
    check('CONTROL: two voices played around the channel are caught as an overlap', m.log.max === 2, `max at once ${m.log.max}`);
    await page.close();
  }
} finally {
  await browser.close();
  await vite.close();
}

console.log(`\n${C.b}${passCount}/${passCount + failCount} passed${C.x}`);
process.exit(failCount ? 1 : 0);
