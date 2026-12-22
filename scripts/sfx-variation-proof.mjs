#!/usr/bin/env node
// Sound-variety proof (owner, 2026-12-17: "2-3 versions of every sound (tap, chest, flame, badge,
// energy), picked at random with slight pitch changes so they never sound robotic").
//
// The real src/components/fitty/winSfx.ts runs in headless Chrome with the real files in
// public/sounds. Every buffer start is logged (file, rate, offset, start time, level, filter). Then,
// for each of the 16 sounds, 100 plays through cue():
//   1. at least 2 takes are used (a take = its rate, level and colour);
//   2. never the same take twice in a row;
//   3. the rate stays within +-4% of the asked rate;
//   4. the level stays within +-1.5 dB of the file's own level;
//   5. the HIT (first sample at -6 dB of the slice's peak, as proof:sfxsync measures it) of every
//      play, rendered offline with its rate, start offset, start delay, envelope and filter, lands
//      within +-10 ms of the hit of the plain (unvaried) take;
//   6. a ladder (tick, orb, pop, charge, tap, drumroll, upgrade) still climbs on every run;
//   7. with the sound switched off, not one file or synth sound starts.
// CONTROLS: each check is run again on a transform of the real source that re-injects the fault it
// guards against (one take only, repeats allowed, a wide rate, a loud take, no hit compensation, the
// mute check removed, a wide spread on a ladder sound), and must FAIL.
//
//   node scripts/sfx-variation-proof.mjs     (npm run proof:sfxvariety)

