#!/usr/bin/env node
// Reward totals proof (Codex r10 item 2, 2026-12-14): the reward numbers are the focal point.
// It plays the QA demo (zz-preview/qa/flow.html: the real src/ celebration code with demo data), the
// three missions and the Grand Finale, in headless Chrome at the phone's native 360 x 790, and on
// EVERY animation frame asserts:
//
//  1) ONE TOTAL AT A TIME. At most one [data-total] is counting (the Odometer marks its live text
//     data-counting=1 from its first changed frame to its final value). Reported per screen; the
//     summary's three cards and the league's "+N Energy" and row are named on their own.
//  2) A 24 px CLEAR RECTANGLE. Every [data-total] (its box) and [data-total-label] (its words) keeps
//     24 CSS px clear of every canvas-drawn particle, measured edge to edge through the dev-only
//     window.__fxProbe hook (the XP fountain's balls, orb and flights, the Grand Chest's flight, the
//     confetti cannon, and the reward stage's coins, shards, sparks and motes with their streaks).
//     A particle under 5% alpha is not drawn. The closest approach is reported per total.
//
// CONTROLS, each a source change made in the Vite transform for one run, each proven applied, each
// of which must make its check FAIL:
//   summary   the cards' turns taken away (all three count from the start, as before)
//   league    the row's count moved back to 450 ms (on top of the "+N Energy" count, as before)
//   clear     the stage's particles drawn wherever they fly (no clear zones)
//
//   npm run proof:totals            PROOF_PORT (default 5340), its own Vite cache
//   TP_DEBUG=1 for progress         --only=main|controls
//
// Needs zz-preview/ (the owner's phone demo, kept out of git).

