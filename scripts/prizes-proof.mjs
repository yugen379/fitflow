#!/usr/bin/env node
// proof:prizes - one prize each for the workout, the day's calories and the steps, then ONE Grand Prize (owner, 2027-01-01).
// The real Home card, prize watcher, prize stage, Grand Prize host and xpService in headless Chrome, on a stand-in server
// that pays each prize once a day like functions/src/xp.ts. "Killed" = the page is reloaded while the prize is up.
// CONTROL (--old=<git rev>, default fe54e70): the same scenes on the code before the fix must lose the prize.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { harnessDeps, warmPage } from './vite-warm.mjs';
import { dayActivity } from '../src/lib/stepFormulas.ts';
import { snapshotFrom } from '../src/lib/pedometer.ts';
import { buildMission } from '../src/services/missionUtils.ts';

const REV = (process.argv.find((a) => a.startsWith('--old=')) || '--old=fe54e70').split('=')[1];
const PORT = Number(process.env.PROOF_PORT) || 5392;
let pass = 0; let fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass += 1; else fail += 1; console.log(`  ${ok ? '\x1b[32mPASS' : '\x1b[31mFAIL'}\x1b[0m ${name}${detail ? ` (${detail})` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log('\nBurned and Active');
const none = { workoutKcal: 0, workoutMinutes: 0, footKcal: 0, footMinutes: 0 };
const a = dayActivity({ steps: 10651, weightKg: 70, ...none });
check('10,651 steps and no workout: not 0', a.kcal === 426 && a.minutes === 97, JSON.stringify(a));
const gym = dayActivity({ steps: 10651, weightKg: 70, ...none, workoutKcal: 200, workoutMinutes: 30 });
check('a gym workout is added on top', gym.kcal === 626 && gym.minutes === 127, JSON.stringify(gym));
const walk = dayActivity({ steps: 5000, weightKg: 70, workoutKcal: 250, workoutMinutes: 50, footKcal: 250, footMinutes: 50 });
check('a GPS walk is not counted twice', walk.kcal === 250 && walk.minutes === 50, JSON.stringify(walk));
check('no steps, no workout: 0', dayActivity({ steps: 0, ...none }).kcal === 0);
check('the Steps page has active time too', Math.round(snapshotFrom('2027-01-01', 10651, 0).activeMs / 60000) === 97);
const eve = (steps) => buildMission({ hour: 23, streak: 13, calorieTarget: 1850, caloriesConsumed: 0, mealsLogged: 0, workoutsToday: 0, steps, stepGoal: 10000 }).urgency;
check('step goal reached: no "Streak at risk"; not reached: it still warns', eve(10651) === 'normal' && eve(900) === 'streak-risk');

const HARNESS = `
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { FittyVictoryWatcher } from '/src/components/fitty/FittyVictoryWatcher.tsx';
import { LogChestHost } from '/src/components/fitty/LogChestHost.tsx';
import { GrandFinaleHost } from '/src/components/fitty/celebrate/GrandFinaleHost.tsx';
import { TodayMission } from '/src/components/TodayMission.tsx';
import { celebrateTask } from '/src/components/fitty/fittyVictory.ts';
import { buildMission } from '/src/services/missionUtils.ts';
const h = React.createElement;
const S = window.__rw = { workouts: 0, kcal: 0, steps: 0, ...JSON.parse(localStorage.getItem('t_state') || '{}') };
window.__mission = () => buildMission({ hour: 18, goal: 'fat_loss', weightKg: 72, calorieTarget: 2000, caloriesConsumed: S.kcal, mealsLogged: S.kcal ? 1 : 0, workoutsToday: S.workouts, steps: S.steps, stepGoal: 8000, streak: 14 });
window.__set = (o) => { Object.assign(S, o); localStorage.setItem('t_state', JSON.stringify(S)); window.dispatchEvent(new Event('rw:update')); };
window.__celebrate = celebrateTask;
const Home = () => {
  const [, set] = useState(0);
  useEffect(() => { const on = () => set((n) => n + 1); window.addEventListener('rw:update', on); return () => window.removeEventListener('rw:update', on); }, []);
  return h(TodayMission, { mission: window.__mission(), loading: false, uid: 'proof', caloriesBurned: 1, activeMinutes: 1, onAction: () => {}, streak: 14 });
};
localStorage.setItem('ff_stickers', 'off');
createRoot(document.getElementById('root')).render(h(React.Fragment, null, h(Home), h(FittyVictoryWatcher, { uid: 'proof', streak: 14, points: 485 }), h(LogChestHost), h(GrandFinaleHost)));
window.__ready = true;`;
const HTML = '<!DOCTYPE html><html data-theme="dark"><head><meta name="viewport" content="width=device-width, initial-scale=1.0" /><link rel="icon" href="data:," /></head><body style="background:#000;margin:0"><div id="root"></div><script type="module" src="/@id/virtual:pz"></script></body></html>';
const STUBS = {
  auth: "const profile = { uid: 'proof', points: 485, streak: 14, goal: 'fat_loss', weight: 72, stepGoal: 8000 }; export const useAuth = () => ({ profile, user: { uid: 'proof' }, loading: false }); export default useAuth;",
  // the server: every prize is paid once, kept across "app restarts"; offline throws
  fn: `const paid = () => JSON.parse(localStorage.getItem('t_paid') || '{}'); const XP = { workout: 15, meal: 20, steps: 25 };
export const getFunctions = () => 0;
export const httpsCallable = (_f, name) => async (d) => { await new Promise((r) => setTimeout(r, 150)); if (localStorage.getItem('t_offline')) throw new Error('offline');
  const p = paid(); const k = name === 'claimQuestChest' ? d.kind : name; const dup = !!p[k]; if (!dup) { p[k] = 1; localStorage.setItem('t_paid', JSON.stringify(p)); }
  (window.__calls ||= []).push(k + (dup ? ':dup' : ''));
  if (name === 'claimQuestChest') return { data: { awarded: dup ? 0 : XP[k], points: 500, level: 1, ...(dup ? { duplicate: true } : {}) } };
  if (name === 'claimTrifecta') return { data: { chest: dup ? 0 : 100, bonus: dup ? 0 : 100, points: 700, level: 1, boostUntil: Date.now() + 1e6, duplicate: dup } };
  return { data: { awarded: 0, points: 500, level: 1, multiplier: 1 } }; };`,
  ped: "export const pedometer = { getSnapshot: () => ({ date: '2000-01-01' }) };",
  cat: `export * from '/src/components/fitty/celebrate/categoryStreaks.ts';
const week = () => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return { key: String(i), date: d, state: 'done' }; });
const one = (kind) => ({ kind, count: 3, prev: 2, week: week(), firstToday: false, everBadge: true });
export const loadCatStreak = async (_p, kind) => one(kind); export const warmCatStreaks = () => {}; export const loadAllCatStreaks = async () => ({ workout: one('workout'), meal: one('meal'), steps: one('steps') });`,
  win: "export const loadWinData = async () => ({ week: [], meals: 1, mission: window.__mission() });",
  data: "export * from '/src/services/dataService.ts'; export const checkAndUpdateStreak = async () => null; export const getDailySummary = async () => null;",
  review: 'export const maybeAskForReview = async () => {};',
  league: "export * from '/src/services/leagueService.ts'; export const watchLeagueStatus = () => () => {}; export const watchLeagueGroup = () => () => {};",
};
const STUB_OF = [[/(^|\/)useAuth(\.tsx?)?$/, 'auth'], [/^firebase\/functions$/, 'fn'], [/(^|\/)lib\/pedometer(\.ts)?$/, 'ped'], [/categoryStreaks(\.ts)?$/, 'cat'], [/(^|\/)winData(\.ts)?$/, 'win'], [/(^|\/)services\/dataService(\.ts)?$|^\.\/dataService$/, 'data'], [/reviewService(\.ts)?$/, 'review'], [/leagueService(\.ts)?$/, 'league']];
const FIXED = ['src/components/TodayMission.tsx', 'src/components/fitty/FittyVictoryStage.tsx', 'src/components/fitty/FittyVictoryWatcher.tsx', 'src/components/fitty/celebrate/GrandFinaleHost.tsx', 'src/services/xpService.ts'];

const serve = async (old, port) => {
  let swapped = 0;
  const before = old ? Object.fromEntries(FIXED.map((f) => [f, execSync(`git show ${REV}:${f}`, { encoding: 'utf8', maxBuffer: 1e8 })])) : {};
  const plugin = {
    name: 'prizes', enforce: 'pre',
    resolveId(id, from) {
      if (id === 'virtual:pz') return '\0pz';
      if (from?.startsWith('\0stub:') || from?.includes('node_modules')) return null;
      const hit = STUB_OF.find(([re]) => re.test(id));
      return hit && from ? `\0stub:${hit[1]}` : null;
    },
    load(id) {
      if (id === '\0pz') return HARNESS;
      if (id.startsWith('\0stub:')) return STUBS[id.slice(6)];
      const f = FIXED.find((x) => id.split('?')[0].replace(/\\/g, '/').endsWith(x));
      if (old && f) { swapped += 1; return before[f]; }
      return null;
    },
    configureServer(s) { s.middlewares.use((q, r, n) => { if (q.url.startsWith('/pz.html')) { r.setHeader('content-type', 'text/html'); r.end(HTML); } else n(); }); },
  };
  const vite = await createServer({ cacheDir: `node_modules/.vite-prizes-${port}`, server: { port, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin] });
  await vite.listen();
  return { vite, url: `http://127.0.0.1:${port}/pz.html`, swapped: () => swapped };
};

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const on = (page) => page.evaluate(() => { const g = document.querySelector('[data-testid="grand-finale"]'); const v = document.querySelector('[data-testid="fitty-victory"]'); return v ? `${v.dataset.kind}:${v.dataset.step}` : g ? 'grand' : ''; });
const open = async (ctx, url) => { const page = await ctx.newPage(); page.on('pageerror', (e) => console.log('   page error:', e.message)); await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 }); await page.waitForFunction(() => window.__ready, null, { timeout: 120000 }); return page; };
/** Waits for a prize and presses through it like a person. Returns the screens, and the prize chests really opened. */
const play = async (page, { wait = 9000, stopAt = null } = {}) => {
  const seen = []; const chests = []; const t0 = Date.now(); let quiet = 0;
  while (Date.now() - t0 < 100000) {
    const s = await on(page);
    if (!s) { if (!seen.length && Date.now() - t0 > wait) break; if (seen.length) { quiet ||= Date.now(); if (Date.now() - quiet > 7000) break; } await sleep(120); continue; }
    quiet = 0;
    if (s !== seen[seen.length - 1]) seen.push(s);
    if (stopAt && s.endsWith(stopAt)) break;
    if (await page.evaluate(() => document.querySelector('[data-testid="win-quest-chest"]')?.dataset.open === 'true') && !chests.includes(s)) chests.push(s);
    await page.evaluate(() => { const b = document.querySelector('[data-testid="fitty-victory-cta"]') || document.querySelector('[data-testid="grand-cta"]'); if (b && !b.disabled) b.click(); });
    await sleep(250);
  }
  return { seen, chests: chests.map((c) => c.split(':')[0]), kinds: [...new Set(seen.map((s) => s.split(':')[0]))], grands: seen.filter((s, i) => s === 'grand' && seen[i - 1] !== 'grand').length };
};
const KINDS = { steps: { steps: 8500 }, workout: { workouts: 1 }, meal: { kcal: 1950 } };
const srv = {};
const fresh = async (name) => { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); return { ctx, url: srv[name].url }; };

