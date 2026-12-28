/**
 * What Fitty's own thread (riveWorker.ts) buys, in frames: gaps on the page's thread and on his, over his load, his first
 * `celebrate`, his second one and a close-up. Prints; decides nothing.   node scripts/rivethread-measure.mjs
 * Runs: thread (as shipped), norehearsal (the thread without its rehearsal), page (the fallback player on the page's thread).
 * The page's CPU is slowed by CPU_RATE (default 4); Chrome does not slow a worker, so his own numbers are this laptop's.
 */
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { warmPage } from './vite-warm.mjs';
const PORT = Number(process.env.PORT || 5494); const RATE = Number(process.env.CPU_RATE || 4); const RUNS = Number(process.env.RUNS || 3);
const HARNESS = `
import React from 'react'; import { createRoot } from 'react-dom/client'; import '/src/index.css';
import { RiveAsset, warmRive } from '/src/components/fitty/celebrate/rive/RiveAsset.tsx';
const h = React.createElement;
window.__go = () => { const el = document.createElement('div'); el.style.cssText = 'position:relative;width:360px;height:576px;background:#000'; document.body.appendChild(el);
  createRoot(el).render(h(RiveAsset, { name: 'fitty_live', fallback: null, alignBottom: true, ref: (r) => { window.__ref = r; }, onPlaying: () => { window.__up = true; }, style: { width: '100%', height: '100%' } })); };
window.__ready = true;`;
const HTML = '<!DOCTYPE html><html data-theme="dark"><head><meta charset="UTF-8" /></head><body style="background:#000;margin:0"><script type="module" src="/@id/__x00__rt-harness"></script></body></html>';
let mode = 'thread'; let hit = true;
const vite = await createViteServer({ cacheDir: `node_modules/.vite-rivethread-${PORT}`, server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent',
  plugins: [{ name: 'rt', enforce: 'pre', resolveId: (id) => (id === '\0rt-harness' ? id : null), load: (id) => (id === '\0rt-harness' ? HARNESS : null),
    transform(code, id) {
      if (mode !== 'norehearsal' || !/rive[\\/]riveWorker\.ts$/.test(id.split('?')[0])) return null;
      const src = code.split('await rehearse(m.src, riveFile, m.rehearsal);').join('').split('if (f) await rehearse(m.src, f, m.rehearsal);').join('');
      hit = src !== code; return src;
    },
    configureServer(s) { s.middlewares.use(async (q, r, n) => { if (!q.url?.startsWith('/rt.html')) return n(); r.setHeader('Content-Type', 'text/html'); r.end(await s.transformIndexHtml(q.url, HTML)); }); } }] });
await vite.listen();
const url = `http://127.0.0.1:${PORT}/rt.html`;
const browser = await chromium.launch(process.env.CHANNEL ? { channel: process.env.CHANNEL } : {}); await warmPage(browser, url);
const REC = () => { const R = globalThis.requestAnimationFrame.bind(globalThis); globalThis.__work = []; globalThis.requestAnimationFrame = (cb) => R((t) => { const a = performance.now(); cb(t); const d = performance.now() - a; if (d > 0.3) globalThis.__work.push([a, d]); });
  const g = []; let l = 0; const f = (t) => { if (l) g.push([t, t - l]); l = t; requestAnimationFrame(f); }; requestAnimationFrame(f); globalThis.__gaps = g; };
const cut = (g, a, b) => { const x = g.filter((v) => v[0] > a && v[0] <= b).map((v) => v[1]).sort((p, q) => p - q); return x.length ? `worst ${x[x.length - 1].toFixed(0)} p95 ${x[Math.floor((x.length - 1) * 0.95)].toFixed(0)} >34ms ${x.filter((v) => v > 34).length}/${x.length}` : 'none'; };
for (mode of (process.env.MODES || 'thread,norehearsal,page').split(',')) {
  vite.moduleGraph.invalidateAll();
  for (let run = 0; run < RUNS; run += 1) {
    const page = await (await browser.newContext({ viewport: { width: 360, height: 790 }, deviceScaleFactor: 2 })).newPage();
    if (mode === 'page') await page.addInitScript(() => { delete window.OffscreenCanvas; });
    await page.addInitScript(REC);
    const worker = mode === 'page' ? null : page.waitForEvent('worker', { timeout: 60000 }).then(async (w) => { await w.evaluate(REC); return w; });
    await page.goto(url); await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
    const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
    const now = async () => [await page.evaluate(() => performance.now()), worker ? await (await worker).evaluate(() => performance.now()) : 0];
    const marks = [await page.evaluate(() => { const t = performance.now(); window.__go(); return t; }).then((t) => [t, 0])];
    await page.waitForFunction(() => window.__up, null, { timeout: 60000 }); marks.push(await now());
    await page.waitForTimeout(500); marks.push(await now());
    for (const move of ['celebrate', 'celebrate', 'react-workout']) { await page.evaluate((m) => window.__ref.fire(m), move); await page.waitForTimeout(3600); marks.push(await now()); }
    const pg = await page.evaluate(() => window.__gaps); const work = await (worker ? (await worker).evaluate(() => globalThis.__work) : page.evaluate(() => window.__work)); const wg = worker ? await (await worker).evaluate(() => globalThis.__gaps) : null;
    console.log(`\n${mode} #${run + 1}${mode === 'norehearsal' && !hit ? ' CONTROL DID NOT APPLY' : ''}: up after ${(marks[1][0] - marks[0][0]).toFixed(0)} ms`);
    [['load', 0, 1], ['1st celebrate', 2, 3], ['2nd celebrate', 3, 4], ['workout move', 4, 5]].forEach(([n, a, b]) => console.log(`  ${n.padEnd(14)} page: ${cut(pg, marks[a][0], marks[b][0])}${wg ? `   his: ${cut(wg, marks[a][1], marks[b][1])}` : ''}`));
    const i = worker ? 1 : 0; const w = work.filter((v) => v[0] > marks[2][i]).map((v) => v[1]).sort((a, b) => a - b); console.log(`  his drawing per frame: middle ${w[w.length >> 1]?.toFixed(1)} ms, p95 ${w[Math.floor(w.length * 0.95)]?.toFixed(1)} ms (${w.length})`);
    await page.context().close();
  }
}
await browser.close(); await vite.close();
