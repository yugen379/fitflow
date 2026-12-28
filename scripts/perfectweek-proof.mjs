#!/usr/bin/env node
// Perfect Week proof (owner, 2026-12-12): "when the week is complete ... the days, one circle
// each, fully become one line like Duo's ... you reached the perfect week, here's your reward."
//
// The REAL win sequence (FittyVictoryStage) runs in Chrome with a signed-in stand-in profile,
// a complete mission (so today's chest is due) and a 7/7 or 6/7 week. It checks:
//   1. a perfect week ends as exactly ONE bar element holding 7 ticks, and no separate discs;
//   2. a week with a missed day keeps the 7 separate discs and no bar;
//   3. reduced motion shows the merged bar at once (it never shows the moving segments);
//   4. "Claim reward" leads on through the existing sequence to the existing chest step;
//   5. no text box overlaps the buttons, at 360x740 and 412x915 (and 360x640: Chrome's
//      visible area on a 360x740 phone, where the demo showed the overlap).
// Every check has a CONTROL: the bug is put back into the served source (a vite transform;
// the shipped code has no test switches) and the same check must FAIL.
//
//   node scripts/perfectweek-proof.mjs

import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let passCount = 0;
let failCount = 0;
const check = (name, cond, detail = '') => {
  if (cond) passCount += 1; else failCount += 1;
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};

// ── controls: the bug, put back into the served source ──
const CONTROLS = {
  // the perfect week stays as seven separate discs
  circles: { file: /components[\\/]fitty[\\/]WinScreens\.tsx$/, from: "phase === 'circles' ? (", to: 'true ? (' },
  // the old fixed 250px emblem, which pushed the week and its text under the buttons
  overlap: { file: /components[\\/]fitty[\\/]WinScreens\.tsx$/, from: 'Math.max(EMBLEM_MIN, Math.min(EMBLEM, Math.floor(box.clientHeight - rest)))', to: 'EMBLEM' },
  // "Claim reward" that goes nowhere: the sequence closes instead of moving on
  claim: { file: /components[\\/]fitty[\\/]FittyVictoryStage\.tsx$/, from: 'if (!chestClosed) { advance(); return; }', to: 'if (!chestClosed) { if (claim) { onClose(); return; } advance(); return; }' },
};
let control = null;
let controlHit = false;

const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { FittyVictoryStage } from '/src/components/fitty/FittyVictoryStage.tsx';
import { buildMission } from '/src/services/missionUtils.ts';
import { dayKey } from '/src/services/retentionUtils.ts';
const h = React.createElement;
const today = dayKey(new Date());
const mission = buildMission({ hour: 18, goal: 'fat_loss', weightKg: 72, calorieTarget: 2000, caloriesConsumed: 1900, mealsLogged: 3, workoutsToday: 1, steps: 11200, streak: 14 });
let root = null;
window.__harness = {
  open: ({ streak, missed, revived, kind = 'workout' }) => {
    const week = Array.from({ length: 7 }, (_, i) => ({ key: 'd' + i, date: new Date(2026, 11, 6 + i), state: i === missed ? 'missed' : 'done' }));
    window.__winData = { week, mission };
    localStorage.clear();
    localStorage.setItem('ff_stickers', 'off');
    localStorage.setItem('ff_points_day_proof_' + today, '400'); // 85 XP today: the chest is due
    localStorage.setItem('ff_win_clip_proof', today); // the quick 1.4s win, not the 10s clip
    if (revived) localStorage.setItem('ff_streak_revived_proof', today);
    window.__closed = false;
    root?.unmount();
    root = createRoot(document.getElementById('root'));
    root.render(h(React.StrictMode, null, h(FittyVictoryStage, { kind, streak, onClose: () => { window.__closed = true; } })));
  },
  missionComplete: mission.complete,
};
window.__ready = true;
`;

const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="background:#000"><div id="root"></div><script type="module" src="/@id/virtual:pw-harness"></script></body></html>`;

