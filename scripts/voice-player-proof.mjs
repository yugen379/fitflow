#!/usr/bin/env node
// Voice player proof (owner, 2026-12-17: Fitty's voice timed to his motion, Duo-style variety:
// many lines per moment, picked at random, never the same line twice in a row).
//
// The real src/components/fitty/voice/voicePlayer.ts runs in headless Chrome through Vite. The
// recorded clips do not exist yet, so the browser's requests for public/sounds/voice/** are
// answered by the proof: the first three lines of the `workout` moment are real mp3 bytes (a
// 1.8 s file from public/sounds, so two lines can overlap if the player lets them), the next lines
// are missing (alternately a 404 and the index.html + 200 a hosting rewrite serves), every other
// moment has no file at all. Every clip answer is held back 150 ms, like a slow disk or network,
// and is not cacheable, so only a clip the player really preloaded can start fast.
// Every HTMLMediaElement.play() and 'playing' event is logged in the page. Checks:
//   1. 50 calls of one moment never play the same line twice in a row, and use all 3 lines;
//   2. a missing file (404 or html) is never played;
//   3. a moment with no recording plays its fallback clip (meal -> goodjob, streak -> champ),
//      and fallback:false plays nothing;
//   4. muted (the app's sound switch off) => not one play() call;
//   5. two quick calls never overlap: never more than one voice element audible at once;
//   6. preloaded, the time from the call to 'playing' is <= 60 ms on every one of 10 calls.
// CONTROLS: each check is run again on a copy of the player with its guard taken out (a transform
// of the real source, served by the same Vite server), and must FAIL there.
//
//   node scripts/voice-player-proof.mjs     (npm run proof:voiceplayer)

