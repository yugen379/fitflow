#!/usr/bin/env node
// proof:livesfx: the live Fitty's sound and live reactions on Home (owner approval 2026-12-18, item 4).
//
// Part A (no browser)
//   1 the beat tables belong to the rig they were measured on: fitty_live.riv's git blob is LIVE_RIG_BLOB
//   2 per VARIANT: every beat of every version (react-<name> and react-<name>2) has a planned hit within 40 ms of its
//     frame, and no hit lands after the voice line starts (VOICE_AT - 0.15 s)
//     CONTROL: the old single table (FittyLive CUES at 1f02408, the same times for both versions) must miss
//   3 the poke starts on the touch: a tap on him, awake or asleep, starts it 0 ms later
//     CONTROL: the old lead (`woke ? 450 : 0` at 1f02408) must fail it
//   4 the live-touch numbers: tap look capped (0.6 / 0.45), scrolls answered by hand only (ScrollSteps),
//     doze 10 min / sleep 1 h / deep 1 day, every sleep depth droops DOWN
//   5 the Fitty SFX switch: on with both switches on; off with ff_fitty_sfx=off; off with the app's all-sound switch off
// Part B (headless Chrome, the real FittyLive, the real fitty_live.riv)
//   6 tap on him, awake: react-poke starts within 100 ms of the pointerdown
//   7 tap on him, asleep (opened after a day away: deep sleep): the poke starts within 100 ms, and he is awake
//     CONTROL: the old FittyLive (served in its place; its idle doze shortened to 1.5 s) asleep: the poke starts late
//   8 a reaction schedules its sound effects on the audio clock (sources started), none with ff_fitty_sfx=off, none
//     with all sound off
//   9 scrolling the page down: he looks down with it (0.2 < lookY <= 0.45), and is home again (|lookY| < 0.02) 1.8 s after it stops
//     CONTROL: FittyLive at 0f1cafd (he glanced up) must fail
//
//   npx tsx scripts/fitty-live-sfx-proof.mjs

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let passCount = 0, failCount = 0;
const check = (name, cond, detail = '') => {
  if (cond) passCount += 1; else failCount += 1;
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const control = (name, checkFailed, detail = '') => check(`CONTROL ${name}: the check goes red on the old code`, checkFailed, detail);
const OLD = execFileSync('git', ['show', '1f02408:src/components/fitty/FittyLive.tsx'], { encoding: 'utf8' }).replace(/\r\n/g, '\n');

// node has no localStorage: a tiny one, before the modules read it
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { LIVE_BEATS, LIVE_RIG_BLOB, LIVE_RIG_FILE, VOICE_AT, planBeats } = await import('../src/components/fitty/liveBeats.ts');
const L = await import('../src/components/fitty/fittyLook.ts');
const { FITTY_SFX_KEY, fittySfxOn } = await import('../src/components/fitty/liveSfx.ts');
const { SOUND_KEY, soundChanged } = await import('../src/components/fitty/winSfx.ts');

console.log(`${C.b}proof:livesfx${C.x}\n\n${C.b}A the tables and numbers${C.x}`);
// 1
const blob = execFileSync('git', ['hash-object', LIVE_RIG_FILE], { encoding: 'utf8' }).trim();
check(`the beats are tied to ${LIVE_RIG_FILE}: its blob is the one they were measured on`, blob === LIVE_RIG_BLOB, `${blob} vs ${LIVE_RIG_BLOB}`);
// 2
const REACTIONS = ['workout', 'streak', 'badge', 'chest', 'rank'];
const TOL = 40;
/** Every motion beat of every variant has a hit within TOL ms; `plan(trigger)` -> [{ms}]. */
const coverage = (plan) => {
  const misses = [];
  for (const r of REACTIONS) for (const v of ['', '2']) {
    const trig = `react-${r}${v}`;
    const hits = plan(trig, r);
    for (const b of LIVE_BEATS[trig].filter((x) => x.kind !== 'ui' && x.f / 60 <= VOICE_AT - 0.15)) {
      const want = (b.f / 60) * 1000;
      const best = Math.min(...hits.map((h) => Math.abs(h.ms - want)));
      if (!(best <= TOL)) misses.push(`${trig} f${b.f} off ${Number.isFinite(best) ? best.toFixed(0) : '-'} ms`);
    }
  }
  return misses;
};
const now2 = coverage((trig) => planBeats(trig));
check('every beat of both versions of every reaction has its hit within 40 ms', now2.length === 0, now2.slice(0, 4).join('; '));
const late = REACTIONS.flatMap((r) => ['', '2'].flatMap((v) => planBeats(`react-${r}${v}`))).filter((h) => h.ms > (VOICE_AT - 0.15) * 1000);
check('no sound hit after the voice line starts', late.length === 0, `${late.length} late`);
const differ = REACTIONS.filter((r) => JSON.stringify(planBeats(`react-${r}`).map((h) => h.ms)) !== JSON.stringify(planBeats(`react-${r}2`).map((h) => h.ms)));
check('the two versions have their own tables (workout, badge, chest, rank differ)', ['workout', 'badge', 'chest', 'rank'].every((r) => differ.includes(r)), `differ: ${differ.join(', ')}`);
const cuesSrc = OLD.match(/const CUES[^=]*= \{([\s\S]*?)\n\};/);
if (!cuesSrc) throw new Error('old CUES table not found');
const oldCues = {};
for (const m of cuesSrc[1].matchAll(/(\w+): \[(.*?)\],?\n/g)) oldCues[m[1]] = [...m[2].matchAll(/\[([\d.]+), '(\w+)'\]/g)].map((x) => ({ ms: Number(x[1]) * 1000 }));
const old2 = coverage((_, r) => oldCues[r] ?? []);
control('both versions on their beats', old2.length > 0, `old single table: ${old2.length} beats missed, e.g. ${old2.slice(0, 3).join('; ')}`);
// 3
const pokeNow = [L.pokeLeadMs(true, false), L.pokeLeadMs(true, true)];
check('a tap on him starts the poke on the touch, awake and asleep (lead <= 100 ms)', pokeNow.every((ms) => ms <= 100), `awake ${pokeNow[0]} ms, asleep ${pokeNow[1]} ms`);
const oldLead = OLD.match(/const lead = woke \? (\d+) : 0;/);
if (!oldLead) throw new Error('old poke lead not found');
control('poke on the touch when asleep', !(Number(oldLead[1]) <= 100), `old lead asleep ${oldLead[1]} ms`);
// 4
const box = { left: 0, top: 300, width: 400, height: 400 };
const corner = L.lookAtFinger(-2000, -2000, box);
const inCaps = (p) => Math.abs(p.x) <= 0.6 && Math.abs(p.y) <= 0.45 && p.x < 0 && p.y < 0;
check('a tap in a far corner: the look is capped (|x| <= 0.6, |y| <= 0.45) and still points up-left', inCaps(corner), JSON.stringify(corner));
control('look capped in a far corner', !inCaps(L.lookToward(-2000, -2000, box)), `uncapped ${JSON.stringify(L.lookToward(-2000, -2000, box))}`);
// which scrolls he answers (ScrollSteps): by hand, in steps of 6 px or more, small ones adding up; never the page moving by itself
const scrollRun = (S) => {
  const s = new S();
  const alone = s.step(300, 1000); s.touch(5000);
  const jitter = [303, 300, 303].map((y, i) => s.step(y, 5010 + i * 16));
  const slow = [306, 309].map((y, i) => s.step(y, 5080 + i * 16));
  const fling = s.step(500, 5200), late = s.step(700, 9000), upward = (s.touch(9500), s.step(640, 9510));
  return { ok: alone === null && jitter.every((d) => d === 0) && slow.some((d) => d >= 6) && fling > 0 && late === null && upward < 0, alone, jitter, slow, fling, late, upward };
};
const steps = scrollRun(L.ScrollSteps);
check('scroll: he answers a scroll by hand in steps >= 6 px (small ones add up), its fling, both ways; not a jitter, not the page moving by itself', steps.ok, JSON.stringify(steps));
{
  class Raw { constructor() { this.y = 0; } touch() {} step(y) { const d = y - this.y; this.y = y; return d; } }
  const raw = scrollRun(Raw);
  control('which scrolls he answers', !raw.ok, `every scroll event answered: ${JSON.stringify(raw)}`);
}
const H = 3_600_000;
check('away: 5 min none, 10 min doze, 1 h sleep, 1 day deep', L.awayDepth(5 * 60_000) === null && L.awayDepth(10 * 60_000) === 'doze' && L.awayDepth(H) === 'sleep' && L.awayDepth(24 * H) === 'deep');
const droops = ['doze', 'sleep', 'deep'].flatMap((d) => [0, 800, 1600, 2400, 3200].map((t) => L.sleepLookY(d, t)));
check('every sleep depth droops DOWN (lookY > 0) through his breath', droops.every((y) => y > 0), `min ${Math.min(...droops).toFixed(3)}`);
// 5
const sfx = (fitty, all) => { store.clear(); if (fitty) store.set(FITTY_SFX_KEY, fitty); if (all) store.set(SOUND_KEY, all); soundChanged(); return fittySfxOn(); };
check('Fitty SFX switch: on by default; ff_fitty_sfx=off mutes; the all-sound switch off mutes', sfx(null, null) && !sfx('off', null) && !sfx(null, 'off') && sfx('on', 'on'));

// 11 the third versions (react-<r>3 at the streak tier: lead 2026-12-18, owner "Yes, all of it")
const B3 = await import('../src/components/fitty/liveBeats.ts');
const x3ok = REACTIONS.every((r) => [0, 1, 2, 3].every((t) => {
  const p = planBeats(B3.x3Key(r, t));
  return p.length >= 3 && p.some((h) => h.kind === 'star') && p.every((h) => h.ms <= (VOICE_AT - 0.15) * 1000);
}));
check('every reaction has a third version with its own sound table at every tier (a star, >= 3 hits, none after the voice)', x3ok,
  REACTIONS.map((r) => `${r}3 ${planBeats(B3.x3Key(r, 0)).length}/${planBeats(B3.x3Key(r, 3)).length} hits`).join(', '));
// 12 the voice line follows the action: it starts 25-200 ms after the move's last BIG hit (a last light servo held it back up to
// 1.8 s: six blind judges, 2026-12-24; after a LANDING it waits 400-460 ms, until the thud has rung out: the line covered it, blind judges 2026-12-25, owner approved 2026-12-26), and the lines he may pick end with the move (his words at most 400 ms past its 5 s)
const { SPOKEN_MS } = await import('../src/components/fitty/voice/spokenMs.ts');
const hitMs = (k, big) => LIVE_BEATS[k].filter((x) => x.kind !== 'ui' && x.f / 60 <= VOICE_AT - 0.15 && (!big || (x.lv ?? 1) > 0.5)).map((x) => (x.f / 60) * 1000);
const allMoves = REACTIONS.flatMap((r) => [`react-${r}`, `react-${r}2`, ...[0, 1, 2, 3].map((t) => B3.x3Key(r, t))]);
// his last big landing (ms), also when a flame or a surge comes just after it (streak3): the line starts 400 ms or more after it
const landMs = (k) => Math.max(-Infinity, ...LIVE_BEATS[k].filter((x) => x.kind === 'land' && x.f / 60 <= VOICE_AT - 0.15 && (x.lv ?? 1) > 0.5).map((x) => (x.f / 60) * 1000));
const inGap = (k, gap) => { const line = gap + Math.max(...hitMs(k, true)), past = line - landMs(k); return past >= 400 && ((gap >= 25 && gap <= 200) || past <= 460); };
const badGap = (at) => allMoves.map((k) => ({ k, gap: at(k) - Math.max(...hitMs(k, true)) })).filter((x) => !inGap(x.k, x.gap));
const oldRule = (k) => Math.max(...hitMs(k, false)) + 150;
const gapsNow = badGap(B3.voiceMs), gapsServo = badGap(oldRule), gapsOld = badGap(() => VOICE_AT * 1000), gapsOnThud = badGap((k) => Math.max(...hitMs(k, true)) + 150), streak3OnThud = gapsOnThud.filter((x) => x.k.startsWith('react-streak3')).length;
check('his line starts right after the last big hit of every move (25-200 ms; 400-460 ms after a landing)', gapsNow.length === 0, gapsNow.slice(0, 4).map((x) => `${x.k} ${x.gap.toFixed(0)}`).join('; ') || `${allMoves.length} moves`);
control('the line right after the last big hit', gapsOld.length > 0 && gapsServo.length > 0 && gapsOnThud.length > 0 && streak3OnThud === 4, `fixed 4.1 s: ${gapsOld.length} moves late; after the last servo: ${gapsServo.length} moves wrong; 150 ms after a landing (over the thud): ${gapsOnThud.length} moves wrong, streak3 ${streak3OnThud} of 4 tiers`);
// woken from the folded sleep the slowed move is home when the wake ends
const L3 = await import('../src/components/fitty/fittyLook.ts');
const wakeLeft = (ms) => L3.WAKE_MS * L3.WAKE_RATE - (L3.WAKE_TAIL_AT_MS * L3.WAKE_RATE + (ms - L3.WAKE_TAIL_AT_MS) * L3.WAKE_TAIL_RATE);
check('woken from the folded sleep, his slowed arms are home when the wake ends (within a frame)', Math.abs(wakeLeft(L3.WAKE_FOLDED_MS)) <= 17, `${L3.WAKE_FOLDED_MS} ms, ${wakeLeft(L3.WAKE_FOLDED_MS).toFixed(0)} ms of the move left`);
control('the wake ends with the move', Math.abs(wakeLeft(L3.WAKE_MS)) > 17, `at the old ${L3.WAKE_MS} ms: ${wakeLeft(L3.WAKE_MS).toFixed(0)} ms of the move left`);
const talkers = allMoves.filter((k) => /streak|workout/.test(k));
const linesOf = (k) => Object.keys(SPOKEN_MS).filter((id) => id.startsWith(`${/streak/.test(k) ? 'streak' : 'workout'}-`)).map((id) => SPOKEN_MS[id]);
const past = (at, room) => Math.max(...talkers.map((k) => at(k) + Math.max(...linesOf(k).filter((d) => d <= room(k))) - 5000));
const pastNow = past(B3.voiceMs, B3.voiceRoomMs), pastAny = past(B3.voiceMs, () => Infinity), pastOld = past(oldRule, () => Infinity);
check('his words end with the move (at most 400 ms past it), with 5 or more lines to pick from', pastNow <= 400 && talkers.every((k) => linesOf(k).filter((d) => d <= B3.voiceRoomMs(k)).length >= 5), `longest ${pastNow.toFixed(0)} ms past`);
control('his words end with the move', pastAny > 400 && pastOld > 400, `any line: ${pastAny.toFixed(0)} ms past; the old start too: ${pastOld.toFixed(0)} ms past`);
// rig c2 (2026-12-24): the tier versions of every third move are the same acting with bigger bursts (copied by turn_demo/tiercopy.cjs), so no hit may move with the
// tier. Up to rig b11 badge and rank held their hero up to 18 frames longer; that is the control: the same test must see such a shift.
const shifts = (r) => B3.x3Beats(r, 3).map((b, i) => b.f - (B3.x3Beats(r, 0)[i]?.f ?? b.f));
const held = REACTIONS.filter((r) => shifts(r).some((d) => d === B3.X3_HOLD[3]));
const still = REACTIONS.filter((r) => shifts(r).every((d) => d === 0));
const sameFrames = (at) => REACTIONS.every((r) => at(r).every((d) => d === 0));
check('a higher tier plays every hit on the same frame (rig c2: same acting, bigger bursts)',
  sameFrames(shifts) && held.length === 0 && REACTIONS.every((r) => !B3.x3Held(r)), `same frames: ${still.join(', ')}`);
control('the same frames at every tier', !sameFrames((r) => shifts(r).map((d, i, a) => (r === 'badge' && i === a.length - 1 ? d + B3.X3_HOLD[3] : d))), 'an 18-frame hold planted in badge is seen');
const vs = [0.1, 0.5, 0.9].map(B3.pickVersion);
const share = { '': 0, 2: 0, 3: 0 };
for (let i = 0; i < 3000; i += 1) share[B3.pickVersion(i / 3000)] += 1;
check('the picker plays version 1, 2 or 3, one in three each', vs.join('|') === '|2|3' && Object.values(share).every((n) => n === 1000), JSON.stringify(share));
const pickRe = /setNumber\('tier', tierRef\.current\)[\s\S]{0,200}fire\(trigger\)/;
const live = readFileSync('src/components/fitty/FittyLive.tsx', 'utf8');
const prev = execFileSync('git', ['show', '747ed54:src/components/fitty/FittyLive.tsx'], { encoding: 'utf8' });
check('FittyLive sets the rig number `tier` before it fires a third version, and has `tier` in its numbers', pickRe.test(live) && /const numbers = useMemo\(\(\) => \(\{[^}]*\btier: tierN\b/.test(live));
control('tier set before a third version', !pickRe.test(prev), 'FittyLive at 747ed54 (two versions only)');

// ?????? Part B ??????
console.log(`\n${C.b}B the real FittyLive in Chrome${C.x}`);
const { createServer: createViteServer } = await import('vite');
const { harnessDeps, warmPage } = await import('./vite-warm.mjs');
const { chromium } = await import('playwright');
const HARNESS = `
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { FittyLive } from '/src/components/fitty/FittyLive.tsx';
const h = React.createElement;
function App() {
  const [r, setR] = useState({ react: null, key: 0 });
  window.__react = (name) => setR((s) => ({ react: name, key: s.key + 1 }));
  return h('main', { style: { background: '#000', padding: '60px 40px 3000px' } },
    h('div', { id: 'box', style: { width: 300, height: 300 } }, h(FittyLive, { tier: 'spark', charge: 'good', theme: 'dark', react: r.react, reactKey: r.key, className: 'w-full h-full' })));
}
// what the page does: every audio source started, and when the poke's clip shows
window.__starts = 0;
for (const P of [AudioBufferSourceNode.prototype, OscillatorNode.prototype]) { const s = P.start; P.start = function (...a) { window.__starts += 1; return s.apply(this, a); }; }
window.__down = 0; window.__pokeAt = 0;
window.addEventListener('pointerdown', () => { window.__down = performance.now(); window.__pokeAt = 0; }, { capture: true });
new MutationObserver(() => { const el = document.querySelector('[data-testid="fitty-live"]'); if (el && el.dataset.clip === 'poke' && !window.__pokeAt) window.__pokeAt = performance.now(); })
  .observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['data-clip'] });
createRoot(document.getElementById('root')).render(h(App));
`;
const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" /><link rel="icon" href="data:," /></head>
<body style="background:#000;margin:0"><div id="root"></div><script type="module" src="/@id/virtual:lsfx-harness"></script></body></html>`;
let serveOld = false, noFallback = false, serveGlance = false, dipLog = null;
/** The last FittyLive that glanced against the scroll. */
const GLANCE_REF = '0f1cafd';
const GLANCE = execFileSync('git', ['show', `${GLANCE_REF}:src/components/fitty/FittyLive.tsx`], { encoding: 'utf8' });
const plugin = {
  name: 'livesfx-proof', enforce: 'pre',
  resolveId(s) { return s === 'virtual:lsfx-harness' ? '\0lsfx' : null; },
  load(id) {
    if (id === '\0lsfx') return HARNESS;
    if (serveOld && id.split('?')[0].replace(/\\/g, '/').endsWith('/components/fitty/FittyLive.tsx')) {
      return OLD.replace('SLEEP_AFTER_MS = 45000', 'SLEEP_AFTER_MS = 1500').replace('}, 2000);\n    let hiddenAt', '}, 250);\n    let hiddenAt');
    }
    if (serveGlance && id.split('?')[0].replace(/\\/g, '/').endsWith('/components/fitty/FittyLive.tsx')) return GLANCE;
    // his height on every drawn frame and the start of each phrase; 'nokick' = the control: the dip without waking his loop
    if (dipLog && id.split('?')[0].replace(/\\/g, '/').endsWith('/components/fitty/FittyLive.tsx')) {
      let s = readFileSync('src/components/fitty/FittyLive.tsx', 'utf8');
      const swap = (a, b) => { if (s.split(a).length !== 2) throw new Error('dip probe: source changed: ' + a); s = s.replace(a, () => b); };
      swap('rig.current?.pose?.(squash.current.x, squash.current.y);', 'rig.current?.pose?.(squash.current.x, squash.current.y); ((window as any).__ys ??= []).push([performance.now(), squash.current.y]);');
      swap('squash.current.hit(i ? -1.3 : -0.8); kick();', '((window as any).__ph ??= []).push(performance.now()); squash.current.hit(i ? -1.3 : -0.8);' + (dipLog === 'nokick' ? '' : ' kick();'));
      return s;
    }
    // the control: the third-version fallback taken out (a rig without react-<r>3 then plays nothing new)
    if (noFallback && id.split('?')[0].replace(/\\/g, '/').endsWith('/components/fitty/FittyLive.tsx')) {
      return readFileSync('src/components/fitty/FittyLive.tsx', 'utf8').replace('if (!rig.current.fire(trigger)) {', 'if (!rig.current.fire(trigger) && false) {');
    }
    return null;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/lsfx.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};
const PORT = Number(process.env.PROOF_PORT || 5229);
const vite = await createViteServer({ server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin],
  cacheDir: join(tmpdir(), `fitflow-livesfx-vite-${PORT}`) });
await vite.listen();
let browser;
const args = ['--autoplay-policy=no-user-gesture-required'];
for (const channel of ['chrome', 'msedge', undefined]) {
  try { browser = await chromium.launch(channel ? { channel, headless: true, args } : { headless: true, args }); break; } catch { /* next */ }
}
if (!browser) throw new Error('no browser');
await warmPage(browser, `http://127.0.0.1:${PORT}/lsfx.html`);
// the rig before the third versions (fitty_live.riv at b4b5093a, two versions only), for the fallback check: the live riv has react-<r>3 since 2026-12-18
const NO_X3_RIG = execFileSync('git', ['cat-file', 'blob', 'b4b5093a0d02d2b9c92b75e862623c5db8191e89'], { maxBuffer: 1 << 26 });
const open = async ({ old = false, init = {}, rand = null, nofb = false, noX3 = false } = {}) => {
  serveOld = old; noFallback = nofb;
  vite.moduleGraph.invalidateAll();
  const ctx = await browser.newContext({ viewport: { width: 400, height: 800 }, deviceScaleFactor: 1, colorScheme: 'dark' });
  await ctx.addInitScript((kv) => { localStorage.setItem('ff_fitty_show', 'off'); for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v === '@daysago' ? String(Date.now() - 2 * 86400000) : v); }, init);
  if (rand != null) await ctx.addInitScript((r) => { Math.random = () => r; }, rand);
  const page = await ctx.newPage();
  if (noX3) await page.route('**/animations/fitty_live.riv', (r) => r.fulfill({ status: 200, contentType: 'application/octet-stream', body: NO_X3_RIG }));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${PORT}/lsfx.html`, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid="fitty-live"] [data-rive="playing"]', { timeout: 60000 });
  return { page, errors, close: () => ctx.close() };
};
const tapLag = async (page) => {
  const b = await page.evaluate(() => { const r = document.querySelector('[data-testid="fitty-live"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.6 }; });
  await page.mouse.click(b.x, b.y);
  await page.waitForTimeout(700);
  return page.evaluate(() => (window.__pokeAt ? window.__pokeAt - window.__down : null));
};
// 6 awake
{
  const s = await open();
  await s.page.waitForTimeout(800);
  const lag = await tapLag(s.page);
  check('tap on him, awake: the poke starts within 100 ms of the touch', lag != null && lag <= 100, `${lag?.toFixed(0)} ms`);
  check('no page errors', s.errors.length === 0, s.errors.slice(0, 2).join(' | '));
  await s.close();
}
// 7 asleep
{
  const s = await open({ init: { ff_fitty_seen: '@daysago' } });
  const depth = await s.page.evaluate(() => document.querySelector('[data-testid="fitty-live"]').dataset.depth);
  const lag = await tapLag(s.page);
  const after = await s.page.evaluate(() => document.querySelector('[data-testid="fitty-live"]').dataset.depth);
  check('opened after a day away he is in deep sleep; a tap on him starts the poke within 100 ms and wakes him', depth === 'deep' && lag != null && lag <= 100 && after === 'awake', `depth ${depth} -> ${after}, poke ${lag?.toFixed(0)} ms after the touch`);
  await s.close();
  const o = await open({ old: true });
  await o.page.waitForTimeout(2600); // the old idle doze (shortened)
  const oldLag = await tapLag(o.page);
  control('asleep: poke within 100 ms of the touch', !(oldLag != null && oldLag <= 100), `old: poke ${oldLag?.toFixed(0)} ms after the touch`);
  await o.close();
}
// 7b his body dips on each phrase while he says it
const dips = async (mode) => {
  dipLog = mode;
  const s = await open({ rand: 0.1 });
  await s.page.mouse.click(5, 5);
  await s.page.waitForTimeout(1500);
  await s.page.evaluate(() => window.__react('workout'));
  await s.page.waitForTimeout(5100); // before rest() at 5.3 s, which wakes his loop anyway
  const r = await s.page.evaluate(() => { const ys = window.__ys ?? [], ph = window.__ph ?? []; return ph.filter((t) => t < performance.now() - 300).map((t) => Math.min(1, ...ys.filter(([u]) => u >= t && u <= t + 300).map(([, y]) => y))); });
  await s.close(); dipLog = null;
  return r;
};
{
  const [ok, still] = [await dips('on'), await dips('nokick')];
  check('his body dips on each phrase of his line, while he says it', ok.length > 0 && ok.every((y) => y < 0.99), `lowest height per phrase ${ok.map((y) => y.toFixed(3)).join(' ') || 'no phrase'}`);
  control('the dips are drawn', still.length > 0 && still.some((y) => y >= 0.99), `loop not woken: ${still.map((y) => y.toFixed(3)).join(' ') || 'no phrase'}`);
}
// 8 sound
const startsFor = async (init) => {
  const s = await open({ init });
  await s.page.mouse.click(5, 5); // a touch: the engine may run
  await s.page.waitForTimeout(2500); // files decoded at idle
  await s.page.evaluate(() => { window.__starts = 0; window.__react('streak'); });
  await s.page.waitForTimeout(3700);
  const n = await s.page.evaluate(() => window.__starts);
  await s.close();
  return n;
};
{
  const on = await startsFor({});
  const fittyOff = await startsFor({ ff_fitty_sfx: 'off' });
  const allOff = await startsFor({ ff_victory_sound: 'off' });
  check('a reaction schedules its hits on the audio clock (sound sources started)', on >= 4, `${on} sources`);
  check('none with the Fitty SFX switch off, none with all sound off', fittyOff === 0 && allOff === 0, `Fitty SFX off ${fittyOff}, all off ${allOff}`);
}
// 12 the third version on a rig that has none (the rig before them, b4b5093a): the pick falls back to version 1 or 2;
// on the live riv (LIVE_RIG_BLOB, with react-<r>3) the same pick plays the third version
const pickRun = async (nofb, noX3 = true) => {
  const s = await open({ rand: 0.9, nofb, noX3 }); // 0.9: the picker says '3'; the fallback's own coin says version 1
  await s.page.waitForTimeout(800);
  await s.page.evaluate(() => window.__react('badge'));
  await s.page.waitForTimeout(400);
  const r = await s.page.evaluate(() => { const el = document.querySelector('[data-testid="fitty-live"]'); return { v: el.dataset.version, clip: el.dataset.clip }; });
  await s.close();
  return r;
};
{
  const ok = await pickRun(false);
  check('a rig without react-badge3 (fire says no such trigger): he plays version 1 instead, with its own beats', ok.v === 'react-badge' && ok.clip === 'badge', JSON.stringify(ok));
  const bad = await pickRun(true);
  control('falls back to version 1 or 2', bad.v !== 'react-badge', JSON.stringify(bad));
  const live = await pickRun(false, false);
  check('on the live rig (it has react-badge3) the same pick plays the third version', String(live.v).startsWith('react-badge3@') && live.clip === 'badge', JSON.stringify(live));
}
// 9 scroll: he looks the way the page goes (owner's demo touch_demo, 2026-12-22; it was the other way before)
const scrollLook = async (glance = false) => {
  serveGlance = glance;
  const s = await open();
  await s.page.waitForTimeout(800);
  const y = () => s.page.evaluate(() => Number((document.querySelector('[data-testid="fitty-live"]').dataset.look || '0,0').split(',')[1]));
  const trace = [];
  for (let i = 0; i < 12; i += 1) { await s.page.mouse.wheel(0, 60); await s.page.waitForTimeout(30); trace.push(await y()); }
  for (let i = 0; i < 6; i += 1) { await s.page.waitForTimeout(50); trace.push(await y()); }
  await s.page.waitForTimeout(1500);
  const end = await y();
  await s.close();
  serveGlance = false;
  const max = Math.max(...trace);
  return { ok: max > 0.2 && max <= 0.4501 && Math.abs(end) < 0.02, detail: `max ${max.toFixed(3)}, min ${Math.min(...trace).toFixed(3)}, 1.8 s after ${end.toFixed(3)}` };
};
{
  const r = await scrollLook();
  check('scrolling down: he looks DOWN with the page (0.2 < lookY <= 0.45), then home within 1.8 s of the stop', r.ok, r.detail);
  const old = await scrollLook(true);
  control('scrolling down: he looks down', !old.ok, `FittyLive at ${GLANCE_REF}: ${old.detail}`);
}

await browser.close();
await vite.close();
console.log(`\n${failCount ? C.r : C.g}${passCount}/${passCount + failCount} passed${C.x}`);
process.exit(failCount ? 1 : 0);
