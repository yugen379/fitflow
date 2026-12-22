#!/usr/bin/env node
// Rest Day Recharge proof: no black screens, no pause, no lag (owner bug report 2026-12-18:
// "There's a black screen, the recharge ... There's like black screens, no animation, it
// like just pauses, lag. Fix that."), and one streak number on Home (CLAUDE.md s5).
//
// The real RestRecharge runs in Chrome at phone size (411x903) with the CPU slowed 4x, its
// Firestore write and server award answering with phone-like delays (write 700 ms, award
// 1800 ms after the write). The same steps are played on the fixed code and on the old code
// of 99f5dde (the CONTROL, served unchanged from git): Home -> tap "Recharge +10 Energy" ->
// pick "I slept well" -> Collect -> (Continue at 6 s if the screen is still up).
// Every frame is recorded (CDP screencast, the motion-watch method) and measured:
//   - blank frames: the middle of the screen (between the counter row and the button row) is
//     bare black (under 0.4% of its pixels lit) while the recharge is up;
//   - still spans >= 500 ms between Collect and Home showing again;
//   - tap -> reward: from the Collect tap to the first frame with the "+10" reward on screen;
//   - hard cuts: frames in between when the screen opens and closes (0 = a hard cut);
//   - long tasks (>= 50 ms) on the main thread.
// Plus the data writes (zero feature loss), the failed-save path and Back.
// Part S: the coach card cannot show a streak number the app does not have.
//
//   node scripts/recharge-proof.mjs            (MW=1 also records motion-watch sheets into MW_OUT)

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', c: '\x1b[36m', x: '\x1b[0m' };
let passCount = 0;
let failCount = 0;
const check = (name, cond, detail = '') => {
  if (cond) passCount += 1; else failCount += 1;
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const info = (line) => console.log(`  ${C.d}${line}${C.x}`);

const CONTROL_COMMIT = '99f5dde';
const OLD_RECHARGE = resolve('src/components/fitty/RestRecharge.control.tsx').replace(/\\/g, '/');
const OLD_COACH = resolve('src/services/coachBriefing.control.ts').replace(/\\/g, '/');
const gitShow = (path) => execFileSync('git', ['show', `${CONTROL_COMMIT}:${path}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
const oldRechargeSrc = gitShow('src/components/fitty/RestRecharge.tsx');
const oldCoachSrc = gitShow('src/services/coachBriefing.ts');

const W = 411, H = 903;
const CPU = 4;
const LAT = { write: 700, award: 1800 };

// ── Stubs: only for imports made by RestRecharge (new and old) ────────────────
const STUB_FIRESTORE = `
let n = 0;
const m = () => window.__mock;
const later = (ms) => new Promise((r) => setTimeout(r, ms));
export const collection = (_db, name) => ({ name });
export const doc = (col) => ({ id: 'w' + (++n), col: col.name });
export const serverTimestamp = () => '__serverTimestamp';
export const setDoc = async (ref, data) => {
  m().writes.push({ via: 'setDoc', col: ref.col, id: ref.id, data, at: Date.now() });
  await later(m().lat.write); if (m().failWrite) throw new Error('permission-denied');
};
export const addDoc = async (col, data) => {
  const id = 'w' + (++n);
  m().writes.push({ via: 'addDoc', col: col.name, id, data, at: Date.now() });
  await later(m().lat.write); if (m().failWrite) throw new Error('permission-denied');
  return { id };
};`;
const STUB_DB = 'export const db = { stub: true };';
const STUB_XP = `
const awards = new Map();
export const awardXp = async (uid, reason, id) => {
  window.__mock.awards.push({ uid, reason, id, at: Date.now() });
  const p = new Promise((r) => setTimeout(() => r({ awarded: 10, points: 130, level: 2 }), window.__mock.lat.award));
  awards.set(id, p);
  await p;
};
export const awardFor = (id) => awards.get(id) ?? Promise.resolve(null);`;
const STUB_DATA = `export const checkAndUpdateStreak = async (uid) => { window.__mock.streak.push(uid); };`;
const STUB_TELEMETRY = `export const reportSwallowed = (where, err) => { window.__mock.reports.push(where + ': ' + (err && err.message)); };`;

const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { motion } from 'motion/react';
import '/src/index.css';
import * as NEW from '/src/components/fitty/RestRecharge.tsx';
import * as OLD from 'virtual:old-recharge';
import * as COACH from '/src/services/coachBriefing.ts';
import * as OLD_COACH from 'virtual:old-coach';
import { isVictoryOpen } from '/src/components/fitty/fittyVictory.ts';
import { resolveBack } from '/src/lib/backButton.ts';
const h = React.createElement;
const UID = 'proof-user';
window.__mock = { writes: [], awards: [], streak: [], reports: [], lat: ${JSON.stringify(LAT)}, failWrite: false };
window.__closed = [];
window.__ev = {};
const Home = ({ M }) => {
  const [open, setOpen] = React.useState(false);
  const [done, setDone] = React.useState(() => M.rechargedToday(UID));
  // A stand-in for Home around the real row and the real wiring (Home.tsx 495-506).
  return h('div', { 'data-testid': 'home', style: { background: '#0A0D0C', minHeight: '100vh', padding: 16, color: '#fff' } },
    h('h1', { className: 'font-display text-3xl font-bold' }, 'Good evening'),
    h('div', { className: 'mt-4 rounded-2xl border border-white/[0.08] p-4', style: { height: 170 } },
      h('p', { className: 'text-sm font-semibold' }, 'Ready when you are.'),
      // Home's cards run on motion too (FittyHomeCard, CoachBriefingCard), so it is warm when the recharge opens
      h(motion.p, { className: 'mt-2 font-extrabold', style: { color: '#9DFF00' }, initial: { y: 8, opacity: 0 }, animate: { y: 0, opacity: 1 } }, '5 day streak')),
    h('div', { className: 'mt-4 space-y-3', style: { height: 260 } },
      ['Log a meal', 'Drink water', 'Move 10 minutes'].map((x) => h('div', { key: x, className: 'border-t border-white/[0.08] py-3 text-sm' }, x))),
    !done && !M.rechargedToday(UID) && h('button', { type: 'button', 'data-testid': 'rest-recharge-open', onClick: () => setOpen(true),
      className: '-mt-2 flex min-h-[44px] w-full items-center justify-between px-1 text-sm' },
      h('span', { className: 'text-text-dim' }, 'Rest day?'), h('span', { className: 'font-semibold text-accent' }, 'Recharge +10 Energy')),
    open && h(M.RestRecharge, { uid: UID, streak: 5, points: 120, onClose: (d) => { window.__closed.push({ d, at: Date.now() }); setOpen(false); if (d) setDone(true); } }));
};
let root = null;
const mount = (which) => { root?.unmount(); root = createRoot(document.getElementById('root')); root.render(h(Home, { M: which === 'old' ? OLD : NEW })); };

// Per frame: what is on screen (the screencast gives the pixels; this gives the meaning).
const frames = [];
const sample = () => {
  const dlg = document.querySelector('[role="dialog"]');
  const op = dlg ? Number(getComputedStyle(dlg).opacity) : 0;
  const pop = document.querySelector('[data-testid="rest-recharge-pop"]');
  const charge = document.querySelector('[data-testid="win-charge"]');
  const vis = (el) => { if (!el) return 0; let o = 1; for (let e = el; e && e !== document.body; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
  const img = charge?.querySelector('img');
  frames.push({ at: Date.now(), dlg: !!dlg, op, reward: Math.max(vis(pop), vis(charge)), art: img ? img.complete && img.naturalWidth > 0 : null, victory: isVictoryOpen() });
  requestAnimationFrame(sample);
};
requestAnimationFrame(sample);
const longTasks = [];
try { new PerformanceObserver((l) => l.getEntries().forEach((e) => longTasks.push({ at: performance.timeOrigin + e.startTime, ms: e.duration }))).observe({ type: 'longtask', buffered: true }); } catch { /* no longtask API */ }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const byText = (txt) => [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === txt && b.getClientRects().length && !b.closest('[aria-hidden="true"]')).pop();
const click = (el, name) => { window.__ev[name] = Date.now(); el.click(); };
window.__harness = {
  mount,
  frames, longTasks,
  // Home -> row -> pick -> Collect -> (Continue at 6 s if still up) -> Home
  flow: async () => {
    window.__ev = {};
    await sleep(500);
    click(document.querySelector('[data-testid="rest-recharge-open"]'), 'open');
    await sleep(900);
    click(byText('I slept well'), 'pick');
    await sleep(700);
    click(byText('Collect +10 Energy'), 'collect');
    // the user waits for the charge to play out (its clock pauses while the phone stalls, so wait on it, not on
    // a fixed time): 5 s after the charge is on screen, or 6 s after Collect, whichever is later
    let chargeAt = 0;
    const startedAt = () => { const c = document.querySelector('[data-testid="win-charge"]'); if (!c) return 0; let o = 1; for (let e = c; e && e !== document.body; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o > 0.5 ? Date.now() : 0; };
    while (document.querySelector('[role="dialog"]')) {
      if (!chargeAt) chargeAt = startedAt();
      if (Date.now() >= Math.max(window.__ev.collect + 6000, chargeAt ? chargeAt + 5000 : Infinity)) break;
      await sleep(50);
    }
    window.__ev.chargeShown = chargeAt;
    if (document.querySelector('[role="dialog"]')) { const c = byText('Continue'); if (c) click(c, 'continue'); }
    while (document.querySelector('[role="dialog"]')) await sleep(50);
    window.__ev.closed = Date.now();
    await sleep(900);
    window.__ev.end = Date.now();
    return window.__ev;
  },
  open: () => click(document.querySelector('[data-testid="rest-recharge-open"]'), 'open'),
  pick: (t) => click(byText(t), 'pick'),
  press: (t) => { const b = byText(t); if (b) click(b, t); return !!b; },
  back: () => resolveBack(),
  rowShown: () => !!document.querySelector('[data-testid="rest-recharge-open"]'),
  dialog: () => !!document.querySelector('[role="dialog"]'),
  victory: () => isVictoryOpen(),
  stored: () => localStorage.getItem('ff_recharge_' + UID),
  coach: { NEW: COACH, OLD: OLD_COACH },
};
window.__ready = true;
`;

const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="background:#0A0D0C;margin:0"><div id="root"></div><script type="module" src="/@id/virtual:recharge-harness"></script></body></html>`;

const isRecharge = (importer) => !!importer && /RestRecharge(\.control)?\.tsx$/.test(importer);
const harnessPlugin = {
  name: 'recharge-proof-harness',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source === 'virtual:recharge-harness') return '\0recharge-harness';
    // the old files are served from git at their own place (no file is written), so their own imports resolve as before
    if (source === 'virtual:old-recharge' || source === OLD_RECHARGE || source.endsWith('/src/components/fitty/RestRecharge.control.tsx')) return OLD_RECHARGE;
    if (source === 'virtual:old-coach' || source === OLD_COACH || source.endsWith('/src/services/coachBriefing.control.ts')) return OLD_COACH;
    if (isRecharge(importer)) {
      if (source === 'firebase/firestore') return '\0stub-firestore';
      if (/\/lib\/firestore$/.test(source)) return '\0stub-db';
      if (/\/services\/xpService$/.test(source)) return '\0stub-xp';
      if (/\/services\/dataService$/.test(source)) return '\0stub-data';
      if (/\/lib\/telemetry$/.test(source)) return '\0stub-telemetry';
    }
    return null;
  },
  load(id) {
    if (id === '\0recharge-harness') return HARNESS;
    const file = id.split('?')[0];
    if (file === OLD_RECHARGE) return oldRechargeSrc;
    if (file === OLD_COACH) return oldCoachSrc;
    if (id === '\0stub-firestore') return STUB_FIRESTORE;
    if (id === '\0stub-db') return STUB_DB;
    if (id === '\0stub-xp') return STUB_XP;
    if (id === '\0stub-data') return STUB_DATA;
    if (id === '\0stub-telemetry') return STUB_TELEMETRY;
    return null;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/recharge-harness.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};

let sharp = null;
try { sharp = (await import('sharp')).default; } catch { /* checked below */ }

const vite = await createViteServer({
  server: { port: 54341, host: '127.0.0.1', strictPort: false, hmr: false },
  logLevel: 'silent',
  cacheDir: 'node_modules/.vite-recharge',
  optimizeDeps: harnessDeps(HARNESS),
  plugins: [harnessPlugin],
});
await vite.listen();
const addr = vite.httpServer?.address();
const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 54341}`;

const MW = process.env.MW === '1';
const MW_PORT = 9561;
const launch = async () => {
  const args = ['--autoplay-policy=no-user-gesture-required', ...(MW ? [`--remote-debugging-port=${MW_PORT}`] : [])];
  for (const channel of ['chrome', 'msedge']) {
    try { return await chromium.launch({ channel, headless: true, args }); } catch { /* next */ }
  }
  throw new Error('needs an installed Chrome or Edge: the bundled Chromium cannot decode H.264');
};
const browser = await launch();
await warmPage(browser, `${base}/recharge-harness.html`);

const openHarness = async (which) => {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('requestfailed', (r) => consoleErrors.push(`request failed: ${r.url()}`));
  await page.addInitScript(() => { try { localStorage.clear(); localStorage.setItem('ff_stickers', 'off'); } catch { /* none */ } });
  await page.goto(`${base}/recharge-harness.html`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch((e) => {
    throw new Error(`harness never ready: ${[...errors, ...consoleErrors].join(' | ') || e.message}`);
  });
  await page.evaluate((w) => window.__harness.mount(w), which);
  await page.waitForSelector('[data-testid="rest-recharge-open"]', { timeout: 20000 });
  const cdp = await page.context().newCDPSession(page);
  return { page, errors, cdp };
};

const lum = async (jpeg, top, bottom) => {
  const img = sharp(jpeg);
  const meta = await img.metadata();
  const k = meta.width / W;
  const { data, info: i } = await img.extract({ left: 0, top: Math.round(top * k), width: meta.width, height: Math.round((bottom - top) * k) })
    .resize({ width: 160 }).greyscale().raw().toBuffer({ resolveWithObject: true });
  let lit = 0;
  for (let p = 0; p < data.length; p += 1) if (data[p] > 40) lit += 1;
  return { g: data, n: i.width * i.height, lit: lit / data.length };
};

/** One recorded run of the whole flow under a 4x slower CPU. */
const record = async (which) => {
  const { page, errors, cdp } = await openHarness(which);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const shots = [];
  cdp.on('Page.screencastFrame', (f) => {
    shots.push({ at: f.metadata.timestamp * 1000, data: f.data });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await page.waitForTimeout(400);
  let mw = null;
  if (MW) {
    // the motion-watch skill records the same flow into its sheet / trail / motion graph
    const out = join(process.env.MW_OUT || 'motion-watch-recharge', which);
    mkdirSync(out, { recursive: true });
    const list = await (await fetch(`http://127.0.0.1:${MW_PORT}/json`)).json();
    const target = list.find((p) => p.url.includes('recharge-harness'));
    const watch = join(process.env.USERPROFILE || '', '.claude/skills/motion-watch/scripts/watch.cjs');
    mw = new Promise((ok) => {
      const p = spawn(process.execPath, [watch, '--ws', target.webSocketDebuggerUrl, '--out', out, '--ms', '10500', '--modules', resolve('node_modules'),
        '--eval', 'window.__harness.flow(); true'], { stdio: 'inherit' });
      p.on('exit', ok);
    });
  }
  if (process.env.PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 1000 }); await cdp.send('Profiler.start'); }
  const ev = MW ? await (async () => { await mw; return page.evaluate(() => window.__ev); })() : await page.evaluate(() => window.__harness.flow());
  if (process.env.PROFILE) {
    const { profile } = await cdp.send('Profiler.stop');
    const self = new Map();
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const dt = profile.timeDeltas;
    let t = profile.startTime;
    const from = (ev.collect - 50 + Number(process.env.PROFILE_FROM || 0)) * 1000, until = (ev.collect + 350 + Number(process.env.PROFILE_FROM || 0)) * 1000;
    const wall0 = Date.now() * 1000 - (profile.endTime - profile.startTime);
    profile.samples.forEach((id, i) => {
      t += dt[i];
      const wall = wall0 + (t - profile.startTime);
      if (wall < from || wall > until) return;
      const n = byId.get(id);
      const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}`;
      self.set(k, (self.get(k) || 0) + dt[i] / 1000);
    });
    info(`${which} profile, Collect+500..+1500 ms, self time: ${[...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => `${k}=${v.toFixed(0)}ms`).join(' | ')}`);
  }
  await page.waitForTimeout(300);
  await cdp.send('Page.stopScreencast');
  const dom = await page.evaluate(() => ({ frames: window.__harness.frames, longTasks: window.__harness.longTasks }));
  const mock = await page.evaluate(() => JSON.parse(JSON.stringify({ ...window.__mock, closed: window.__closed, stored: window.__harness.stored(), row: window.__harness.rowShown(), victory: window.__harness.victory() })));
  await page.close();

  // Pixels: the middle band, between the counter row (top 80 px) and the button row (bottom 150 px).
  const px = [];
  for (const s of shots) px.push({ at: s.at, ...(await lum(Buffer.from(s.data, 'base64'), 80, H - 150)) });
  const up = (t) => dom.frames.some((f) => Math.abs(f.at - t) < 40 && f.dlg);
  const during = px.filter((p) => p.at >= ev.open && p.at <= ev.closed && up(p.at));
  const blank = during.filter((p) => p.lit < 0.004);
  // still spans >= 500 ms from Collect to Home again
  const after = px.filter((p) => p.at >= ev.collect && p.at <= ev.closed + 200);
  const stills = [];
  const stillAt = [];
  let s0 = null;
  for (let i = 1; i < after.length; i += 1) {
    let d = 0;
    for (let k = 0; k < after[i].g.length; k += 1) d += Math.abs(after[i].g[k] - after[i - 1].g[k]);
    d /= after[i].g.length * 255;
    if (d < 0.004) { if (s0 === null) s0 = i - 1; } else { if (s0 !== null && after[i - 1].at - after[s0].at >= 500) { stills.push(Math.round(after[i - 1].at - after[s0].at)); stillAt.push(Math.round(after[s0].at - ev.collect)); } s0 = null; }
  }
  if (s0 !== null && after.at(-1).at - after[s0].at >= 500) { stills.push(Math.round(after.at(-1).at - after[s0].at)); stillAt.push(Math.round(after[s0].at - ev.collect)); }
  const firstReward = dom.frames.find((f) => f.at >= ev.collect && f.reward > 0.2);
  const firstChange = dom.frames.find((f) => f.at >= ev.collect && f.dlg);
  // In-between frames, from the pixels (the fade runs on the compositor even while React is busy):
  // frames whose whole-screen brightness sits clearly between the screen before and the screen after.
  const mean = (p) => { let t = 0; for (let k = 0; k < p.g.length; k += 1) t += p.g[k]; return t / p.g.length; };
  const between = (from, to) => {
    const a = px.filter((p) => p.at < from).at(-1);
    const b = px.filter((p) => p.at >= to).at(0);
    if (!a || !b) return 0;
    // per-pixel distance: a frame is in between when it is clearly away from both ends, and nearer
    // to both than they are to each other (a blend, not a third picture)
    const dist = (x, y) => { let t = 0; for (let k = 0; k < x.g.length; k += 1) t += Math.abs(x.g[k] - y.g[k]); return t / x.g.length; };
    const span = dist(a, b);
    if (span < 1) return 0;
    return px.filter((p) => p.at >= from && p.at < to).filter((p) => { const da = dist(p, a), db = dist(p, b); return da > span * 0.12 && db > span * 0.12 && da < span && db < span; }).length;
  };
  const openFrames = between(ev.open, ev.open + 700);
  const closeStart = dom.frames.find((f) => f.at >= ev.collect && f.dlg && f.op < 0.98 && f.op > 0)?.at ?? ev.closed - 60;
  const closeFrames = between(Math.min(closeStart, ev.closed - 60) - 40, ev.closed + 120);
  const chargeFirst = dom.frames.find((f) => f.art !== null);
  const flowTasks = dom.longTasks.filter((t) => t.at >= ev.open && t.at <= ev.closed);
  return {
    ev, errors, mock, shots: shots.length, duringN: during.length, stillAt,
    blankAt: blank.map((p) => Math.round(p.at - ev.collect)),
    taskAt: flowTasks.map((t) => `${Math.round(t.at - ev.collect)}:${Math.round(t.ms)}`),
    openTrace: px.filter((p) => p.at >= ev.open - 100 && p.at <= ev.open + 700).map((p) => `${Math.round(p.at - ev.open)}:${mean(p).toFixed(1)}`).join(' '),
    closeTrace: px.filter((p) => p.at >= ev.closed - 500 && p.at <= ev.closed + 200).map((p) => `${Math.round(p.at - ev.closed)}:${mean(p).toFixed(1)}`).join(' '),
    blank: blank.length, blankMs: blank.length ? Math.round(blank.at(-1).at - blank[0].at) : 0,
    minLit: during.length ? Math.min(...during.map((p) => p.lit)) : null,
    stills, longestStill: stills.length ? Math.max(...stills) : 0,
    tapToReward: firstReward ? Math.round(firstReward.at - ev.collect) : null,
    tapToFrame: firstChange ? Math.round(firstChange.at - ev.collect) : null,
    openFrames, closeFrames,
    artReady: chargeFirst ? chargeFirst.art : null,
    collectToHome: Math.round(ev.closed - ev.collect),
    continueTapped: ev.continue !== undefined,
    longTasks: flowTasks.length, longestTask: flowTasks.length ? Math.round(Math.max(...flowTasks.map((t) => t.ms))) : 0,
    victoryDuring: dom.frames.filter((f) => f.dlg).every((f) => f.victory),
  };
};

const show = (label, r) => info(`${label}: blank frames ${r.blank}/${r.duringN} (${r.blankMs} ms span), still spans >= 500 ms [${r.stills.join(', ') || 'none'}], ` +
  `tap->reward ${r.tapToReward ?? 'never'} ms, tap->next frame ${r.tapToFrame} ms, open fade frames ${r.openFrames}, close fade frames ${r.closeFrames}, ` +
  `Collect->Home ${r.collectToHome} ms${r.continueTapped ? ' (had to tap Continue)' : ' (closed by itself)'}, long tasks ${r.longTasks} (max ${r.longestTask} ms), charge art ready at first frame: ${r.artReady}`);

try {
  console.log(`\n${C.b}${C.c}Part R - the recharge flow, ${W}x${H}, CPU ${CPU}x, write ${LAT.write} ms, award ${LAT.award} ms${C.x}\n`);
  check('frame decoder available (sharp)', !!sharp);
  // The PC is shared and its load swings, so each side is recorded RUNS times (alternating) and judged on the
  // median run (by its worst metric: blank frames, then longest still, then tap->reward).
  const RUNS = Math.max(1, Number(process.env.RUNS || 3));
  const once = async (which) => { try { return await record(which); } catch (e) { info(`${which} run lost (${e.message.split('\n')[0]}), recording again`); return record(which); } };
  const runs = { new: [], old: [] };
  for (let i = 0; i < RUNS; i += 1) {
    for (const which of ['new', 'old']) {
      const r = await once(which);
      runs[which].push(r);
      show(`${which === 'new' ? 'fixed  ' : 'CONTROL'} run ${i + 1}`, r);
    }
  }
  const rank = (r) => [r.blank, r.longestStill, r.tapToReward ?? 1e9];
  const median = (list) => [...list].sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; })[Math.floor(list.length / 2)];
  const NEW = median(runs.new);
  const OLD = median(runs.old);
  show('fixed   (median run)', NEW);
  show('CONTROL (median run)', OLD);
  info(`screencast frames: fixed ${NEW.shots}, control ${OLD.shots}`);
  for (const [k, r] of [['fixed', NEW], ['control', OLD]]) info(`${k}: times from Collect (ms): blank ${r.blankAt.join(',')} | stills start ${r.stillAt.join(',')} | long tasks ${r.taskAt.join(',')} | open ${r.ev.open - r.ev.collect} closed ${r.ev.closed - r.ev.collect}`);
  if (process.env.TRACE) for (const [k, r] of [['fixed', NEW], ['control', OLD]]) info(`${k} open trace (ms from tap:mean) ${r.openTrace}\n  ${k} close trace (ms from close:mean) ${r.closeTrace}`);

  check('R1 no bare black frame while the recharge is up', NEW.blank === 0, `${NEW.blank} of ${NEW.duringN}, darkest middle ${(NEW.minLit * 100).toFixed(2)}% lit`);
  check('CONTROL: the old code shows bare black frames', OLD.blank > 0, `${OLD.blank} of ${OLD.duringN} (${OLD.blankMs} ms), darkest ${(OLD.minLit * 100).toFixed(2)}% lit`);
  check('R2 no still span >= 500 ms from Collect to Home', NEW.stills.length === 0, NEW.stills.join(', ') || 'none');
  check('CONTROL: the old code freezes >= 500 ms', OLD.stills.length > 0, `longest ${OLD.longestStill} ms`);
  check('R3 the reward ("+10") is on screen within 150 ms of the Collect tap (4x CPU)', NEW.tapToReward !== null && NEW.tapToReward <= 150, `${NEW.tapToReward} ms`);
  check('CONTROL: the old code shows nothing for the write + award wait', OLD.tapToReward === null || OLD.tapToReward >= 1000, `${OLD.tapToReward} ms`);
  // R4/R5: the fades, measured frame by frame on the dialog's own opacity at 1x CPU (at 4x the screencast drops
  // most frames of a 260 ms fade, so the pixel counts above are shown but not judged).
  const fades = async (which) => {
    const { page } = await openHarness(which);
    await page.evaluate(() => window.__harness.open());
    await page.waitForTimeout(800);
    await page.evaluate(() => window.__harness.press('Not today'));
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => {
      const { frames } = window.__harness; const ev = window.__ev;
      const mid = (f) => f.dlg && f.op > 0.02 && f.op < 0.98;
      return {
        open: frames.filter((f) => f.at >= ev.open && f.at < ev['Not today'] && mid(f)).length,
        close: frames.filter((f) => f.at >= ev['Not today'] && mid(f)).length,
      };
    });
    await page.close();
    return r;
  };
  const fNew = await fades('new');
  const fOld = await fades('old');
  check('R4 the screen fades in over Home (>= 3 frames in between)', fNew.open >= 3, `${fNew.open} frames`);
  check('CONTROL: the old screen is a hard cut in', fOld.open === 0, `${fOld.open} frames`);
  check('R5 the screen fades out to Home (>= 3 frames in between)', fNew.close >= 3, `${fNew.close} frames`);
  check('CONTROL: the old screen is a hard cut out', fOld.close === 0, `${fOld.close} frames`);
  check('R6 back on Home by itself after the charge (no Continue needed), within 5 s of Collect', !NEW.continueTapped && NEW.collectToHome < 5000, `${NEW.collectToHome} ms`);
  check('CONTROL: the old screen waits on black for Continue', OLD.continueTapped);
  check('R7 the charge\'s Fitty art is decoded before its first frame', NEW.artReady === true, String(NEW.artReady));
  check('R8 Home\'s Fitty is held while the recharge is up (one Fitty moment at a time), released after', NEW.victoryDuring && NEW.mock.victory === false);
  check('R9 zero page errors', NEW.errors.length === 0 && OLD.errors.length === 0, [...NEW.errors, ...OLD.errors].join('; '));

  console.log(`\n${C.b}${C.c}Part D - every data write is still made (zero feature loss)${C.x}\n`);
  const today = await (async () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const shape = (w) => w && w.col === 'wellness_logs' && JSON.stringify(Object.keys(w.data).sort()) === JSON.stringify(['mood', 'recharge', 'stressLevel', 'timestamp', 'userId'])
    && w.data.userId === 'proof-user' && w.data.mood === 'rested' && w.data.stressLevel === 3 && JSON.stringify(w.data.recharge) === '["sleep"]' && w.data.timestamp === '__serverTimestamp';
  check('D1 one wellness_logs record with the same fields and values as before', NEW.mock.writes.length === 1 && shape(NEW.mock.writes[0]) && OLD.mock.writes.length === 1 && shape(OLD.mock.writes[0]),
    JSON.stringify(NEW.mock.writes[0]?.data));
  check('D2 the streak is updated for the user', NEW.mock.streak.length === 1 && NEW.mock.streak[0] === 'proof-user');
  check('D3 the server XP is asked for that record (wellness)', NEW.mock.awards.length === 1 && NEW.mock.awards[0].reason === 'wellness' && NEW.mock.awards[0].id === NEW.mock.writes[0]?.id,
    JSON.stringify(NEW.mock.awards[0]));
  check('D4 the streak and XP calls still wait for the save (same order as before)', NEW.mock.awards[0]?.at >= NEW.mock.writes[0]?.at + LAT.write - 50);
  check('D5 today is marked recharged, Home hides the row, onClose(true) once', NEW.mock.stored === today && !NEW.mock.row && NEW.mock.closed.length === 1 && NEW.mock.closed[0].d === true,
    `${NEW.mock.stored}, row ${NEW.mock.row}, closed ${JSON.stringify(NEW.mock.closed.map((c) => c.d))}`);

  // D6: a save that fails: nothing marked, the check-in comes back, the failure is reported.
  {
    const { page, errors } = await openHarness('new');
    await page.evaluate(() => { window.__mock.failWrite = true; window.__harness.open(); });
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__harness.pick('I slept well'));
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__harness.press('Collect +10 Energy'));
    await page.waitForTimeout(1500);
    const r = await page.evaluate(() => ({ stored: window.__harness.stored(), collect: !!window.__harness.press && [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Collect +10 Energy'),
      reports: window.__mock.reports, dialog: window.__harness.dialog(), closed: window.__closed.length }));
    check('D6 a failed save: today not marked, Collect is back, the failure is reported', r.stored === null && r.collect && r.dialog && r.closed === 0 && r.reports.length === 1 && /restRecharge\.save/.test(r.reports[0]),
      JSON.stringify(r));
    // D7 Not today: closes with a fade, no write, onClose(false)
    await page.evaluate(() => { window.__mock.failWrite = false; window.__harness.press('Not today'); });
    await page.waitForTimeout(800);
    const n = await page.evaluate(() => ({ dialog: window.__harness.dialog(), closed: window.__closed.map((c) => c.d), row: window.__harness.rowShown(), victory: window.__harness.victory() }));
    check('D7 "Not today" closes it (onClose(false)), the row stays, Fitty released', !n.dialog && JSON.stringify(n.closed) === '[false]' && n.row && !n.victory, JSON.stringify(n));
    // D8 Android Back on the check-in closes it the same way
    await page.evaluate(() => window.__harness.open());
    await page.waitForTimeout(500);
    const handled = await page.evaluate(() => window.__harness.back());
    await page.waitForTimeout(800);
    const b = await page.evaluate(() => ({ dialog: window.__harness.dialog(), closed: window.__closed.map((c) => c.d) }));
    check('D8 Back closes the check-in (consumed by it, onClose(false))', handled === 'handler' && !b.dialog && JSON.stringify(b.closed) === '[false,false]', `${handled} ${JSON.stringify(b)}`);
    check('D9 zero page errors (failure / Not today / Back)', errors.length === 0, errors.join('; '));
    await page.close();
  }

  console.log(`\n${C.b}${C.c}Part S - one streak number on Home (the coach card cannot say 6 when Fitty says 5)${C.x}\n`);
  {
    const { page } = await openHarness('new');
    const s = await page.evaluate(() => {
      const ctx = { hour: 23, streak: 5, caloriesConsumed: 0, mealsLogged: 0, waterMl: 0, trainedToday: false, goal: 'general' };
      const run = (M) => {
        const base = M.buildBriefing(ctx);
        const risk = base.nudges.find((n) => n.id === 'streak-risk');
        const ai = (msg) => ({ headline: base.headline, subtitle: base.subtitle, nudges: base.nudges.map((n) => ({ id: n.id, title: n.title, message: n.id === 'streak-risk' ? msg : n.message })) });
        const pick = (b) => b.nudges.find((n) => n.id === 'streak-risk')?.message;
        return {
          base: risk?.message ?? null,
          wrong: pick(M.applyPolish(base, ai('One quick log keeps your 6 days going.'))),
          right: pick(M.applyPolish(base, ai('One quick log keeps all 5 days of your streak going.'))),
        };
      };
      return { now: run(window.__harness.coach.NEW), old: run(window.__harness.coach.OLD) };
    });
    check('S0 the engine\'s streak nudge carries the app\'s streak (5)', /\b5\b/.test(s.now.base ?? ''), s.now.base);
    check('S1 an AI rewrite that says 6 days is not shown: the engine\'s 5 days is', /\b5\b/.test(s.now.wrong) && !/\b6\b/.test(s.now.wrong), s.now.wrong);
    check('S2 an AI rewrite that keeps the 5 is still used (the polish still works)', s.now.right === 'One quick log keeps all 5 days of your streak going.', s.now.right);
    check('CONTROL: the old applyPolish shows the AI\'s 6 next to Fitty\'s 5', /\b6\b/.test(s.old.wrong), s.old.wrong);
    await page.close();
  }
} finally {
  await browser.close();
  await vite.close();
}

console.log(`\n${C.b}${passCount}/${passCount + failCount} passed${C.x}`);
process.exit(failCount ? 1 : 0);
