/**
 * One parsed fitty_live.riv for the whole session (RivePlayer parseOnce): Home, the warm and the win screens share it.
 *   1. Home's Fitty and then the warm parse the file ONCE (it is 14 MB: each parse froze the phone for 0.4-0.7 s).
 *   2. Two Fittys on the one file are still two: a move, and a lens number, on one never reach the other.
 *   3. One leaving the page does not take the file from the other.
 * Run twice: on his own thread (riveWorker.ts, what phones use) and with the fallback player on the page (no OffscreenCanvas).
 * CONTROLS: a thread that does not keep the file, and the old player (the bytes handed to the runtime), must each fail 1.   node scripts/riveshared-proof.mjs
 */
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';

const PORT = Number(process.env.PORT || 5467);
let ok = 0; let bad = 0;
const check = (name, pass, detail = '') => { if (pass) ok += 1; else bad += 1; console.log(`  ${pass ? '\x1b[32mPASS' : '\x1b[31mFAIL'}\x1b[0m ${name}${detail ? ` \x1b[2m(${detail})\x1b[0m` : ''}`); };

const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { RiveFile } from '@rive-app/react-canvas';
import { RiveAsset, warmRive } from '/src/components/fitty/celebrate/rive/RiveAsset.tsx';
window.__parses = 0;
const init = RiveFile.prototype.initData;
RiveFile.prototype.initData = function (...a) { window.__parses += 1; return init.apply(this, a); };
const h = React.createElement;
const refs = (window.__refs = {});
const roots = {};
window.__up = {};
window.__add = (id) => { const el = document.createElement('div'); el.id = id; el.style.cssText = 'position:relative;width:300px;height:480px;background:#000;display:inline-block'; document.body.appendChild(el);
  roots[id] = createRoot(el); roots[id].render(h(RiveAsset, { name: 'fitty_live', fallback: null, alignBottom: true, ref: (r) => { refs[id] = r; }, onPlaying: () => { window.__up[id] = true; }, style: { width: 300, height: 480 } })); };
window.__drop = (id) => { roots[id].unmount(); document.getElementById(id).remove(); };
window.__warm = () => warmRive();
window.__ready = true;
`;
const HTML = `<!DOCTYPE html><html data-theme="dark"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head><body style="background:#000;margin:0"><script type="module" src="/@id/virtual:rs-harness"></script></body></html>`;

let control = false; let controlHit = false;
let threadControl = false; let threadHit = false;
const plugin = {
  name: 'riveshared-proof',
  enforce: 'pre',
  resolveId: (id) => (id === 'virtual:rs-harness' ? '\0rs-harness' : null),
  load: (id) => (id === '\0rs-harness' ? HARNESS : null),
  transform(code, id) {
    if (threadControl && /rive[\\/]riveWorker\.ts$/.test(id.split('?')[0])) {
      const src = code.replace(/\r\n/g, '\n').replace('files.set(key, p);', '');
      threadHit = !src.includes('files.set(key, p);');
      return src;
    }
    if (!control || !/rive[\\/]RivePlayer\.tsx$/.test(id.split('?')[0])) return null;
    const src = code.replace(/\r\n/g, '\n').replace('useRive(!go || !shared ? null : {\n    riveFile: shared,', 'useRive(!go ? null : {\n    buffer,').replace('void parseOnce(buffer).then((file) => {\n      if (gone)', 'void Promise.resolve(null as RiveFile | null).then((file) => {\n      if (gone || !file)');
    controlHit = src.includes('useRive(!go ? null : {\n    buffer,') && src.includes('gone || !file');
    return src;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/rs-harness.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};
const vite = await createViteServer({ cacheDir: `node_modules/.vite-riveshared-${PORT}`, server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin] });
await vite.listen();
const url = `http://127.0.0.1:${PORT}/rs-harness.html`;
const browser = await chromium.launch({ headless: true });
await warmPage(browser, url);

const open = async (thread) => {
  const page = await (await browser.newContext({ viewport: { width: 700, height: 520 }, deviceScaleFactor: 1 })).newPage();
  if (!thread) await page.addInitScript(() => { delete window.OffscreenCanvas; });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  return { page, errors };
};
const add = async (page, id) => { await page.evaluate((i) => window.__add(i), id); await page.waitForFunction((i) => window.__up[i] === true, id, { timeout: 60000 }); };
/** The highest lit row of each Fitty's canvas over `ms` (0 top): a jump lifts it, standing does not. */
const topOver = (page, ms) => page.evaluate(async (t) => {
  const small = document.createElement('canvas'); small.width = 75; small.height = 120;
  const x = small.getContext('2d', { willReadFrequently: true });
  const min = {}; const end = performance.now() + t;
  while (performance.now() < end) {
    for (const id of ['a', 'b']) {
      const c = document.querySelector(`#${id} canvas`); if (!c) continue;
      x.clearRect(0, 0, 75, 120); x.drawImage(c, 0, 0, 75, 120);
      const d = x.getImageData(20, 0, 35, 120).data;
      // the head: a row where at least 8 of the 35 middle columns are drawn solid (single shards are not)
      for (let y = 0; y < 120; y += 1) { let n = 0; for (let k = 0; k < 35; k += 1) if (d[(y * 35 + k) * 4 + 3] > 200) n += 1; if (n >= 8) { min[id] = Math.min(min[id] ?? 999, y); break; } }
    }
    await new Promise((r) => requestAnimationFrame(r));
  }
  return min;
}, ms);

const parsesOf = (page, thread) => (thread ? page.workers()[0].evaluate(() => self.__ffParses) : page.evaluate(() => window.__parses));
try {
  for (const thread of [true, false]) {
    console.log(thread ? '\nhis own thread' : '\nthe fallback on the page');
    const { page, errors } = await open(thread);
    await add(page, 'a');
    const where = await page.evaluate(() => [document.querySelectorAll('[data-rive-thread="worker"] canvas').length, window.__parses]);
    check(thread ? 'he is drawn on his own thread, the page parses nothing' : 'he is drawn on the page', thread ? where[0] === 1 && where[1] === 0 : where[0] === 0 && where[1] === 1, `worker canvases ${where[0]}, page parses ${where[1]}`);
    await page.evaluate(() => window.__warm());
    await page.waitForFunction(() => performance.getEntriesByName('fitty-rive-warm').length > 0, null, { timeout: 60000 });
    const n = await parsesOf(page, thread);
    check('Home\'s Fitty, then the warm: the file is parsed once', n === 1, `${n} parse(s)`);
    await add(page, 'b');
    const n2 = await parsesOf(page, thread);
    check('a win screen\'s Fitty beside Home\'s: still one parse', n2 === 1, `${n2} parse(s)`);

    const still = await topOver(page, 1500);
    await page.evaluate(() => window.__refs.a.fire('react-workout'));
    const one = await topOver(page, 3500);
    check('a move fired on one lifts that one', still.a - one.a >= 4, `top row ${still.a} -> ${one.a} of 120`);
    check('... and the other one stands still', Math.abs(still.b - one.b) <= 2, `top row ${still.b} -> ${one.b}`);
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.__refs.b.fire('react-workout'));
    const two = await topOver(page, 3500);
    check('CONTROL: the same reading sees the other one move when it is fired there', still.b - two.b >= 4, `top row ${still.b} -> ${two.b}`);
    await page.waitForTimeout(2500);

    // the lens number: 1 paints the lenses the key blue
    await page.evaluate(() => window.__refs.a.setNumber('lens', 1));
    await page.waitForTimeout(400);
    const blue = await page.evaluate(() => Object.fromEntries(['a', 'b'].map((id) => {
      const c = document.querySelector(`#${id} canvas`); const s = document.createElement('canvas'); s.width = c.width; s.height = c.height;
      const x = s.getContext('2d'); x.drawImage(c, 0, 0); const d = x.getImageData(0, 0, s.width, s.height).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i + 2] > 180 && d[i] < 60 && d[i + 1] < 60) n += 1; return [id, n];
    })));
    check('a lens number set on one shows on that one only', blue.a > 20 && blue.b === 0, `key-blue pixels ${blue.a} and ${blue.b}`);

    await page.evaluate(() => window.__drop('b'));
    await page.waitForTimeout(600);
    const calm = await topOver(page, 800);
    await page.evaluate(() => window.__refs.a.fire('react-workout'));
    const after = await topOver(page, 3500);
    check('the win\'s Fitty gone, Home\'s still moves', calm.a - after.a >= 4, `top row ${calm.a} -> ${after.a}`);
    await add(page, 'b');
    check('a later one opens on the same file', (await parsesOf(page, thread)) === 1);
    check('no page errors', errors.length === 0, errors.join(' | '));
    await page.context().close();
  }
  threadControl = true; vite.moduleGraph.invalidateAll();
  {
    const { page } = await open(true);
    await add(page, 'a');
    await page.evaluate(() => window.__warm());
    await page.waitForFunction(() => performance.getEntriesByName('fitty-rive-warm').length > 0, null, { timeout: 60000 });
    const n = await parsesOf(page, true);
    check('CONTROL: a thread that does not keep the file parses it twice', threadHit && n === 2, threadHit ? `${n} parse(s)` : 'control did not apply');
    await page.context().close();
  }
  threadControl = false; control = true; vite.moduleGraph.invalidateAll();
  {
    const { page } = await open(false);
    await add(page, 'a');
    await page.evaluate(() => window.__warm());
    await page.waitForFunction(() => performance.getEntriesByName('fitty-rive-warm').length > 0, null, { timeout: 60000 });
    const n = await page.evaluate(() => window.__parses);
    check('CONTROL: the old player (bytes to the runtime) parses it twice', controlHit && n === 2, controlHit ? `${n} parse(s)` : 'control did not apply');
  }
} catch (e) { check('the proof ran to the end', false, String(e?.stack ?? e).slice(0, 400)); } finally {
  await browser.close().catch(() => {}); await vite.close().catch(() => {});
}
console.log(`${bad ? '\x1b[31m' : '\x1b[32m'}${ok}/${ok + bad} passed\x1b[0m`);
process.exit(bad ? 1 : 0);
