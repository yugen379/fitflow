#!/usr/bin/env node
// Celebration speed probe (owner, 2026-12-13: "super fast, no lag").
//
// The real victory stage and Grand Finale, with every network read replaced by a
// mock that answers after a realistic delay (Firestore 900 ms, a 120-day category
// scan 1500 ms, a cold callable 1800 ms), on a 4x-throttled CPU (a mid Android phone).
// The win is announced the way the app announces it (celebrateTask / the watcher),
// so data that the app starts fetching at win time is counted as such.
//
// Measures, per flow:
//   firstFrame   win announced -> the celebration dialog painted
//   tapToNext    each CONTINUE tap -> the next screen painted (a screen that has to
//                wait for data shows up here as a long wait)
//   longTasks    main-thread tasks over 50 ms while it plays (count, worst)
//   worstFrame   the longest gap between two animation frames (jank)
//
//   node scripts/celebrate-perf.mjs
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';

const DELAY = { winData: 900, cat: 1500, quest: 1800, trifecta: 1800, allCat: 1500 };

const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { FittyVictoryWatcher } from '/src/components/fitty/FittyVictoryWatcher.tsx';
import { celebrateTask } from '/src/components/fitty/fittyVictory.ts';
import { GrandFinale } from '/src/components/fitty/celebrate/GrandFinale.tsx';
import { buildMission } from '/src/services/missionUtils.ts';
import { dayKey } from '/src/services/retentionUtils.ts';
const h = React.createElement;
const today = dayKey(new Date());
const mission = buildMission({ hour: 18, goal: 'fat_loss', weightKg: 72, calorieTarget: 2000, caloriesConsumed: 1900, mealsLogged: 3, workoutsToday: 1, steps: 11200, streak: 14 });
const week = Array.from({ length: 7 }, (_, i) => ({ key: 'd' + i, date: new Date(2026, 11, 6 + i), state: 'done' }));
window.__winData = { week, mission };
let root = null;
const fresh = () => {
  localStorage.clear();
  localStorage.setItem('ff_stickers', 'off');
  localStorage.setItem('ff_points_day_proof_' + today, '400');
  localStorage.setItem('ff_win_clip_proof', today);
  localStorage.setItem('ff_grand_proof', today); // the Grand Finale is measured on its own
  root?.unmount();
  root = createRoot(document.getElementById('root'));
};
window.__harness = {
  win: (kind) => { fresh(); root.render(h(FittyVictoryWatcher, { uid: 'proof', streak: 14, points: 400 })); setTimeout(() => celebrateTask(kind, kind === 'meal' ? { kcal: 520, protein: 38, xp: Promise.resolve({ awarded: 30, capped: false }) } : undefined), 50); },
  grand: () => { fresh(); root.render(h(GrandFinale, { onClose: () => { window.__closed = true; } })); },
};
window.__ready = true;
`;

const mocks = {
  '\0cp-auth': "const profile = { uid: 'proof', points: 485, streak: 14, goal: 'fat_loss', weight: 72 }; export const useAuth = () => ({ profile, user: null, loading: false });",
  '\0cp-windata': `export const loadWinData = () => new Promise((r) => setTimeout(() => r(window.__winData), ${DELAY.winData}));`,
  '\0cp-cat': `const one = (kind) => ({ kind, count: 7, prev: 6, week: window.__winData.week, firstToday: true, everBadge: true });
export const CAT_KINDS = ['workout', 'meal', 'steps'];
export const loadCatStreak = (_p, kind) => new Promise((r) => setTimeout(() => r(one(kind)), ${DELAY.cat}));
export const loadAllCatStreaks = () => new Promise((r) => setTimeout(() => r({ workout: one('workout'), meal: one('meal'), steps: one('steps') }), ${DELAY.allCat}));
export const markCatSeen = () => {}; export const markBadgeOwned = () => {}; export const badgeOwned = () => true;
export const runOf = () => ({ count: 7, prev: 6 }); export const warmCatStreaks = () => {};`,
  '\0cp-xp': `export const claimFullDay = async () => null; export const comboToday = () => 1;