import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';
import { readFileSync, readdirSync } from 'node:fs';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let passCount = 0;
let failCount = 0;
const check = (name, cond, detail = '') => {
  if (cond) passCount += 1; else failCount += 1;
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const section = (s) => console.log(`\n${C.b}${s}${C.x}`);

const PLAYS = 100;
const RATE_LIMIT = 0.04;
const DB_LIMIT = 1.5;
const HIT_MS = 10;
const SRC_PATH = 'src/components/fitty/winSfx.ts';
const SRC = readFileSync(SRC_PATH, 'utf8').replace(/\r\n/g, '\n');
const SOUNDS = readdirSync('public/sounds').filter((f) => f.endsWith('.mp3')).map((f) => f.replace(/\.mp3$/, '')).sort();
/** The plain take of each file, read from winSfx's SAMPLE table. */
const SAMPLE = {};
for (const m of SRC.matchAll(/(\w+): \{ gain: ([\d.]+), offset: ([\d.]+), max: ([\d.]+) \}/g)) SAMPLE[m[1]] = { gain: Number(m[2]), offset: Number(m[3]), max: Number(m[4]) };
if (SOUNDS.some((s) => !SAMPLE[s])) { console.error('SAMPLE table not parsed for every file'); process.exit(2); }

// CONTROLS: the real source with one fault put back in.
const CONTROLS = {
  oneTake: { from: '    const v = VARIANTS[pickVariant(name)];\n', to: '    const v = VARIANTS[0];\n' },
  repeats: { from: '.filter((i) => i !== last)', to: '.filter(() => true)' },
  wideRate: { from: 'const DEFAULT_JITTER = 0.035;', to: 'const DEFAULT_JITTER = 0.08;' },
  loudTake: { from: '{ rate: 1, db: 0.8,', to: '{ rate: 1, db: 3,' },
  noComp: { from: '    let delay = due - (hit - offset) / r;\n    if (delay < 0) { offset = hit - due * r; delay = 0; }\n', to: '    const delay = 0; void due;\n' },
  muteIgnored: { from: '  if (!soundWanted()) return true; // muted: nothing at all, not even the fallback\n', to: '' },
  wideLadder: { from: '  odometer_tick: 0.006,', to: '  odometer_tick: 0.035,' },
};
for (const [k, c] of Object.entries(CONTROLS)) if (!SRC.includes(c.from)) { console.error(`control ${k}: its source text is gone from ${SRC_PATH}`); process.exit(2); }
let control = null;

const HTML = `<!doctype html><html><body><script type="module">
import * as w from '/src/components/fitty/winSfx.ts';
window.__w = w; window.__ready = true;
</script></body></html>`;
const plugin = {
  name: 'sfx-variation-proof',
  enforce: 'pre',
  transform(code, id) {
    if (!control || !/fitty[\\/]winSfx\.ts$/.test(id.split('?')[0])) return null;
    const src = code.replace(/\r\n/g, '\n');
    const c = CONTROLS[control];
    if (!src.includes(c.from)) throw new Error(`control ${control} did not apply`);
    return src.replace(c.from, c.to);
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/sfxvar.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};

// ── in-page instruments, installed before any app code runs ──
const INSTRUMENTS = () => {
  const W = window;
  W.__plays = []; W.__synth = 0; W.__decoded = [];
  const realNow = performance.now.bind(performance);
  W.__fakeNow = null; // winSfx's one-frame guard reads performance.now: each test play is 50 ms after the last
  performance.now = () => (W.__fakeNow == null ? realNow() : W.__fakeNow);
  const abUrl = new WeakMap();
  W.__bufUrl = new WeakMap();
  const oAB = Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer = async function arrayBuffer() { const ab = await oAB.call(this); try { abUrl.set(ab, this.url); } catch { /* */ } return ab; };
  const BAC = W.BaseAudioContext || W.AudioContext;
  const oDec = BAC.prototype.decodeAudioData;
  BAC.prototype.decodeAudioData = function decodeAudioData(ab, ...rest) {
    const url = abUrl.get(ab);
    return Promise.resolve(oDec.call(this, ab, ...rest)).then((b) => { if (url && b && !(this instanceof OfflineAudioContext)) { W.__bufUrl.set(b, url); W.__decoded.push(url); } return b; });
  };
  const oSet = AudioParam.prototype.setValueAtTime;
  AudioParam.prototype.setValueAtTime = function setValueAtTime(v, t) { this.__first = Math.max(this.__first ?? 0, v); return oSet.call(this, v, t); };
  const oConnect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function connect(dest, ...rest) {
    if (this instanceof AudioBufferSourceNode && dest instanceof GainNode) this.__gain = dest;
    if (this instanceof GainNode && dest instanceof BiquadFilterNode) this.__filter = dest;
    return oConnect.call(this, dest, ...rest);
  };
  const live = (ctx) => !(ctx instanceof OfflineAudioContext);
  const oStart = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function start(when = 0, offset = 0, ...rest) {
    if (live(this.context)) {
      const g = this.__gain;
      const f = g && g.__filter;
      const rec = { ctxNow: this.context.currentTime, when, offset, rate: this.playbackRate.value, url: (this.buffer && W.__bufUrl.get(this.buffer)) || 'buffer', gain: g ? g.gain.__first : 1, f: f ? { type: f.type, freq: f.frequency.value, q: f.Q.value, gain: f.gain.value } : null };
      this.__rec = rec;
      W.__plays.push(rec);
    }
    return oStart.call(this, when, offset, ...rest);
  };
  const oStop = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.stop = function stop(when = 0) { if (this.__rec) this.__rec.stopWhen = when; return oStop.call(this, when); };
  const oOsc = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function start(...a) { if (live(this.context)) W.__synth += 1; return oOsc.apply(this, a); };

  // ── a play as heard: rendered offline with its rate, offset, start delay, the app's envelope and its filter ──
  const RATE = 48000;
  const files = {};
  const fileOf = async (url) => {
    if (!files[url]) { const ab = await (await fetch(url)).arrayBuffer(); files[url] = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(ab); }
    return files[url];
  };
  /** ms from the call to the hit (first sample at -6 dB of the peak), as proof:sfxsync measures it */
  W.__hitOf = async (p) => {
    const buf = await fileOf(p.url);
    const lead = Math.max(0, p.when - p.ctxNow);
    const len = Math.max(0.005, p.stopWhen - p.when - 0.02);
    const oc = new OfflineAudioContext(1, Math.ceil((lead + len + 0.1) * RATE), RATE);
    const src = oc.createBufferSource(); src.buffer = buf; src.playbackRate.value = p.rate;
    const g = oc.createGain();
    const at = lead;
    if (p.offset >= 0.05) { g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(1, at + 0.004); } else g.gain.setValueAtTime(1, at);
    g.gain.setValueAtTime(1, at + Math.max(0, len - Math.min(0.12, len * 0.4)));
    g.gain.linearRampToValueAtTime(0.0001, at + len);
    src.connect(g);
    if (p.f) { const f = oc.createBiquadFilter(); f.type = p.f.type; f.frequency.value = p.f.freq; f.Q.value = p.f.q; f.gain.value = p.f.gain; g.connect(f).connect(oc.destination); } else g.connect(oc.destination);
    src.start(at, p.offset); src.stop(at + len + 0.02);
    const d = (await oc.startRendering()).getChannelData(0);
    let peak = 0; for (let i = 0; i < d.length; i += 1) peak = Math.max(peak, Math.abs(d[i]));
    for (let i = 0; i < d.length; i += 1) if (Math.abs(d[i]) >= peak / 2) return (i * 1000) / RATE;
    return null;
  };
  W.__durOf = async (url) => (await fileOf(url)).duration;
};

// ── node side ──
const PORT = Number(process.env.PROOF_PORT) || 5334;
const vite = await createViteServer({ cacheDir: `node_modules/.vite-sfxvariety-${PORT}`, server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HTML), plugins: [plugin] });
await vite.listen();
const base = `http://127.0.0.1:${PORT}`;
const launch = async () => {
  const args = ['--autoplay-policy=no-user-gesture-required'];
  for (const channel of ['chrome', 'msedge', undefined]) {
    try { return await chromium.launch(channel ? { channel, headless: true, args } : { headless: true, args }); } catch { /* next */ }
  }
  throw new Error('no browser');
};
const browser = await launch();
await warmPage(browser, `${base}/sfxvar.html`);

/** One full run of every measure, on the source as it is (or with `ctl` re-injected). */
const run = async (ctl = null) => {
  control = ctl;
  vite.moduleGraph.invalidateAll();
  const ctx = await browser.newContext();
  await ctx.addInitScript(INSTRUMENTS);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/sfxvar.html`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  // decode every file, then a moment for winSfx's own .then (its hit table)
  await page.evaluate(() => { localStorage.removeItem('ff_victory_sound'); window.__w.soundChanged(); window.__w.warmSfx(); });
  await page.waitForFunction((n) => window.__decoded.length >= n, SOUNDS.length, { timeout: 60000 });
  await page.waitForTimeout(400);

  // 1-5: 100 plays of each sound through cue()
  const plays = await page.evaluate(({ sounds, n }) => {
    const W = window; W.__plays.length = 0; W.__fakeNow = 1e6;
    for (const s of sounds) for (let i = 0; i < n; i += 1) { W.__fakeNow += 50; W.__w.cue(s); }
    return W.__plays.map((p) => ({ ...p, name: p.url.split('/').pop().replace(/\.mp3.*$/, '') }));
  }, { sounds: SOUNDS, n: PLAYS });
  // the hit of every play, and of each sound's plain take
  const heard = await page.evaluate(async (ps) => { const out = []; for (const p of ps) out.push(await window.__hitOf(p)); return out; }, plays);
  const plain = await page.evaluate(async ({ sounds, sample, base }) => {
    const out = {};
    for (const s of sounds) {
      const url = `${base}/sounds/${s}.mp3`; const dur = await window.__durOf(url); const { offset, max } = sample[s];
      const len = Math.min(max, dur - offset);
      out[s] = await window.__hitOf({ url, rate: 1, offset, ctxNow: 0, when: 0, stopWhen: len + 0.02, f: null });
    }
    return out;
  }, { sounds: SOUNDS, sample: SAMPLE, base });

  // 6: ladders
  const ladders = await page.evaluate(() => {
    const W = window; const sfx = W.__w.sfx; const out = {};
    const L = { tick: [sfx.tick, 15], orb: [sfx.orb, 10], pop: [sfx.pop, 8], charge: [sfx.charge, 12], tap: [sfx.tap, 3], drumroll: [sfx.drumroll, 2], upgrade: [sfx.upgrade, 2, 1] };
    for (const [k, [fn, top, from = 0]] of Object.entries(L)) {
      let bad = 0; let runs = 0;
      for (let r = 0; r < 40; r += 1) {
        const rates = [];
        for (let i = from; i <= top; i += 1) { W.__fakeNow += 50; const before = W.__plays.length; fn(i); if (W.__plays.length > before) rates.push(W.__plays[W.__plays.length - 1].rate); }
        runs += 1;
        if (rates.some((x, i) => i > 0 && x <= rates[i - 1])) bad += 1;
      }
      out[k] = { bad, runs };
    }
    return out;
  });

  // 7: muted
  const muted = await page.evaluate(() => {
    const W = window; const w = W.__w;
    localStorage.setItem('ff_victory_sound', 'off'); w.soundChanged();
    const p0 = W.__plays.length; const s0 = W.__synth;
    const names = ['card_pop', 'flame_ignite', 'badge_clang', 'chest_shake', 'chest_open', 'energy_collect', 'fitty_launch', 'fitty_land', 'fitty_hop', 'hero_sparkle', 'league_surge', 'boost_power', 'firework_pop', 'odometer_tick', 'combo_stamp', 'perfect_day'];
    for (let k = 0; k < 10; k += 1) {
      for (const s of names) { W.__fakeNow += 50; w.cue(s); }
      for (const [key, fn] of Object.entries(w.sfx)) { W.__fakeNow += 50; if (key === 'land') fn(k % 2 === 0); else fn(k); }
    }
    const out = { plays: W.__plays.length - p0, synth: W.__synth - s0 };
    localStorage.removeItem('ff_victory_sound'); w.soundChanged();
    return out;
  });
  await ctx.close();

  // ── the measures ──
  const per = {};
  plays.forEach((p, i) => { (per[p.name] ||= []).push({ ...p, hit: heard[i] }); });
  const res = { per, ladders, muted, errors, plain };
  res.sound = {};
  for (const s of SOUNDS) {
    const ps = per[s] || [];
    const take = (p) => `${p.rate.toFixed(5)}|${p.gain.toFixed(5)}|${p.f ? `${p.f.type}` : 'none'}`;
    const takes = new Set(ps.map(take));
    let repeats = 0; for (let i = 1; i < ps.length; i += 1) if (take(ps[i]) === take(ps[i - 1])) repeats += 1;
    const rateDev = Math.max(0, ...ps.map((p) => Math.abs(p.rate - 1)));
    const dbs = ps.map((p) => 20 * Math.log10(p.gain / SAMPLE[s].gain));
    const dbDev = Math.max(0, ...dbs.map(Math.abs));
    const hitErr = Math.max(0, ...ps.map((p) => (p.hit == null || plain[s] == null ? Infinity : Math.abs(p.hit - plain[s]))));
    res.sound[s] = { n: ps.length, takes: takes.size, repeats, rateDev, dbDev, dbMin: Math.min(...dbs), dbMax: Math.max(...dbs), hitErr };
  }
  return res;
};

const verdicts = (res) => {
  const S = Object.values(res.sound);
  return {
    plays: S.every((s) => s.n === PLAYS),
    takes: S.every((s) => s.takes >= 2),
    repeats: S.every((s) => s.repeats === 0),
    rate: S.every((s) => s.rateDev <= RATE_LIMIT + 1e-9),
    gain: S.every((s) => s.dbDev <= DB_LIMIT + 1e-9),
    hit: S.every((s) => s.hitErr <= HIT_MS),
    ladder: Object.values(res.ladders).every((l) => l.bad === 0),
    muted: res.muted.plays === 0 && res.muted.synth === 0,
  };
};

const T0 = Date.now();
section('The source as it is');
const main = await run(null);
console.log(`  ${C.d}sound            plays takes repeats  rate dev   level dB (min..max)   hit err (plain hit)${C.x}`);
for (const s of SOUNDS) {
  const r = main.sound[s];
  console.log(`  ${C.d}${s.padEnd(16)} ${String(r.n).padStart(5)} ${String(r.takes).padStart(5)} ${String(r.repeats).padStart(7)}  ${(r.rateDev * 100).toFixed(2).padStart(5)}%   ${r.dbMin.toFixed(2).padStart(6)}..${r.dbMax.toFixed(2).padStart(5)}        ${r.hitErr.toFixed(2).padStart(5)} ms (${main.plain[s]?.toFixed(1)} ms)${C.x}`);
}
const v = verdicts(main);
const worst = (k) => Math.max(...Object.values(main.sound).map((s) => s[k]));
check(`every sound played ${PLAYS} times through cue()`, v.plays, Object.values(main.sound).map((s) => s.n).join(','));
check('every sound uses at least 2 takes in 100 plays', v.takes, `fewest takes: ${Math.min(...Object.values(main.sound).map((s) => s.takes))}`);
check('no sound plays the same take twice in a row', v.repeats, `repeats: ${Object.values(main.sound).reduce((a, s) => a + s.repeats, 0)}`);
check(`every rate within +-${RATE_LIMIT * 100}% of the asked rate`, v.rate, `widest ${(worst('rateDev') * 100).toFixed(2)}%`);
check(`every level within +-${DB_LIMIT} dB of the file's level`, v.gain, `widest ${worst('dbDev').toFixed(2)} dB`);
check(`every play's hit within +-${HIT_MS} ms of the plain take's hit`, v.hit, `worst ${worst('hitErr').toFixed(2)} ms`);
check('every ladder still climbs (40 runs each of tick, orb, pop, charge, tap, drumroll, upgrade)', v.ladder, Object.entries(main.ladders).map(([k, l]) => `${k} ${l.bad}/${l.runs} out of order`).join(', '));
check('sound switched off: not one file or synth sound starts (10 rounds of every cue and every sfx call)', v.muted, `${main.muted.plays} file plays, ${main.muted.synth} synth notes`);
check('no page errors', main.errors.length === 0, main.errors.join(' | '));

section('CONTROLS (each re-injects the fault into the real source and must FAIL its check)');
const CTL = [
  ['oneTake', 'takes', 'one take only: the "at least 2 takes" check fails'],
  ['oneTake', 'repeats', 'one take only: the "never twice in a row" check fails'],
  ['repeats', 'repeats', 'the last take not excluded: the "never twice in a row" check fails'],
  ['wideRate', 'rate', 'a +-8% pitch spread: the rate check fails'],
  ['loudTake', 'gain', 'a +3 dB take: the level check fails'],
  ['noComp', 'hit', 'no hit compensation (start at once, at the take\'s offset): the hit check fails'],
  ['muteIgnored', 'muted', 'the mute check removed from sample(): the muted check fails'],
  ['wideLadder', 'ladder', 'a 3.5% spread on the odometer tick: the ladder check fails'],
];
const cache = {};
for (const [ctl, key, label] of CTL) {
  cache[ctl] ||= await run(ctl);
  const r = cache[ctl];
  const vv = verdicts(r);
  const detail = {
    takes: () => `fewest takes ${Math.min(...Object.values(r.sound).map((s) => s.takes))}`,
    repeats: () => `${Object.values(r.sound).reduce((a, s) => a + s.repeats, 0)} repeats`,
    rate: () => `widest ${(Math.max(...Object.values(r.sound).map((s) => s.rateDev)) * 100).toFixed(2)}%`,
    gain: () => `widest ${Math.max(...Object.values(r.sound).map((s) => s.dbDev)).toFixed(2)} dB`,
    hit: () => `worst ${Math.max(...Object.values(r.sound).map((s) => s.hitErr)).toFixed(2)} ms (${Object.entries(r.sound).filter(([, s]) => s.hitErr > HIT_MS).map(([n, s]) => `${n} ${s.hitErr.toFixed(1)}`).join(', ')})`,
    muted: () => `${r.muted.plays} file plays, ${r.muted.synth} synth notes`,
    ladder: () => Object.entries(r.ladders).filter(([, l]) => l.bad).map(([k, l]) => `${k} ${l.bad}/${l.runs} out of order`).join(', '),
  }[key]();
  check(`CONTROL ${label}`, vv[key] === false, detail);
}

await browser.close();
await vite.close();
console.log(`\n${failCount ? C.r : C.g}${passCount} passed, ${failCount} failed${C.x} ${C.d}(${((Date.now() - T0) / 1000).toFixed(0)} s)${C.x}`);
process.exit(failCount ? 1 : 0);
