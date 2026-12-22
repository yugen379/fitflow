#!/usr/bin/env node
// Measures how high Home's live Fitty reaches in every move: each reaction in all three versions (the third at streak
// tiers 0-3) and the poke, fired through the rig handle on the real public/animations/fitty_live.riv, with the rig canvas
// read back every animation frame. Prints the topmost row his body reaches as a share of the box height (the rig canvas is
// as tall as his box), which FittyLive's camera pull-back (liveBeats LIVE_PEAKS) uses to keep him on screen.
//
//   node scripts/fitty-peak-measure.mjs [--json out.json]

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { FittyLive } from '/src/components/fitty/FittyLive.tsx';
const h = React.createElement;
try { sessionStorage.setItem('ff_fitty_rest', '1'); } catch {}
createRoot(document.getElementById('root')).render(h('div', { style: { position: 'relative', width: 360, height: 574, background: '#000' } },
  h(FittyLive, { charge: 'good', tier: 'spark', theme: 'dark', className: 'w-full h-full' })));
`;
const HTML = `<!DOCTYPE html><html><head><meta charset="UTF-8" /></head><body style="margin:0;background:#000"><div id="root"></div><script type="module" src="/@id/virtual:peak-harness"></script></body></html>`;
const plugin = {
  name: 'peak-measure', enforce: 'pre',
  resolveId(s) { return s === 'virtual:peak-harness' ? '\0peak' : null; },
  load(id) { return id === '\0peak' ? HARNESS : null; },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/peak.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};
const PORT = Number(process.env.PROOF_PORT || 5233);
const vite = await createViteServer({ server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin],
  cacheDir: join(tmpdir(), `fitflow-peak-vite-${PORT}`) });
await vite.listen();
let browser;
for (const channel of ['chrome', 'msedge', undefined]) {
  try { browser = await chromium.launch(channel ? { channel, headless: true } : { headless: true }); break; } catch { /* next */ }
}
await warmPage(browser, `http://127.0.0.1:${PORT}/peak.html`);
const ctx = await browser.newContext({ viewport: { width: 360, height: 574 }, deviceScaleFactor: 2, reducedMotion: 'no-preference' });
const page = await ctx.newPage();
await page.goto(`http://127.0.0.1:${PORT}/peak.html`, { waitUntil: 'load', timeout: 120000 });
await page.waitForSelector('[data-rive="playing"]', { timeout: 120000 });
await page.waitForTimeout(1500);

// Left alone he gets bored (15 s) and falls asleep (28 s), and asleep the rig's clock is held: from the fifth move on this script
// read a sleeping Fitty (top ~0.348, rise ~0.00). His idle timers read Date.now, so it stands still here; the frames do not.
if (!process.argv.includes('--nap')) await page.evaluate(() => { const n = Date.now(); Date.now = () => n; }); // --nap: the control
const sampler = async (trigger, tier, ms) => page.evaluate(async ({ trigger, tier, ms }) => {
  const el = document.querySelector('[data-testid="fitty-live"]');
  const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$')); let f = el[k], h = null;
  for (let up = 0; f && up < 12 && !h; up += 1, f = f.return) { let s = f.memoizedState; for (let n = 0; s && n < 80; n += 1, s = s.next) { const v = s.memoizedState; if (v && typeof v === 'object' && v.current && typeof v.current.fire === 'function' && typeof v.current.setNumber === 'function') { h = v.current; break; } } }
  const cv = el.querySelector('[data-rive-name="fitty_live"] canvas');
  const W = 180, H = Math.round(W * cv.height / cv.width);
  const g = document.createElement('canvas'); g.width = W; g.height = H; const x = g.getContext('2d', { willReadFrequently: true });
  // his body: a run of >= 4 bright opaque samples (about 8 css px), not a spark or the soft aura (the aura is another canvas)
  const top = () => { x.clearRect(0, 0, W, H); x.drawImage(cv, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data;
    for (let r = 0; r < H; r += 1) { let run = 0; for (let c = 0; c < W; c += 1) { const i = (r * W + c) * 4; run = d[i + 3] > 128 && Math.max(d[i], d[i + 1], d[i + 2]) > 90 ? run + 1 : 0; if (run >= 4) return r / H; } } return 1; };
  let rest = 1; for (let i = 0; i < 6; i += 1) { rest = Math.min(rest, top()); await new Promise((r) => requestAnimationFrame(r)); }
  h.setNumber('tier', tier); await new Promise((r) => setTimeout(r, 120));
  h.fire(trigger);
  let min = 1, at = 0; const t0 = performance.now();
  await new Promise((done) => { const tick = (now) => { const y = top(); if (y < min) { min = y; at = now - t0; } if (now - t0 < ms) requestAnimationFrame(tick); else done(); }; requestAnimationFrame(tick); });
  h.setNumber('tier', 0);
  return { rest: +rest.toFixed(4), top: +min.toFixed(4), rise: +(rest - min).toFixed(4), at: Math.round(at) };
}, { trigger, tier, ms });

const runs = [];
for (const r of ['workout', 'streak', 'rank', 'badge', 'chest']) {
  runs.push([`react-${r}`, `react-${r}`, 0], [`react-${r}2`, `react-${r}2`, 0]);
  for (const t of [0, 1, 2, 3]) runs.push([`react-${r}3@${t}`, `react-${r}3`, t]);
}
runs.push(['react-poke', 'react-poke', 0]);
const out = {};
for (const [key, trigger, tier] of runs) {
  const v = await sampler(trigger, tier, trigger === 'react-poke' ? 1200 : 5400);
  out[key] = v;
  console.log(`${key.padEnd(20)} rest ${v.rest}  top ${v.top}  rise ${v.rise}  at ${v.at} ms`);
  await page.waitForTimeout(700);
}
const blob = execFileSync('git', ['hash-object', 'public/animations/fitty_live.riv'], { encoding: 'utf8' }).trim();
console.log(`rig blob ${blob}`);
if (arg('--json')) writeFileSync(arg('--json'), JSON.stringify({ blob, out }, null, 1));
await browser.close();
await vite.close();
