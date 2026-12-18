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
//
//   node scripts/home-hero-proof.mjs [--shots <dir>]

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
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
try { localStorage.setItem('ff-theme', light ? 'light' : 'dark'); sessionStorage.setItem('ff_fitty_rest', '1'); } catch {}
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
      h(FittyHomeCard, { streak: 5, input: { recoveryScore: 82, workoutsToday: 1, sleepHours: 8, steps: 9000, waterMl: 2000 }, activeToday: true }),
      h('section', { id: 'mission', style: { height: 600 } }, 'Today’s mission')))));
window.__ready = true;
`;
const HTML = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><link rel="icon" href="data:," /></head>
<body style="margin:0"><div id="root"></div><script type="module" src="/@id/virtual:hero-harness"></script></body></html>`;
let mode = 'new';
const norm = (id) => id.split('?')[0].replace(/\\/g, '/');
const plugin = {
  name: 'home-hero-proof', enforce: 'pre',
  resolveId(s) { return s === 'virtual:hero-harness' ? '\0hero' : null; },
  load(id) {
    if (id === '\0hero') return HARNESS;
    if (mode === 'oldcard' && norm(id).endsWith('/components/fitty/FittyHomeCard.tsx')) return OLD_CARD;
    return null;
  },
  transform(code, id) {
    const p = norm(id);
    // the light-theme stage as it was (its clip at his resting head: no room for a jump)
    // a full-height stage (all of his box under the level bar): measures how high he really goes
    if (mode === 'roomy') return p.endsWith('/components/fitty/FittyHomeCard.tsx') ? code.replace(/const JUMP_ROOM = [\d.]+;/, 'const JUMP_ROOM = HEAD;') : null;
    if (mode === 'oldclip') return p.endsWith('/components/fitty/FittyHomeCard.tsx') ? code.replace('Math.round(JUMP_ROOM * boxH) : 0', '0 : 0').replace("theme === 'light' ? 8 : -feet + 8", '-feet + 8') : null;
    if (mode !== 'tappable') return null;
    if (p.endsWith('/components/fitty/FittyHomeTouches.tsx')) return code.replace("pointerEvents: hitTop ? 'none' : undefined", "pointerEvents: 'auto'");
    if (p.endsWith('/components/fitty/FittyLive.tsx')) return code.replace("pointerEvents: hitTop != null ? 'none' : undefined", "pointerEvents: 'auto'");
    return null;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/hero.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};
const PORT = Number(process.env.PROOF_PORT || 5231);
const vite = await createViteServer({ server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', plugins: [plugin],
  cacheDir: join(tmpdir(), `fitflow-hero-vite-${PORT}`) });
await vite.listen();
let browser;
for (const channel of ['chrome', 'msedge', undefined]) {
  try { browser = await chromium.launch(channel ? { channel, headless: true } : { headless: true }); break; } catch { /* next */ }
}
if (!browser) throw new Error('no browser');
console.log(`${C.b}proof:homehero${C.x} ${C.d}(411 x 903 @2.625)${C.x}`);
const open = async (m = 'new', query = '') => {
  mode = m;
  vite.moduleGraph.invalidateAll();
  const ctx = await browser.newContext({ viewport: { width: 411, height: 903 }, deviceScaleFactor: 2.625, colorScheme: 'dark' });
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
// 8 his jumps, measured on the real rig: how high above his resting head they reach (dark), and in light theme the black
//   stage he stands in starts above that, below the level bar, so no jump is cut at its top edge
const geo = (page) => page.evaluate(() => {
  const card = document.querySelector('[data-testid="fitty-home-card"]');
  const box = card.firstElementChild.getBoundingClientRect();
  const inset = /inset\(([\d.]+)px/.exec(getComputedStyle(card.firstElementChild).clipPath || '');
  const xp = document.querySelector('#xp').getBoundingClientRect();
  return { cx: box.left + box.width / 2, boxTop: box.top, stageTop: box.top + (inset ? Number(inset[1]) : 0), xpBottom: xp.bottom, h: box.height };
});
/** Topmost row (CSS px) holding his pixels in his body column, from just under the level bar down `depth` px; Infinity if none. */
const topRow = async (page, g, depth) => {
  // never above his stage's visible top (in light theme the page above it is light, not his)
  const y0 = Math.ceil(Math.max(g.xpBottom, g.stageTop) + 2);
  const { data, info } = await sharp(await page.screenshot({ clip: { x: g.cx - 80, y: y0, width: 160, height: depth } })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const sc = info.height / depth;
  for (let r = 0; r < info.height; r += 1) {
    // his body: a solid run of bright pixels (>= 20 device px), not a spark or the soft aura
    let run = 0, best = 0;
    for (let c = 0; c < info.width; c += 1) { const i = (r * info.width + c) * 3; run = Math.max(data[i], data[i + 1], data[i + 2]) > 90 ? run + 1 : 0; if (run > best) best = run; }
    if (best >= 20) return y0 + r / sc;
  }
  return Infinity;
};
const KINDS = ['workout', 'streak', 'evolve', 'badge'];
/** Plays each reaction (Home's own win event) and returns his resting head top and his highest point (CSS px). */
const jumpScan = async (page, g, depth, tag = '') => {
  let rest = Infinity;
  for (let i = 0; i < 4; i += 1) { rest = Math.min(rest, await topRow(page, g, depth)); await page.waitForTimeout(120); }
  let peak = Infinity;
  const per = {};
  for (const kind of KINDS) {
    await page.evaluate((k) => window.dispatchEvent(new CustomEvent('fitty:victory', { detail: k })), kind);
    let p = Infinity, at = 0;
    const t0 = Date.now();
    let clip = '';
    while (Date.now() - t0 < 5600) {
      const y = await topRow(page, g, depth);
      if (y < p) { p = y; at = Date.now() - t0; if (SHOTS) await page.screenshot({ path: join(SHOTS, `peak-${tag}-${kind}.png`) }); }
      if (!clip || clip === 'idle') clip = await page.evaluate(() => document.querySelector('[data-testid="fitty-live"]')?.dataset.clip || '');
    }
    per[kind] = { p, clip, at }; peak = Math.min(peak, p);
    await page.waitForTimeout(600);
  }
  return { rest, peak, per };
};
const r1 = (n) => Math.round(n * 10) / 10;
const lightJumps = async (m) => {
  const s = await open(m, 'theme=light');
  const g = await geo(s.page);
  // the streak row under him: its top under the stage's bottom, and its number not covered (elementFromPoint)
  const row = await s.page.evaluate(() => {
    const stage = document.querySelector('[data-testid="fitty-live"]').getBoundingClientRect();
    const flame = document.querySelector('[data-testid="fitty-flame"]');
    const fr = flame.getBoundingClientRect();
    const num = [...flame.querySelectorAll('*')].find((e) => /^\d+$/.test(e.textContent.trim()) && e.children.length === 0);
    const nr = num.getBoundingClientRect();
    const at = document.elementFromPoint(nr.left + nr.width / 2, nr.top + nr.height / 2);
    return { stageBottom: stage.bottom, rowTop: fr.top, numFree: !!at && (at === num || num.contains(at) || at.contains(num)) };
  });
  const j = await jumpScan(s.page, g, 420, m);
  if (SHOTS) await s.page.screenshot({ path: join(SHOTS, `hero-light-${m}.png`) });
  await s.close();
  return { g, j, row };
};
const roomy = await lightJumps('roomy');
check('measured in a full-height stage (light, the whole box under the level bar): how high he goes per reaction', Number.isFinite(roomy.j.peak),
  `rest head ${r1(roomy.j.rest)} px, peak ${r1(roomy.j.peak)} px, stage top ${r1(roomy.g.stageTop)}: rises ${r1(roomy.j.rest - roomy.j.peak)} px = ${r1(((roomy.j.rest - roomy.j.peak) / roomy.g.h) * 100)}% of the box; per reaction ${JSON.stringify(Object.fromEntries(Object.entries(roomy.j.per).map(([k, v]) => [k, `${v.clip} ${r1(roomy.j.rest - v.p)} px at ${v.at} ms`])))}`);
const lightRun = await lightJumps('new');
{
  const { g, j } = lightRun;
  // his highest point must sit inside the visible black stage, at least 4 px under its top edge (a cut jump touches it)
  const played = KINDS.every((k) => j.per[k].clip && j.per[k].clip !== 'idle');
  const ok = played && Number.isFinite(j.peak) && j.peak >= g.stageTop + 4 && g.stageTop >= g.xpBottom;
  check('light theme: every reaction played and every jump stays inside his black stage (peak >= 4 px under its top edge), and the stage starts under the level bar', ok,
    `stage top ${r1(g.stageTop)} px, level bar bottom ${r1(g.xpBottom)} px, rest head ${r1(j.rest)} px, peak ${r1(j.peak)} px: he rises ${r1(j.rest - j.peak)} px; per reaction ${JSON.stringify(Object.fromEntries(Object.entries(j.per).map(([k, v]) => [k, `${v.clip} ${r1(j.rest - v.p)}`])))}`);
}
const rowOk = (row) => row.rowTop >= row.stageBottom - 0.5 && row.numFree;
{
  const { row } = lightRun;
  check('light theme: the streak row starts under his black stage and its number is not covered', rowOk(row), JSON.stringify(row));
}
{
  const { g, j, row } = await lightJumps('oldclip');
  control('streak row not under the stage', !rowOk(row), JSON.stringify(row));
  control('light jumps not cut', !(Number.isFinite(j.peak) && j.peak >= g.stageTop + 4 && g.stageTop >= g.xpBottom), `old clip at his head: stage top ${r1(g.stageTop)} px, his peak ${r1(j.peak)} px`);
}

await browser.close();
await vite.close();
console.log(`\n${failCount ? C.r : C.g}${passCount}/${passCount + failCount} passed${C.x}`);
process.exit(failCount ? 1 : 0);
