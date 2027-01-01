#!/usr/bin/env node
// proof:look: the live Fitty on Home looks the RIGHT WAY up and down (owner approval 2026-12-18, item 3).
//
// The rig (public/animations/fitty_live.riv): lookY -1 = eyes UP, +1 = eyes DOWN. FittyLive used + as up until
// 2026-12-18, so a finger above his head made him look down, and his Low Flow rest and his nap looked up.
//
// Part A (no browser): the look maths (src/components/fitty/fittyLook.ts)
//   - a finger above his head gives lookY < 0, below gives lookY > 0
//   - Low Flow rest and the nap droop DOWN (lookY > 0), the wake glance goes UP (lookY < 0)
//   CONTROL: the same checks on the code as it was (git show 1f02408:src/components/fitty/FittyLive.tsx, its formula and
//   constants read out of the source) must go red.
// Part B (headless Chrome, the real FittyLive with the real fitty_live.riv): the pointer held 400 px above his head, then
//   below; the lit eye-lens pixels of the rendered frame must sit HIGHER for the finger above. The same run with the old
//   FittyLive served in its place (a Vite load hook; src is never changed) must go red.
//
//   npx tsx scripts/fitty-look-proof.mjs [--shots <dir>]

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';
import sharp from 'sharp';
import { HEAD_AT, LOOK_CAP_X, LOOK_CAP_Y, LOOK_UP, NAP_LOOK_Y, TIRED_LOOK_Y, WAKE_LOOK_Y, lookAtFinger } from '../src/components/fitty/fittyLook.ts';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let passCount = 0, failCount = 0;
const check = (name, cond, detail = '') => {
  if (cond) passCount += 1; else failCount += 1;
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const control = (name, checkFailed, detail = '') => check(`CONTROL ${name}: the check goes red on the old code`, checkFailed, detail);
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const SHOTS = arg('--shots');
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const OLD_REF = '1f02408';
const OLD = execFileSync('git', ['show', `${OLD_REF}:src/components/fitty/FittyLive.tsx`], { encoding: 'utf8' }).replace(/\r\n/g, '\n');

// ── Part A ──
console.log(`${C.b}proof:look${C.x}\n\n${C.b}A the look maths${C.x}`);
const box = { left: 100, top: 200, width: 300, height: 300 };
const head = { x: box.left + box.width / 2, y: box.top + box.height * 0.3 };
/** The direction checks, for any implementation. */
const judge = (impl, y = head.y) => {
  const above = impl.toward(head.x, y - 200, box).y;
  const below = impl.toward(head.x, y + 200, box).y;
  return {
    above, below, tired: impl.tired, nap: impl.nap, wake: impl.wake,
    finger: above < 0 && below > 0,
    droop: impl.tired > 0 && impl.nap > 0,
    wakeUp: impl.wake < 0,
  };
};
// FittyLive's own finger look: measured from his head (HEAD_AT), inside the caps
const now = judge({ toward: lookAtFinger, tired: TIRED_LOOK_Y, nap: NAP_LOOK_Y, wake: WAKE_LOOK_Y }, box.top + box.height * HEAD_AT);
const far = [[-3000, -3000], [3000, 3000]].map(([x, y]) => lookAtFinger(x, y, box));
check('a finger in a far corner: the look stays inside the caps', far.every((p) => Math.abs(p.x) <= LOOK_CAP_X && Math.abs(p.y) <= LOOK_CAP_Y), JSON.stringify(far));
check('lookY -1 is UP on fitty_live.riv', LOOK_UP === -1);
check('a finger above his head: lookY < 0 (up); below: lookY > 0 (down)', now.finger, `above ${now.above.toFixed(3)}, below ${now.below.toFixed(3)}`);
check('Low Flow rest and the nap droop DOWN (lookY > 0)', now.droop, `rest ${TIRED_LOOK_Y}, nap ${NAP_LOOK_Y}`);
check('the wake glance looks UP (lookY < 0)', now.wakeUp, `wake ${WAKE_LOOK_Y}`);
// the old code, read out of its own source
const num = (re) => { const m = OLD.match(re); if (!m) throw new Error(`old source: ${re} not found`); return Number(m[1]); };
const oldY = OLD.match(/const y = Math\.max\(-1, Math\.min\(1, (.+?)\)\);/);
if (!oldY) throw new Error('old source: the lookY formula was not found');
// eslint-disable-next-line no-new-func
const oldYf = new Function('r', 'clientY', 'reach', `return ${oldY[1]};`);
const old = judge({
  toward: (cx, cy, r) => { const reach = Math.max(r.width, 260); return { x: 0, y: Math.max(-1, Math.min(1, oldYf(r, cy, reach))) }; },
  tired: num(/setLook\(0, tired \? (-?[\d.]+) : 0\)/), nap: num(/setMood\(MOOD_SLEEPY\); setLook\(0, (-?[\d.]+)\)/), wake: num(/setMood\(MOOD_WIDE\); setLook\(0, (-?[\d.]+)\)/),
});
{
  const reach = Math.max(box.width, 260), oldFar = Math.max(-1, Math.min(1, oldYf(box, -3000, reach)));
  control('the look stays inside the caps', !(Math.abs(oldFar) <= LOOK_CAP_Y), `old: far corner ${oldFar.toFixed(3)}`);
}
control('finger above -> up', !old.finger, `old: above ${old.above.toFixed(3)}, below ${old.below.toFixed(3)}`);
control('rest and nap droop down', !old.droop, `old: rest ${old.tired}, nap ${old.nap}`);
control('wake looks up', !old.wakeUp, `old: wake ${old.wake}`);
const src = readFileSync('src/components/fitty/FittyLive.tsx', 'utf8');
const clean = (s) => /lookAtFinger\(/.test(s) && !/setLook\(0, *(?!0\))(?:tired \? *)?-?[\d.]/.test(s);
check('FittyLive takes every look from fittyLook (lookAtFinger; no raw lookY numbers left)', clean(src));
control('every look from fittyLook', !clean(OLD));

// ── Part B: the rendered rig ──
console.log(`\n${C.b}B the rendered rig (real FittyLive, real fitty_live.riv)${C.x}`);
const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { FittyLive } from '/src/components/fitty/FittyLive.tsx';
const h = React.createElement;
const q = new URLSearchParams(location.search);
createRoot(document.getElementById('root')).render(h('main', { style: { background: '#000', padding: '420px 40px 200px' } },
  h('div', { id: 'box', style: { width: 400, height: 400 } }, h(FittyLive, { tier: 'spark', charge: q.get('tired') ? 'exhausted' : 'good', theme: 'dark', className: 'w-full h-full' }))));
window.__ready = true;
`;
const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" /><link rel="icon" href="data:," /></head>
<body style="background:#000;margin:0"><div id="root"></div><script type="module" src="/@id/virtual:look-harness"></script></body></html>`;
let serveOld = false;
const LIVE = '/components/fitty/FittyLive.tsx';
const plugin = {
  name: 'look-proof', enforce: 'pre',
  resolveId(s) { return s === 'virtual:look-harness' ? '\0look-harness' : null; },
  load(id) {
    if (id === '\0look-harness') return HARNESS;
    if (serveOld && id.split('?')[0].replace(/\\/g, '/').endsWith(LIVE)) return OLD;
    return null;
  },
  // The live look toward a finger is capped (0.6 / 0.45, the approved demo; proof:livesfx checks the caps). At 0.45 the
  // lens moves about a pixel, below this render's noise, so here the caps are lifted: this part checks the DIRECTION
  // the real rig turns for a finger above vs below, not how far.
  transform(code, id) {
    if (!id.split('?')[0].replace(/\\/g, '/').endsWith('/components/fitty/fittyLook.ts')) return null;
    return code.replace('export const LOOK_CAP_X = 0.6;', 'export const LOOK_CAP_X = 1;').replace('export const LOOK_CAP_Y = 0.45;', 'export const LOOK_CAP_Y = 1;');
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/look.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};
const PORT = Number(process.env.PROOF_PORT || 5227);
const vite = await createViteServer({ server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin],
  cacheDir: join(tmpdir(), `fitflow-look-vite-${PORT}`) });
await vite.listen();
let browser;
for (const channel of ['chrome', 'msedge', undefined]) {
  try { browser = await chromium.launch(channel ? { channel, headless: true } : { headless: true }); break; } catch { /* next */ }
}
if (!browser) throw new Error('no browser');
await warmPage(browser, `http://127.0.0.1:${PORT}/look.html`);

/** Lit lens pixels (near-white) in his head only (x 0.38-0.62, y 0.33-0.5 of the box: his chest core, also near-white,
 *  starts below it and moved the centre when he waved): their centre, CSS px from the box top. */
const eyes = async (page, label) => {
  const r = await page.evaluate(() => { const b = document.getElementById('box').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
  const clip = { x: r.x + r.w * 0.38, y: r.y + r.h * 0.33, width: r.w * 0.24, height: r.h * 0.17 };
  const png = await page.screenshot({ clip });
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${label}.png`), clip: { x: r.x, y: r.y, width: r.w, height: r.h } });
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0, sy = 0;
  for (let i = 0, p = 0; i < data.length; i += 3, p += 1) {
    if (Math.min(data[i], data[i + 1], data[i + 2]) > 205) { n += 1; sy += Math.floor(p / info.width); }
  }
  return { n, y: n ? (sy / n) / (info.height / clip.height) + r.h * 0.33 : null };
};
/** Hold the pointer at a point and read the eyes once his look has settled. */
const lookRun = async (old) => {
  serveOld = old;
  vite.moduleGraph.invalidateAll();
  const ctx = await browser.newContext({ viewport: { width: 480, height: 1100 }, deviceScaleFactor: 2, colorScheme: 'dark' });
  await ctx.addInitScript(() => { localStorage.setItem('ff_fitty_show', 'off'); });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${PORT}/look.html`, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid="fitty-live"] [data-rive="playing"]', { timeout: 60000 });
  // past his hello (a wave a few seconds in) and any move: measured on his idle only
  await page.waitForTimeout(4000);
  await page.waitForFunction(() => document.querySelector('[data-testid="fitty-live"]')?.dataset.clip === 'idle', null, { timeout: 15000 }).catch(() => {});
  const b = await page.evaluate(() => { const r = document.getElementById('box').getBoundingClientRect(); return { x: r.left + r.width / 2, head: r.top + r.height * 0.3, top: r.top, bottom: r.bottom }; });
  const at = async (y, label) => {
    // a few moves (FittyLive reads pointermove): the look settles on the last one
    for (const dx of [-2, 2, 0]) { await page.mouse.move(b.x + dx, y); await page.waitForTimeout(60); }
    await page.waitForTimeout(700);
    const look = await page.evaluate(() => document.querySelector('[data-testid="fitty-live"]')?.dataset.look ?? null);
    return { ...(await eyes(page, `${old ? 'old' : 'new'}-${label}`)), look };
  };
  // his weight shifts move the head too (2026-12-23), so one pair of moments says nothing: 6 of each, taken in turn at uneven times, and their averages
  const U = [], D = [];
  for (let i = 0; i < 12; i += 1) {
    const above = [0, 3, 4, 7, 9, 10].includes(i);
    (above ? U : D).push(await at(b.head + (above ? -400 : 400), above ? 'finger-above' : 'finger-below'));
    await page.waitForTimeout((i * 370) % 1000);
  }
  const mean = (l) => ({ n: Math.min(...l.map((e) => e.n)), y: l.every((e) => e.y != null) ? l.reduce((t, e) => t + e.y, 0) / l.length : null, look: l[l.length - 1].look });
  const up = mean(U), down = mean(D);
  await ctx.close();
  return { up, down, errors };
};
const ok = await lookRun(false);
const shift = ok.up.y != null && ok.down.y != null ? ok.down.y - ok.up.y : null;
check('the rig renders his lit lenses', ok.up.n > 8 && ok.down.n > 8, `lens pixels ${ok.up.n} / ${ok.down.n}`);
check('finger 400 px above his head: his eyes sit at least 1.5 px HIGHER than for a finger below', shift != null && shift >= 1.5,
  `eye centre ${ok.up.y?.toFixed(1)} px vs ${ok.down.y?.toFixed(1)} px from the box top (shift ${shift?.toFixed(1)}); data-look ${ok.up.look} / ${ok.down.look}`);
check('data-look: lookY < 0 for the finger above, > 0 below', !!ok.up.look && !!ok.down.look && Number(ok.up.look.split(',')[1]) < 0 && Number(ok.down.look.split(',')[1]) > 0, `${ok.up.look} / ${ok.down.look}`);
check('no page errors', ok.errors.length === 0, ok.errors.slice(0, 2).join(' | '));
const bad = await lookRun(true);
const badShift = bad.up.y != null && bad.down.y != null ? bad.down.y - bad.up.y : null;
control('eyes up for a finger above (rendered)', !(badShift != null && badShift >= 1.5), `old: shift ${badShift?.toFixed(1)} px (eyes ${badShift != null && badShift < 0 ? 'DOWN' : 'not up'} for the finger above)`);

await browser.close();
await vite.close();
console.log(`\n${failCount ? C.r : C.g}${passCount}/${passCount + failCount} passed${C.x}`);
process.exit(failCount ? 1 : 0);
