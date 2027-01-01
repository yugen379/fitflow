#!/usr/bin/env node
// proof:fittyrest: Fitty stops drawing while nobody can see him (2027-01-01, the lag on the phone): scrolled out of view, under a
// sheet or a win, and behind another tab; he goes on when he is seen again, and a move started out of view plays at once.
// Counted in his own thread: how often it is asked for a frame. CONTROL: the player without the resting code keeps drawing.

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
const NO_RESET = [];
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
    if (bad && p.endsWith('/rive/WorkerPlayer.tsx')) return take(code.replace(/\r\n/g, '\n'), [["    opRef.current({ op: 'sleep' });\n  };", '  };'], ["calm(ms) { opRef.current({ op: 'calm', ms }); }", 'calm() {}']]);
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
const PORT = Number(process.env.PROOF_PORT || 5239);
const vite = await createViteServer({ server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin],
  cacheDir: join(tmpdir(), `fitflow-rest-vite-${PORT}`) });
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

const frames = async (page) => (await Promise.all(page.workers().map((w) => w.evaluate(() => globalThis.__ffFrames ?? 0)))).reduce((a, b) => a + b, 0);
const count = async (page, ms = 1500) => { const from = await frames(page); await page.waitForTimeout(ms); return ((await frames(page)) - from) / (ms / 1000); };
const run = async () => {
  const page = await open();
  await page.waitForTimeout(1500);
  await count(page, 200);
  const o = { seen: await count(page) };
  o.easy = await page.workers()[0].evaluate(() => globalThis.__ffGap() > 0);
  // the page moves a little under a finger, him in view all the time
  const from = await frames(page), t0 = Date.now();
  await page.evaluate(() => new Promise((done) => { let i = 0; const go = () => { i += 1; window.scrollTo(0, 40 + 30 * Math.sin(i / 8)); if (i < 90) requestAnimationFrame(go); else done(); }; go(); }));
  o.scrolling = ((await frames(page)) - from) / ((Date.now() - t0) / 1000);
  await page.waitForTimeout(700);
  o.afterScroll = await count(page, 900);
  await page.evaluate(() => window.scrollTo(0, 1500)); await page.waitForTimeout(900);
  o.away = await count(page);
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(600);
  o.back = await count(page);
  await page.waitForTimeout(6000); // a greeting may be on
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'cover'; d.className = 'fixed inset-0'; d.style.zIndex = 99; document.body.append(d); });
  await page.waitForTimeout(6500);
  o.covered = await count(page);
  await page.evaluate(() => document.getElementById('cover').remove()); await page.waitForTimeout(900);
  o.uncovered = await count(page);
  await page.locator(HIM).click({ position: { x: 190, y: 250 }, force: true }); await page.waitForTimeout(150);
  o.easyInMove = await page.workers()[0].evaluate(() => globalThis.__ffGap() > 0);
  o.errors = page.errors; await page.context().close();
  return o;
};
const now = await run();
check('in view he is drawn', now.seen > 20, now.seen.toFixed(0) + ' a second');
check('standing still he may be drawn at half rate; in a move he may not', now.easy === true && now.easyInMove === false);
check('the page scrolls beside him: hardly drawn', now.scrolling < 8, now.scrolling.toFixed(1) + ' a second');
check('the scroll over: drawn again', now.afterScroll > 20, now.afterScroll.toFixed(0) + ' a second');
check('scrolled out of view: not drawn at all', now.away === 0, now.away.toFixed(1) + ' a second');
check('back in view: drawn again', now.back > 20, now.back.toFixed(0) + ' a second');
check('under a sheet: not drawn', now.covered === 0, now.covered.toFixed(1) + ' a second');
check('the sheet closed: drawn again', now.uncovered > 20, now.uncovered.toFixed(0) + ' a second');
check('no errors', now.errors.length === 0, now.errors[0] || '');
bad = true; vite.moduleGraph.invalidateAll();
const old = await run();
control('rests while the page scrolls', old.scrolling > 20, old.scrolling.toFixed(0) + ' a second');
control('rests out of view', old.away > 20, old.away.toFixed(0) + ' a second');
control('rests under a sheet', old.covered > 20, old.covered.toFixed(0) + ' a second');
await browser.close(); await vite.close();
console.log(`\n${failCount ? C.r : C.g}${passCount}/${passCount + failCount} passed${C.x}`);
process.exit(failCount ? 1 : 0);
