#!/usr/bin/env node
// proof:hometabs: Fitty after a visit to another tab. The dock keeps Home mounted in a hidden React <Activity>
// (components/layout/DockTabs.tsx): leaving Home runs every effect's cleanup, but refs and state live on, and the rig is
// built anew when Home is shown. Here the REAL FittyHomeCard sits in an <Activity> and is hidden and shown the same way.
//   1 away longer than his nap time (AWAY_AFTER_MS shortened to 3 s): he is awake after, and stays awake
//   2 his eyes still move: data-look follows the pointer
//   3 left asleep: he is standing and awake after (no z's, camera at 1)
//   4 left in the middle of a scroll: his look comes home (|look| < 0.02)
//   5 eleven minutes on another tab are not "the app was closed": he is awake
//   6 back after a day, something covering Home for 21 s: he wakes once it is gone
//   CONTROL for each: the same run on FittyLive without its reset (the lines are taken out of the source; each must be there)
//
//   node scripts/home-tabs-proof.mjs            BAD_LIVE=<FittyLive.tsx>: the controls run on that file instead

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let passCount = 0, failCount = 0;
const check = (name, cond, detail = '') => {
  if (cond) passCount += 1; else failCount += 1;
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const control = (name, checkFailed, detail = '') => check(`CONTROL ${name}: the check goes red on the bad build`, checkFailed, detail);

const HARNESS = `
import React, { Activity, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { ThemeProvider } from '/src/hooks/useTheme.tsx';
import { FittyHomeCard } from '/src/components/fitty/FittyHomeCard.tsx';
import { XPBar } from '/src/components/XPBar.tsx';
const h = React.createElement;
const input = { recoveryScore: 82, workoutsToday: 1, sleepHours: 8, steps: 9000, waterMl: 2000 };
function App() {
  const [home, setHome] = useState(true);
  window.__home = setHome;
  return h('div', null,
    h(Activity, { mode: home ? 'visible' : 'hidden' },
      h('div', { className: 'pb-24 pt-20 px-4 space-y-6 relative', style: { background: '#000' } }, h('div', { id: 'xp' }, h(XPBar, { points: 18228 })),
        h(FittyHomeCard, { streak: 5, input, activeToday: true }), h('div', { style: { height: 1600 } }))),
    h(Activity, { mode: home ? 'hidden' : 'visible' }, h('div', { style: { height: 2400 } }, 'another tab')));
}
createRoot(document.getElementById('root')).render(h(ThemeProvider, null, h(App)));
`;
const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><link rel="icon" href="data:," /></head>
<body style="background:#000;margin:0"><div id="root"></div><script type="module" src="/@id/virtual:tabs-harness"></script></body></html>`;
const take = (code, edits) => edits.reduce((c, [a, b]) => { if (!c.includes(a)) throw new Error(`not in the source: ${a}`); return c.replace(a, () => b); }, code);
/** FittyLive as it was before 2026-12-22's fix: nothing is reset when Home is hidden. */
const NO_RESET = [
  [' raf.current = 0; slowT.current = 0; lastStep.current = 0; }, []);', ' }, []);'],
  ['      left.current = true; up.current = false;\n', '      if (!left.current) return;\n'],
  ['    lastTouch.current = Date.now(); bored.current = 0; // shown again', '    // shown again'],
  [' seen.current = false; };', ' };'],
  ['if (!opened) { opened = true; awayOnOpen.current', '{ awayOnOpen.current'],
  [" writeSeen(); };\n", ' };\n'],
  ['if (wakeAt.current && performance.now() >= wakeAt.current && live())', 'if (wakeAt.current && performance.now() >= wakeAt.current && performance.now() < wakeAt.current + 18_000 && live())'],
];
let bad = false;
const plugin = {
  name: 'home-tabs-proof', enforce: 'pre',
  resolveId(s) { return s === 'virtual:tabs-harness' ? '\0tabs' : null; },
  load(id) {
    if (id === '\0tabs') return HARNESS;
    return bad && process.env.BAD_LIVE && id.split('?')[0].replace(/\\/g, '/').endsWith('/components/fitty/FittyLive.tsx') ? readFileSync(process.env.BAD_LIVE, 'utf8') : null;
  },
  transform(code, id) {
    const p = id.split('?')[0].replace(/\\/g, '/');
    if (p.endsWith('/components/fitty/FittyHomeTouches.tsx')) return take(code, [['AWAY_AFTER_MS = 28_000', 'AWAY_AFTER_MS = 3_000']]);
    if (bad && !process.env.BAD_LIVE && p.endsWith('/components/fitty/FittyLive.tsx')) return take(code.replace(/\r\n/g, '\n'), NO_RESET);
    return null;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/tabs.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};
const PORT = Number(process.env.PROOF_PORT || 5237);
const vite = await createViteServer({ server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin],
  cacheDir: join(tmpdir(), `fitflow-tabs-vite-${PORT}`) });
await vite.listen();
let browser;
for (const channel of ['chrome', 'msedge', undefined]) {
  try { browser = await chromium.launch(channel ? { channel, headless: true } : { headless: true }); break; } catch { /* next */ }
}
if (!browser) throw new Error('no browser');
await warmPage(browser, `http://127.0.0.1:${PORT}/tabs.html`);
const HIM = '[data-testid="fitty-live"]';
const open = async (init = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 411, height: 903 }, deviceScaleFactor: 1, colorScheme: 'dark' });
  await ctx.addInitScript((kv) => {
    let off = 0; const real = Date.now.bind(Date); Date.now = () => real() + off; window.__skip = (ms) => { off += ms; };
    localStorage.setItem('ff_fitty_show', 'off');
    for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v === '@daysago' ? String(Date.now() - 2 * 86400000) : v);
  }, init);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${PORT}/tabs.html`, { waitUntil: 'load', timeout: 120000 }); // a cold vite cache is slow
  await page.waitForSelector(`${HIM} [data-rive="playing"]`, { timeout: 60000 });
  return page;
};
const state = (page) => page.evaluate((s) => { const e = document.querySelector(s); return { depth: e.dataset.depth, look: (e.dataset.look || '0,0').split(',').map(Number), camera: Number(e.dataset.camera || 1), z: !!document.querySelector('[data-testid="fitty-zzz"]') }; }, HIM);
/** Hide Home, stay away `ms` (and let the clock say `skip` more), show it again and wait for his rig. */
const visit = async (page, ms, skip = 0) => {
  await page.evaluate(() => window.__home(false));
  await page.waitForTimeout(ms);
  if (skip) await page.evaluate((n) => window.__skip(n), skip);
  await page.evaluate(() => window.__home(true));
  await page.waitForSelector(`${HIM} [data-rive="playing"]`, { timeout: 20000 });
};
const run = async () => {
  const out = {}, errors = [];
  { // 1, 2
    const page = await open();
    await page.waitForTimeout(600);
    await visit(page, 4500);
    await page.waitForTimeout(1500);
    const a = await state(page);
    await page.mouse.move(20, 700); await page.mouse.move(24, 700);
    await page.waitForTimeout(500);
    const l = (await state(page)).look;
    await page.mouse.move(400, 200); await page.mouse.move(396, 200);
    await page.waitForTimeout(500);
    const r = (await state(page)).look;
    out.awake = { ok: a.depth === 'awake', detail: `depth ${a.depth} 1.5 s after` };
    out.look = { ok: l[0] < -0.2 && r[0] > 0.2, detail: `data-look ${l} (pointer left), ${r} (right)` };
    errors.push(...page.errors); await page.context().close();
  }
  { // 3
    const page = await open();
    await page.waitForFunction((s) => document.querySelector(s).dataset.depth === 'doze', HIM, { timeout: 9000 });
    await page.waitForTimeout(1500);
    await visit(page, 600);
    await page.waitForTimeout(900);
    const a = await state(page);
    out.standing = { ok: a.depth === 'awake' && !a.z && a.camera >= 0.999, detail: JSON.stringify(a) };
    errors.push(...page.errors); await page.context().close();
  }
  { // 4
    const page = await open();
    await page.waitForTimeout(600);
    await page.mouse.move(200, 600);
    for (let i = 0; i < 4; i += 1) { await page.mouse.wheel(0, 40); await page.waitForTimeout(40); }
    const before = (await state(page)).look;
    await visit(page, 700);
    await page.waitForTimeout(1500);
    const a = await state(page);
    out.scroll = { ok: Math.max(...before.map(Math.abs)) > 0.1 && Math.max(...a.look.map(Math.abs)) < 0.02, detail: `look ${before} when he left, ${a.look} 1.5 s after` };
    errors.push(...page.errors); await page.context().close();
  }
  { // 5
    const page = await open();
    await page.waitForTimeout(600);
    await visit(page, 700, 11 * 60_000);
    const seen = [];
    for (let i = 0; i < 12; i += 1) { seen.push((await state(page)).depth); await page.waitForTimeout(100); }
    out.closed = { ok: seen.every((d) => d === 'awake'), detail: [...new Set(seen)].join(' -> ') };
    errors.push(...page.errors); await page.context().close();
  }
  { // 6
    const page = await open({ ff_fitty_seen: '@daysago' });
    await page.evaluate(() => { const d = document.createElement('div'); d.id = 'cover'; d.className = 'fixed inset-0'; document.body.append(d); });
    await page.waitForTimeout(21_000);
    const under = (await state(page)).depth;
    await page.evaluate(() => document.getElementById('cover').remove());
    await page.waitForTimeout(1500);
    const a = (await state(page)).depth;
    out.cover = { ok: under === 'deep' && a === 'awake', detail: `under the cover ${under}, 1.5 s after it is gone ${a}` };
    errors.push(...page.errors); await page.context().close();
  }
  return { out, errors };
};
const NAMES = {
  awake: 'on another tab longer than his nap time: awake when Home is shown', look: 'and his eyes still follow the pointer', standing: 'he slept when you left: awake and standing after (no z\'s, camera at 1)',
  scroll: 'left in the middle of a scroll: his look comes home', closed: 'eleven minutes on another tab: awake (the app was not closed)', cover: 'back after a day, Home covered for 21 s: he wakes when the cover is gone',
};
console.log(`${C.b}proof:hometabs${C.x} ${C.d}(411 x 903, nap time 28 s -> 3 s)${C.x}`);
const good = await run();
for (const [k, n] of Object.entries(NAMES)) check(n, good.out[k].ok, good.out[k].detail);
check('no page errors', good.errors.length === 0, good.errors.slice(0, 2).join(' | '));
bad = true;
vite.moduleGraph.invalidateAll();
const was = await run();
for (const [k, n] of Object.entries(NAMES)) control(n, !was.out[k].ok, was.out[k].detail);
await browser.close();
await vite.close();
console.log(`\n${failCount ? C.r : C.g}${passCount}/${passCount + failCount} passed${C.x}`);
process.exit(failCount ? 1 : 0);
