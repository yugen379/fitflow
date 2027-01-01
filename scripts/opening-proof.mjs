/**
 * The opening film and the default look, on a BUILT app in Safari's engine and in Chromium.
 * Owner, 2027-01-01: he must fit the screen, play at real speed and smoothly; dark is the default.
 * Run: node scripts/opening-proof.mjs <folder of a build or address>   (default: dist)
 */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { chromium, webkit } from 'playwright';
setTimeout(() => { console.log('FAIL  out of time'); process.exit(1); }, 110000).unref();
const from = process.argv[2] ?? 'dist'; const SHOTS = process.env.SHOTS;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mp4': 'video/mp4', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.json': 'application/json' };
let base = from, server;
if (!/^http/.test(from)) {
  server = http.createServer((q, r) => {
    let f = path.join(from, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(from, 'index.html');
    const all = fs.readFileSync(f), m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''), type = TYPES[path.extname(f)] ?? 'application/octet-stream';
    if (!m) { r.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': all.length }); return r.end(all); }
    const a = +m[1], b = m[2] ? +m[2] : all.length - 1; r.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${b}/${all.length}`, 'content-length': b - a + 1 }); r.end(all.subarray(a, b + 1));
  }).listen(5411, '127.0.0.1'); base = 'http://127.0.0.1:5411';
}
let bad = 0; const ok = (name, yes, extra = '') => { if (!yes) bad += 1; console.log(`${yes ? 'PASS' : 'FAIL'}  ${name}${extra ? `\n      ${extra}` : ''}`); };
const WATCH = `(() => { try { localStorage.setItem('ff_stickers','off'); } catch {} window.__f = []; window.__life = {};
  const t0 = performance.now(); const tick = () => { const i = document.querySelector('[data-testid=fitty-intro]'), v = i && i.querySelector('video'), n = performance.now() - t0;
    if (i) { window.__life.from ??= n; window.__life.to = n; if (i.querySelector('[data-testid=fitty-speech-pill]')) window.__life.line ??= v.currentTime;
      if (+getComputedStyle(i).opacity < 0.9) window.__life.fade ??= n;
      if (v && v.currentTime > 0) { window.__f.push([n, v.currentTime, v.playbackRate]); window.__dur = v.duration; const q = v.getVideoPlaybackQuality && v.getVideoPlaybackQuality(); window.__q = q && [q.droppedVideoFrames, q.totalVideoFrames];
        const r = v.getBoundingClientRect(), s = Math.min(r.width / v.videoWidth, r.height / v.videoHeight); window.__fit = { box: [r.left, r.top, r.width, r.height], shown: [v.videoWidth * s, v.videoHeight * s], how: getComputedStyle(v).objectFit, screen: [innerWidth, innerHeight] }; } }
    requestAnimationFrame(tick); }; requestAnimationFrame(tick); })()`;
const speed = (f) => { const a = f.find((x) => x[1] > 0.5), b = [...f].reverse().find((x) => x[1] < 5.6); return (b[1] - a[1]) / ((b[0] - a[0]) / 1000); };
for (const [name, type] of [['webkit', webkit], ['chromium', chromium]]) {
  const browser = await type.launch();
  const open = async (init, scheme = 'light', size = { width: 390, height: 844 }) => { const c = await browser.newContext({ viewport: size, colorScheme: scheme }); const p = await c.newPage(); if (init) await p.addInitScript(init); return p; };
  const look = (p) => p.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor].join(' '));
  const p = await open(WATCH); await p.goto(base + '/');
  await p.waitForFunction(() => window.__f.some((x) => x[1] > 5.7), null, { timeout: 25000 }).catch(() => {});
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/opening_${name}.png` });
  await p.waitForFunction(() => !document.querySelector('[data-testid=fitty-intro]'), null, { timeout: 8000 }).catch(() => {});
  const r = await p.evaluate(() => ({ f: window.__f, life: window.__life, dur: window.__dur, q: window.__q, fit: window.__fit, gone: !document.querySelector('[data-testid=fitty-intro]') }));
  const s = r.f.length ? speed(r.f) : 0, last = r.f.at(-1)?.[1] ?? 0;
  ok(`${name}: the film plays at its real speed`, Math.abs(s - 1) < 0.04 && r.f.every((x) => x[2] === 1), `${s.toFixed(3)}x over ${r.dur} s, drawn/dropped ${JSON.stringify(r.q)}`);
  ok(`${name}: it plays to its end, then fades into the app`, last > r.dur - 0.1 && r.life.fade > 0 && r.gone, `last picture at ${last.toFixed(2)} s, on the screen ${Math.round(r.life.to - r.life.from)} ms, his line from ${r.life.line?.toFixed(2)} s`);
  const [l, t, w, h] = r.fit?.box ?? []; ok(`${name}: all of him fits, as wide as the screen`, r.fit?.how === 'contain' && l === 0 && t === 0 && w === 390 && h === 844 && Math.abs(r.fit.shown[0] - 390) < 1 && r.fit.shown[1] <= 844, JSON.stringify(r.fit));
  const gaps = r.f.slice(1).map((x, i) => x[0] - r.f[i][0]); console.log(`      longest time without a new screen: ${Math.round(Math.max(...gaps))} ms (this laptop)`);
  ok(`${name}: dark by default on a phone set to light`, /^dark rgb\(4, 6, 10\)/.test(await look(p)), await look(p));
  await p.close();
  const c = await open(`try { localStorage.setItem('ff-theme','system') } catch {}`); await c.goto(base + '/'); await c.waitForTimeout(1500); ok(`${name}: CONTROL: who chose "follow the phone" still gets light`, /^light/.test(await look(c)), await look(c)); await c.close();
  const k = await open(WATCH); await k.goto(base + '/'); await k.waitForFunction(() => window.__f.length > 20, null, { timeout: 15000 }).catch(() => {});
  const fast = await k.evaluate(async () => { const v = document.querySelector('[data-testid=fitty-intro] video'); v.playbackRate = 2; const a = [performance.now(), v.currentTime]; await new Promise((z) => setTimeout(z, 1500)); return (v.currentTime - a[1]) / ((performance.now() - a[0]) / 1000); });
  ok(`${name}: CONTROL: a film played at double speed is noticed`, fast > 1.3, `${fast.toFixed(2)}x`);
  await k.getByTestId('fitty-skip-btn').click(); await k.waitForTimeout(300); ok(`${name}: a tap skips it at once`, await k.locator('[data-testid=fitty-intro]').count() === 0); await k.close();
  await browser.close();
}
server?.close(); console.log(bad ? `\n${bad} FAILED` : '\nALL PASSED'); process.exit(bad ? 1 : 0);