import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { warmPage } from './vite-warm.mjs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACE_INSTRUMENT, runFlow, MISSIONS } from './celebrate-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PROOF_PORT || 5340);
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '--only=all').split('=')[1];
const W = 360; const H = 790; const CLEAR = 24;
const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
const dbg = (...a) => { if (process.env.TP_DEBUG) console.log(C.d, ...a, C.x); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0; let fail = 0; const fails = [];
const check = (name, ok, detail = '') => {
  if (ok) pass += 1; else { fail += 1; fails.push(name); }
  console.log(`  ${ok ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const section = (s) => console.log(`\n${C.b}${s}${C.x}`);

if (!existsSync(path.join(ROOT, 'zz-preview/qa/flow.html')) || !existsSync(path.join(ROOT, 'zz-preview/vite.qa.mjs'))) {
  console.error('zz-preview/qa/flow.html is missing: the QA demo lives in the owner checkout (not in git). Copy zz-preview/ here first.');
  process.exit(2);
}

// ── controls: the old behaviour put back, in the Vite transform, for one run only ──
const CONTROLS = {
  summary: [{ file: /fitty[\\/]WinScreens\.tsx$/, from: 'value={card.value === null ? null : calm || settle || turn === i || done.has(i) ? card.value : 0}', to: 'value={card.value} delay={CARD_AT + 0.2 + i * STAGGER}' }],
  league: [{ file: /celebrate[\\/]LeagueSurge\.tsx$/, from: 'const COUNT_AT = GAIN_AT + LEAGUE_COUNT_MS + LEAGUE_HOLD_MS;', to: 'const COUNT_AT = GAIN_AT + 100;' }],
  clear: [{ file: /celebrate[\\/]stage[\\/]engine\.ts$/, from: 'let room = this.room(p.x, p.y, p.size);', to: 'let room = 1;' },
    { file: /celebrate[\\/]stage[\\/]engine\.ts$/, from: 'room = Math.min(room, this.room(p.x - ux / 2, p.y - uy / 2, p.size), this.room(p.x - ux, p.y - uy, p.size));', to: 'room = 1;' }],
};
let active = [];
const hits = new Set();
const plugin = {
  name: 'totals-proof',
  enforce: 'pre',
  transform(code, id) {
    let src = null;
    for (const name of active) {
      for (const c of CONTROLS[name]) {
        if (!c.file.test(id.split('?')[0])) continue;
        src ??= code.replace(/\r\n/g, '\n');
        if (!src.includes(c.from)) continue;
        hits.add(`${name}:${c.from}`);
        src = src.split(c.from).join(c.to);
      }
    }
    return src;
  },
};
const applied = (name) => CONTROLS[name].every((c) => hits.has(`${name}:${c.from}`));

// ── the in-page instrument: every frame ──
const INSTRUMENT = () => {
  const CLEAR_PX = 24;
  const T = (window.__tp = { frames: 0, maxNow: {}, over: [], windows: {}, closest: {}, intr: {}, probes: 0, src: {}, seen: {} });
  const cur = () => window.__cur();
  const opacityOf = (el) => { let op = 1; for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); op *= Number(cs.opacity); if (cs.visibility === 'hidden' || cs.display === 'none') return 0; } return op; };
  const words = (el) => { const rg = document.createRange(); rg.selectNodeContents(el); const r = rg.getBoundingClientRect(); return r.width && r.height ? r : null; };
  let zf = -1; let zones = [];
  const zonesNow = () => {
    if (zf === T.frames) return zones;
    zf = T.frames; zones = [];
    if (!document.querySelector('[data-testid="grand-finale"], [data-testid="fitty-victory"]')) return zones;
    document.querySelectorAll('[data-total], [data-total-label]').forEach((el) => {
      if (opacityOf(el) < 0.2) return;
      const isLabel = !el.hasAttribute('data-total');
      const r = isLabel ? words(el) : el.getBoundingClientRect();
      if (!r || !r.width || r.bottom < 0 || r.top > innerHeight) return;
      zones.push({ name: isLabel ? `${el.getAttribute('data-total-label')} (label)` : el.getAttribute('data-total'), l: r.left, t: r.top, r: r.right, b: r.bottom });
    });
    return zones;
  };
  window.__fxProbe = (p) => {
    if (!(p.a > 0.05) || !Number.isFinite(p.x)) return;
    T.probes += 1;
    const s = cur();
    (T.src[s] ||= {})[p.src] = ((T.src[s] || {})[p.src] || 0) + 1;
    for (const z of zonesNow()) {
      const dx = Math.max(z.l - p.x, 0, p.x - z.r); const dy = Math.max(z.t - p.y, 0, p.y - z.b);
      const gap = Math.round((Math.hypot(dx, dy) - p.r) * 10) / 10;
      const k = `${s}|${z.name}`;
      const c = T.closest[k];
      if (!c || gap < c.gap) T.closest[k] = { gap, src: p.src };
      if (gap < CLEAR_PX) { const rec = (T.intr[k] ||= { n: 0, worst: Infinity, src: p.src }); rec.n += 1; if (gap < rec.worst) { rec.worst = gap; rec.src = p.src; } }
    }
  };
  const tick = (now) => {
    T.frames += 1;
    if (window.__pace && window.__pace.track && document.querySelector('[data-testid="grand-finale"], [data-testid="fitty-victory"]')) {
      const s = cur();
      const counting = [];
      document.querySelectorAll('[data-total]').forEach((el) => {
        const name = el.getAttribute('data-total');
        (T.seen[s] ||= {})[name] = 1;
        const on = !!el.querySelector('[data-counting="1"]') && opacityOf(el) > 0.05;
        const w = (T.windows[`${s}|${name}`] ||= []);
        const last = w[w.length - 1];
        if (on) { counting.push(name); if (!last || last[1] !== null) w.push([Math.round(now), null]); } else if (last && last[1] === null) last[1] = Math.round(now);
      });
      if (counting.length > (T.maxNow[s] || 0)) T.maxNow[s] = counting.length;
      if (counting.length > 1) {
        const key = counting.slice().sort().join(' + ');
        const rec = T.over.find((o) => o.step === s && o.key === key);
        if (rec) rec.frames += 1; else T.over.push({ step: s, key, frames: 1, at: Math.round(now) });
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const vite = await createViteServer({
  configFile: path.join(ROOT, 'zz-preview/vite.qa.mjs'),
  root: ROOT,
  cacheDir: path.join(ROOT, `node_modules/.vite-totals-${PORT}`),
  server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false },
  optimizeDeps: { entries: ['zz-preview/qa/flow.html'] },
  logLevel: 'error',
  plugins: [plugin],
});
await vite.listen();
const URL_ = `http://127.0.0.1:${PORT}/zz-preview/qa/flow.html`;
const browser = await chromium.launch();
await warmPage(browser, URL_);

const run = async ({ controls = [], missions = MISSIONS }) => {
  active = controls;
  hits.clear();
  vite.moduleGraph.invalidateAll();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));
  await page.addInitScript(PACE_INSTRUMENT);
  await page.addInitScript(INSTRUMENT);
  await page.goto(URL_, { waitUntil: 'load', timeout: 120000 });
  await page.waitForSelector('[data-testid="demo-menu"]', { timeout: 120000 });
  await sleep(4000);
  await page.evaluate(() => { window.__pace.track = true; });
  const api = { eval: (src) => page.evaluate(src), tap: (x, y) => page.mouse.click(x, y), log: dbg };
  let err = null;
  try { await runFlow(api, { missions }); } catch (e) { err = e; }
  const tp = await page.evaluate(() => window.__tp);
  const ok = controls.every(applied);
  await ctx.close();
  active = [];
  vite.moduleGraph.invalidateAll();
  if (err) throw err;
  return { tp, errors, applied: ok };
};

const overOn = (tp, re) => tp.over.filter((o) => re.test(o.step));
const fmtOver = (list) => list.map((o) => `${o.step}: ${o.key} for ${o.frames} frames`).join(' ; ') || 'never';
const intrOn = (tp) => Object.entries(tp.intr).map(([k, v]) => `${k} ${v.worst}px by ${v.src} (${v.n}x)`);

let code = 0;
try {
  if (ONLY === 'all' || ONLY === 'main') {
    section(`Reward totals, ${W} x ${H}: three missions and the Grand Finale`);
    const { tp, errors } = await run({});
    const steps = Object.keys(tp.seen);
    console.log(`  ${C.d}${tp.frames} frames sampled, ${tp.probes} particle draws measured, ${steps.length} screens with a total${C.x}`);
    check('the flow ran with no page error', errors.length === 0, errors[0] || '');
    check('every flow was seen: workout, meal and steps summaries, a quest chest, and the finale\'s chest and league',
      ['workout:summary', 'meal:summary', 'steps:summary', 'G:chest', 'G:league'].every((s) => steps.includes(s)) && steps.some((s) => /:quest$/.test(s)), steps.join(' '));
    section('1) one total counts at a time');
    for (const kind of ['workout', 'meal', 'steps']) {
      const names = Object.keys(tp.seen[`${kind}:summary`] || {});
      const counted = names.filter((n) => (tp.windows[`${kind}:summary|${n}`] || []).length > 0);
      const wins = counted.map((n) => [n, ...tp.windows[`${kind}:summary|${n}`][0]]).sort((a, b) => a[1] - b[1]);
      const gaps = wins.slice(1).map((w, i) => w[1] - wins[i][2]);
      check(`${kind} summary: its stat cards count one after another (each has finished before the next starts)`,
        counted.length >= 2 && (tp.maxNow[`${kind}:summary`] || 0) === 1 && gaps.every((g) => g >= 0),
        `${wins.map((w) => `${w[0].replace('summary:', '')} ${w[2] - w[1]} ms`).join(' -> ')}; held ${gaps.join(', ')} ms between`);
    }
    {
      const g = (tp.windows['G:league|league:gain'] || [])[0]; const m = (tp.windows['G:league|league:me'] || [])[0];
      check('league: "+N Energy" counts and is held first, THEN the row\'s Energy counts (never both)', !!g && !!m && g[1] !== null && m[0] >= g[1] && (tp.maxNow['G:league'] || 0) === 1,
        g && m ? `gain ${g[1] - g[0]} ms, held ${m[0] - g[1]} ms, then the row ${m[1] - m[0]} ms` : `gain ${JSON.stringify(g)} row ${JSON.stringify(m)}`);
    }
    check('whole flow: on no frame of any screen are two totals counting', tp.over.length === 0, fmtOver(tp.over));
    console.log(`  ${C.d}most totals counting at once, per screen: ${Object.entries(tp.maxNow).map(([s, n]) => `${s} ${n}`).join(', ')}${C.x}`);
    section(`2) a ${CLEAR} px clear rectangle around every total and its label`);
    const srcs = [...new Set(Object.values(tp.src).flatMap((o) => Object.keys(o)))];
    check('the probe saw the particle layers (the fountain, the Grand Chest flight and the stage\'s particles)', srcs.some((s) => s.startsWith('stage-')) && srcs.some((s) => !s.startsWith('stage-')), srcs.join(' '));
    check(`no canvas-drawn particle within ${CLEAR} px of any total or label, on any frame`, Object.keys(tp.intr).length === 0, intrOn(tp).join(' ; ') || `${Object.keys(tp.closest).length} total/label zones had particles on screen with them`);
    console.log(`  ${C.d}closest approach per total (edge to edge, px):${C.x}`);
    const all = new Set(Object.entries(tp.seen).flatMap(([s, o]) => Object.keys(o).flatMap((n) => [`${s}|${n}`, `${s}|${n} (label)`])));
    for (const [k, v] of Object.entries(tp.closest).sort((a, b) => a[1].gap - b[1].gap)) { all.delete(k); console.log(`    ${C.d}${k.padEnd(46)} ${String(v.gap).padStart(7)}  ${v.src}${C.x}`); }
    const none = [...all].filter((k) => !k.endsWith('(label)'));
    if (none.length) console.log(`    ${C.d}no particle was on screen with: ${none.join(', ')}${C.x}`);
  }
  if (ONLY === 'all' || ONLY === 'controls') {
    section('CONTROL: the summary cards\' turns taken away');
    {
      const { tp, applied: ok } = await run({ controls: ['summary'], missions: MISSIONS.filter((m) => m.kind === 'workout') });
      check('CONTROL applied (WinScreens.tsx counts every card from the start)', ok);
      check('CONTROL: the one-at-a-time check FAILS on the summary', overOn(tp, /:summary$/).length > 0 && (tp.maxNow['workout:summary'] || 0) >= 2, fmtOver(overOn(tp, /:summary$/)));
    }
    section('CONTROL: the league row counts with the gain again; the stage draws with no clear zones');
    {
      const { tp, applied: ok } = await run({ controls: ['league', 'clear'] });
      check('CONTROLS applied (LeagueSurge.tsx COUNT_AT = GAIN_AT + 100; engine.ts room = 1)', ok);
      check('CONTROL: the one-at-a-time check FAILS on the league', overOn(tp, /^G:league$/).some((o) => /league:gain/.test(o.key) && /league:me/.test(o.key)), fmtOver(overOn(tp, /^G:league$/)));
      const stage = Object.entries(tp.intr).filter(([, v]) => v.src.startsWith('stage-'));
      check(`CONTROL: the ${CLEAR} px check FAILS on a stage particle`, stage.length > 0, stage.map(([k, v]) => `${k} ${v.worst}px by ${v.src}`).slice(0, 4).join(' ; '));
    }
  }
} catch (e) {
  console.error(e);
  code = 1;
}
await browser.close();
await vite.close();
console.log(`\n${fail ? C.r : C.g}${pass}/${pass + fail} passed${C.x}${fails.length ? `\n${C.d}failing: ${fails.join(' | ')}${C.x}` : ''}`);
process.exit(code || (fail ? 1 : 0));