export const claimQuestChest = () => new Promise((r) => setTimeout(() => r({ awarded: 15, points: 500 }), ${DELAY.quest}));
export const claimTrifecta = () => new Promise((r) => setTimeout(() => r({ chest: 100, bonus: 100, points: 700, boostUntil: Date.now() + 1800000 }), ${DELAY.trifecta}));
export const boostActiveUntil = () => 0;
export const XP_AWARDED_EVENT = 'xp:awarded';`,
  '\0cp-league': 'export const watchLeagueStatus = (_u, cb) => { setTimeout(() => cb(null), 300); return () => {}; }; export const watchLeagueGroup = (_g, cb) => { setTimeout(() => cb([]), 300); return () => {}; }; export const resultSeen = () => true; export const markResultSeen = () => {};',
};

const plugin = {
  name: 'celebrate-perf',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source === 'virtual:cp-harness') return '\0cp-harness';
    if (!importer || !/[\\/]src[\\/]/.test(importer)) return null;
    if (/\/hooks\/useAuth(\.tsx?)?$/.test(source)) return '\0cp-auth';
    if (/(^|\/)winData(\.ts)?$/.test(source)) return '\0cp-windata';
    if (/categoryStreaks(\.ts)?$/.test(source)) return '\0cp-cat';
    if (/services\/xpService(\.ts)?$/.test(source)) return '\0cp-xp';
    if (/services\/leagueService(\.ts)?$/.test(source)) return '\0cp-league';
    return null;
  },
  load(id) {
    if (id === '\0cp-harness') return HARNESS;
    return mocks[id] ?? null;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/cp-harness.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="background:#000"><div id="root"></div><script type="module" src="/@id/virtual:cp-harness"></script></body></html>`));
    });
  },
};