import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const fails = [];
const check = (name, cond, detail = '') => {
  if (cond) pass += 1; else { fail += 1; fails.push(name); }
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const section = (s) => console.log(`\n${C.b}${s}${C.x}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const LATENCY_MS = 60;
const CLIP_DELAY_MS = 150;
const CLIP = readFileSync('public/sounds/perfect_day.mp3');
const PLAYER = 'src/components/fitty/voice/voicePlayer.ts';

// -- the controls: one guard taken out of the real source each --
const MUTATIONS = {
  repeat: [['const pool = avail.length > 1 ? avail.filter((l) => l.id !== last) : avail;', 'const pool = avail;']],
  missing: [["return r.ok && !/text\\/html/i.test(r.headers.get('content-type') ?? '');", 'return true;']],
  fallback: [['const clip = pickLine(moment, opts.fitMs) ?? fallbackFor(moment, opts.fallback);', 'const clip = pickLine(moment, opts.fitMs);']],
  mute: [['if (!soundWanted()) return noop;', ''], ['if (!soundWanted()) { end(); return; }', '']],
  // both ties to voiceChannel go: speakThrough also takes the voice when a clip starts playing
  overlap: [['takeVoice(a); //', '//'], ['    speakThrough(el); //', '    //']],
  latency: [['const a = element(clip.src);', 'const a = new Audio(clip.src);']],
};
let mode = null;
const plugin = {
  name: 'voice-proof-mutate',
  enforce: 'pre',
  transform(code, id) {
    if (!mode || !id.replace(/\\/g, '/').endsWith(PLAYER)) return null;
    let out = code.replace(/\r\n/g, '\n');
    for (const [from, to] of MUTATIONS[mode]) {
      if (!out.includes(from)) throw new Error(`control ${mode}: guard not found in ${PLAYER}: ${from}`);
      out = out.split(from).join(to);
    }
    return out;
  },
};

const vite = await createViteServer({
  configFile: false,
  root: process.cwd(),
  cacheDir: join(tmpdir(), 'ff-voiceplayer-vite'),
  server: { port: 5341, host: '127.0.0.1', strictPort: false, hmr: false },
  optimizeDeps: { noDiscovery: true, include: [], entries: [] },
  logLevel: 'silent',
  plugins: [plugin],
});
await vite.listen();
const addr = vite.httpServer?.address();
const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 5341}`;

const launch = async () => {
  const args = ['--autoplay-policy=no-user-gesture-required'];
  for (const channel of ['chrome', 'msedge', undefined]) {
    try { return await chromium.launch(channel ? { channel, headless: true, args } : { headless: true, args }); } catch { /* next */ }
  }
  throw new Error('no browser');
};
const browser = await launch();

const PAGE = `<!doctype html><html><body><script type="module">
import * as P from '/src/components/fitty/voice/voicePlayer.ts';
import * as L from '/src/components/fitty/voice/voiceLines.ts';
import * as W from '/src/components/fitty/winSfx.ts';
// the proof needs three lines in one moment: the stub bank has two, the full bank has more
const w = L.VOICE_LINES.workout;
while (w.length < 5) w.push({ id: 'proof-extra-' + w.length, text: 'proof', maxSec: 3 });
window.__vp = { P, L, W, present: w.slice(0, 3).map((l) => l.id), absent: w.slice(3).map((l) => l.id) };
window.__ready = true;
</script></body></html>`;

const INIT = () => {
  window.__plays = []; window.__playing = []; window.__maxAudible = 0;
  const els = new Set();
  const audible = () => [...els].filter((e) => !e.paused && !e.ended && !e.muted && e.volume > 0).length;
  const sample = () => { window.__maxAudible = Math.max(window.__maxAudible, audible()); };
  setInterval(sample, 5);
  const orig = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function play() {
    els.add(this);
    window.__plays.push({ src: this.src, t: performance.now() });
    if (!this.__hooked) {
      this.__hooked = true;
      this.addEventListener('playing', () => { window.__playing.push({ src: this.src, t: performance.now() }); sample(); });
    }
    return orig.call(this);
  };
};

/** A fresh page on the player (mutated by `m`, or the real one). */
const open = async (m = null) => {
  mode = m;
  vite.moduleGraph.invalidateAll();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.addInitScript(INIT);
  await page.route(`${base}/__voice.html`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: PAGE }));
  let present = [];
  let absentIdx = new Map();
  await page.route('**/sounds/voice/**', async (route) => {
    const m2 = new URL(route.request().url()).pathname.match(/\/sounds\/voice\/([^/]+)\/([^/]+)\.mp3$/);
    const [moment, id] = m2 ? [m2[1], m2[2]] : ['', ''];
    if (moment === 'workout' && present.includes(id)) {
      await sleep(CLIP_DELAY_MS);
      return route.fulfill({ status: 200, headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' }, body: route.request().method() === 'HEAD' ? '' : CLIP });
    }
    if (moment === 'workout' && absentIdx.has(id) && absentIdx.get(id) % 2 === 1) {
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/html' }, body: '<!doctype html><html></html>' });
    }
    return route.fulfill({ status: 404, headers: { 'content-type': 'text/plain' }, body: 'not found' });
  });
  await page.goto(`${base}/__voice.html`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  const ids = await page.evaluate(() => ({ present: window.__vp.present, absent: window.__vp.absent }));
  present = ids.present;
  absentIdx = new Map(ids.absent.map((id, i) => [id, i]));
  return { page, ctx, ids };
};

// -- the scenarios (each returns its measures; the checks are shared by real and control) --
const runRepeatAndMissing = async (m) => {
  const { page, ctx, ids } = await open(m);
  const out = await page.evaluate(async (n) => {
    const { P } = window.__vp;
    await P.warmVoice(['workout']);
    const picked = [];
    for (let i = 0; i < n; i += 1) {
      const before = window.__plays.length;
      const stop = P.sayMoment('workout');
      const t0 = performance.now();
      while (window.__plays.length === before && performance.now() - t0 < 1500) await new Promise((r) => setTimeout(r, 2));
      const p = window.__plays[window.__plays.length - 1];
      picked.push(p && window.__plays.length > before ? p.src : null);
      stop();
    }
    return picked;
  }, 50);
  await ctx.close();
  const idOf = (src) => (src ? decodeURIComponent(src).split('/').pop().replace(/\.mp3$/, '') : null);
  const seq = out.map(idOf);
  let repeats = 0;
  for (let i = 1; i < seq.length; i += 1) if (seq[i] && seq[i] === seq[i - 1]) repeats += 1;
  const used = new Set(seq.filter((s) => ids.present.includes(s)));
  const missingPlayed = seq.filter((s) => ids.absent.includes(s)).length;
  const nulls = seq.filter((s) => !s).length;
  return { seq, repeats, used: used.size, missingPlayed, nulls, ids };
};

const runFallback = async (m) => {
  const { page, ctx } = await open(m);
  const out = await page.evaluate(async () => {
    const { P } = window.__vp;
    await P.warmVoice(['meal', 'streak', 'steps']);
    const playOne = async (moment, opts) => {
      const before = window.__plays.length;
      P.sayMoment(moment, opts);
      await new Promise((r) => setTimeout(r, 400));
      return window.__plays.slice(before).map((p) => p.src);
    };
    return { meal: await playOne('meal'), streak: await playOne('streak'), silent: await playOne('steps', { fallback: false }) };
  });
  await ctx.close();
  return out;
};

const runMute = async (m) => {
  const { page, ctx } = await open(m);
  const out = await page.evaluate(async () => {
    const { P, W } = window.__vp;
    await P.warmVoice(['workout', 'meal']); // warmed while the sound was on
    localStorage.setItem(W.SOUND_KEY, 'off'); W.soundChanged();
    const before = window.__plays.length;
    for (const moment of ['workout', 'meal', 'streak', 'workout', 'chest']) P.sayMoment(moment);
    P.sayMoment('workout', { delayMs: 100 });
    await new Promise((r) => setTimeout(r, 700));
    return window.__plays.length - before;
  });
  await ctx.close();
  return out;
};

const runOverlap = async (m) => {
  const { page, ctx } = await open(m);
  const out = await page.evaluate(async () => {
    const { P } = window.__vp;
    await P.warmVoice(['workout', 'chest']);
    window.__maxAudible = 0;
    const playingBefore = window.__playing.length;
    // a recorded line, then 250 ms later (the first still speaking) another line, then a fallback clip
    P.sayMoment('workout');
    await new Promise((r) => setTimeout(r, 250));
    P.sayMoment('workout');
    await new Promise((r) => setTimeout(r, 250));
    P.sayMoment('chest');
    await new Promise((r) => setTimeout(r, 600));
    return { max: window.__maxAudible, started: window.__playing.length - playingBefore };
  });
  await ctx.close();
  return out;
};

const runLatency = async (m) => {
  const { page, ctx } = await open(m);
  const out = await page.evaluate(async () => {
    const { P } = window.__vp;
    await P.warmVoice(['workout']);
    const lat = [];
    for (let i = 0; i < 10; i += 1) {
      const before = window.__playing.length;
      const t0 = performance.now();
      const stop = P.sayMoment('workout');
      while (window.__playing.length === before && performance.now() - t0 < 2000) await new Promise((r) => setTimeout(r, 1));
      lat.push(window.__playing.length > before ? Math.round(window.__playing[window.__playing.length - 1].t - t0) : 9999);
      await new Promise((r) => setTimeout(r, 120));
      stop();
    }
    return lat;
  });
  await ctx.close();
  return out;
};

// -- the checks --
const repeatOk = (r) => r.repeats === 0 && r.used === 3 && r.nulls === 0;
const missingOk = (r) => r.missingPlayed === 0;
const fallbackOk = (f) => f.meal.length === 1 && /goodjob/.test(f.meal[0]) && f.streak.length === 1 && /champ/.test(f.streak[0]) && f.silent.length === 0;
const muteOk = (n) => n === 0;
const overlapOk = (o) => o.max === 1 && o.started >= 3;
const latencyOk = (l) => Math.max(...l) <= LATENCY_MS;

try {
  section('Real player');
  const r = await runRepeatAndMissing(null);
  check('50 calls: never the same line twice in a row, all 3 recorded lines used', repeatOk(r),
    `repeats ${r.repeats}, lines used ${r.used}/3, calls with no play ${r.nulls}; present ${r.ids.present.join(',')}; first 12: ${r.seq.slice(0, 12).join(' ')}`);
  check('missing files (404 and html-200) are skipped', missingOk(r), `missing played ${r.missingPlayed}, absent ${r.ids.absent.join(',')}`);
  const f = await runFallback(null);
  check('no recording: fallback clip plays (meal -> goodjob, streak -> champ, fallback:false -> nothing)', fallbackOk(f),
    `meal ${f.meal.map((s) => s.split('/').pop()).join(',') || '-'}; streak ${f.streak.map((s) => s.split('/').pop()).join(',') || '-'}; steps(false) ${f.silent.length}`);
  const mu = await runMute(null);
  check('muted: nothing plays', muteOk(mu), `play() calls while muted: ${mu}`);
  const o = await runOverlap(null);
  check('three quick calls: never two voices audible at once', overlapOk(o), `max audible ${o.max}, lines started ${o.started}`);
  const l = await runLatency(null);
  check(`preloaded: call -> playing <= ${LATENCY_MS} ms on all 10 calls`, latencyOk(l), `ms: ${l.join(', ')} (clip answers held ${CLIP_DELAY_MS} ms)`);

  section('Controls (a guard taken out; each must FAIL)');
  const cr = await runRepeatAndMissing('repeat');
  check('control repeat (no last-id exclusion) is caught', !repeatOk(cr), `repeats ${cr.repeats}, used ${cr.used}/3`);
  const cm = await runRepeatAndMissing('missing');
  check('control missing (every probe says the file exists) is caught', !missingOk(cm), `missing played ${cm.missingPlayed}`);
  const cf = await runFallback('fallback');
  check('control fallback (no fallback clip) is caught', !fallbackOk(cf), `meal ${cf.meal.length}, streak ${cf.streak.length}`);
  const cmu = await runMute('mute');
  check('control mute (sound switch ignored) is caught', !muteOk(cmu), `play() calls while muted: ${cmu}`);
  const co = await runOverlap('overlap');
  check('control overlap (plays without the one-voice channel) is caught', !overlapOk(co), `max audible ${co.max}`);
  const cl = await runLatency('latency');
  check('control latency (a fresh, not preloaded clip per call) is caught', !latencyOk(cl), `ms: ${cl.join(', ')}`);
} catch (e) {
  check('proof ran', false, String(e?.stack || e));
} finally {
  await browser.close();
  await vite.close();
}

console.log(`\n${fail ? C.r : C.g}${pass}/${pass + fail} passed${C.x}${fails.length ? ` - failed: ${fails.join('; ')}` : ''}`);
process.exit(fail ? 1 : 0);