/** The app closes while the prize is up (after the server paid it), then is opened again. */
const killed = async (name, kind) => {
  const { ctx, url } = await fresh(name); let page = await open(ctx, url);
  await page.evaluate(([k, o]) => { window.__set(o); if (k !== 'steps') window.__celebrate(k, { kcal: 300 }); }, [kind, KINDS[kind]]);
  const first = await play(page, { stopAt: ':summary' }); await sleep(600);
  await page.close(); page = await open(ctx, url);
  const again = await play(page, { wait: 12000 });
  await page.close(); page = await open(ctx, url);
  const third = await play(page, { wait: 9000 });
  await ctx.close();
  return { first, again, third };
};
const show = (r) => r.seen.join(' > ') || 'nothing';

srv.now = await serve(false, PORT); srv.old = await serve(true, PORT + 1);
await warmPage(browser, srv.now.url); await warmPage(browser, srv.old.url);

const scenes = [
  ...['steps', 'workout', 'meal'].map((kind) => async () => {
    const r = await killed('now', kind);
    check(`${kind}: the app closes before the prize is opened; next start the prize comes with its chest`, r.first.seen.length > 0 && r.again.chests.join() === kind, show(r.again));
    check(`${kind}: once opened it never comes back`, r.third.seen.length === 0, show(r.third));
  }),
  ...['steps', 'workout'].map((kind) => async () => {
    const r = await killed('old', kind);
    check(`CONTROL ${kind}: the old code loses the prize`, r.first.seen.length > 0 && !r.again.chests.length, show(r.again));
  }),
  async () => {
    const { ctx, url } = await fresh('now'); let page = await open(ctx, url);
    await page.evaluate(() => { localStorage.setItem('t_offline', '1'); window.__set({ steps: 8500 }); });
    const off = await play(page);
    await page.close(); page = await open(ctx, url); await page.evaluate(() => localStorage.removeItem('t_offline'));
    const back = await play(page);
    check('steps reached offline: the chest is given at the next start online', !off.chests.length && back.chests.join() === 'steps', `${show(off)} | ${show(back)}`);
    await ctx.close();
  },
  async () => {
    const { ctx, url } = await fresh('now'); const page = await open(ctx, url); const got = [];
    for (const [kind, o] of Object.entries(KINDS)) {
      await page.evaluate(([k, v]) => { window.__set(v); if (k !== 'steps') window.__celebrate(k, { kcal: 300 }); }, [kind, o]);
      got.push(await play(page));
    }
    check('a whole day: one chest for each of the three', got.map((g) => g.chests.join('+')).join() === 'steps,workout,meal', got.map(show).join(' | '));
    check('the Grand Prize comes once, only after the third', got.map((g) => g.grands).join() === '0,0,1');
    const more = await play(page, { wait: 12000 });
    check('then nothing more comes by itself', more.seen.length === 0, show(more));
    await page.evaluate(() => window.__celebrate('workout', { kcal: 100 }));
    const second = await play(page, { wait: 5000 });
    check('a second workout the same day: no second prize', second.seen.length === 0, show(second));
    const calls = await page.evaluate(() => window.__calls.filter((c) => !c.startsWith('claimDayBonus')));
    check('the server paid each prize once', ['steps', 'workout', 'meal', 'claimTrifecta'].every((k) => calls.filter((c) => c === k).length === 1), calls.join());
    await ctx.close();
  },
  async () => {
    const { ctx, url } = await fresh('now'); const page = await ctx.newPage(); await page.addInitScript(() => { if (!localStorage.getItem('t_state')) localStorage.setItem('t_state', JSON.stringify({ workouts: 1, kcal: 1950, steps: 8500 })); });
    await page.goto(url); const r = await play(page, { wait: 12000 });
    check('all three finished with the app closed: three prizes, then one Grand Prize', [...r.chests].sort().join() === 'meal,steps,workout' && r.grands === 1 && r.seen[r.seen.length - 1] === 'grand', show(r));
    await ctx.close();
  },
];
// two at a time: the laptop is short of memory
const queue = [...scenes];
await Promise.all([0, 1].map(async () => { while (queue.length) { const s = queue.shift(); try { await s(); } catch (e) { check('scene ran', false, e.message.slice(0, 200)); } } }));
check('CONTROL really ran the old files', srv.old.swapped() >= FIXED.length, String(srv.old.swapped()));
await browser.close(); await srv.now.vite.close(); await srv.old.vite.close();
console.log(`\n${fail ? '\x1b[31m' : '\x1b[32m'}${pass}/${pass + fail} passed\x1b[0m`);
process.exit(fail ? 1 : 0);