const plugin = {
  name: 'perfectweek-proof',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source === 'virtual:pw-harness') return '\0pw-harness';
    // every reader of the sign-in, not only the win's own files: the units hook reads it too
    if (importer && /(^|\/)useAuth(\.tsx?)?$/.test(source)) return '\0pw-auth';
    if (importer && /components[\\/]fitty/.test(importer)) {
      if (source === './winData') return '\0pw-windata';
      // owner spec 2026-12-13: the activity flow reads its own streak and pays a quest chest
      if (/categoryStreaks$/.test(source)) return '\0pw-cat';
      if (/services\/xpService$/.test(source) && /FittyVictoryStage|winPrefetch/.test(importer)) return '\0pw-xp';
    }
    return null;
  },
  load(id) {
    if (id === '\0pw-harness') return HARNESS;
    if (id === '\0pw-auth') return "const profile = { uid: 'proof', points: 485, streak: 14 }; export const useAuth = () => ({ profile, user: null, loading: false });";
    if (id === '\0pw-windata') return 'export const loadWinData = async () => window.__winData;';
    if (id === '\0pw-cat') return "export const loadCatStreak = async (_p, kind) => ({ kind, count: 7, prev: 6, week: window.__winData.week, firstToday: true, everBadge: true }); export const loadAllCatStreaks = async () => ({}); export const markCatSeen = () => {}; export const markBadgeOwned = () => {}; export const warmCatStreaks = () => {};";
    if (id === '\0pw-xp') return "export const claimFullDay = async () => null; export const comboToday = () => 1; export const claimQuestChest = async () => ({ awarded: 15, points: 500 });";
    return null;
  },
  transform(code, id) {
    const c = control && CONTROLS[control];
    if (!c || !c.file.test(id.split('?')[0])) return null;
    const src = code.replace(/\r\n/g, '\n');
    if (!src.includes(c.from)) return null;
    controlHit = true;
    return src.replace(c.from, c.to);
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/pw-harness.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};

