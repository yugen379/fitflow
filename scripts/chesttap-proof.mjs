/**
 * A chest opens only when the person opens it (owner, 2027-01-01: "I didn't click the open button, it just opened").
 * Runs the real reward screens on the built demo page (npx vite build --config zz-preview/vite.all.mjs).
 *   node scripts/chesttap-proof.mjs [page dir] [picture dir]        WEBKIT=1 for Safari's engine
 */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { chromium, webkit, devices } from 'playwright';
const root = path.resolve(process.argv[2] ?? 'build/all'), shots = process.argv[3]; if (shots) fs.mkdirSync(shots, { recursive: true });
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404).end(); return; }
  const size = fs.statSync(f).size, m = /bytes=(\d*)-(\d*)/.exec(q.headers.range || ''), h = { 'content-type': TYPE[path.extname(f)] ?? 'application/octet-stream', 'accept-ranges': 'bytes' };
  if (m) { const s = +m[1] || 0, e = m[2] ? +m[2] : size - 1; r.writeHead(206, { ...h, 'content-range': `bytes ${s}-${e}/${size}`, 'content-length': e - s + 1 }); fs.createReadStream(f, { start: s, end: e }).pipe(r); }
  else { r.writeHead(200, { ...h, 'content-length': size }); fs.createReadStream(f).pipe(r); }
}).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
const URL_ = `http://127.0.0.1:${server.address().port}/zz-preview/qa/all.html`;
setTimeout(() => { console.log('FAIL out of time (150 s)'); process.exit(1); }, 150000).unref();
let pass = 0, fail = 0; const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${n}  ${d}`); };
const browser = await (process.env.WEBKIT ? webkit : chromium).launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const open = async () => { const c = await browser.newContext({ ...devices['iPhone 14 Plus'], defaultBrowserType: undefined }); const p = await c.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); await p.goto(URL_); await p.waitForSelector('[data-testid="all-menu"]'); await sleep(1500); return p; };
const pic = async (p, n) => { if (shots) await p.screenshot({ path: path.join(shots, `${n}.png`) }).catch(() => {}); };
const cta = (p) => p.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="fitty-victory"] button, [data-testid="grand-finale"] button')].filter((x) => /slab/.test(x.className) && x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden' && !x.disabled); const x = b.at(-1); if (!x) return null; const r = x.getBoundingClientRect(); return { t: x.innerText.trim().replace(/\s+/g, ' '), x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
const has = (p, s) => p.evaluate((q) => !!document.querySelector(q), s);
/** Presses the screens' own buttons until `sel` is up. */
const until = async (p, sel, ms = 45000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await has(p, sel)) return true; const c = await cta(p); if (c) await p.touchscreen.tap(c.x, c.y); await sleep(350); } return false; };
const quest = (p) => p.evaluate(() => { const q = document.querySelector('[data-testid="win-quest-chest"]'); return q ? { open: q.getAttribute('data-open'), rattle: q.getAttribute('data-rattle'), all: q.outerHTML.slice(0, 260) } : null; });

const questRun = async () => {
  const p = await open();
  await p.getByText('Finish a workout').tap(); check('the workout win reaches its chest', await until(p, '[data-testid="win-quest-chest"]'));
  await sleep(2500); await pic(p, '1-quest-closed'); const before = await quest(p), c0 = await cta(p);
  await p.touchscreen.tap(30, 420); await sleep(6000); // a touch beside it, then nothing at all
  const after = await quest(p), c1 = await cta(p); await pic(p, '2-quest-after-9s');
  check('9 s and a touch beside it: the chest is still shut', !!after && after.open !== 'true', JSON.stringify({ before: before?.open, after: after?.open, all: after?.open == null ? after?.all : '' }));
  check('its button says to tap, not Continue', /tap/i.test(c1?.t ?? '') && !/continue/i.test(c1?.t ?? ''), `"${c0?.t}" -> "${c1?.t}"`);
  let taps = 0, opened = null; const words = [];
  for (; taps < 6 && !opened;) { const c = await cta(p); if (c) { words.push(c.t); await p.touchscreen.tap(c.x, c.y); taps += 1; } for (let i = 0; i < 12 && !opened; i += 1) { await sleep(100); if ((await quest(p))?.open === 'true') opened = taps; } }
  await sleep(1500); await pic(p, '3-quest-open');
  check('it opens on the 4th tap: three chances to upgrade, then open', opened === 4, `taps ${opened}: ${words.join(' | ')}`);
  check('no page errors', p.errs.length === 0, p.errs[0] ?? ''); await p.context().close();
};
const grandRun = async () => {
  const p = await open();
  await p.getByText('Finish all three').tap(); check('the third mission reaches the Grand Chest', await until(p, '[data-testid="grand-chest"]', 70000));
  const phase = () => p.evaluate(() => document.querySelector('[data-testid="grand-chest"]')?.getAttribute('data-phase'));
  await sleep(2500); await pic(p, '4-grand-closed'); await p.touchscreen.tap(30, 420); await sleep(5000);
  const ph = await phase(), c = await cta(p); await pic(p, '5-grand-after-7s');
  check('7 s and a touch beside it: the Grand Chest is still shut', ph === 'ready', String(ph));
  check('its button says "Tap to open!", not CLAIM REWARDS', /tap to open/i.test(c?.t ?? ''), c?.t);
  if (process.argv.includes('--chest')) { const b = await p.locator('[data-testid="grand-chest-tap"]').boundingBox(); await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); } else if (c) await p.touchscreen.tap(c.x, c.y);
  let got = null; for (let i = 0; i < 60 && !got; i += 1) { await sleep(100); const x = await phase(); if (/open|hover/.test(x ?? '')) got = x; }
  await sleep(1500); await pic(p, '6-grand-open'); const c2 = await cta(p);
  check('one tap on the button opens it, and only then CLAIM REWARDS', !!got && /claim rewards/i.test(c2?.t ?? ''), `${got} "${c2?.t}"`);
  if (c2) await p.touchscreen.tap(c2.x, c2.y); await sleep(2600);
  check('CLAIM REWARDS moves on', !(await has(p, '[data-testid="grand-chest"]')), ''); await pic(p, '7-after-claim');
  check('no page errors', p.errs.length === 0, p.errs[0] ?? ''); await p.context().close();
};
const only = process.argv.find((x) => x.startsWith('--only='))?.slice(7);
try { if (only !== 'grand') await questRun(); if (only !== 'quest') await grandRun(); } finally { await browser.close(); server.close(); }
console.log(`${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
