/**
 * The BUILT riveWorker chunk (dist/assets) draws him: the page shims come before the runtime, the hidden-canvas room is in it, and
 * no other file still waits to be found. The dev-server proofs never see this bundle.   npm run build, then node scripts/riveworker-dist-proof.mjs
 * CONTROL: the same chunk asked for a file that is not there must report a failure and draw nothing.
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { chromium } from 'playwright';
let ok = 0; let bad = 0;
const check = (n, pass, d = '') => { if (pass) ok += 1; else bad += 1; console.log(`  ${pass ? 'PASS' : 'FAIL'} ${n}${d ? ` (${d})` : ''}`); };
const DIST = process.env.DIST || 'dist'; const chunk = readdirSync(join(DIST, 'assets')).filter((f) => /^riveWorker-.*\.js$/.test(f));
check('one worker chunk in dist/assets', chunk.length === 1, chunk.join(', '));
check('it has the hidden-canvas room', readFileSync(join(DIST, 'assets', chunk[0]), 'utf8').includes('__ffRoom|0'));
const TYPE = { '.js': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html' };
const srv = createServer((q, r) => {
  const p = q.url.split('?')[0]; if (p === '/t.html') { r.setHeader('content-type', 'text/html'); r.end('<body style="margin:0;background:#000">'); return; }
  const f = join(DIST, p); if (!existsSync(f) || p.includes('..')) { r.statusCode = 404; r.end(); return; }
  r.setHeader('content-type', TYPE[extname(f)] ?? 'application/octet-stream'); r.end(readFileSync(f));
}).listen(5495, '127.0.0.1');
const browser = await chromium.launch(process.env.CHANNEL ? { channel: process.env.CHANNEL } : {}); const page = await browser.newPage(); await page.goto('http://127.0.0.1:5495/t.html');
const run = (file) => page.evaluate(async ([js, src]) => {
  const w = new Worker(js, { type: 'module' }); const c = document.createElement('canvas'); c.width = 240; c.height = 390; document.body.append(c); const off = c.transferControlToOffscreen();
  const got = []; const wait = (types, ms) => new Promise((d) => { const t0 = Date.now(); const id = setInterval(() => { if (got.some((m) => types.includes(m.type)) || Date.now() - t0 > ms) { clearInterval(id); d(); } }, 30); });
  w.onmessage = (e) => got.push(e.data); w.onerror = (e) => got.push({ type: 'error', message: e.message });
  const abs = (u) => new URL(u, location.href).href;
  w.postMessage({ type: 'mount', id: 1, canvas: off, wasm: abs('/rive/rive.wasm'), src: abs(src), stateMachine: 'MascotSM', alignBottom: true, numbers: {}, bools: {}, rehearsal: { width: 240, height: 390, blocks: 4, stateMachine: 'MascotSM' } }, [off]);
  await wait(['playing', 'fail', 'error'], 20000);
  const read = () => { const s = document.createElement('canvas'); s.width = 240; s.height = 390; const x = s.getContext('2d'); x.drawImage(c, 0, 0); const d = x.getImageData(0, 0, 240, 390).data; let n = 0; let top = 390; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) { n += 1; top = Math.min(top, Math.floor(i / 4 / 240)); } return { n, top }; };
  await new Promise((d) => setTimeout(d, 300)); const still = read(); w.postMessage({ type: 'op', id: 1, op: { op: 'fire', name: 'celebrate' } });
  let top = 390; for (let i = 0; i < 60; i += 1) { await new Promise((d) => setTimeout(d, 40)); top = Math.min(top, read().top); }
  w.terminate(); return { types: got.map((m) => m.type), why: got.find((m) => m.reason || m.message), still, top };
}, [`/assets/${chunk[0]}`, file]);
const a = await run('/animations/fitty_live.riv');
check('he plays', a.types.includes('playing'), JSON.stringify(a.types) + (a.why ? JSON.stringify(a.why) : ''));
check('his pictures are drawn', a.still.n > 3000, `${a.still.n} painted pixels`);
check('celebrate moves him up', a.still.top - a.top >= 10, `top row ${a.still.top} -> ${a.top} of 390`);
const b = await run('/animations/nobody.riv');
check('CONTROL: a missing file is reported and nothing is drawn', b.types.includes('fail') && !b.types.includes('playing') && b.still.n === 0, JSON.stringify(b.types));
await browser.close(); srv.close(); console.log(`${ok}/${ok + bad} passed`); process.exit(bad ? 1 : 0);