const vite = await createViteServer({ cacheDir: 'node_modules/.vite-perfectweek', server: { port: 54341, host: '127.0.0.1', strictPort: false, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin] });
await vite.listen();
const addr = vite.httpServer?.address();
const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 54341}`;
const launch = async () => {
  for (const channel of ['chrome', 'msedge', undefined]) {
    try { return await chromium.launch(channel ? { channel, headless: true } : { headless: true }); } catch { /* next */ }
  }
  throw new Error('no browser');
};
const browser = await launch();
await warmPage(browser, `${base}/pw-harness.html`);

const setControl = (name) => { control = name; controlHit = false; vite.moduleGraph.invalidateAll(); };

/** Opens the win sequence and waits for its streak screen. */
const open = async ({ width = 412, height = 915, streak = 7, missed = -1, revived = false, reduce = false, kind = 'workout' } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: reduce ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const logged = [];
  page.on('console', (m) => { if (m.type() === 'error') logged.push(m.text()); });
  await page.goto(`${base}/pw-harness.html`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 }).catch((e) => { throw new Error(`harness did not load: ${[...errors, ...logged].join(' | ') || e.message}`); });
  // Count every moving segment ever drawn (reduced motion must never draw one).
  await page.evaluate(() => {
    window.__segments = 0;
    new MutationObserver(() => { window.__segments = Math.max(window.__segments, document.querySelectorAll('[data-testid="perfect-week-segment"]').length); })
      .observe(document.body, { childList: true, subtree: true });
  });
  await page.evaluate((o) => window.__harness.open(o), { streak, missed, revived, kind });
  // The activity flow puts its summary and own streak first, and since 2026-12-16 (owner: a button after each one) every screen
  // waits for its CONTINUE. Press it once a screen, reading the screen and pressing in the same step, so a press can never land on "Claim reward".
  const pressed = [];
  for (let i = 0; i < 60; i += 1) {
    const step = await page.evaluate((done) => {
      const st = document.querySelector('[data-testid="fitty-victory"]')?.getAttribute('data-step') ?? null;
      const b = document.querySelector('[data-testid="fitty-victory-cta"]');
      if (st && st !== 'streak' && !done.includes(st) && b && !b.disabled && b.getAttribute('data-cta') === 'ready') { b.click(); return 'pressed ' + st; }
      return st;
    }, pressed);
    if (step === 'streak') break;
    if (step?.startsWith('pressed ')) pressed.push(step.slice(8));
    if (process.env.PW_DEBUG) console.log('step', step);
    await page.waitForTimeout(400);
  }
  await page.waitForSelector('[data-testid="fitty-victory"][data-step="streak"] [data-testid="win-streak"]', { timeout: 20000 });
  return { ctx, page, errors };
};
const counts = (page) => page.evaluate(() => {
  const bar = document.querySelectorAll('[data-testid="perfect-week-bar"]');
  return {
    bars: bar.length,
    checksInBar: bar[0] ? bar[0].querySelectorAll('[data-testid="perfect-week-check"]').length : 0,
    circles: document.querySelectorAll('[data-testid="week-circle"]').length,
    segments: document.querySelectorAll('[data-testid="perfect-week-segment"]').length,
    everSegments: window.__segments,
    cta: document.querySelector('[data-testid="fitty-victory-cta"]')?.textContent?.trim(),
    line: document.querySelector('[data-testid="perfect-week-line"]')?.textContent?.trim() ?? null,
  };
});
/** Every text box on the streak screen against every button of the bottom bar. */
const overlaps = (page) => page.evaluate(() => {
  const stage = document.querySelector('[data-testid="fitty-victory"]');
  const buttons = [...stage.querySelectorAll('button')].filter((b) => b.getAttribute('data-testid') !== 'fitty-victory-sound').map((b) => b.getBoundingClientRect());
  const texts = [];
  const walk = document.createTreeWalker(document.querySelector('[data-testid="win-streak"]'), NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.textContent.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (r.width && r.height) texts.push({ text: n.textContent.trim().slice(0, 24), r });
  }
  const hits = [];
  for (const { text, r } of texts) for (const b of buttons) {
    if (r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top) hits.push(`"${text}" ${Math.round(r.bottom)}>${Math.round(b.top)}`);
  }
  const top = Math.min(...texts.map((t) => t.r.top));
  return { hits, texts: texts.length, offTop: top < 0 ? Math.round(top) : 0, buttonTop: Math.round(Math.min(...buttons.map((b) => b.top))) };
});
const waitBar = (page) => page.waitForSelector('[data-testid="perfect-week"][data-phase="bar"]', { timeout: 15000 }).then(() => true, () => false);
const settle = (page) => page.waitForTimeout(1600); // the ticks pop and the Perfect Week line lands

// ── 1. perfect week: one bar, 7 ticks, no discs ──
const perfectCase = async (label) => {
  const { ctx, page, errors } = await open({ streak: 7 });
  const merged = await waitBar(page);
  await settle(page);
  const c = await counts(page);
  await ctx.close();
  return { label, merged, c, errors };
};
console.log(`${C.b}Perfect Week proof${C.x}`);
{
  const { merged, c, errors } = await perfectCase();
  check('a 7/7 week merges: the week reaches its bar phase', merged);
  check('exactly ONE bar element, holding all 7 ticks', c.bars === 1 && c.checksInBar === 7, JSON.stringify({ bars: c.bars, ticks: c.checksInBar }));
  check('no separate day discs and no leftover segments once merged', c.circles === 0 && c.segments === 0, `circles ${c.circles}, segments ${c.segments}`);
  check('the merge really animated (moving segments were drawn on the way)', c.everSegments === 7, `max ${c.everSegments}`);
  check('the line says "You reached a Perfect Week! Here’s your reward…"', c.line === 'You reached a Perfect Week! Here’s your reward…', c.line ?? 'none');
  check('the main button says "Claim reward"', c.cta === 'Claim reward', c.cta);
  check('no page errors', errors.length === 0, errors[0]);
}
setControl('circles');
{
  const { c } = await perfectCase();
  check('CONTROL (perfect week kept as discs): the one-bar check FAILS', controlHit && !(c.bars === 1 && c.checksInBar === 7 && c.circles === 0), JSON.stringify({ bars: c.bars, circles: c.circles }));
}
setControl(null);

// ── 2. a week with a missed day keeps 7 discs ──
{
  // not a Perfect Week: an activity flow has no master streak screen then; the streak win shows it
  const { ctx, page, errors } = await open({ streak: 5, missed: 1, kind: 'streak' });
  await page.waitForTimeout(4600); // past the time a perfect week would have merged
  const c = await counts(page);
  check('a 6/7 week keeps its 7 separate discs', c.circles === 7, `circles ${c.circles}`);
  check('... with no bar, no segments and no Perfect Week line', c.bars === 0 && c.everSegments === 0 && c.line === null);
  check('... and the button stays "Continue"', c.cta === 'Continue', c.cta);
  check('no page errors', errors.length === 0, errors[0]);
  await ctx.close();
}

// ── 3. reduced motion: the bar at once ──
{
  const { ctx, page } = await open({ streak: 14, reduce: true });
  await page.waitForTimeout(300);
  const c = await counts(page);
  check('reduced motion: the merged bar is there at once, 7 ticks', c.bars === 1 && c.checksInBar === 7 && c.circles === 0, JSON.stringify({ bars: c.bars, circles: c.circles }));
  check('reduced motion: no moving segments were ever drawn', c.everSegments === 0, `max ${c.everSegments}`);
  await ctx.close();
}

// ── 4. Claim reward -> the existing chest ──
const claimCase = async () => {
  const { ctx, page } = await open({ streak: 7 });
  await waitBar(page);
  await settle(page);
  const seen = [];
  // one press on Claim reward, then one on the badge's own button (since 2026-12-16 every screen waits for its button)
  let badgePressed = false;
  for (let i = 0; i < 80; i += 1) {
    const closed = await page.evaluate(() => window.__closed);
    if (closed) { seen.push('closed'); break; }
    const step = await page.getAttribute('[data-testid="fitty-victory"]', 'data-step');
    if (seen.at(-1) !== step) {
      seen.push(step);
      if (step === 'quest') break;
      if (step === 'streak') await page.click('[data-testid="fitty-victory-cta"]');
    }
    if (step === 'badge' && !badgePressed) badgePressed = await page.evaluate(() => {
      const b = document.querySelector('[data-testid="fitty-victory"][data-step="badge"] [data-testid="fitty-victory-cta"]');
      if (!b || b.disabled || b.getAttribute('data-cta') !== 'ready') return false;
      b.click(); return true;
    });
    await page.waitForTimeout(150);
  }
  await ctx.close();
  return seen;
};
{
  const seen = await claimCase();
  check('Claim reward leads on to the quest chest step', seen.at(-1) === 'quest', seen.join(' > '));
  check('... through the activity badge, as the owner spec orders it', seen.join(' > ') === 'streak > badge > quest', seen.join(' > '));
}
setControl('claim');
{
  const seen = await claimCase();
  check('CONTROL (Claim reward closes instead): the chest check FAILS', controlHit && seen.at(-1) !== 'quest', seen.join(' > '));
}
setControl(null);

// ── 5. no text under the buttons ──
const SIZES = [[360, 740], [412, 915], [360, 640]];
const layout = async (w, h, revived) => {
  const { ctx, page } = await open({ width: w, height: h, streak: 14, revived });
  await waitBar(page);
  await settle(page);
  const o = await overlaps(page);
  await ctx.close();
  return o;
};
for (const [w, h] of SIZES) {
  for (const revived of [false, true]) {
    const o = await layout(w, h, revived);
    check(`${w}x${h}${revived ? ' (Streak back! title too)' : ''}: no text box overlaps a button, none above the screen`, o.texts > 5 && o.hits.length === 0 && o.offTop === 0, o.hits[0] ?? `buttons at y=${o.buttonTop}`);
  }
}
setControl('overlap');
{
  const results = [];
  for (const [w, h] of SIZES) for (const revived of [false, true]) results.push(await layout(w, h, revived));
  const failing = results.filter((o) => o.hits.length || o.offTop);
  check('CONTROL (fixed 250px emblem put back): the overlap check FAILS on at least one size', controlHit && failing.length > 0, failing[0]?.hits[0] ?? `offTop ${failing[0]?.offTop ?? 0}`);
}
setControl(null);

await browser.close();
await vite.close();
console.log(`\n${failCount ? C.r : C.g}${passCount}/${passCount + failCount} passed${C.x}`);
process.exit(failCount ? 1 : 0);