const vite = await createViteServer({ server: { port: 54361, host: '127.0.0.1', strictPort: false, hmr: false }, logLevel: 'silent', cacheDir: 'node_modules/.vite-celebrateperf', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin] });
await vite.listen();
const addr = vite.httpServer?.address();
const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 54361}`;
let browser;
for (const channel of ['chrome', 'msedge', undefined]) {
  try { browser = await chromium.launch(channel ? { channel, headless: true } : { headless: true }); break; } catch { /* next */ }
}
await warmPage(browser, `${base}/cp-harness.html`);

const INSTRUMENT = () => {
  window.__long = [];
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push({ d: e.duration, at: document.querySelector('[data-step]')?.getAttribute('data-step') ?? '-' }); }).observe({ type: 'longtask', buffered: false });
  window.__churn = {};
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { const k = (n.nodeName + '.' + (n.getAttribute?.('class') || '').split(' ').slice(0, 2).join('.') + '<' + (m.target.getAttribute?.('data-testid') || m.target.nodeName + '.' + String(m.target.getAttribute?.('class') || '').split(' ')[0])).slice(0, 90); window.__churn[k] = (window.__churn[k] || 0) + 1; } }).observe(document.body, { childList: true, subtree: true });
  window.__gap = 0;
  let last = 0;
  const tick = (t) => { if (last && window.__measure) window.__gap = Math.max(window.__gap, t - last); last = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  // the time of the first frame painted with a selector on screen
  window.__paintOf = (sel) => new Promise((res) => {
    const look = () => { if (document.querySelector(sel)) requestAnimationFrame(() => res(performance.now())); else requestAnimationFrame(look); };
    look();
  });
};

const run = async (label, start, dialog, cta, stepAttr) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  // warm the dev server's transforms once, unthrottled, so module compile time is not measured
  await page.goto(`${base}/cp-harness.html`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  await page.evaluate(start);
  await page.waitForSelector(dialog, { timeout: 30000 });
  await page.goto(`${base}/cp-harness.html`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  if (process.env.CP_PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
  await page.evaluate(INSTRUMENT);
  const t0 = await page.evaluate(() => performance.now());
  await page.evaluate(start);
  const first = await page.evaluate((s) => window.__paintOf(s), dialog);
  await page.evaluate(() => { window.__measure = true; });
  const taps = [];
  for (let i = 0; i < 8; i += 1) {
    const step = await page.getAttribute(dialog, stepAttr).catch(() => null);
    if (step === null) break;
    // wait until the button can be pressed (it rises in on some screens)
    const btn = page.locator(cta);
    if (!(await btn.isVisible().catch(() => false))) { await page.waitForTimeout(400); continue; }
    await page.waitForTimeout(900); // a person reads the screen
    const before = await page.evaluate(() => performance.now());
    await btn.click({ timeout: 4000 }).catch(() => {});
    const changed = await page.waitForFunction(([d, a, s]) => document.querySelector(d)?.getAttribute(a) !== s, [dialog, stepAttr, step], { timeout: 12000 })
      .then(() => true, () => false);
    if (!changed) { taps.push(`${step}->(stuck)`); continue; }
    const after = await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(performance.now()))));
    const next = await page.getAttribute(dialog, stepAttr).catch(() => 'closed');
    taps.push(`${step}->${next ?? 'closed'} ${Math.round(after - before)}ms`);
  }
  const m = await page.evaluate(() => ({ long: window.__long, gap: window.__gap, churn: window.__churn }));
  if (process.env.CP_CHURN) console.log('  churn:', Object.entries(m.churn).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${v}x ${k}`).join('\n         '));
  if (process.env.CP_PROFILE) {
    const { profile } = await cdp.send('Profiler.stop');
    const self = new Map(); const dt = profile.timeDeltas; const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    profile.samples.forEach((id, i) => { const n = byId.get(id); const f = n.callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').slice(-2).join('/').split('?')[0]}:${f.lineNumber}`; self.set(k, (self.get(k) || 0) + (dt[i] || 0)); });
    console.log('  top self-time:'); [...self.entries()].filter(([k]) => !/^\((idle|program|garbage collector)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 18).forEach(([k, v]) => console.log(`    ${(v / 1000).toFixed(0).padStart(5)} ms  ${k}`));
  }
  await ctx.close();
  console.log(`\n${label}`);
  console.log(`  firstFrame  ${Math.round(first - t0)} ms`);
  console.log(`  tapToNext   ${taps.join(' | ')}`);
  console.log(`  longTasks   ${m.long.length} (worst ${Math.round(Math.max(0, ...m.long.map((x) => x.d)))} ms, total ${Math.round(m.long.reduce((a, b) => a + b.d, 0))} ms): ${m.long.map((x) => `${x.at}:${Math.round(x.d)}`).join(' ')}`);
  console.log(`  worstFrame  ${Math.round(m.gap)} ms`);
};

try {
  if (!process.env.CP_ONLY || process.env.CP_ONLY === 'workout') await run('WORKOUT win (4x CPU)', () => window.__harness.win('workout'), '[data-testid="fitty-victory"]', '[data-testid="fitty-victory-cta"][data-cta="ready"]', 'data-step');
  if (!process.env.CP_ONLY || process.env.CP_ONLY === 'meal') await run('MEAL mission win (4x CPU)', () => window.__harness.win('meal'), '[data-testid="fitty-victory"]', '[data-testid="fitty-victory-cta"][data-cta="ready"]', 'data-step');
  if (!process.env.CP_ONLY || process.env.CP_ONLY === 'grand') await run('GRAND FINALE (4x CPU)', () => window.__harness.grand(), '[data-testid="grand-finale"]', '[data-testid="grand-cta"][data-cta="ready"]', 'data-step');
} finally {
  await browser?.close();
  await vite.close();
}
