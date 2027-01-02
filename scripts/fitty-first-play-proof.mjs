/**
 * In the Android app the splash leaves only when Fitty's first picture on Home is really finished (2027-01-02: it kept the graphics chip
 * 0.3-0.4 s right as the splash left, and Home froze). His real player and worker in Chromium:
 *   1 the preparation (warmLiveFitty) settles after he plays, not before; the splash never waits much past its limit for him
 *   2 with no Fitty on the page nothing is waited for
 *   3 with the questions to the graphics chip left out (riveWorkerShim askLess) he looks the same
 *   CONTROL: everywhere else (website, iPhone) it settles before he plays, as before.
 */
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { harnessDeps, warmPage } from './vite-warm.mjs';
const PORT = 5418;
const HARNESS = `
import React from 'react'; import { createRoot } from 'react-dom/client';
import { RiveAsset, warmLiveFitty } from '/src/components/fitty/celebrate/rive/RiveAsset.tsx';
const h = React.createElement; const at = window.__at = {};
warmLiveFitty().then(() => { at.ready = performance.now(); document.getElementById('ff-splash').remove(); }, (e) => { at.failed = String(e); });
if (!/nofitty/.test(location.search)) createRoot(document.getElementById('root')).render(h('div', { style: { position: 'relative', width: 300, height: 488, background: '#000' } },
  h(RiveAsset, { name: 'fitty_live', alignBottom: true, timeoutMs: 60000, fallback: null, onPlaying: () => { at.playing = performance.now(); }, onFail: () => { at.fail = true; }, style: { position: 'absolute', inset: 0 } })));
`;
const HTML = '<!DOCTYPE html><html data-theme="dark"><body style="margin:0;background:#000"><div id="root"></div><div id="ff-splash"></div><script type="module" src="/@id/virtual:firstplay"></script></body></html>';
let swapped = false;
const vite = await createViteServer({
  server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), cacheDir: join(tmpdir(), 'fitflow-firstplay-vite'),
  plugins: [{
    name: 'first-play-proof', enforce: 'pre',
    resolveId: (s) => (s === 'virtual:firstplay' ? '\0firstplay' : null),
    load: (id) => (id === '\0firstplay' ? HARNESS : null),
    transform(code, id) {
      if (!id.split('?')[0].replace(/\\/g, '/').endsWith('/rive/WorkerPlayer.tsx')) return null;
      const now = "Capacitor.getPlatform() === 'android'"; if (!code.includes(now)) throw new Error('the platform question is not in the source');
      swapped = true; return code.replace(now, "/android/.test(location.search)");
    },
    configureServer(s) { s.middlewares.use(async (q, r, next) => { if (!q.url?.startsWith('/firstplay.html')) return next(); r.setHeader('Content-Type', 'text/html'); r.end(await s.transformIndexHtml(q.url, HTML)); }); },
  }],
});
await vite.listen();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const url = `http://127.0.0.1:${PORT}/firstplay.html`;
let pass = 0, fail = 0;
const check = (name, ok, more = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${more ? ` (${more})` : ''}`); if (ok) pass += 1; else fail += 1; };
const ANDROID = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const run = async (query, userAgent) => {
  const ctx = await browser.newContext({ viewport: { width: 300, height: 488 }, ...(userAgent ? { userAgent } : {}) }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${url}?${query}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction((none) => (window.__at?.ready || window.__at?.failed) && (none || window.__at.playing || window.__at.fail), /nofitty/.test(query), { timeout: 60000 });
  const at = await page.evaluate(() => ({ ...window.__at }));
  let seen = null;
  if (!/nofitty/.test(query)) {
    await page.waitForTimeout(1500);
    const png = (await page.screenshot()).toString('base64');
    seen = await page.evaluate(async (b) => { const i = new Image(); i.src = `data:image/png;base64,${b}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0, sum = 0; for (let k = 0; k < d.length; k += 4) { const v = d[k] + d[k + 1] + d[k + 2]; sum += v; if (v > 60) n += 1; } return { lit: n, sum }; }, png);
  }
  await ctx.close(); return { ...at, seen, errors };
};
await warmPage(browser, url);
const app = await run('android', ANDROID);
const web = await run('web');
const none = await run('android&nofitty', ANDROID);
const gap = (r) => Math.round(r.ready - r.playing);
check('the platform question was found in the source', swapped);
check('Android app: ready only once he plays', !app.fail && gap(app) >= 0, `${gap(app)} ms after`);
check('CONTROL elsewhere it is ready before he plays', !web.fail && gap(web) < 0, `${gap(web)} ms`);
check('with no Fitty on the page it still gets ready', !!none.ready && !none.failed);
const off = (a, b) => Math.abs(a - b) / b;
check('with fewer questions to the chip he looks the same', web.seen.lit > 5000 && off(app.seen.lit, web.seen.lit) < 0.12 && off(app.seen.sum, web.seen.sum) < 0.12, JSON.stringify([app.seen, web.seen]));
check('no errors on the page', [app, web, none].every((r) => !r.errors.length && !r.failed), [app, web, none].flatMap((r) => r.errors).join(' | ').slice(0, 200));
await browser.close(); await vite.close();
console.log(`${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
