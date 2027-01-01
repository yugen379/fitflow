#!/usr/bin/env node
// proof:homehero: the bigger Fitty on Home (owner-approved variant A "Hero", 2026-12-18 item 2).
//
// Headless Chrome at the test phone's 411 x 903 CSS px (DPR 2.625), the REAL FittyHomeCard (and FittyLive, FittyHomeTouches,
// XPBar) under a copy of Home's header, in Home's order (header, level bar, Fitty, mission).
//   1 his figure is ~45% of the screen: box height x 0.575 within 404 +- 12 px
//   2 the rows above keep their taps: elementFromPoint at the two header buttons and the level bar returns them, not Fitty
//     CONTROL: the headroom made tappable again (FittyHomeTouches' and FittyLive's pass-through removed) must go red
//   3 his jumps are drawn OVER the rows above, never behind: his box reaches up over the header, is positioned and later in
//     the page, the header has no z-index, and nothing clips his headroom in dark mode
//     CONTROL: the demo's `zIndex: 2` on the header (why the jumps went behind it) must go red
//   4 no card behind him: the empty parts of his box are pure black (#000) on Home's black (CLAUDE.md s5)
//     CONTROL: the old FittyHomeCard (git show 1f02408, the navy bg-surface card) must go red
//   5 every Home element is still there: the streak number and "day streak", the line, the evolve bar and its text, the
//     flame, and a tap on him still pokes (data-clip) and shows the reply line
//   6 Home itself is pure black in dark mode (src/pages/Home.tsx root style), and its header glow ends above his head
//   7 light theme: his headroom is cut (no black slab over the header)
//   8 light theme (lead, 2026-12-18, after the phone showed a black box over 65% of the screen, ~480 device px of empty black
//     over his head and the streak row under the nav): at rest his black stage is his idle figure + at most 40 px, it starts
//     under the level bar, and the streak row ends above the nav (411 x 903 and the phone's own 360 x 734)
//     CONTROL: the layout that shipped in vc47 (git 9c63c98, a fixed 0.28 room) must fail the rest-size and nav checks
//   9 the camera pull-back: every move (all versions, the third at every tier, and the poke) keeps his highest point
//     under the top of Home's header (dark: fully on screen) and inside his black stage (light), sampled every frame, and the camera eases back
//     CONTROL: no pull-back must fail
//
//   node scripts/home-hero-proof.mjs [--shots <dir>]

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';
import sharp from 'sharp';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let passCount = 0, failCount = 0;
const check = (name, cond, detail = '') => {
  if (cond) passCount += 1; else failCount += 1;
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const control = (name, checkFailed, detail = '') => check(`CONTROL ${name}: the check goes red on the bad build`, checkFailed, detail);
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const SHOTS = arg('--shots');
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const OLD_CARD = execFileSync('git', ['show', '1f02408:src/components/fitty/FittyHomeCard.tsx'], { encoding: 'utf8' });
const VC47_CARD = execFileSync('git', ['show', '9c63c98:src/components/fitty/FittyHomeCard.tsx'], { encoding: 'utf8' });

const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { ThemeProvider } from '/src/hooks/useTheme.tsx';
import { FittyHomeCard } from '/src/components/fitty/FittyHomeCard.tsx';
import { XPBar } from '/src/components/XPBar.tsx';
const h = React.createElement;
const q = new URLSearchParams(location.search);
const light = q.get('theme') === 'light';
try { localStorage.setItem('ff_fitty_show', 'off'); localStorage.setItem('ff-theme', light ? 'light' : 'dark'); sessionStorage.setItem('ff_fitty_rest', '1'); } catch {}
const header = h('header', { className: 'flex justify-between items-center pt-2 pb-3', style: q.get('z') ? { position: 'relative', zIndex: 2 } : undefined },
  h('div', null, h('p', { className: 'text-xs text-text-dim' }, 'Good evening'), h('h1', { className: 'font-display text-xl font-bold text-white' }, 'Athlete')),
  h('div', { className: 'flex items-center gap-2' },
    h('button', { id: 'theme-btn', type: 'button', className: 'h-12 w-12 rounded-[10px] border border-white/[0.08]', onClick: () => { window.__themeTaps = (window.__themeTaps || 0) + 1; } }, 'T'),
    h('button', { id: 'bell-btn', type: 'button', className: 'h-12 w-12 rounded-[10px] border border-white/[0.08]' }, 'B')));
createRoot(document.getElementById('root')).render(h(ThemeProvider, null,
  h('div', { className: 'pb-24 pt-4 px-4 space-y-6 bg-bg overflow-x-hidden relative', style: light ? undefined : { background: '#000000' } },
    h('div', { className: 'relative space-y-6' },
      header,
      h('div', { id: 'xp' }, h(XPBar, { points: 18228 })),
      h(FittyHomeCard, { streak: Number(q.get('streak') || 5), input: { recoveryScore: 82, workoutsToday: 1, sleepHours: 8, steps: 9000, waterMl: 2000 }, activeToday: true }),
      h('section', { id: 'mission', style: { height: 600 } }, 'Today’s mission')))));
window.__ready = true;
`;
const HTML = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><link rel="icon" href="data:," /></head>
<body style="margin:0"><div id="root"></div><script type="module" src="/@id/virtual:hero-harness"></script></body></html>`;
/** The pull-back lines taken out (each must be there, or the control would run the good build). */
const noPull = (code) => ['    pullBack(beats, REACT_MS);', "    pullBack('hype', FLEX_MS, FAST_CAMERA_IN_MS);"].reduce((c, l) => { if (!c.includes(l)) throw new Error(`nopull: not in FittyLive: ${l}`); return c.replace(l, ''); }, code);
// the rig before q_hyb10: it rises higher, so without a pull-back it does leave the top of Home (q_hyb10 fits by itself in dark mode)
const OLD_RIG = execFileSync('git', ['cat-file', 'blob', '5756ac71d97a9d77e9e63d2c59bad3c06a869e3f'], { maxBuffer: 64 * 1024 * 1024 });
let mode = 'new';
const norm = (id) => id.split('?')[0].replace(/\\/g, '/');
const plugin = {
  name: 'home-hero-proof', enforce: 'pre',
  resolveId(s) { return s === 'virtual:hero-harness' ? '\0hero' : null; },
  load(id) {
    if (id === '\0hero') return HARNESS;
    if (mode === 'oldcard' && norm(id).endsWith('/components/fitty/FittyHomeCard.tsx')) return OLD_CARD;
    if (mode === 'vc47' && norm(id).endsWith('/components/fitty/FittyHomeCard.tsx')) return VC47_CARD;
    return null;
  },
  transform(code, id) {
    const p = norm(id);
    // no camera pull-back: the moves play at full size
    if (mode === 'nopull' || mode === 'nopulloldrig') return p.endsWith('/components/fitty/FittyLive.tsx') ? noPull(code) : null;
    if (mode !== 'tappable') return null;
    if (p.endsWith('/components/fitty/FittyHomeTouches.tsx')) return code.replace("pointerEvents: hitTop ? 'none' : undefined", "pointerEvents: 'auto'");
    if (p.endsWith('/components/fitty/FittyLive.tsx')) return code.replace("pointerEvents: hitTop != null ? 'none' : undefined", "pointerEvents: 'auto'");
    return null;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (mode === 'nopulloldrig' && /\/animations\/fitty_live\.riv(\?|$)/.test(req.url || '')) { res.setHeader('Content-Type', 'application/octet-stream'); res.end(OLD_RIG); return; }
      if (!req.url?.startsWith('/hero.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};
const PORT = Number(process.env.PROOF_PORT || 5231);
const vite = await createViteServer({ server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin],
  cacheDir: join(tmpdir(), `fitflow-hero-vite-${PORT}`) });
await vite.listen();
let browser;
for (const channel of ['chrome', 'msedge', undefined]) {
  try { browser = await chromium.launch(channel ? { channel, headless: true } : { headless: true }); break; } catch { /* next */ }
}
if (!browser) throw new Error('no browser');
await warmPage(browser, `http://127.0.0.1:${PORT}/hero.html`);
console.log(`${C.b}proof:homehero${C.x} ${C.d}(411 x 903 @2.625)${C.x}`);
const open = async (m = 'new', query = '', vp = { width: 411, height: 903, dpr: 2.625 }) => {
  mode = m;
  vite.moduleGraph.invalidateAll();
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr, colorScheme: 'dark' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${PORT}/hero.html?${query}`, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid="fitty-home-card"]', { timeout: 60000 });
  await page.waitForSelector('[data-testid="fitty-home-card"] [data-rive="playing"], [data-testid="fitty-video"]', { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1200);
  return { page, errors, close: () => ctx.close() };
};
const hits = (page) => page.evaluate(() => {
  const at = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!el && (el === document.querySelector(sel) || document.querySelector(sel).contains(el)); };
  const r = document.querySelector('#theme-btn').getBoundingClientRect();
  const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  const who = el ? `${el.tagName.toLowerCase()}${el.dataset.testid ? `[${el.dataset.testid}]` : ''}${el.getAttribute('data-touch-layer') ? `[layer ${el.getAttribute('data-touch-layer')}]` : ''}.${String(el.className).slice(0, 40)}` : 'none';
  return { theme: at('#theme-btn'), bell: at('#bell-btn'), xp: at('#xp'), who };
});
const layering = (page) => page.evaluate(() => {
  const header = document.querySelector('header');
  const touches = document.querySelector('[data-testid="fitty-touches"]');
  const box = touches.parentElement.parentElement; // the hero box (margin-top: -tuck)
  const hz = getComputedStyle(header).zIndex, hp = getComputedStyle(header).position;
  const tb = touches.getBoundingClientRect(), hb = header.getBoundingClientRect();
  const later = !!(header.compareDocumentPosition(touches) & Node.DOCUMENT_POSITION_FOLLOWING);
  return { hz, hp, overlap: tb.top < hb.bottom, later, clip: getComputedStyle(box).clipPath, boxPos: getComputedStyle(touches).position, top: tb.top, hb: hb.bottom };
});
const overHeader = (l) => l.overlap && l.later && l.boxPos === 'relative' && (l.hz === 'auto' || l.hp === 'static') && (l.clip === 'none' || !l.clip);

// 1-6 dark
{
  const s = await open();
  const { page } = s;
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'hero-dark.png') });
  const g = await page.evaluate(() => { const r = document.querySelector('[data-testid="fitty-touches"]').getBoundingClientRect(); return { h: r.height, top: r.top, w: r.width }; });
  const fig = g.h * 0.575;
  check('his figure is ~45% of the 903 px screen (404 +- 12 px)', Math.abs(fig - 404) <= 12, `figure ${fig.toFixed(0)} px = ${(fig / 903 * 100).toFixed(1)}% (box ${g.w.toFixed(0)} x ${g.h.toFixed(0)})`);
  const hv = await hits(page);
  check('the header buttons and the level bar keep their taps (elementFromPoint)', hv.theme && hv.bell && hv.xp, JSON.stringify(hv));
  await page.click('#theme-btn', { timeout: 5000 }).catch(() => {});
  check('a real click on the header button reaches it', (await page.evaluate(() => window.__themeTaps || 0)) === 1);
  const l = await layering(page);
  check('his jumps are drawn over the rows above (box over the header, later in the page, header with no z-index, no clip)', overHeader(l), JSON.stringify(l));
  // 4: the empty side strips of his box, below his headroom, beside his body
  const box = await page.evaluate(() => { const r = document.querySelector('[data-testid="fitty-touches"]').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const strip = { x: Math.max(0, box.x + 2), y: box.y + box.h * 0.45, width: 18, height: box.h * 0.4 };
  const { data } = await sharp(await page.screenshot({ clip: strip })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const lum = []; for (let i = 0; i < data.length; i += 3) lum.push(Math.max(data[i], data[i + 1], data[i + 2]));
  lum.sort((a, b) => a - b);
  const blackOk = lum[Math.floor(lum.length * 0.5)] === 0 && lum[Math.floor(lum.length * 0.9)] <= 3;
  check('no card behind him: his box\'s empty side is pure #000 (median 0, p90 <= 3)', blackOk, `median ${lum[Math.floor(lum.length * 0.5)]}, p90 ${lum[Math.floor(lum.length * 0.9)]}`);
  // 5
  const inv = await page.evaluate(() => {
    const card = document.querySelector('[data-testid="fitty-home-card"]');
    const txt = card.innerText;
    return { flame: !!card.querySelector('[data-testid="fitty-flame"] [data-lit]'), num: /\b5\b/.test(txt), streak: txt.includes('day streak'), evolve: /to evolve|fully evolved/.test(txt),
      bar: !!card.querySelector('[role="progressbar"]'), line: !!card.querySelector('[aria-live="polite"]')?.textContent, live: !!card.querySelector('[data-testid="fitty-live"]') };
  });
  check('every element is still there (flame, streak number, "day streak", line, evolve bar + text, live Fitty)', Object.values(inv).every(Boolean), JSON.stringify(inv));
  const before = await page.evaluate(() => document.querySelector('[aria-live="polite"]').textContent);
  await page.click('[data-testid="fitty-live"]', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(150);
  const after = await page.evaluate(() => ({ clip: document.querySelector('[data-testid="fitty-live"]').dataset.clip, line: document.querySelector('[aria-live="polite"]').textContent }));
  check('a tap on him still pokes and answers with a reply line', after.clip === 'poke' && after.line !== before, `clip ${after.clip}; line "${before}" -> "${after.line}"`);
  check('no page errors', s.errors.length === 0, s.errors.slice(0, 2).join(' | '));
  await s.close();
}
{
  const s = await open('tappable');
  const hv = await hits(s.page);
  control('rows above keep their taps', !(hv.theme && hv.bell && hv.xp), JSON.stringify(hv));
  await s.close();
}
{
  const s = await open('new', 'z=1');
  const l = await layering(s.page);
  control('jumps over the rows above', !overHeader(l), `header z ${l.hz}`);
  await s.close();
}
{
  const s = await open('oldcard');
  const box = await s.page.evaluate(() => { const r = document.querySelector('[data-testid="fitty-home-card"]').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const { data } = await sharp(await s.page.screenshot({ clip: { x: box.x + box.w - 30, y: box.y + 4, width: 20, height: Math.max(8, box.h - 8) } })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const lum = []; for (let i = 0; i < data.length; i += 3) lum.push(Math.max(data[i], data[i + 1], data[i + 2]));
  lum.sort((a, b) => a - b);
  control('no card behind him', !(lum[Math.floor(lum.length * 0.5)] === 0 && lum[Math.floor(lum.length * 0.9)] <= 3), `old card median ${lum[Math.floor(lum.length * 0.5)]}`);
  await s.close();
}
// 6 Home source
{
  const home = readFileSync('src/pages/Home.tsx', 'utf8');
  check('Home is pure #000 in dark mode and its header glow ends above him', /theme === 'dark' \? \{ background: '#000000' \}/.test(home) && /top-0 h-36 pointer-events-none/.test(home));
}
// 7 light
{
  const s = await open('new', 'theme=light');
  if (SHOTS) await s.page.screenshot({ path: join(SHOTS, 'hero-light.png') });
  const l = await layering(s.page);
  const hv = await hits(s.page);
  check('light theme: his headroom is cut (no black slab over the header) and the header keeps its taps', /inset/.test(l.clip || '') && hv.theme && hv.bell, `clip ${l.clip}`);
  await s.close();
}
// 8 light theme: his black stage fitted to him at rest (his moves stay inside it through the camera pull-back, 9)
const r1 = (n) => Math.round(n * 10) / 10;
/** The visible stage (CSS px): his box with its clip applied (the clip's value now, mid-transition too). */
const stageNow = (page) => page.evaluate(() => {
  const card = document.querySelector('[data-testid="fitty-home-card"]');
  const el = card.firstElementChild;
  const box = el.getBoundingClientRect();
  const m = /inset\(([^)]*)\)/.exec(getComputedStyle(el).clipPath || '');
  let t = 0, b = 0;
  if (m) {
    const v = m[1].split('round')[0].trim().split(/\s+/).map((s) => parseFloat(s) || 0);
    t = v[0]; b = v.length >= 3 ? v[2] : v[0];
  }
  const xp = document.querySelector('#xp').getBoundingClientRect();
  return { cx: box.left + box.width / 2, boxTop: box.top, boxBottom: box.bottom, h: box.height, top: box.top + t, bottom: box.bottom - b,
    xpBottom: xp.bottom, vh: window.innerHeight, state: el.dataset.stage || '', clip: getComputedStyle(el).clipPath };
});
/** Topmost row (CSS px) holding his body in his body column, from y0 down `depth` px; Infinity if none. */
const topRow = async (page, cx, y0, depth) => {
  const top = Math.max(0, Math.ceil(y0));
  const { data, info } = await sharp(await page.screenshot({ clip: { x: cx - 80, y: top, width: 160, height: depth } })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const sc = info.height / depth;
  for (let r = 0; r < info.height; r += 1) {
    // his body: a solid run of bright pixels (>= 20 device px), not a spark or the soft aura
    let run = 0, best = 0;
    for (let c = 0; c < info.width; c += 1) { const i = (r * info.width + c) * 3; run = Math.max(data[i], data[i + 1], data[i + 2]) > 90 ? run + 1 : 0; if (run > best) best = run; }
    if (best >= 20) return top + r / sc;
  }
  return Infinity;
};
const rowGeo = (page) => page.evaluate(() => {
  const flame = document.querySelector('[data-testid="fitty-flame"]');
  const fr = flame.getBoundingClientRect();
  const num = [...flame.querySelectorAll('*')].find((e) => /^\d+$/.test(e.textContent.trim()) && e.children.length === 0);
  const nr = num.getBoundingClientRect();
  const at = document.elementFromPoint(nr.left + nr.width / 2, nr.top + nr.height / 2);
  return { rowTop: fr.top, rowBottom: fr.bottom, numFree: !!at && (at === num || num.contains(at) || at.contains(num)) };
});
/** His soles sit FEET of the box up from its bottom (FittyHomeCard's measured FEET). */
const FEET = 0.037;
/** The phone's nav (FloatingDock): 68 px tall, 16 px over the screen's bottom edge, plus the OPPO's 27 px gesture inset. */
const NAV_TOP = (vh) => vh - 16 - 68 - 27;
/** At rest: the stage's black over his idle figure (head to soles), the streak row against the nav, the stage under the bar. */
const restCheck = async (m, vp) => {
  const s = await open(m, 'theme=light', vp);
  await s.page.waitForTimeout(400);
  const st = await stageNow(s.page);
  let head = Infinity;
  for (let i = 0; i < 4; i += 1) { head = Math.min(head, await topRow(s.page, st.cx, st.top + 2, 420)); await s.page.waitForTimeout(120); }
  const soles = st.boxBottom - FEET * st.h;
  const row = await rowGeo(s.page);
  if (SHOTS) await s.page.screenshot({ path: join(SHOTS, `hero-light-rest-${m}-${vp.width}x${vp.height}.png`) });
  await s.close();
  const over = head - st.top, under = st.bottom - soles;
  return { m, vp: `${vp.width}x${vp.height}@${vp.dpr}`, stageTop: r1(st.top), stageBottom: r1(st.bottom), stageH: r1(st.bottom - st.top), head: r1(head), soles: r1(soles), over: r1(over), under: r1(under),
    slack: r1(over + under), xpBottom: r1(st.xpBottom), rowBottom: r1(row.rowBottom), rowTop: r1(row.rowTop), navTop: NAV_TOP(st.vh), numFree: row.numFree, state: st.state };
};
const restOk = (r) => Number.isFinite(r.head) && r.over >= 4 && r.slack <= 40 && r.stageTop >= r.xpBottom;
const rowAboveNav = (r) => r.rowBottom <= r.navTop && r.rowTop >= r.stageBottom - 0.5 && r.numFree;
// the 411 x 903 screen the lead named, and the test phone's own WebView (CDP on vc47, 2026-12-18: 360 x 734 at dpr 3)
const VIEWPORTS = [{ width: 411, height: 903, dpr: 2.625 }, { width: 360, height: 734, dpr: 3 }];
for (const vp of VIEWPORTS) {
  const r = await restCheck('new', vp);
  check(`light theme at rest (${vp.width} x ${vp.height}): his black stage is his idle figure + at most 40 px, he is not cut, and it starts under the level bar`, restOk(r), JSON.stringify(r));
  check(`light theme at rest (${vp.width} x ${vp.height}): the streak row is under his stage, its number not covered, and it ends above the nav`, rowAboveNav(r), `row ${r.rowTop}-${r.rowBottom} px, nav top ${r.navTop} px, stage bottom ${r.stageBottom} px`);
}
for (const vp of VIEWPORTS) {
  const r = await restCheck('vc47', vp);
  control(`stage fitted to him at rest (vc47 layout, ${vp.width} x ${vp.height})`, !restOk(r), JSON.stringify(r));
  control(`streak row above the nav (vc47 layout, ${vp.width} x ${vp.height})`, !rowAboveNav(r), `row ${r.rowTop}-${r.rowBottom} px, nav top ${r.navTop} px`);
}
// 9 the camera pull-back (lead, 2026-12-18: he must stay fully visible): each move played the way Home plays it (its own win
//   event, every version, and a tap's poke) while his topmost body row is read off the rig canvas every animation frame; it
//   must stay under the top of Home's header in dark mode (he plays in front of the header and the level bar) and inside his black stage in light theme, at the phone's
//   360 x 734 and at 411 x 903; the camera eases back to 1 after each move. CONTROL: no pull-back must fail.
const KINDS = ['workout', 'streak', 'evolve', 'badge'];
/** Version picks: pickVersion(r) gives '' under 1/3, '2' under 2/3, '3' above. */
const PICKS = [0.1, 0.5, 0.9];
/** One move: fired the way Home fires it, sampled every frame; returns his highest point against the limit (css px). */
const playMove = (page, kind, pick) => page.evaluate(async ({ kind, pick }) => {
  const el = [...document.querySelectorAll('[data-testid="fitty-live"]')].find((e) => e.getBoundingClientRect().width > 0);
  const cv = el.querySelector('[data-rive-name="fitty_live"] canvas');
  const W = 180, H = Math.round(W * cv.height / cv.width);
  const g = document.createElement('canvas'); g.width = W; g.height = H; const x = g.getContext('2d', { willReadFrequently: true });
  // a run of bright samples on a small loose piece is a spark of the star's burst, not him (2026-12-25: the bursting star throws sparks over the
  // header while he stands far below it): skipped, by the size LIVE_PEAKS uses (agents_1224/tables/peaks.mjs) times the camera, and reported on its own.
  const SMALL = 160, seen = new Uint8Array(W * H), stack = new Int32Array(W * H);
  const pieceSize = (d, i0) => { let n = 0, sp = 0; stack[sp++] = i0; seen[i0] = 1; while (sp) { const i = stack[--sp]; n += 1; const c = i % W;
    for (const j of [c ? i - 1 : -1, c < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && !seen[j] && d[j * 4 + 3] > 128) { seen[j] = 1; stack[sp++] = j; } } return n; };
  let spark = Infinity, sparkSize = 0;
  const topCss = () => { x.clearRect(0, 0, W, H); x.drawImage(cv, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data; const r0 = cv.getBoundingClientRect(); seen.fill(0);
    for (let r = 0; r < H; r += 1) { let run = 0; for (let c = 0; c < W; c += 1) { const i = (r * W + c) * 4; run = d[i + 3] > 128 && Math.max(d[i], d[i + 1], d[i + 2]) > 90 ? run + 1 : 0;
      if (run >= 4) { const y = r0.top + (r / H) * r0.height; if (seen[r * W + c]) { run = 0; continue; } const n = pieceSize(d, r * W + c); const z = Number(el.dataset.camera || 1); if (n >= SMALL * z * z) return y; spark = Math.min(spark, y); sparkSize = Math.max(sparkSize, n); run = 0; } } } return Infinity; };
  const card = document.querySelector('[data-testid="fitty-home-card"]');
  const stage = card.firstElementChild;
  const m = /inset\(([\d.]+)px/.exec(getComputedStyle(stage).clipPath || '');
  const stageTop = stage.getBoundingClientRect().top + (m ? Number(m[1]) : 0);
  const headerTop = document.querySelector('header').getBoundingClientRect().top;
  const light = !!m;
  const limit = light ? stageTop : headerTop;
  let rest = Infinity; for (let i = 0; i < 4; i += 1) { rest = Math.min(rest, topCss()); await new Promise((r) => requestAnimationFrame(r)); }
  if (kind === 'poke') {
    const hit = el.querySelector('[data-hit="fitty"]').getBoundingClientRect();
    document.elementFromPoint(hit.left + hit.width / 2, hit.top + hit.height / 2)?.click();
  } else {
    const orig = Math.random; Math.random = () => pick; window.setTimeout(() => { Math.random = orig; }, 400);
    window.dispatchEvent(new CustomEvent('fitty:victory', { detail: kind }));
  }
  const len = kind === 'poke' ? 1200 : 5400;
  let peak = Infinity, at = 0, camMin = 1; const t0 = performance.now();
  await new Promise((done) => { const tick = (now) => { const y = topCss(); if (y < peak) { peak = y; at = now - t0; } camMin = Math.min(camMin, Number(el.dataset.camera || 1)); if (now - t0 < len) requestAnimationFrame(tick); else done(); }; requestAnimationFrame(tick); });
  await new Promise((r) => setTimeout(r, 700));
  return { version: kind === 'poke' ? 'poke' : el.dataset.version || '', light, rest: +rest.toFixed(1), peak: +peak.toFixed(1), at: Math.round(at), limit: +limit.toFixed(1), gap: +(peak - limit).toFixed(1), spark: Number.isFinite(spark) && spark < peak ? +(spark - limit).toFixed(1) : null, sparkSize, cam: +camMin.toFixed(3), camEnd: Number(el.dataset.camera || 1) };
}, { kind, pick });
const scanMoves = async (m, vp, theme, { streak = 5, kinds = KINDS, picks = PICKS, poke = true } = {}) => {
  const s = await open(m, `theme=${theme}&streak=${streak}`, vp);
  const per = {};
  for (const kind of kinds) for (const pick of picks) { const v = await playMove(s.page, kind, pick); per[v.version || `${kind}?`] = v; }
  if (poke) for (let i = 1; i <= 2; i += 1) per[`poke#${i}`] = await playMove(s.page, 'poke', 0);
  if (SHOTS) await s.page.screenshot({ path: join(SHOTS, `moves-${m}-${theme}-${vp.width}x${vp.height}-s${streak}.png`) });
  await s.close();
  return per;
};
const fmt = (per) => JSON.stringify(Object.fromEntries(Object.entries(per).map(([k, v]) => [k, `gap ${v.gap} cam ${v.cam}${v.spark !== null && v.spark < 0 ? ` spark ${v.spark} (${v.sparkSize})` : ''}${v.camEnd < 0.999 ? ' NOT-BACK' : ''}`])));
const inside = (per) => Object.values(per).every((v) => Number.isFinite(v.peak) && v.gap >= 0);
const back = (per) => Object.values(per).every((v) => v.camEnd >= 0.999);
for (const vp of VIEWPORTS) for (const theme of ['dark', 'light']) {
  const per = await scanMoves('new', vp, theme);
  const played = Object.entries(per).filter(([k]) => !k.startsWith('poke')).length === KINDS.length * PICKS.length;
  check(`${theme} ${vp.width} x ${vp.height}: every move (4 reactions x 3 versions + 2 pokes) keeps his highest point ${theme === 'light' ? 'inside his black stage' : 'under the top of the header'} (sampled every frame), and the camera eases back`, played && inside(per) && back(per), fmt(per));
}
{
  // the third versions at the other streak tiers (blaze 7, frost 14, legend 30), on the phone's screen
  const vp = VIEWPORTS[1];
  const all = {};
  for (const streak of [7, 14, 30]) Object.assign(all, await scanMoves('new', vp, 'dark', { streak, picks: [0.9], poke: false }));
  check(`dark ${vp.width} x ${vp.height}: the third versions at tiers 1-3 keep him under the top of the header too`, Object.keys(all).length === 12 && inside(all) && back(all), fmt(all));
}
{
  const per = await scanMoves('nopull', VIEWPORTS[1], 'light', { kinds: ['streak', 'evolve'], picks: [0.1], poke: false });
  control('every move stays inside his stage (no pull-back)', !inside(per), fmt(per));
  // dark: the same moves without the pull-back leave the top of Home. (His answer to a tap barely rises, so since the ceiling
  // moved up to the header, 2026-12-24, it fits without a pull-back in both themes and cannot be a control.)
  const dark = await scanMoves('nopulloldrig', VIEWPORTS[1], 'dark', { kinds: ['workout', 'evolve'], picks: [0.1], poke: false });
  control('every move stays under the top of the header (no pull-back, the rig before q_hyb10)', !inside(dark), fmt(dark));
}

await browser.close();
await vite.close();
console.log(`\n${failCount ? C.r : C.g}${passCount}/${passCount + failCount} passed${C.x}`);
process.exit(failCount ? 1 : 0);
