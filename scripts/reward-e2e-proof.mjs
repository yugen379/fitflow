#!/usr/bin/env node
// Reward-system end-to-end proof (owner goal, 2026-12-13: docs/REWARD_SYSTEM_GOAL.md,
// "Final verification"). The REAL hosts run in Chrome (FittyVictoryWatcher, LogChestHost,
// GrandFinaleHost, TodayMission) with stand-in auth and services, and the day is played
// through the way the app plays it:
//   Mission 1  workout 1/1   -> the Workout screen's celebrateTask('workout')
//   Mission 2  meals 1..3    -> three server XP awards for 'meal' (meal 1 and 2 must stay quiet)
//   Mission 3  steps -> goal -> TodayMission's own step-goal watcher (partial steps stay quiet)
// and checks every screen of the 5-screen activity flows and the 5-screen Grand Finale,
// the .riv state machines (SKIP while no .riv is published), the six real sounds, the
// Bezier energy flights, tap-anywhere-to-skip, the flame colours, console errors, and
// frame timing.
// Since 2026-12-13 (phone review: "too many screens and taps") a flow plays by itself:
// its summary, streak and badge are beats that move on without a button, the chest pays
// into the Energy pill by itself, and ONE CONTINUE ends it; the Grand Finale takes two
// taps (CLAIM REWARDS, CONTINUE). The proof therefore watches the beats from inside the
// page (every frame), counts the taps it needs, and ends with two extra runs: a CONTROL
// with the self-playing beats switched off (the one-tap check must FAIL) and a reduced
// motion run (still one tap, the claim still made once).
//
//   node scripts/reward-e2e-proof.mjs          (npm run proof:reward)
//   RW_DEBUG=1 for step-by-step logging, RW_HEADED=1 to watch it.

import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';

const C = { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let passCount = 0;
let failCount = 0;
let skipCount = 0;
const fails = [];
const check = (name, cond, detail = '') => {
  if (cond) passCount += 1; else { failCount += 1; fails.push(name); }
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const skip = (name, why) => { skipCount += 1; console.log(`  ${C.y}SKIP${C.x} ${name} ${C.d}(${why})${C.x}`); };
const section = (s) => console.log(`\n${C.b}${s}${C.x}`);
const dbg = (...a) => { if (process.env.RW_DEBUG) console.log(C.d, ...a, C.x); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PORT = Number(process.env.PROOF_PORT) || 5310;
const SOUNDS = ['card_pop', 'flame_ignite', 'badge_clang', 'chest_shake', 'chest_open', 'energy_collect'];
const RIVS = ['mascot_celebrate', 'badge_crest', 'reward_chest'];
// category streak counts, chosen to land on three different medal tiers
const CAT_COUNT = { workout: 2, meal: 7, steps: 14 };
// Owner rule 2026-12-15: the badge wears the STREAK TIER colour (fittyTier.ts), each tier's
// face top and its second colour. The crest must paint its own tier's colours and none of another tier's.
const MEDAL_HEX = {
  spark: ['#9dff00', '#3f7f00'], blaze: ['#c4122f', '#8f001a'],
  frost: ['#0fa3a8', '#0b6b6e'], legend: ['#ffd700', '#a855f7'],
};
/** The hue class (classOf) each tier's crest must show. */
const MEDAL_CLASS = { spark: 'lime', blaze: 'red', frost: 'emerald', legend: 'gold' };
const wearsMedal = (colors, want) => {
  const seen = new Set(colors);
  const others = Object.entries(MEDAL_HEX).filter(([k]) => k !== want).flatMap(([, v]) => v);
  return MEDAL_HEX[want].every((h) => seen.has(h)) && !others.some((h) => seen.has(h));
};
/** The icon layer the drawn crest is showing ('IconSteps' | 'IconWorkout' | 'IconMeal'). */
const ICON_FOR = { steps: 'IconSteps', workout: 'IconWorkout', meal: 'IconMeal' };
const MEDAL_FOR = (n) => (n >= 30 ? 'legend' : n >= 14 ? 'frost' : n >= 7 ? 'blaze' : 'spark');
const BANNER = 'Perfect Trifecta Day! Come back tomorrow to evolve your badges.';

// ── the baseline flame palette: every colour literal in the flame sources as they were
// before this goal's work started (d411394), so a recoloured flame shows up ──
const BASE_REV = 'd411394';
const FLAME_SOURCES = [
  'src/components/fitty/celebrate/CategoryFlame.tsx',
  'src/components/fitty/celebrate/CategoryStreakScreen.tsx',
  'src/components/fitty/celebrate/GrandFinale.tsx',
  'src/components/fitty/celebrate/BadgeCrest.tsx',
  'src/components/fitty/fittyTier.ts',
];
const baseFlameHex = new Set(['#000000', '#ffffff']);
for (const f of FLAME_SOURCES) {
  try {
    const src = execSync(`git show ${BASE_REV}:${f}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const m of src.matchAll(/#[0-9a-fA-F]{6}\b/g)) baseFlameHex.add(m[0].toLowerCase());
    for (const m of src.matchAll(/#([0-9a-fA-F]{3})\b/g)) baseFlameHex.add(`#${[...m[1]].map((c) => c + c).join('')}`.toLowerCase());
  } catch { /* file did not exist at the base: nothing to compare */ }
}

// ── the harness: real hosts, stand-in services ──
const HARNESS = `
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { FittyVictoryWatcher } from '/src/components/fitty/FittyVictoryWatcher.tsx';
import { LogChestHost } from '/src/components/fitty/LogChestHost.tsx';
import { GrandFinaleHost } from '/src/components/fitty/celebrate/GrandFinaleHost.tsx';
import { TodayMission } from '/src/components/TodayMission.tsx';
import { celebrateTask } from '/src/components/fitty/fittyVictory.ts';
import { XP_AWARDED_EVENT } from '/src/services/xpService.ts';
import { setWinStats } from '/src/components/fitty/winStats.ts';
import { buildMission } from '/src/services/missionUtils.ts';
const h = React.createElement;
const S = window.__rw = { workouts: 0, meals: 0, steps: 0, points: 485 };
const mission = () => buildMission({ hour: 18, goal: 'fat_loss', weightKg: 72, calorieTarget: 2000,
  caloriesConsumed: S.meals * 650, mealsLogged: S.meals, workoutsToday: S.workouts, steps: S.steps, stepGoal: 8000, streak: 14 });
window.__mission = mission;
const bump = () => window.dispatchEvent(new Event('rw:update'));
const Home = () => {
  const [, set] = useState(0);
  useEffect(() => { const on = () => set((n) => n + 1); window.addEventListener('rw:update', on); return () => window.removeEventListener('rw:update', on); }, []);
  return h('div', { 'data-testid': 'rw-home', style: { padding: 16, background: '#000', minHeight: '100vh' } },
    h(TodayMission, { mission: mission(), loading: false, uid: 'proof', caloriesBurned: 310, activeMinutes: 32, onAction: () => {}, streak: 14 }));
};
window.__do = {
  workout: () => { S.workouts = 1; bump(); celebrateTask('workout', { kcal: 310, completion: 100, minutes: 32, xp: Promise.resolve({ awarded: 60 }) }); },
  meal: (n) => {
    S.meals = n; bump();
    setWinStats('meal', { kcal: 520, protein: 38 });
    // the meal screen's own bare call (a no-op by design), then the server's XP award
    celebrateTask('meal');
    S.points += 30;
    window.dispatchEvent(new CustomEvent(XP_AWARDED_EVENT, { detail: { reason: 'meal', awarded: 30, base: 30, multiplier: 1, points: S.points } }));
  },
  steps: (n) => { S.steps = n; bump(); },
};
try {
  localStorage.clear();
  localStorage.setItem('ff_stickers', 'off');
} catch {}
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  h(Home), h(FittyVictoryWatcher, { uid: 'proof', streak: 14, points: 485 }), h(LogChestHost), h(GrandFinaleHost)));
window.__ready = true;
`;

const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" /><link rel="icon" href="data:," /></head>
<body style="background:#000;margin:0"><div id="root"></div><script type="module" src="/@id/virtual:rw-harness"></script></body></html>`;

// Stand-ins: each re-exports the real module and overrides only what touches the network.
const STUBS = {
  auth: "const profile = { uid: 'proof', points: 485, streak: 14, goal: 'fat_loss', weight: 72, displayName: 'Proof', stepGoal: 8000 }; export const useAuth = () => ({ profile, user: { uid: 'proof' }, loading: false }); export default useAuth;",
  xp: `export * from '/src/services/xpService.ts';
const Q = { workout: 15, meal: 20, steps: 25 };
export const comboToday = () => 1;
export const claimFullDay = async () => null;
export const claimQuestChest = async (_uid, kind) => { await new Promise((r) => setTimeout(r, window.__questDelay ?? 250)); if (window.__questFail) throw new Error('offline'); window.__rw.points += Q[kind] || 0; (window.__claims ||= []).push(kind); return { awarded: Q[kind] || 0, points: window.__rw.points }; };
export const claimTrifecta = async () => { await new Promise((r) => setTimeout(r, 500)); window.__rw.points += 200; (window.__claims ||= []).push('trifecta'); return { chest: 100, bonus: 100, points: window.__rw.points, boostUntil: Date.now() + 30 * 60000 }; };
export const boostActiveUntil = () => 0;
export const awardXp = async () => null;`,
  league: `export * from '/src/services/leagueService.ts';
import { leagueWeekKey } from '/src/lib/leagueUtils.ts';
export const watchLeagueStatus = (_uid, onData) => { const id = setTimeout(() => onData({ division: 'silver', week: leagueWeekKey(Date.now()), groupId: 'g1', lastResult: null }), 50); return () => clearTimeout(id); };
const names = ['Aisha', 'Ken', 'Mei', 'Raj', 'Lina', 'Omar', 'Sara', 'Tom', 'Zoe', 'Ali', 'Ben', 'Cara'];
const rows = (me) => [...names.map((n, i) => ({ uid: 'u' + i, name: n, photoURL: '', points: 600 - i * 40, reachedAt: i })), { uid: 'proof', name: 'You', photoURL: '', points: me, reachedAt: 99 }];
export const watchLeagueGroup = (_g, onData) => { const a = setTimeout(() => onData(rows(250)), 60); /* something else lands first (a mission's own Energy): not the Trifecta's 200 */ const m = setTimeout(() => onData(rows(275)), 700); const b = setTimeout(() => onData(rows(475)), 1500); return () => { clearTimeout(a); clearTimeout(m); clearTimeout(b); }; };`,
  cat: `export * from '/src/components/fitty/celebrate/categoryStreaks.ts';
const C = ${JSON.stringify(CAT_COUNT)};
const week = () => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return { key: d.toISOString().slice(0, 10), date: d, state: 'done' }; });
const one = (kind) => ({ kind, count: C[kind], prev: C[kind] - 1, week: week(), firstToday: true, everBadge: false });
export const loadCatStreak = async (_p, kind) => one(kind);
export const warmCatStreaks = () => {};
export const loadAllCatStreaks = async () => ({ workout: one('workout'), meal: one('meal'), steps: one('steps') });`,
  win: `export * from '/src/components/fitty/winData.ts';
// one missed day, so no Perfect Week screen joins the activity flows
const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return { key: d.toISOString().slice(0, 10), date: d, state: i === 1 ? 'missed' : 'done' }; });
export const loadWinData = async () => ({ week, meals: window.__rw.meals, mission: window.__mission() });`,
  data: `export * from '/src/services/dataService.ts';
export const checkAndUpdateStreak = async () => null;
export const getDailySummary = async () => null;`,
  review: 'export const maybeAskForReview = async () => {};',
};
const STUB_OF = [
  [/(^|\/)useAuth(\.tsx?)?$/, 'auth'],
  [/(^|\/)services\/xpService(\.ts)?$/, 'xp'],
  [/(^|\/)services\/leagueService(\.ts)?$/, 'league'],
  [/categoryStreaks(\.ts)?$/, 'cat'],
  [/(^|\/)winData(\.ts)?$/, 'win'],
  [/(^|\/)services\/dataService(\.ts)?$/, 'data'],
  [/(^|\/)services\/reviewService(\.ts)?$/, 'review'],
];
// CONTROL (since 2026-12-16): the 2026-12-13 self-playing beats put back (summary, streak and badge move on by
// themselves). The "every screen waits for its own button" check must then FAIL.
const CONTROLS = {
  auto: [{ file: /components[\\/]fitty[\\/]FittyVictoryStage\.tsx$/, from: 'const AUTO_BEATS: ReadonlySet<Step> = new Set<Step>([]);', to: "const AUTO_BEATS: ReadonlySet<Step> = new Set<Step>(['summary', 'catStreak', 'badge']);" }],
  // CONTROL (Codex r8): the button's own clock switched off (it shows when the beats end, as before),
  // and the chest's Energy flies with nothing to keep clear of (as before)
  r8: [
    { file: /components[\\/]fitty[\\/]FittyVictoryStage\.tsx$/, from: 'const ctaDue = ctaStep === step;', to: 'const ctaDue = false;' },
    { file: /components[\\/]fitty[\\/]ChestScreen\.tsx$/, from: ' pulse={idle} clear={clearOf} />', to: ' pulse={idle} />' },
  ],
};
let controlOn = false; // false, or a name in CONTROLS
const controlHits = new Set();
const plugin = {
  name: 'reward-e2e-proof',
  enforce: 'pre',
  transform(code, id) {
    if (!controlOn) return null;
    let src = null;
    for (const c of CONTROLS[controlOn]) {
      if (!c.file.test(id.split('?')[0])) continue;
      src ??= code.replace(/\r\n/g, '\n');
      if (!src.includes(c.from)) continue;
      controlHits.add(`${controlOn}:${c.from}`);
      src = src.replace(c.from, c.to);
    }
    return src;
  },
  resolveId(source, importer) {
    if (source === 'virtual:rw-harness') return '\0rw-harness';
    // a stand-in's own `export * from` reaches the real module
    if (importer && importer.startsWith('\0rw-')) return null;
    for (const [re, name] of STUB_OF) if (re.test(source)) return `\0rw-${name}`;
    return null;
  },
  load(id) {
    if (id === '\0rw-harness') return HARNESS;
    if (id.startsWith('\0rw-')) return STUBS[id.slice(4)] ?? null;
    return null;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/rw-harness.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};

// ── in-page instruments, installed before any app code runs ──
const INSTRUMENTS = () => {
  const W = window;
  W.__sfx = []; W.__decoded = []; W.__phases = []; W.__cardReveal = {}; W.__canvasDraws = []; W.__domBalls = [];
  W.__trackCanvas = false;
  // a digit roller: an sr-only value beside aria-hidden columns that each hold a vertical digit strip
  W.__odometers = (sel) => [...document.querySelectorAll(`${sel} .sr-only`)].filter((e) => {
    const strip = e.nextElementSibling;
    return !!strip && strip.getAttribute('aria-hidden') === 'true' && strip.querySelectorAll('.flex-col').length > 0;
  }).length + document.querySelectorAll(`${sel} [data-testid*="odometer"]`).length;
  W.__curStep = () => {
    const g = document.querySelector('[data-testid="grand-finale"]');
    if (g) return `G:${g.getAttribute('data-step')}`;
    const v = document.querySelector('[data-testid="fitty-victory"]');
    if (v) return `${v.getAttribute('data-kind')}:${v.getAttribute('data-step')}`;
    if (document.querySelector('[data-testid="log-chest"]')) return 'logchest';
    return 'home';
  };
  // which sound file each decoded buffer came from
  const abUrl = new WeakMap();
  const bufUrl = new WeakMap();
  const oAB = Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer = async function arrayBuffer() { const ab = await oAB.call(this); try { abUrl.set(ab, this.url); } catch { /* */ } return ab; };
  const BAC = W.BaseAudioContext || W.AudioContext;
  if (BAC) {
    const oDec = BAC.prototype.decodeAudioData;
    BAC.prototype.decodeAudioData = function decodeAudioData(ab, ...rest) {
      const url = abUrl.get(ab);
      return Promise.resolve(oDec.call(this, ab, ...rest)).then((b) => { if (url && b) { bufUrl.set(b, url); W.__decoded.push(url); } return b; });
    };
    const oStart = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function start(...a) {
      W.__sfx.push({ src: (this.buffer && bufUrl.get(this.buffer)) || 'buffer', t: performance.now(), step: W.__curStep() });
      return oStart.apply(this, a);
    };
    const oOsc = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function start(...a) { W.__sfx.push({ src: 'synth', t: performance.now(), step: W.__curStep() }); return oOsc.apply(this, a); };
  }
  const oPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function play() {
    if (this.tagName === 'AUDIO' || /\.mp3/.test(this.currentSrc || this.src || '')) W.__sfx.push({ src: this.currentSrc || this.src, t: performance.now(), step: W.__curStep() });
    return oPlay.call(this);
  };
  // canvas draws (energy balls are painted on canvases), in page coordinates
  for (const m of ['arc', 'drawImage']) {
    const o = CanvasRenderingContext2D.prototype[m];
    CanvasRenderingContext2D.prototype[m] = function draw(...a) {
      if (W.__trackCanvas) {
        try {
          let x; let y;
          if (m === 'arc') { [x, y] = a; } else if (a.length === 9) { x = a[5] + a[7] / 2; y = a[6] + a[8] / 2; } else if (a.length === 5) { x = a[1] + a[3] / 2; y = a[2] + a[4] / 2; } else { [, x, y] = a; }
          const tr = this.getTransform();
          const X = tr.a * x + tr.c * y + tr.e; const Y = tr.b * x + tr.d * y + tr.f;
          const cv = this.canvas; const r = cv.getBoundingClientRect();
          cv.__rwid ||= Math.random().toString(36).slice(2, 7);
          const px = r.left + (X * r.width) / cv.width; const py = r.top + (Y * r.height) / cv.height;
          if (r.width > 0 && r.height > 0 && Number.isFinite(px) && Number.isFinite(py)) W.__canvasDraws.push({ id: cv.__rwid, f: W.__frame, x: r.left + (X * r.width) / cv.width, y: r.top + (Y * r.height) / cv.height });
        } catch { /* */ }
      }
      return o.apply(this, a);
    };
  }
  // Codex r8: no Energy ball within 24 px of a total or a headline. Every sprite a full-screen
  // canvas draws on a chest screen is measured (edge to edge, its glow included) against the text
  // on screen in that frame; the closest pass per screen and text is kept.
  W.__clear = {};
  const textBox = (el, own) => {
    if (!el) return null;
    let r = el.getBoundingClientRect();
    if (!own) { const rg = document.createRange(); rg.selectNodeContents(el); r = rg.getBoundingClientRect(); }
    return r.width && r.height ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null;
  };
  const zonesNow = () => {
    const out = [];
    const add = (name, el, own) => { const b = textBox(el, own); if (b) out.push({ name, ...b }); };
    const digits = (root) => [...document.querySelectorAll(`${root} .sr-only`)].find((e) => /^[\d,]+$/.test((e.textContent ?? '').trim()))?.parentElement ?? null;
    const chest = document.querySelector('[data-testid="win-chest"]');
    if (chest) {
      add('headline', chest.querySelector('h2')); add('chest name', chest.querySelector('h2 + p'));
      // a rolling number is read by its own window (its digit strips are taller than what shows)
      add('amount', chest.querySelector('[data-testid="chest-amount"] p'), true);
      add('meter digits', digits('[data-xp-anchor]'), true);
    }
    const grand = document.querySelector('[data-testid="grand-chest"]');
    if (grand) { add('kicker', grand.querySelector('p')); add('headline', grand.querySelector('h2')); add('meter digits', digits('[data-testid="grand-energy-pill"]'), true); }
    return out;
  };
  let zf = -1; let zs = [];
  // The screen is read once a frame, and a canvas is measured only on a chest screen. (2026-12-17: Rive's canvas
  // renderer calls drawImage once per mesh, many times a frame; reading the screen and the canvas box on every one
  // forced a layout each time, ~200 ms of every 3 s on the summary, a cost the app itself never pays.)
  let cf = -1; let cs = 'home';
  const oImg = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function drawImage(...a) {
    try {
      if (cf !== W.__frame) { cf = W.__frame; cs = W.__curStep(); }
      const cur = cs;
      const r = (/:quest$/.test(cur) || cur === 'G:chest') ? this.canvas.getBoundingClientRect() : null;
      const cv = this.canvas;
      if (r && r.width >= innerWidth - 2 && r.height >= innerHeight - 2 && (a.length === 5 || a.length === 9)) {
        const [x, y, w] = a.length === 9 ? [a[5] + a[7] / 2, a[6] + a[8] / 2, a[7]] : [a[1] + a[3] / 2, a[2] + a[4] / 2, a[3]];
        const tr = this.getTransform(); const k = r.width / cv.width;
        const X = (tr.a * x + tr.c * y + tr.e) * k + r.left; const Y = (tr.b * x + tr.d * y + tr.f) * k + r.top; const R = (w / 2) * tr.a * k;
        if (zf !== W.__frame) { zf = W.__frame; zs = zonesNow(); }
        for (const z of zs) {
          const gap = Math.hypot(Math.max(z.l - X, 0, X - z.r), Math.max(z.t - Y, 0, Y - z.b)) - R;
          const rec = (W.__clear[cur] ||= {});
          if (rec[z.name] === undefined || gap < rec[z.name]) rec[z.name] = Math.round(gap * 10) / 10;
        }
      }
    } catch { /* */ }
    return oImg.apply(this, a);
  };
  // every tap the run makes, and what it landed on
  W.__taps = [];
  W.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('button,[role="button"]') : null;
    W.__taps.push({ t: performance.now(), step: W.__curStep(), on: b ? (b.getAttribute('data-testid') || b.textContent.trim().slice(0, 24)) : 'background' });
  }, true);
  // raw painted colours, as the node side's colorsIn / drawnColorsIn / canvasColorsIn read them
  W.__rawColors = (s) => {
    const out = [];
    document.querySelectorAll(s).forEach((root) => {
      root.querySelectorAll('*').forEach((el) => {
        const cs = getComputedStyle(el);
        if (el instanceof SVGElement) {
          for (const p of ['fill', 'stroke']) { const v = cs[p]; if (v && !v.startsWith('url') && v !== 'none') out.push(v); }
          if (el.tagName.toLowerCase() === 'stop') out.push(cs.stopColor || el.getAttribute('stop-color'));
        } else {
          out.push(cs.backgroundColor);
          const bg = cs.backgroundImage; if (bg && bg !== 'none') for (const m of bg.matchAll(/rgba?\([^)]+\)|#[0-9a-f]{3,8}/gi)) out.push(m[0]);
        }
      });
    });
    return out;
  };
  W.__rawDrawn = (s) => {
    const out = [];
    document.querySelectorAll(s + ' [data-drawn="playing"] svg').forEach((leaf) => {
      if (Number(getComputedStyle(leaf).opacity) <= 0.5) return;
      leaf.querySelectorAll('*').forEach((el) => {
        const cs = getComputedStyle(el);
        if (el.tagName.toLowerCase() === 'stop') { if (Number(cs.stopOpacity) > 0.5) out.push(cs.stopColor); return; }
        for (const p of ['fill', 'stroke']) { const v = cs[p]; if (v && !v.startsWith('url') && v !== 'none') out.push(v); }
      });
    });
    return out;
  };
  W.__rawCanvas = (s) => {
    const cv = document.querySelector(s + ' canvas');
    if (!cv || !cv.width || !cv.height) return [];
    const N = 20;
    const c = document.createElement('canvas'); c.width = N; c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(cv, cv.width * 0.2, cv.height * 0.2, cv.width * 0.6, cv.height * 0.6, 0, 0, N, N);
    const d = g.getImageData(0, 0, N, N).data;
    const out = [];
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) out.push('rgb(' + d[i] + ', ' + d[i + 1] + ', ' + d[i + 2] + ')');
    return out;
  };
  // The beats play by themselves now, so each one is sampled from inside the page, on its
  // own clock, the moment it has landed (a node-side poll would miss a 2 s beat).
  W.__stepLog = []; W.__samples = {}; W.__ctaLog = []; W.__league = {};
  // the button that is up, if it can be pressed, and what it is ('optional' | 'early' | 'ready')
  const usableCta = () => {
    const b = document.querySelector('[data-testid="grand-finale"] [data-testid="grand-cta"]') || (document.querySelector('[data-testid="grand-finale"]') ? null : document.querySelector('[data-testid="fitty-victory-cta"]'));
    if (!b || b.disabled) return null;
    const r = b.getBoundingClientRect();
    if (r.height <= 30 || r.top < 0 || r.bottom > innerHeight + 2) return null;
    let op = 1;
    for (let e = b; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    return op > 0.9 ? b.getAttribute('data-cta') : null;
  };
  const ctaNow = () => {
    const b = document.querySelector('[data-testid="fitty-victory-cta"]');
    if (!b) return { present: false, hidden: true };
    let op = 1;
    for (let e = b; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    return { present: true, text: b.textContent.trim(), hidden: b.disabled || op < 0.5, auto: b.getAttribute('data-auto') };
  };
  const onBeat = (cur) => {
    const [kind, step] = cur.split(':');
    if (kind === 'G' || !step) return;
    const rec = (W.__samples[kind] ||= {});
    const still = () => W.__curStep() === cur;
    if (step === 'summary') {
      const poll = setInterval(() => {
        if (!still()) { clearInterval(poll); return; }
        const f = document.querySelector('[data-rive-name="fitty_live"][data-rive="playing"] canvas, [data-drawn-name="mascot_celebrate"][data-drawn="playing"]');
        if (f) { rec.fitty = document.querySelector('[data-testid="win-summary-fitty"]')?.getAttribute('data-art-kind') ?? null; clearInterval(poll); }
      }, 50);
      setTimeout(() => { if (still()) rec.ctaSummary = ctaNow(); }, 300);
      setTimeout(() => { if (still()) rec.odoSummary = W.__odometers('[data-testid="win-summary"]'); }, 1200);
    }
    if (step === 'catStreak') {
      setTimeout(() => {
        if (!still()) return;
        rec.flames = ['[data-testid^="cat-flame-"]', '[data-testid="master-ignite"]'].map((sel) => ({ sel, colors: W.__rawColors(sel) }));
        rec.odoCat = W.__odometers('[data-testid="cat-streak"]');
        const w = document.querySelector('[data-testid="cat-week"]');
        rec.tracker = w ? { items: w.children.length, letters: (w.textContent || '').replace(/\s+/g, '') } : null;
        rec.ctaStreak = ctaNow();
        // particles behind the words: the flame's layer is under the count and the line
        const flame = document.querySelector('[data-testid^="cat-flame-"]');
        const line = document.querySelector('[data-testid="cat-streak"] h2');
        rec.flameZ = flame && line ? { flame: getComputedStyle(flame).zIndex, line: getComputedStyle(line).zIndex } : null;
        // the flame keeps burning after it has caught: its flicker loop is running (a moving transform)
        const fl = document.querySelector('[data-testid="cat-flame-flicker"]');
        // (waits up to 0.9 s for the first move: on a laptop that draws ~10 frames a second it starts after this read, 2026-12-25;
        // rec.flickerAt says when it was seen. The control: the same read on an element that never moves)
        const sample = (el, done) => { const t0 = performance.now(); const poll = setInterval(() => {
          const a = getComputedStyle(el).transform;
          if (a === 'none' && performance.now() - t0 < 900) return;
          clearInterval(poll); setTimeout(() => done([a, getComputedStyle(el).transform], Math.round(760 + performance.now() - t0 - 120)), 120);
        }, 16); };
        rec.flicker = null;
        if (fl) sample(fl, (v, at) => { rec.flicker = v; rec.flickerAt = at; });
        const dead = document.createElement('i'); document.body.appendChild(dead); sample(dead, (v) => { rec.flickerDead = v; dead.remove(); });
      // the streak beat is ~1.1 s now (0.22 s anticipation, 0.42 s ignition, 0.26 s settle): sampled once it has caught
      }, 760);
    }
    if (step === 'badge') {
      let newAt = 0;
      const poll = setInterval(() => {
        if (!still()) { clearInterval(poll); return; }
        const el = document.querySelector('[data-testid="badge-screen"]');
        const art = el?.getAttribute('data-art');
        if (!el || (art !== 'rive' && art !== 'fallback')) return;
        rec.sheen ||= !!document.querySelector('[data-testid="badge-sheen"]');
        if (el.getAttribute('data-phase') !== 'new') return;
        if (!newAt) { newAt = performance.now(); return; }
        // the medal beat ends ~0.55 s after the clang now: sampled while it bounces and shines
        // (an ordinary day is in its new medal from the start: it is sampled once its band of light is up)
        if (performance.now() - newAt < 300 || (!rec.sheen && performance.now() - newAt < 1250)) return;
        clearInterval(poll);
        const kindOf = el.getAttribute('data-art-kind');
        const sel = '[data-testid="badge-screen"] [data-testid^="crest-"]';
        const crest = document.querySelector(sel);
        let icons = [];
        if (crest) {
          const layers = [...crest.querySelectorAll('[data-n^="Icon"]')].filter((l) => l.getAttribute('data-n') !== 'Icon');
          icons = !layers.length ? ['Icon' + crest.getAttribute('data-testid').slice(6).replace(/^./, (c) => c.toUpperCase())]
            : layers.filter((l) => [...l.querySelectorAll('svg')].some((v) => Number(getComputedStyle(v).opacity) > 0.5)).map((l) => l.getAttribute('data-n'));
        }
        const m = document.querySelector('[data-testid="badge-medal"]');
        rec.badge = { art, kind: kindOf, raw: kindOf === 'drawn' ? W.__rawDrawn(sel) : art === 'rive' ? W.__rawCanvas(sel) : W.__rawColors(sel), icons,
          milestone: el.getAttribute('data-milestone'), cta: ctaNow(), sheen: !!rec.sheen || !!document.querySelector('[data-testid="badge-sheen"]'),
          title: el.querySelector('h2')?.textContent?.trim() ?? null, rest: m ? getComputedStyle(m).transform : null };
      }, 40);
    }
  };
  // per-frame bookkeeping: frame counter, frame times, card reveals, DOM ball positions
  W.__frame = 0; W.__ft = null;
  let last = 0;
  let lastStep = 'home';
  const tick = (now) => {
    W.__frame += 1;
    if (W.__ft && last) W.__ft.push(now - last);
    if (last && now - last > 30) (W.__gaps ||= []).push({ t: Math.round(now), d: Math.round(now - last), step: W.__curStep() });
    last = now;
    const cur = W.__curStep();
    if (cur !== lastStep) { lastStep = cur; W.__stepLog.push({ t: now, step: cur }); W.__ctaLog.push({ step: cur, at: null, kind: null, readyAt: null }); onBeat(cur); }
    // the button's own clock: when this screen first had a usable button (and what kind), and when it became the one the flow waits on
    {
      const rec = W.__ctaLog[W.__ctaLog.length - 1];
      if (rec && rec.step === cur && cur !== 'home' && rec.readyAt === null && W.__frame % 2 === 0) {
        const kind = usableCta();
        const ms = Math.round(now - W.__stepLog[W.__stepLog.length - 1].t);
        if (kind && rec.at === null) { rec.at = ms; rec.kind = kind; }
        if (kind === 'ready') rec.readyAt = ms;
      }
    }
    // the league: its screen, a "Loading" line if one shows, and the board
    if (cur === 'G:league') {
      W.__league.at ??= now;
      if (W.__league.loading === undefined && document.querySelector('[data-testid="grand-league-loading"]')) W.__league.loading = now;
      if (W.__league.board === undefined && document.querySelector('[data-testid="grand-league-table"]')) W.__league.board = now;
    }
    // the quest chest sends its Energy to the pill by itself: track the balls from that frame on
    if (W.__autoTrack && !W.__trackCanvas && document.querySelector('[data-testid="win-quest-chest"][data-fly="true"]')) {
      W.__canvasDraws = []; W.__domBalls = []; W.__trackCanvas = true; W.__flyAt = now;
    }
    // the Grand Chest's title while it is still shut
    const gc = document.querySelector('[data-testid="grand-chest"]');
    if (gc && /drop|ready|rattle/.test(gc.getAttribute('data-phase') || '')) { const tx = gc.querySelector('h2')?.textContent?.trim(); if (tx && !(W.__grandTitles ||= []).includes(tx)) W.__grandTitles.push(tx); }
    const cards = document.querySelector('[data-testid="win-summary-cards"]');
    if (cards) {
      const kind = document.querySelector('[data-testid="fitty-victory"]')?.getAttribute('data-kind') || '?';
      const rec = (W.__cardReveal[kind] ||= { seenAt: now, at: [] });
      [...cards.children].forEach((c, i) => {
        if (rec.at[i] != null) return;
        const cs = getComputedStyle(c);
        if (Number(cs.opacity) > 0.05 && c.getBoundingClientRect().width > 0) rec.at[i] = now;
      });
    }
    if (W.__trackCanvas) {
      document.querySelectorAll('[data-testid*="energy-ball"],[data-testid*="fly-ball"],[data-testid*="flying-orb"]').forEach((el, i) => {
        const r = el.getBoundingClientRect();
        W.__domBalls.push({ i, f: W.__frame, x: r.left + r.width / 2, y: r.top + r.height / 2 });
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // every data-phase / data-open change, timed (to line sounds up with impacts)
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes' && (m.attributeName === 'data-phase' || m.attributeName === 'data-open' || m.attributeName === 'data-step')) {
        W.__phases.push({ t: performance.now(), id: m.target.getAttribute('data-testid'), attr: m.attributeName, v: m.target.getAttribute(m.attributeName) });
      }
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-phase', 'data-open', 'data-step'] });
  // every Rive asset whose artwork reached the screen (data-rive="playing": past Rive's splash, not the fallback)
  W.__rivePlayed = [];
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.target.getAttribute('data-rive') === 'playing') W.__rivePlayed.push({ t: performance.now(), name: m.target.getAttribute('data-rive-name') });
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-rive'] });
  // every drawn celebration scene (drawn/DrawnAsset) whose artwork reached the screen
  W.__drawnPlayed = [];
  const drawnSeen = new WeakSet();
  const noteDrawn = (el) => {
    if (el.getAttribute('data-drawn') !== 'playing' || drawnSeen.has(el)) return;
    drawnSeen.add(el);
    W.__drawnPlayed.push({ t: performance.now(), name: el.getAttribute('data-drawn-name'), layers: el.querySelectorAll('svg, img').length });
  };
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes') noteDrawn(m.target);
      else m.addedNodes.forEach((n) => { if (n.nodeType === 1) { if (n.matches('[data-drawn]')) noteDrawn(n); n.querySelectorAll('[data-drawn]').forEach(noteDrawn); } });
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-drawn'] });
};

// ── colour helpers ──
const toHex = (c) => {
  if (!c) return null;
  const s = String(c).trim().toLowerCase();
  if (s.startsWith('#')) return s.length === 4 ? `#${[...s.slice(1)].map((x) => x + x).join('')}` : s.slice(0, 7);
  const m = s.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/);
  if (!m) return null;
  if (m[4] !== undefined && Number(m[4]) === 0) return null;
  return `#${[m[1], m[2], m[3]].map((v) => Math.round(Number(v)).toString(16).padStart(2, '0')).join('')}`;
};
const hsl = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255; const g = ((n >> 8) & 255) / 255; const b = (n & 255) / 255;
  const max = Math.max(r, g, b); const min = Math.min(r, g, b); const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min; const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return { h, s, l };
};
const classOf = (hex) => {
  const { h, s, l } = hsl(hex);
  if (l < 0.08 || l > 0.97) return 'neutral';
  if (s < 0.14 && l >= 0.4) return 'silver';
  if (s < 0.14) return 'neutral';
  if (h >= 15 && h < 39 && s > 0.3) return 'bronze';
  if (h >= 39 && h < 58 && s > 0.55) return 'gold';
  if (h >= 62 && h < 100 && s > 0.6) return 'lime';
  if (h >= 160 && h < 200 && s > 0.35) return 'emerald';
  if (h >= 255 && h < 300 && s > 0.35) return 'violet';
  if (h >= 300 || h < 15) return 'red';
  return 'other';
};
/** Every painted colour inside the elements matched by `sel`: SVG fills/strokes, gradient stops, CSS colours. */
const colorsIn = (page, sel) => page.evaluate((s) => {
  const out = [];
  document.querySelectorAll(s).forEach((root) => {
    root.querySelectorAll('*').forEach((el) => {
      const cs = getComputedStyle(el);
      if (el instanceof SVGElement) {
        for (const p of ['fill', 'stroke']) { const v = cs[p]; if (v && !v.startsWith('url') && v !== 'none') out.push(v); }
        if (el.tagName.toLowerCase() === 'stop') out.push(cs.stopColor || el.getAttribute('stop-color'));
      } else {
        out.push(cs.backgroundColor);
        const bg = cs.backgroundImage; if (bg && bg !== 'none') for (const m of bg.matchAll(/rgba?\([^)]+\)|#[0-9a-f]{3,8}/gi)) out.push(m[0]);
      }
    });
  });
  return out;
}, sel).then((list) => list.map(toHex).filter(Boolean));

/**
 * Colours painted on the first canvas inside `sel` (the Rive crest): a grid of samples
 * over the middle of the artwork, read through a copy so the Rive canvas is untouched.
 */
const canvasColorsIn = (page, sel) => page.evaluate((s) => {
  const cv = document.querySelector(`${s} canvas`);
  if (!cv || !cv.width || !cv.height) return [];
  const N = 20;
  const c = document.createElement('canvas'); c.width = N; c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true });
  // the medal disc: the middle 60% of the artboard
  g.drawImage(cv, cv.width * 0.2, cv.height * 0.2, cv.width * 0.6, cv.height * 0.6, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data;
  const out = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) out.push(`rgb(${d[i]}, ${d[i + 1]}, ${d[i + 2]})`);
  return out;
}, sel).then((list) => list.map(toHex).filter(Boolean));
/**
 * Colours of the drawn crest inside `sel` (drawn/DrawnAsset): the fills, strokes and
 * gradient stops of the SVG leaves that are showing (opacity above 0.5), so the four
 * medal poses that are faded out do not count.
 */
const drawnColorsIn = (page, sel) => page.evaluate((s) => {
  const out = [];
  document.querySelectorAll(`${s} [data-drawn="playing"] svg`).forEach((leaf) => {
    if (Number(getComputedStyle(leaf).opacity) <= 0.5) return;
    leaf.querySelectorAll('*').forEach((el) => {
      const cs = getComputedStyle(el);
      if (el.tagName.toLowerCase() === 'stop') { if (Number(cs.stopOpacity) > 0.5) out.push(cs.stopColor); return; }
      for (const p of ['fill', 'stroke']) { const v = cs[p]; if (v && !v.startsWith('url') && v !== 'none') out.push(v); }
    });
  });
  return out;
}, sel).then((list) => list.map(toHex).filter(Boolean));
/** Waits until the screen matched by `sel` has its art: the Rive artwork is playing, or it runs on its fallback. */
const artReady = (page, sel, timeout = 12000) => page.waitForFunction((s) => {
  const el = document.querySelector(s);
  if (!el) return false;
  const art = el.getAttribute('data-art');
  return art === 'rive' || art === 'fallback';
}, sel, { timeout }).then(() => page.getAttribute(sel, 'data-art')).catch(() => null);
/** 'drawn' (the app's own art), 'rive' (the .riv) or 'fallback', once the art is on screen. */
const artKind = (page, sel) => page.getAttribute(sel, 'data-art-kind').catch(() => null);

// ── server + browser ──
const vite = await createViteServer({ cacheDir: `node_modules/.vite-reward-${PORT}`, server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin] });
await vite.listen();
const base = `http://127.0.0.1:${PORT}`;
const launch = async () => {
  const args = ['--autoplay-policy=no-user-gesture-required'];
  const headless = !process.env.RW_HEADED;
  for (const channel of ['chrome', 'msedge', undefined]) {
    try { return await chromium.launch(channel ? { channel, headless, args } : { headless, args }); } catch { /* next */ }
  }
  throw new Error('no browser');
};
const browser = await launch();
await warmPage(browser, `${base}/rw-harness.html`);
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await ctx.addInitScript(INSTRUMENTS);
const page = await ctx.newPage();
const consoleErrors = [];
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
const responses = [];
page.on('response', (r) => { const u = r.url(); if (r.status() >= 400) consoleErrors.push(`HTTP ${r.status()} ${u}`); if (/\/(sounds|animations)\//.test(u)) responses.push({ url: u, status: r.status() }); });

await page.goto(`${base}/rw-harness.html`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 }).catch((e) => {
  console.error(`${C.r}harness did not load${C.x}: ${consoleErrors.join(' | ') || e.message}`);
  process.exit(2);
});
await page.waitForSelector('[data-testid="rw-home"]', { timeout: 30000 }).catch(() => {
  console.error(`${C.r}Home did not render${C.x}: ${consoleErrors.join(' | ').slice(0, 1500)}`);
  process.exit(2);
});
await sleep(1500);

// ── helpers that drive the screens ──
const stepNow = () => page.evaluate(() => window.__curStep());
const ctaSel = (grand) => (grand ? '[data-testid="grand-cta"]' : '[data-testid="fitty-victory-cta"]');
const ctaState = (grand) => page.evaluate((sel) => {
  const b = document.querySelector(sel);
  if (!b) return { present: false };
  const r = b.getBoundingClientRect();
  let op = 1;
  for (let e = b; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
  const onScreen = r.bottom <= innerHeight + 2 && r.top >= 0;
  return { present: true, text: b.textContent.trim(), kind: b.getAttribute('data-cta'), disabled: b.disabled || b.getAttribute('aria-disabled') === 'true', opacity: op, onScreen, usable: !b.disabled && op > 0.9 && onScreen && r.height > 30 };
}, ctaSel(grand));
// presses the button the screen waits on ("ready"), never one that is only there to hurry it
const clickCta = async (grand, timeout = 9000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await ctaState(grand);
    if (s.usable && s.kind === 'ready') {
      // a real tap at the button's centre (the stage may also listen for background taps)
      const box = await page.locator(ctaSel(grand)).first().boundingBox();
      if (box) { await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); return s.text; }
    }
    await sleep(120);
  }
  return null;
};
/** A point on the stage background that is not a button. */
const backgroundPoint = (rootSel) => page.evaluate((sel) => {
  const root = document.querySelector(sel);
  if (!root) return null;
  const r = root.getBoundingClientRect();
  const tries = [[0.06, 0.5], [0.94, 0.5], [0.06, 0.3], [0.94, 0.3], [0.5, 0.16], [0.06, 0.7]];
  for (const [fx, fy] of tries) {
    const x = r.left + r.width * fx; const y = r.top + r.height * fy;
    const el = document.elementFromPoint(x, y);
    if (el && root.contains(el) && !el.closest('button,a,[role="button"]')) return { x, y };
  }
  return null;
}, rootSel);
const frameStats = (deltas) => {
  const d = [...deltas].filter((x) => x > 0 && x < 1000).sort((a, b) => a - b);
  if (!d.length) return { n: 0, p95: NaN, dropped: NaN };
  const p95 = d[Math.min(d.length - 1, Math.floor(d.length * 0.95))];
  const dropped = (d.filter((x) => x > 20).length / d.length) * 100;
  return { n: d.length, p95: Math.round(p95 * 10) / 10, dropped: Math.round(dropped * 10) / 10 };
};
const startFrames = () => page.evaluate(() => { window.__ft = []; });
const stopFrames = () => page.evaluate(() => { const d = window.__ft || []; window.__ft = null; return d; });
const flightPaths = async (pg = page) => {
  const { draws, dom } = await pg.evaluate(() => ({ draws: window.__canvasDraws, dom: window.__domBalls }));
  const paths = new Map();
  // canvas: the i-th draw call of a canvas in each frame is one particle
  const perFrame = new Map();
  for (const d of draws) {
    const k = `${d.id}:${d.f}`;
    const n = perFrame.get(k) ?? 0;
    perFrame.set(k, n + 1);
    const key = `c${d.id}:${n}`;
    if (!paths.has(key)) paths.set(key, []);
    paths.get(key).push(d);
  }
  for (const d of dom) { const key = `d${d.i}`; if (!paths.has(key)) paths.set(key, []); paths.get(key).push(d); }
  const out = [];
  for (const [key, pts] of paths) {
    if (pts.length < 5) continue;
    const a = pts[0]; const b = pts[pts.length - 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 80) continue;
    let dev = 0;
    for (const p of pts) dev = Math.max(dev, Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len);
    out.push({ key, len: Math.round(len), dev: Math.round(dev), endX: Math.round(b.x), endY: Math.round(b.y), n: pts.length });
  }
  return out.sort((p, q) => q.len - p.len);
};
const resetFlights = () => page.evaluate(() => { window.__canvasDraws = []; window.__domBalls = []; window.__trackCanvas = true; });
const stopFlights = () => page.evaluate(() => { window.__trackCanvas = false; });
/** The top-right Energy meter: a test id if there is one, else a number at the top right. */
const meterValue = (pg = page) => pg.evaluate(() => {
  const byId = document.querySelector('[data-testid*="energy-meter"],[data-testid*="energy-pill"],[data-testid*="energy-counter"],[data-testid*="meter"]:not([data-testid^="odometer"])');
  const valueOf = (e) => (e.querySelector('.sr-only')?.textContent ?? e.textContent ?? '');
  const pick = byId ? [byId] : [...document.querySelectorAll('[data-testid="fitty-victory"] .sr-only,[data-testid="grand-finale"] .sr-only')].map((e) => e.parentElement).filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.top < 110 && r.left > innerWidth * 0.45 && /^\s*[\d,.]+\s*$/.test(valueOf(e));
  });
  const el = pick[0];
  if (!el) return null;
  const n = Number(String(valueOf(el)).replace(/[^\d]/g, ''));
  const r = el.getBoundingClientRect();
  // the digits' own box (the balls land beside it, at the meter's icon end)
  const d = (el.matches('.sr-only') ? null : [...el.querySelectorAll('.sr-only')].find((e) => /^[\d,]+$/.test((e.textContent ?? '').trim()))?.parentElement?.getBoundingClientRect()) ?? r;
  return { value: Number.isFinite(n) ? n : null, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), left: Math.round(d.left), right: Math.round(d.right), testid: el.getAttribute('data-testid') };
});
/** A ball's flight ends at the meter: level with it, at its icon end (left of the digits, never on them). */
const atMeter = (p, m) => !!p && !!m && Math.abs(p.endY - m.y) <= 14 && p.endX < m.left && m.left - p.endX <= 70;
const noRewardOnScreen = async (ms) => {
  const t0 = Date.now(); const seen = new Set();
  while (Date.now() - t0 < ms) { const s = await stepNow(); if (s !== 'home') seen.add(s); await sleep(150); }
  return [...seen];
};

const flameSamples = [];
const flameFrom = new Map();
const sampleFlames = async () => { for (const sel of ['[data-testid^="cat-flame-"]', '[data-testid="master-ignite"]', '[data-testid="grand-super-flame"]']) for (const c of await colorsIn(page, sel)) { flameSamples.push(c); flameFrom.set(c, sel); } };
const soundsOnDisk = Object.fromEntries(SOUNDS.map((n) => [n, existsSync(`public/sounds/${n}.mp3`) ? statSync(`public/sounds/${n}.mp3`).size : 0]));
const tapsNow = (pg = page) => pg.evaluate(() => window.__taps.length);
const perfNow = (pg = page) => pg.evaluate(() => performance.now());

/**
 * Plays one activity flow to its end, tapping only when the flow waits for a button (the fewest
 * taps it allows). Since Codex r8 every screen also has a button about 1.8 s in, while it is still
 * playing (data-cta "optional" on a beat that moves on by itself, "early" on one that is still
 * paying): the patient run leaves those alone and presses only a "ready" one; an `eager` run
 * presses any button the moment it can be pressed. The beats are logged and sampled inside the
 * page (INSTRUMENTS). On request, taps the background on a beat to test tap-to-hurry; measures frames.
 */
/**
 * The win stage's step, or null once the stage is really gone. The read waits 500 ms; when it
 * times out because the page's main thread is busy (a cold shader compile, a slow frame) the
 * stage is looked up again (page.$ waits for the thread) and the step read again, for up to
 * 10 s. `legacy`: the old read, which took a timeout for "the flow closed" (2026-12-17: it ended
 * the first workout flow early whenever the summary's first frame took over 500 ms).
 */
const STAGE = '[data-testid="fitty-victory"]';
const readStep = async (pg, { legacy = false } = {}) => {
  if (legacy) return pg.getAttribute(STAGE, 'data-step', { timeout: 500 }).catch(() => null);
  const t0 = Date.now();
  for (;;) {
    let timedOut = false;
    const step = await pg.getAttribute(STAGE, 'data-step', { timeout: 500 }).catch(() => { timedOut = true; return null; });
    if (!timedOut) return step;
    if (!(await pg.$(STAGE))) return null; // really gone
    if (Date.now() - t0 > 10000) return null;
  }
};

const runFlow = async (kind, { skipOn = null, frames = false, pg = page, eager = false } = {}) => {
  const res = { kind, seen: [], beats: [], skip: null, frames: null, flights: [], meter: [], closed: false, taps: 0, tapped: [], testTaps: 0 };
  const t0 = Date.now();
  const tapsFrom = await tapsNow(pg);
  await pg.waitForSelector('[data-testid="fitty-victory"]', { timeout: 20000 }).catch(() => {});
  if (frames) await pg.evaluate(() => { window.__ft = []; });
  const cta = () => pg.evaluate(() => {
    const b = document.querySelector('[data-testid="fitty-victory-cta"]');
    const on = document.querySelector('[data-testid="fitty-victory"]')?.getAttribute('data-step') ?? null;
    if (!b) return { present: false, step: on };
    const r = b.getBoundingClientRect();
    let op = 1;
    for (let e = b; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    return { present: true, step: on, text: b.textContent.trim(), kind: b.getAttribute('data-cta'), usable: !b.disabled && op > 0.9 && r.bottom <= innerHeight + 2 && r.top >= 0 && r.height > 30, x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const bgPoint = () => pg.evaluate(() => {
    const root = document.querySelector('[data-testid="fitty-victory"]');
    if (!root) return null;
    const r = root.getBoundingClientRect();
    for (const [fx, fy] of [[0.06, 0.5], [0.94, 0.5], [0.06, 0.3], [0.94, 0.3], [0.5, 0.16], [0.06, 0.7]]) {
      const x = r.left + r.width * fx; const y = r.top + r.height * fy;
      const el = document.elementFromPoint(x, y);
      // the app's own skip test (motionKit isSkipTap): the tap-to-upgrade chest is [data-no-skip]
      if (el && root.contains(el) && !el.closest('button,a,input,[role="button"],[data-no-skip]')) return { x, y };
    }
    return null;
  });
  let lastStep = null; let framesOpen = frames; let questAt = 0; let tracking = false; let summaryAt = 0; let stepAt = 0;
  while (Date.now() - t0 < 90000) {
    const step = await readStep(pg);
    if (step === null) { if (lastStep !== null) break; await sleep(100); continue; }
    if (step !== lastStep) {
      dbg(kind, 'step', step);
      // the summary's frames: from the flow's first frame until the summary has moved on
      if (lastStep === 'summary' && framesOpen) { framesOpen = false; res.frames = frameStats(await pg.evaluate(() => { const d = window.__ft || []; window.__ft = null; return d; })); }
      lastStep = step;
      stepAt = Date.now();
      if (step === 'summary') summaryAt = Date.now();
      if (step === 'summary' && skipOn === 'summary') {
        await sleep(200); // some of it has played: the cards are still on their way in (they start ~0.1 s in since the Codex round-5 pacing)
        const pt = await bgPoint();
        const before = await pg.evaluate(() => [...(document.querySelector('[data-testid="win-summary-cards"]')?.children || [])].map((c) => Number(getComputedStyle(c).opacity)));
        const tapAt = await perfNow(pg);
        if (pt) { await pg.mouse.click(pt.x, pt.y); res.testTaps += 1; }
        await sleep(120);
        const cards = await pg.evaluate(() => [...(document.querySelector('[data-testid="win-summary-cards"]')?.children || [])].map((c) => `${getComputedStyle(c).opacity}|${c.textContent}`));
        const still = (await pg.getAttribute('[data-testid="fitty-victory"]', 'data-step').catch(() => null)) === 'summary';
        // since 2026-12-16 it must NOT move on by itself: watched for 2 s after the tap, movedMs stays null
        let movedMs = null;
        for (let i = 0; i < 40 && movedMs === null; i += 1) {
          await sleep(50);
          const now = await pg.evaluate(() => window.__stepLog[window.__stepLog.length - 1]);
          if (!/:summary$/.test(now.step)) movedMs = Math.round(now.t - tapAt);
        }
        res.skip = { step, pt, before, settled: still && cards.length === 3 && cards.every((c) => Number(c.split('|')[0]) > 0.95 && !/\u2026/.test(c)), movedMs };
        continue;
      }
      if (step === 'quest') {
        questAt = await perfNow(pg);
        res.meter.push({ at: 'quest-start', m: await meterValue(pg) });
        await pg.evaluate(() => { window.__trackCanvas = false; window.__autoTrack = true; window.__flyAt = null; });
        tracking = true;
        if (frames) await pg.evaluate(() => { window.__ft = []; });
        if (skipOn === 'quest') {
          await sleep(400);
          const pt = await bgPoint();
          const tapAt = await perfNow(pg);
          if (pt) { await pg.mouse.click(pt.x, pt.y); res.testTaps += 1; }
          res.skip = { step, pt, tapAt, openMs: null, usableMs: null };
          for (let i = 0; i < 20 && res.skip.openMs === null; i += 1) {
            if (await pg.evaluate(() => document.querySelector('[data-testid="win-chest"]')?.getAttribute('data-open') === 'true')) res.skip.openMs = Math.round((await perfNow(pg)) - tapAt);
            else await sleep(25);
          }
        }
      }
    }
    // while the summary's cards cascade the page is left alone (the cascade is timed per frame)
    if (!eager && step === 'summary' && Date.now() - summaryAt < 1500) { await sleep(150); continue; }
    // since 2026-12-16 these screens wait for their button: the patient run reads each for 2 s before pressing,
    // as a reader would (and as long as they used to play by themselves), so its motion can be sampled
    if (!eager && (step === 'summary' || step === 'catStreak' || step === 'badge') && Date.now() - stepAt < 2000) { await sleep(100); continue; }
    const c = await cta();
    // the screen changed between the two reads: this button is the next screen's, so go round and read that screen first
    // (2026-12-22: the summary's button was pressed and logged as the clip's)
    if (c.step !== step) continue;
    // the chest is shut until it is tapped open (owner, 2027-01-01): three chances to upgrade it, then the tap that opens it
    if (step === 'quest' && c.usable && /tap|chance/i.test(c.text)) {
      res.chestTaps = (res.chestTaps ?? 0) + 1;
      questAt = await perfNow(pg);
      (res.chestAt ??= []).push(questAt); res.testTaps += 1; // opening taps are counted apart from the screens' own buttons
      if (res.skip?.step === 'quest') res.skip.tapAt = questAt;
      await pg.mouse.click(c.x, c.y); await sleep(220); continue;
    }
    if (step === 'quest') {
      res.meter.push({ at: 'fly', m: await meterValue(pg) });
      if (!c.usable || (!eager && c.kind !== 'ready')) { await sleep(eager ? 40 : 120); continue; }
      // CONTINUE is the one the chest waits on: every ball has landed in the pill (an eager run presses it before that)
      const now = await perfNow(pg);
      res.questMs = Math.round(now - questAt);
      if (res.skip?.step === 'quest') res.skip.usableMs = Math.round(now - res.skip.tapAt);
      if (tracking) { tracking = false; res.flewAt = await pg.evaluate(() => { window.__trackCanvas = false; window.__autoTrack = false; return window.__flyAt; }); res.flights = await flightPaths(pg); }
      if (frames) res.frames = { ...(res.frames || {}), chest: frameStats(await pg.evaluate(() => { const d = window.__ft || []; window.__ft = null; return d; })) };
      res.meter.push({ at: 'landed', m: await meterValue(pg) });
    }
    // a button is up: the flow waits for the user here. Since 2026-12-16 (owner: "the user must click then go")
    // every screen waits for its own button, the jump's included; only a later win's quick jump plays through.
    if (c.usable && (eager || c.kind === 'ready')) {
      if (eager) { const mv = await meterValue(pg); if (mv) res.meter.push({ at: 'before', m: mv }); }
      res.tapped.push(`${step} "${c.text}"`); await pg.mouse.click(c.x, c.y);
      if (!eager) { await sleep(700); continue; }
      // the eager run: what the meter shows while the pressed screen settles and leaves
      for (let i = 0; i < 8; i += 1) { await sleep(50); const mv = await meterValue(pg); if (mv) res.meter.push({ at: 'pressed', m: mv, step, press: res.tapped.length, text: c.text }); }
      continue;
    }
    await sleep(eager ? 40 : 100);
  }
  res.closed = !(await pg.$('[data-testid="fitty-victory"]'));
  // this flow's beats: the last unbroken run of this kind in the page's own beat log (the flow
  // may have opened before this function was called)
  const all = await pg.evaluate(() => window.__stepLog);
  let end = all.length - 1;
  while (end >= 0 && !all[end].step.startsWith(`${kind}:`)) end -= 1;
  let start = end;
  while (start > 0 && all[start - 1].step.startsWith(`${kind}:`)) start -= 1;
  res.beats = end < 0 ? [] : all.slice(start, end + 1).map((e, i) => {
    const next = all[start + i + 1];
    return { step: e.step.split(':')[1], ms: next ? Math.round(next.t - e.t) : null };
  });
  res.seen = res.beats.map((b) => b.step);
  res.taps = (await tapsNow(pg)) - tapsFrom - res.testTaps;
  // this flow's buttons: when each screen first had one, its kind, and when it became "ready"
  res.cta = Object.fromEntries((await pg.evaluate(() => window.__ctaLog)).filter((e) => e.step.startsWith(`${kind}:`)).map((e) => [e.step.split(':')[1], e]));
  res.clear = (await pg.evaluate(() => window.__clear))[`${kind}:quest`] ?? null;
  // every button press of the run, and how long the screen it was on stayed up after it
  res.presses = await pg.evaluate((n) => window.__taps.slice(n).filter((x) => x.on !== 'background').map((x) => ({ step: x.step, t: x.t, leftMs: Math.round((window.__stepLog.find((e) => e.t > x.t - 100 && e.step !== x.step)?.t ?? NaN) - x.t) })), tapsFrom);
  res.presses = res.presses.filter((x) => !(res.chestAt ?? []).some((at) => x.t >= at && x.t - at < 200));
  res.samples = await pg.evaluate((k) => window.__samples[k] || {}, kind);
  for (const f of res.samples.flames ?? []) for (const c of f.colors.map(toHex).filter(Boolean)) { flameSamples.push(c); flameFrom.set(c, f.sel); }
  if (res.samples.badge) {
    const colors = res.samples.badge.raw.map(toHex).filter(Boolean);
    const classes = {}; for (const c of colors) { const k = classOf(c); classes[k] = (classes[k] || 0) + 1; }
    res.badge = { ...res.samples.badge, colors: [...new Set(colors)], classes };
  }
  res.cats = await pg.evaluate((k) => window.__cardReveal[k] || null, kind);
  res.fitty = res.samples.fitty ?? 'not seen';
  // a frame that took over 100 ms while the cards were arriving (see the cascade check)
  res.hitch = res.cats ? await pg.evaluate(({ k, a, b }) => (window.__gaps || []).filter((x) => x.step === `${k}:summary` && x.t >= a && x.t <= b + 60 && x.d > 100), { k: kind, a: res.cats.seenAt, b: Math.max(...res.cats.at.filter((x) => x != null), res.cats.seenAt + 1200) }) : [];
  res.stalls = await pg.evaluate((k) => (window.__gaps || []).filter((x) => x.step.startsWith(`${k}:`) && x.d > 250), kind);
  dbg(kind, JSON.stringify({ beats: res.beats, taps: res.taps, tapped: res.tapped, questMs: res.questMs, skip: res.skip }));
  return res;
};

const beatMs = (r, step) => r.beats.find((b) => b.step === step)?.ms ?? null;
// Codex r8 (2026-12-14): the summary no longer cuts Fitty's hero pose. His squash is 0.2 s, the hop
// 0.4 s, the hero pose is held 0.8 s (to 2.4 s on his clock) and his wink plays out (to 2.65 s), so the
// untapped summary ran 2.6-3.8 s; its button is up from about 1.8 s for anyone who does not want to wait (CTA_WINDOW).
// Codex r10 (2026-12-14): its three stat cards now count one after another (one total changes at a time:
// 0.75 s in, then 3 x (0.7 s count + 0.35 s hold) = 3.9 s, + the 0.2 s beat hold), so it runs 3.8-4.7 s.
// A card with nothing to count gives its turn away, so a flow with fewer counts is shorter, never under 2.6 s.
const BEAT_WINDOW = { summary: [2600, 4700], catStreak: [800, 1500], badge: [1200, 1900] };
const inBeatWindow = (step, ms) => ms !== null && ms >= BEAT_WINDOW[step][0] && ms <= BEAT_WINDOW[step][1];
/** When a screen's button can first be pressed (ms into the screen): Codex r8 asks for 1.5-2.0 s. */
const CTA_WINDOW = [1400, 2000];
const inCtaWindow = (ms) => ms !== null && ms !== undefined && ms >= CTA_WINDOW[0] && ms <= CTA_WINDOW[1];
check('CONTROL: the r8 recording\'s first button (5.5-9 s into a mission; 4.6 s into the Grand Finale) fails the button window', !inCtaWindow(5500) && !inCtaWindow(4600) && !inCtaWindow(null) && inCtaWindow(1800));
check('CONTROL: the old summary (it moved on 1.7-1.9 s in, cutting the hero pose) fails the new summary window', !inBeatWindow('summary', 1743) && !inBeatWindow('summary', 1900) && !inBeatWindow('summary', 2400) && inBeatWindow('summary', 3100));
// CONTROL: the beats as they were before this change (measured in the r6 recording: a 2.35 s
// streak hold and a 3.0 s medal hold) are rejected by the same windows.
check('CONTROL: the r6 beat lengths (streak 2.35 s, medal 3.0 s) fail the beat windows', !inBeatWindow('catStreak', 2350) && !inBeatWindow('badge', 3000) && inBeatWindow('catStreak', 1100) && inBeatWindow('badge', 1430));
let hitchSkipped = false; // allowed once a page: the first full play only
const reportFlow = (r, label) => {
  const flow = r.seen.filter((s) => s !== 'clip');
  check(`${label}: beats 1-4 run in order (summary > category streak > badge > quest chest)`, flow.join(' > ') === 'summary > catStreak > badge > quest', r.seen.join(' > ') || 'nothing');
  // the taps
  // Owner, 2026-12-16 ("a button down there ... like Duolingo"; "it not automatically go, the user must click
  // then go"): REPLACES "ONE tap finishes the flow" and "summary, streak and badge move on by themselves".
  // Every screen waits for its own button: one press per screen, in order, and no screen ever left without one.
  const pressed = r.tapped.map((x) => x.split(' ')[0]).filter((s) => s !== 'clip');
  check(`${label}: every screen waits for its own button: one press each on the summary, streak, badge and chest`, pressed.join(' > ') === 'summary > catStreak > badge > quest' && r.taps === r.tapped.length, `${r.taps} tap(s): ${r.tapped.join(' ; ') || 'none'}`);
  const onOwn = r.beats.filter((b, i) => b.step !== 'clip' && b.ms !== null && i < r.beats.length - 1 && !r.presses.some((p) => p.step.endsWith(`:${b.step}`)));
  check(`${label}: no screen moves on by itself: each one left only after its press (within 1.5 s of it)`, onOwn.length === 0 && r.presses.every((p) => p.leftMs <= 1500), `left untapped: ${onOwn.map((b) => b.step).join(', ') || 'none'}; ${r.presses.map((p) => `${p.step} ${p.leftMs} ms`).join(', ')}`);
  if (r.skip?.step === 'summary') skip(`${label}: the summary has a usable button 1.4-2.0 s in`, 'this run hurried the summary on purpose (its button was unlocked by the tap)');
  else check(`${label}: the summary has a usable button 1.4-2.0 s in, while Fitty is still playing, and it is the one the screen waits on`, inCtaWindow(r.cta.summary?.at) && r.cta.summary?.kind === 'ready', `button ${r.cta.summary?.at} ms (${r.cta.summary?.kind}), beat ${beatMs(r, 'summary')} ms`);
  if (r.skip?.step === 'quest') check(`${label}: the hurried chest has a usable button within 2.0 s`, r.cta.quest?.at !== null && r.cta.quest?.at <= CTA_WINDOW[1], `button ${r.cta.quest?.at} ms (${r.cta.quest?.kind})`);
  else check(`${label}: the quest chest has a usable CONTINUE 1.4-2.0 s in, while it is still paying ("early"); it is the one the chest waits on only once every ball has landed`, inCtaWindow(r.cta.quest?.at) && r.cta.quest?.kind === 'early' && r.cta.quest?.readyAt > r.cta.quest.at, `button ${r.cta.quest?.at} ms (${r.cta.quest?.kind}), ready ${r.cta.quest?.readyAt} ms`);
  // Review 2026-12-13 (Codex r6): no multi-second unchanged hold. Each beat has its own window:
  // Fitty 1.5-2.0 s (plus the rig's start), the streak ignition 0.8-1.2 s, the medal 1.2-1.5 s.
  // (the self-playing beat windows were retired on 2026-12-16: a screen now lasts until it is pressed)
  check(`${label}: the streak flame keeps flickering after it has caught (its transform moves between two samples)`, Array.isArray(r.samples.flicker) && r.samples.flicker.length === 2 && r.samples.flicker[0] !== r.samples.flicker[1], `${JSON.stringify(r.samples.flicker)}, first seen moving ${r.samples.flickerAt} ms into the screen`);
  check(`CONTROL ${label}: the same read on an element that never moves FAILS`, Array.isArray(r.samples.flickerDead) && r.samples.flickerDead[0] === r.samples.flickerDead[1], JSON.stringify(r.samples.flickerDead));
  // stagger
  const at = r.cats?.at ?? [];
  const gaps = at.slice(1).map((t, i) => (t != null && at[i] != null ? Math.round(t - at[i]) : null));
  check(`${label}: 3 stat cards`, at.length === 3, `cards ${at.length}`);
  if (r.skip?.step === 'summary') skip(`${label}: stat cards cascade ~90 ms apart`, 'this run hurried the summary on purpose (tap-to-hurry test)');
  // The first full play of Fitty's jump in a page links Rive's GL shaders once (one frame of 100-160 ms, about
  // 0.8 s in; the workout run above hurries past it, so it lands here). The cards are timed per frame, so
  // that one frame hides their gap; the cascade is then judged on the missions after it.
  else if (r.hitch?.length && !hitchSkipped) { hitchSkipped = true; skip(`${label}: stat cards cascade ~90 ms apart`, `one ${r.hitch[0].d} ms frame (Rive's first shader link) fell inside the cascade; judged on the next mission`); }
  else check(`${label}: stat cards cascade ~90 ms apart (60-140 ms), never together`, gaps.length === 2 && gaps.every((g) => g != null && g >= 60 && g <= 140), `gaps ${JSON.stringify(gaps)}`);
  if (r.skip?.step === 'summary') skip(`${label}: summary numbers use an odometer roller`, 'the hurried summary shows its settled numbers');
  else check(`${label}: summary numbers use an odometer roller`, (r.samples.odoSummary ?? 0) > 0, `odometer els ${r.samples.odoSummary ?? 0}`);
  check(`${label}: category streak rolls on an odometer`, (r.samples.odoCat ?? 0) > 0, `odometer els ${r.samples.odoCat ?? 0}`);
  check(`${label}: 7-day tracker (M T W T F S S) is on the category streak beat`, !!r.samples.tracker && r.samples.tracker.items >= 7, JSON.stringify(r.samples.tracker));
  check(`${label}: the flame's sparks and embers sit behind the count and the line`, !!r.samples.flameZ && Number(r.samples.flameZ.line) > Number(r.samples.flameZ.flame), JSON.stringify(r.samples.flameZ));
  // badge
  const want = MEDAL_FOR(CAT_COUNT[r.kind]);
  const cls = r.badge?.classes ?? {};
  // drawn and SVG crests paint the palette's own hexes; a Rive canvas is sampled, so it is matched by hue
  const exact = r.badge?.kind !== 'rive';
  const medalOk = exact ? wearsMedal(r.badge?.colors ?? [], want) : (cls[MEDAL_CLASS[want]] ?? 0) >= 2 && !cls.silver;
  check(`${label}: badge wears the ${want} medal colour (streak ${CAT_COUNT[r.kind]})`, medalOk, `${JSON.stringify(cls)} ${(r.badge?.colors ?? []).slice(0, 8).join(' ')}`);
  check(`${label}: badge wears the ${r.kind} icon, and only that one`, (r.badge?.icons ?? []).join() === ICON_FOR[r.kind], (r.badge?.icons ?? []).join(' ') || 'none');
  check(`${label}: badge is named ("... BADGE UNLOCKED!")`, /BADGE UNLOCKED!/i.test(r.badge?.title ?? ''), r.badge?.title ?? 'none');
  check(`${label}: the medal has its own motion: it drops in, and a band of light sweeps it after the clang`, !!r.badge?.sheen, `sheen ${r.badge?.sheen}`);
  // flights + meter
  const best = r.flights[0];
  check(`${label}: energy balls fly from the chest by themselves (a moving ball was drawn, no tap)`, !!best, `${r.flights.length} paths`);
  check(`${label}: ...along a curved (Bezier) arc, not a straight line`, !!best && best.dev > 15, best ? `max deviation ${best.dev}px over ${best.len}px` : 'no path');
  const m0 = r.meter.find((x) => x.m)?.m; const m1 = [...r.meter].reverse().find((x) => x.m)?.m;
  // REPLACES "within 70 px of the meter's centre" (Codex r8: no ball on the digits): the flight ends level
  // with the meter, at its icon end, within 70 px of the digits and never on them.
  check(`${label}: ...into the top-right Energy meter (its icon end, beside the digits, never on them)`, atMeter(best, m0), best && m0 ? `ball ends ${best.endX},${best.endY}; meter digits ${m0.left}-${m0.right} at y ${m0.y}` : `meter ${JSON.stringify(m0)}`);
  check(`${label}: the meter value goes up as they land, before CONTINUE is the button the chest waits on`, !!m0 && !!m1 && m1.value > m0.value, `${m0?.value} -> ${m1?.value}`);
  // Codex r8: the count-up particles keep 24 px clear of the totals and the headline
  const room = r.clear ?? {};
  const wanted = ['headline', 'chest name', 'amount', 'meter digits'];
  check(`${label}: no Energy ball comes within 24 px of the headline, the chest's name, the "+N" or the meter's digits`, wanted.every((z) => room[z] >= 24), wanted.map((z) => `${z} ${room[z] ?? 'not seen'}`).join(', '));
  check(`${label}: the flow closes on that one CONTINUE`, r.closed);
};

// ════════════════════════════════════════════════════════════════════════
section('Mission 1: workout 1/1');
await page.evaluate(() => window.__do.workout());
const w = await runFlow('workout', { skipOn: 'summary', frames: true });
reportFlow(w, 'workout');
// owner 2026-12-16: the day's first win plays the full video, which now waits for its CONTINUE (a later win's quick jump still plays through)
check('the first win\'s full video waits for its own CONTINUE (pressed on the video, then the summary)', /^clip /.test(w.tapped[0] ?? '') && (beatMs(w, 'clip') ?? 0) >= 1400, `${w.tapped[0] ?? 'no press'}; video up ${beatMs(w, 'clip')} ms`);
check('tap-anywhere-to-hurry (summary): the background tap hit the stage, not a button', !!w.skip?.pt, JSON.stringify(w.skip?.pt));
// Since the Codex round-5 pacing the summary is a ~1.9 s beat whose cards land with Fitty: a tap
// there settles what is left (checked here) and the real goal is the beat's own length (below).
check('tap-anywhere-to-hurry (summary): after the tap the cards are at their settled state', !!w.skip?.settled, `before ${JSON.stringify(w.skip?.before)}`);
// REPLACES "the beat then moves on by itself within 1 s" (owner 2026-12-16: only the button moves on)
check('tap-anywhere-to-hurry (summary): the settled screen then WAITS for its button (still up 2 s after the tap)', !!w.skip && w.skip.movedMs === null, `${w.skip?.movedMs ?? 'stayed'}${w.skip?.movedMs != null ? ' ms after the tap it left by itself' : ''}`);
check('Screen 5: back on Home after mission 1 (no Grand Finale)', (await stepNow()) === 'home', await stepNow());
check('Screen 5: Home shows the workout done crest', await page.evaluate(() => document.querySelectorAll('[data-testid="rw-home"] [data-testid="mission-badge"]').length >= 1));

section('Mission 2: meals 1/3, 2/3 (must stay quiet), 3/3');
await page.evaluate(() => window.__do.meal(1));
const quiet1 = await noRewardOnScreen(4500);
check('meal 1 of 3: no reward screen and no chest', quiet1.length === 0, quiet1.join(', ') || 'quiet');
// close anything that did open, so the rest of the run can go on
for (let i = 0; i < 12 && (await stepNow()) !== 'home'; i += 1) { await page.locator('[data-testid="log-chest"] button').last().click({ timeout: 1500 }).catch(() => {}); await sleep(600); }
await page.evaluate(() => window.__do.meal(2));
const quiet2 = await noRewardOnScreen(4500);
check('meal 2 of 3: no reward screen and no chest', quiet2.length === 0, quiet2.join(', ') || 'quiet');
for (let i = 0; i < 12 && (await stepNow()) !== 'home'; i += 1) { await page.locator('[data-testid="log-chest"] button').last().click({ timeout: 1500 }).catch(() => {}); await sleep(600); }
await page.evaluate(() => window.__do.meal(3));
check('meal 3 of 3: the meal flow starts', // a logged meal hands the screen back first and the win opens right after it (1.6.30)
  await page.waitForSelector('[data-testid="fitty-victory"][data-kind="meal"]', { timeout: 1000 }).then(() => true, () => false), await stepNow());
const m = await runFlow('meal', { skipOn: 'quest' });
reportFlow(m, 'meal');
check('a tap beside the shut quest chest does not open it (watched 0.5 s)', !!m.skip?.pt && m.skip.openMs === null, m.skip?.openMs === null ? 'still shut' : `opened after ${m.skip?.openMs} ms`);
check('the quest chest opens on the 4th tap', m.chestTaps === 4, `${m.chestTaps} taps`);
check('quest chest, from its last tap: the Energy still flies to the pill, then CONTINUE is usable (within 3 s)', m.skip?.usableMs !== null && m.skip?.usableMs <= 3000 && m.flights.length > 0, `${m.skip?.usableMs} ms, ${m.flights.length} paths`);
check('Screen 5: back on Home after mission 2 (no Grand Finale)', (await stepNow()) === 'home', await stepNow());

section('Mission 3: steps (partial must stay quiet), then the goal');
await page.evaluate(() => window.__do.steps(4200));
const quiet3 = await noRewardOnScreen(4000);
check('steps 4,200 / 8,000: no reward screen', quiet3.length === 0, quiet3.join(', ') || 'quiet');
await page.evaluate(() => window.__do.steps(8500));
await page.waitForSelector('[data-testid="fitty-victory"]', { timeout: 20000 }).catch(() => {});
check('steps 8,500 / 8,000: the steps flow starts (from Home\'s own goal watcher)', !!(await page.$('[data-testid="fitty-victory"][data-kind="steps"]')), await stepNow());
const s = await runFlow('steps', { frames: true });
reportFlow(s, 'steps');
// the untapped summary is ~1.8 s now (it was ~2.6 s), so a tap 0.45 s in saves less than it did
// Codex round 5: Fitty's beat 1.5-2.0 s (it used to hold ~3 s); a hurry can only save a little now
// REPLACES "the summary beat, untapped, moves on within 2.2 s" (Codex r8 reversed that budget: the 1.7 s
// beat cut Fitty's pump and wink). Untapped it now holds his hero pose and wink (2.6-4.7 s in all, its three counts taking turns); the button
// that is up by 2.0 s is how a user who will not wait moves on, and a background tap still hurries it.
// REPLACES the untapped summary window (2.6-4.7 s): since 2026-12-16 the summary lasts until it is pressed
check('the summary\'s button was up by 2.0 s, and the summary lasted until that press', s.cta.summary?.at <= CTA_WINDOW[1] && beatMs(s, 'summary') >= s.cta.summary?.at, `button ${s.cta.summary?.at} ms, summary ${beatMs(s, 'summary')} ms`);
// (the "chest hurry" comparison went on 2027-01-01: the chest no longer opens by itself, so there is nothing to hurry)
check('frame timing, steps summary: p95 <= 16.7 ms', s.frames?.p95 <= 16.7, JSON.stringify(s.frames));
check('frame timing, workout summary: p95 <= 16.7 ms', w.frames?.p95 <= 16.7, JSON.stringify(w.frames));

// ════════════════════════════════════════════════════════════════════════
section('Grand Finale');
await page.waitForSelector('[data-testid="grand-finale"]', { timeout: 15000 }).catch(() => {});
check('the 3rd mission skips Home and opens the Grand Finale', !!(await page.$('[data-testid="grand-finale"]')), await stepNow());
const grand = { seen: [] };
if (await page.$('[data-testid="grand-finale"]')) {
  // G1
  await page.waitForSelector('[data-testid="grand-finale"][data-step="lockup"]', { timeout: 5000 }).catch(() => {});
  grand.seen.push('lockup');
  const g1at = Date.now();
  const tapsG = await tapsNow();
  await sleep(1300); // the badges have snapped into the crown
  const g1cta = await ctaState(true);
  // a tap anywhere hurries the lockup: it settles, then moves into the chest
  const pt = await backgroundPoint('[data-testid="grand-finale"]');
  if (pt) await page.mouse.click(pt.x, pt.y);
  await sleep(150);
  const g1 = await page.evaluate(() => ({
    title: document.querySelector('[data-testid="grand-finale"] h2')?.textContent?.trim(),
    crests: [...document.querySelectorAll('[data-testid="grand-lockup"] [data-testid^="crest-"]')].map((e) => e.getAttribute('data-testid')),
    flame: !!document.querySelector('[data-testid="grand-super-flame"]'),
  }));
  await sampleFlames();
  check('G1: "ALL DAILY MISSIONS COMPLETE!"', g1.title === 'ALL DAILY MISSIONS COMPLETE!', g1.title);
  check('G1: three category badges plus the Trifecta Crown Shield', ['crest-workout', 'crest-meal', 'crest-steps', 'crest-trifecta'].every((c) => g1.crests.includes(c)), g1.crests.join(' '));
  check('G1: the Master flame is in its completed (Super) state', g1.flame);
  // REPLACES "G1: no button" (Codex r8). The node-side sample above is taken an unknown time into the
  // lockup; the page's own clock says when its button first could be pressed.
  const g1btn = (await page.evaluate(() => window.__ctaLog)).find((e) => e.step === 'G:lockup');
  void g1cta;
  check('G1: the lockup plays by itself: no button in its first 1.4 s (its button comes 1.4-2.0 s in: see the eager Grand Finale below)', !!g1btn && (g1btn.at === null || g1btn.at >= CTA_WINDOW[0]), JSON.stringify(g1btn));
  // REPLACES "tap-anywhere-to-hurry moves it into the Grand Chest" (owner 2026-12-16: only the button moves on)
  await sleep(3500); // longer than the lockup's old 3.2 s self-play
  const g1stays = await page.getAttribute('[data-testid="grand-finale"]', 'data-step').catch(() => null);
  check('G1: a tap anywhere only settles the lockup; it still waits for its button 4.8 s in (it used to leave by itself at 3.2 s)', g1stays === 'lockup', `${g1stays} ${Date.now() - g1at} ms in`);
  await clickCta(true);
  const g1moved = await page.waitForSelector('[data-testid="grand-finale"][data-step="chest"]', { timeout: 8000 }).then(() => Date.now() - g1at, () => null);
  check('G1: its CONTINUE moves it into the Grand Chest', g1moved !== null, `${g1moved} ms`);
  // G2
  await page.waitForSelector('[data-testid="grand-finale"][data-step="chest"]', { timeout: 6000 }).catch(() => {});
  grand.seen.push(await page.getAttribute('[data-testid="grand-finale"]', 'data-step').catch(() => null));
  await startFrames();
  const meterG0 = await meterValue();
  // the chest drops (after Rive's splash) and stays shut until it is tapped (owner, 2027-01-01)
  grand.art = await artReady(page, '[data-testid="grand-chest"]');
  grand.kind = await artKind(page, '[data-testid="grand-chest"]');
  let g2 = null;
  const phaseNow = () => page.getAttribute('[data-testid="grand-chest"]', 'data-phase').catch(() => null);
  await page.waitForFunction(() => document.querySelector('[data-testid="grand-chest"]')?.getAttribute('data-phase') === 'ready', null, { timeout: 8000 }).catch(() => {});
  await sleep(4000);
  const shutPhase = await phaseNow(), shutText = (await ctaState(true)).text;
  check('G2: 4 s after it landed the chest is still shut, and its button says "Tap to open!"', shutPhase === 'ready' && /tap to open/i.test(shutText ?? ''), `${shutPhase}, ${shutText}`);
  const g2tap = await page.evaluate(() => { const r = document.querySelector('[data-testid="grand-chest-tap"]')?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, t: performance.now() } : null; });
  if (g2tap) await page.mouse.click(g2tap.x, g2tap.y);
  for (let i = 0; i < 40; i += 1) {
    const st = await ctaState(true);
    if (st.usable && st.kind === 'ready' && /claim rewards/i.test(st.text ?? '')) { g2 = st; break; }
    await sleep(200);
  }
  const chestFrames = frameStats(await stopFrames());
  // From the tap: it answers within 0.3 s, the lid goes within 0.5-0.7 s, the rewards hover (CLAIM REWARDS) 0.6-0.9 s after it.
  {
    const ph = await page.evaluate(() => window.__phases.filter((p) => p.id === 'grand-chest' && p.attr === 'data-phase'));
    const at = (v) => ph.find((p) => p.v === v)?.t ?? null;
    const wait = at('rattle') !== null && g2tap ? Math.round(at('rattle') - g2tap.t) : null;
    const lid = at('open') !== null && at('rattle') !== null ? Math.round(at('open') - at('rattle')) : null;
    const reveal = at('hover') !== null && at('open') !== null ? Math.round(at('hover') - at('open')) : null;
    const inWin = (w, l, r) => w !== null && w >= 0 && w <= 300 && l !== null && l >= 480 && l <= 720 && r !== null && r >= 580 && r <= 920;
    check('G2: the tap opens the chest: it answers within 0.3 s, lid in 0.5-0.7 s, rewards out in 0.6-0.9 s', inWin(wait, lid, reveal), `wait ${wait} ms, lid ${lid} ms, reveal ${reveal} ms`);
    check('CONTROL: the r6 Grand Chest (1.87 s of rattles before the lid, 0.96 s reveal) fails the same windows', !inWin(100, 1870, 960));
    const closedTitle = await page.evaluate(() => window.__grandTitles ?? []);
    check('G2: the closed chest says "Tap to open!", then "Opening…"', closedTitle.some((x) => /tap to open/i.test(x)) && closedTitle.some((x) => /opening/i.test(x)), closedTitle.join(' | '));
  }
  const g2c = await page.evaluate(() => document.querySelector('[data-testid="grand-chest"]')?.textContent ?? '');
  check('G2: CLAIM REWARDS is the button the chest waits on once it is open', !!g2, g2?.text ?? 'never');
  check('G2: +100 Energy is shown', /\+\s*100/.test(g2c), g2c.slice(0, 80));
  const potion = await colorsIn(page, '[data-testid="potion-icon"]');
  const pcls = {}; for (const c of potion) { const k = classOf(c); pcls[k] = (pcls[k] || 0) + 1; }
  check('G2: the 2x XP potion is there', potion.length > 0, `${potion.length} colours`);
  check('G2: potion is lime liquid with a gold cap (owner), no purple', (pcls.lime ?? 0) > 0 && (pcls.gold ?? 0) > 0 && !pcls.violet, JSON.stringify(pcls));
  check('frame timing, Grand Chest drop + open: p95 <= 16.7 ms', chestFrames.p95 <= 16.7, JSON.stringify(chestFrames));
  // chest_open lines up with the lid
  const phases = await page.evaluate(() => window.__phases.filter((p) => p.id === 'grand-chest'));
  const openPhase = phases.find((p) => /open|burst|pop|reveal/i.test(p.v ?? ''));
  const sfxNow = await page.evaluate(() => window.__sfx);
  const openSnd = sfxNow.find((x) => /chest_open/.test(x.src) && x.step === 'G:chest');
  // chest_open.mp3 hits CHEST_OPEN_HIT_MS into its file (proof:sfxsync): it is HEARD on the lid-burst frame when it starts that much before
  const CHEST_OPEN_HIT_MS = 62;
  const heardAt = openSnd ? openSnd.t + CHEST_OPEN_HIT_MS : NaN;
  check('G2: chest_open.mp3 is heard on the lid-burst frame (its hit within 50 ms)', !!openPhase && !!openSnd && Math.abs(heardAt - openPhase.t) <= 50,
    openPhase && openSnd ? `hit delta ${Math.round(heardAt - openPhase.t)} ms (phase "${openPhase.v}")` : `phases ${phases.map((p) => p.v).join('>')}; sound ${openSnd ? 'yes' : 'no'}`);
  // claim -> balls fly
  await resetFlights();
  await clickCta(true);
  const meterSeries = [];
  for (let i = 0; i < 25; i += 1) { await sleep(120); meterSeries.push(await meterValue()); }
  await stopFlights();
  const gf = await flightPaths();
  const meterG1 = [...meterSeries].reverse().find(Boolean);
  check('G2: energy balls fly on CLAIM REWARDS', gf.length > 0, `${gf.length} paths`);
  check('G2: ...along a curved Bezier arc', gf[0]?.dev > 15, gf[0] ? `deviation ${gf[0].dev}px over ${gf[0].len}px` : 'none');
  check('G2: ...into the top-right Energy meter (its icon end, beside the digits, never on them)', atMeter(gf[0], meterG1), gf[0] && meterG1 ? `${gf[0].endX},${gf[0].endY} vs digits ${meterG1.left}-${meterG1.right} at y ${meterG1.y}` : JSON.stringify(meterG1));
  {
    const room = (await page.evaluate(() => window.__clear))['G:chest'] ?? {};
    const wanted = ['kicker', 'headline', 'meter digits'];
    check('G2: no Energy ball comes within 24 px of "GRAND CHEST", the headline or the meter\'s digits', wanted.every((z) => room[z] >= 24), wanted.map((z) => `${z} ${room[z] ?? 'not seen'}`).join(', '));
  }
  check('G2: the meter rolls up by 100', !!meterG0 && !!meterG1 && meterG1.value - meterG0.value === 100, `${meterG0?.value} -> ${meterG1?.value}`);
  // G3
  await page.waitForSelector('[data-testid="grand-finale"][data-step="boost"]', { timeout: 6000 }).catch(() => {});
  grand.seen.push(await page.getAttribute('[data-testid="grand-finale"]', 'data-step').catch(() => null));
  const g3 = await page.evaluate(() => document.querySelector('[data-testid="grand-boost"]')?.textContent ?? '');
  check('G3: "2x XP BOOST ACTIVATED!" with 30 minutes of double XP', /2x XP BOOST ACTIVATED!/.test(g3) && /30/.test(g3), g3.slice(0, 120));
  const boostColors = await colorsIn(page, '[data-testid="grand-boost"]');
  check('G3: the boost bottle is lime/gold, no purple', !boostColors.some((c) => classOf(c) === 'violet'), [...new Set(boostColors)].slice(0, 8).join(' '));
  // G4. REPLACES "the boost holds 1.9-2.6 s, then moves on to the league by itself" (owner 2026-12-16):
  // it waits for its CONTINUE. Watched 4 s (longer than its old 2.6 s), then pressed.
  await sleep(4000);
  const g3stays = await page.getAttribute('[data-testid="grand-finale"]', 'data-step').catch(() => null);
  check('G3: the boost waits for its button (still up 4 s in; it used to leave by itself at 2.6 s)', g3stays === 'boost', String(g3stays));
  // REPLACES "G3: no button" (Codex r8): none while its lines come in (0.8 s), then one within 2.0 s
  const g3btn = (await page.evaluate(() => window.__ctaLog)).find((e) => e.step === 'G:boost');
  check('G3: no button while its lines come in (0.8 s), a usable one within 2.0 s, the one the screen waits on', !!g3btn && g3btn.at >= 800 && g3btn.at <= CTA_WINDOW[1] && g3btn.kind === 'ready', JSON.stringify(g3btn));
  await clickCta(true);
  await page.waitForSelector('[data-testid="grand-finale"][data-step="league"]', { timeout: 8000 }).catch(() => {});
  grand.seen.push(await page.getAttribute('[data-testid="grand-finale"]', 'data-step').catch(() => null));
  const myRow = () => page.evaluate(() => {
    const you = [...document.querySelectorAll('[data-testid="grand-league"] span')].find((e) => e.children.length === 0 && (e.textContent || '').trim() === 'You');
    const r = (you?.closest('.relative') ?? you)?.getBoundingClientRect();
    return r ? Math.round(r.top) : null;
  });
  for (let i = 0; i < 40 && (await myRow()) === null; i += 1) await sleep(50);
  const y0 = await myRow();
  // the rank beat (count, rise, settle), timed in the page; CONTINUE must wait for it
  const rank = await page.evaluate(() => new Promise((done) => {
    const t0 = performance.now(); const at = {}; let ctaEarly = false; let kindEarly = null;
    const id = setInterval(() => {
      const el = document.querySelector('[data-testid="grand-league-table"]');
      const now = performance.now() - t0;
      if (el) for (const k of ['counted', 'climbed', 'locked']) if (el.dataset[k] === 'true' && at[k] === undefined) at[k] = Math.round(now);
      if (at.locked === undefined && document.querySelector('[data-testid="grand-cta"]')) { ctaEarly = true; kindEarly = document.querySelector('[data-testid="grand-cta"]').getAttribute('data-cta'); }
      // 4200: the rank beat starts once the "+N Energy" headline has counted and been held (Codex r10: one total at a time), 0.75 s later than it did (it was 3400)
      if (now > 4200) {
        clearInterval(id);
        done({ at, ctaEarly, kindEarly, kindEnd: document.querySelector('[data-testid="grand-cta"]')?.getAttribute('data-cta') ?? null, before: Number(el?.dataset.beforeRank), after: Number(el?.dataset.afterRank),
          result: document.querySelector('[data-testid="grand-league-result"]')?.textContent?.trim() ?? null,
          resultPx: parseFloat(getComputedStyle(document.querySelector('[data-testid="grand-league-result"] p') ?? document.body).fontSize),
          cta: !!document.querySelector('[data-testid="grand-cta"]') });
      }
    }, 20);
  }));
  const y1 = await myRow();
  const countMs = rank.at.climbed - rank.at.counted; const riseMs = rank.at.locked - rank.at.climbed;
  // Codex r9: the count (600-900 ms) is followed by its final value held 300-500 ms before the row climbs
  // REPLACES 0.9-1.4 s and 0.8-1.0 s: commit 802f374 (2026-12-15) set the count and hold to 450 + 80 ms and the rise to 480 ms, so CONTINUE is usable before 2 s
  const rankWin = (c, r) => c >= 450 && c <= 650 && r >= 420 && r <= 600;
  check('G4: the rank beat has three parts: the Energy counts up and holds (0.45-0.65 s), the row rises (0.42-0.6 s), then it locks in', rankWin(countMs, riseMs), JSON.stringify(rank.at));
  check('CONTROL: the r6 league (count and climb on one frame, no lock beat) and the slow one before 802f374 (1.0 s, 0.9 s) fail the same windows', !rankWin(0, 0) && !rankWin(1000, 480) && !rankWin(530, 900) && rankWin(530, 480));
  check('G4: the result is true to the table: it rose from #' + rank.before + ' to #' + rank.after + ' and says so, in large type (>= 24 px)',
    rank.after < rank.before && rank.result === `Up ${rank.before - rank.after} places to #${rank.after}!` && rank.resultPx >= 24, `"${rank.result}" ${rank.resultPx}px`);
  // REPLACES "CONTINUE waits for the rank beat to land" (Codex r8: a button by ~1.8 s). It is up while the
  // rank beat plays, marked "early", and is the button the screen waits on ("ready") once the rank has locked in.
  check('G4: CONTINUE is up while the rank beat plays ("early"), and is the one the screen waits on once the rank has locked in ("ready")', rank.ctaEarly && rank.kindEarly === 'early' && rank.cta && rank.kindEnd === 'ready', JSON.stringify({ early: rank.kindEarly, end: rank.kindEnd }));
  {
    // Codex r8: "Loading your league…" within 300-500 ms. The finale watches the league from its first frame.
    const lg = await page.evaluate(() => window.__league);
    const boardMs = lg.board !== undefined ? Math.round(lg.board - lg.at) : null;
    const leagueWin = (ms) => ms !== null && ms <= 500;
    check('G4: the league board is on screen within 0.5 s of its screen (no "Loading your league…" hold)', leagueWin(boardMs), `board ${boardMs} ms${lg.loading !== undefined ? `, loading line seen at ${Math.round(lg.loading - lg.at)} ms` : ', no loading line'}`);
    check('CONTROL: the old league wait (1.5 s in this harness, up to 5 s on a phone) fails the same window', !leagueWin(1500) && !leagueWin(5000) && !leagueWin(null));
  }
  {
    // a rank that did not improve must never be announced as a rise ("Holding #N" instead)
    const src = readFileSync('src/components/fitty/celebrate/LeagueSurge.tsx', 'utf8');
    const truthful = (code) => /const rose = !!table && table\.afterRank < table\.beforeRank;/.test(code) && /\{rose\s*\?\s*t\('Up \{n\} places to #\{rank\}!'[\s\S]{0,120}:\s*t\('Holding #\{rank\}'/.test(code) && !/Promoted/.test(code.replace(/\/\/.*$/gm, ''));
    check('G4: "Up N places" is only said when the rank improved; otherwise "Holding #N"; never "Promoted" mid-week', truthful(src));
    check('CONTROL: a result line that always says "Up N places" is caught', !truthful(src.replace(/\{rose(\s*\?\s*t\('Up)/, '{true$1')));
  }
  const g4 = await page.evaluate(() => ({ text: document.querySelector('[data-testid="grand-league"]')?.textContent ?? '', line: !!document.querySelector('[data-testid="grand-promotion-line"]') }));
  const chime = (await page.evaluate(() => window.__sfx)).some((x) => x.step === 'G:league');
  check('G4: the league board with the PROMOTION ZONE line', g4.line && /PROMOTION ZONE/i.test(g4.text), g4.line ? 'line' : 'no line');
  check('G4: +100 Bonus, counted as Energy like the chest that paid it (no second currency name)', /\+\s*100/.test(g4.text) && /\+200/.test(g4.text) && /Energy/.test(g4.text) && !/XP/.test(g4.text), g4.text.slice(0, 160));
  check('G4: says what the league ranks, in one short line', /Your league rank is the Energy you earn this week\./.test(g4.text), g4.text.slice(0, 200));
  check('G4: the user\'s row climbs past competitors', y0 != null && y1 != null && y1 < y0 - 20, `${y0} -> ${y1}`);
  check('G4: a chime plays on the league screen', chime);
  await clickCta(true);
  await page.waitForSelector('[data-testid="grand-finale"]', { state: 'detached', timeout: 8000 }).catch(() => {});
  // G5
  await sleep(1200);
  const g5 = await page.evaluate(() => ({
    banner: document.querySelector('[data-testid="perfect-trifecta"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    crests: document.querySelectorAll('[data-testid="rw-home"] [data-testid="mission-badge"]').length,
  }));
  check('G1-G4 ran in order', grand.seen.join(' > ') === 'lockup > chest > boost > league', grand.seen.join(' > '));
  const gTaps = (await page.evaluate((n) => window.__taps.slice(n), tapsG)).filter((x) => x.on !== 'background');
  // REPLACES "TWO taps" (owner 2026-12-16: every screen waits for its button)
  check('the Grand Finale takes one button press per screen, and one tap that opens the chest: lockup CONTINUE, the chest, CLAIM REWARDS, boost CONTINUE, league CONTINUE', gTaps.map((x) => `${x.step} ${x.on}`).join() === 'G:lockup grand-cta,G:chest grand-chest-tap,G:chest grand-cta,G:boost grand-cta,G:league grand-cta', gTaps.map((x) => `${x.step} ${x.on}`).join(' ; '));
  check('G5: back on the Perfect Day Home', (await stepNow()) === 'home', await stepNow());
  check(`G5: footer banner reads exactly "${BANNER}"`, g5.banner === BANNER, g5.banner ?? 'none');
  check('G5: all three missions show their done crest', g5.crests >= 3, `${g5.crests}`);
}

// ════════════════════════════════════════════════════════════════════════
section('Sounds (public/sounds)');
const sfxAll = await page.evaluate(() => window.__sfx);
const decoded = await page.evaluate(() => window.__decoded);
const WHERE = {
  card_pop: /:summary$/, flame_ignite: /:catStreak$/, badge_clang: /:badge$/,
  chest_shake: /(:quest|^G:chest)$/, chest_open: /(:quest|^G:chest)$/, energy_collect: /(:quest|^G:chest)$/,
};
for (const n of SOUNDS) {
  const req = responses.find((r) => r.url.includes(`/sounds/${n}.mp3`));
  check(`${n}.mp3 is on disk`, soundsOnDisk[n] > 0, soundsOnDisk[n] ? `${soundsOnDisk[n]} B` : 'missing');
  check(`${n}.mp3 is requested and decoded`, !!req && req.status < 400 && decoded.some((u) => u.includes(`/sounds/${n}.mp3`)), req ? `HTTP ${req.status}` : 'not requested');
  const plays = sfxAll.filter((x) => x.src.includes(`/sounds/${n}.mp3`)).map((x) => x.step);
  check(`${n}.mp3 plays at its moment`, plays.some((st) => WHERE[n].test(st)), plays.length ? [...new Set(plays)].join(', ') : 'never played');
}
const preloaded = SOUNDS.filter((n) => decoded.some((u) => u.includes(`/sounds/${n}.mp3`)));
check('all six are decoded before the first celebration ends (preloaded)', preloaded.length === 6, `${preloaded.length}/6`);

section('Celebration art (Fitty: the bendable rig .riv; crest and chests: drawn by the app, no splash)');
// Owner 2026-12-13: the crest and the chests are drawn by the app (src/components/fitty/celebrate/drawn;
// their free-plan .riv files open with the RIVE splash). Fitty on the summary is fitty_rig.riv, published
// on the paid plan (no splash); the drawn mascot scene stays as his fallback.
const DRAWN_FILES = { mascot_celebrate: 'mascot', badge_crest: 'badge', reward_chest: 'chest' };
const drawnPlayed = await page.evaluate(() => window.__drawnPlayed ?? []).catch(() => []);
const rivePlayed = await page.evaluate(() => window.__rivePlayed ?? []).catch(() => []);
for (const n of RIVS) {
  const file = `src/components/fitty/celebrate/drawn/scenes/${DRAWN_FILES[n]}.ts`;
  check(`${n}: the drawn scene is built from rive/${n}/scene.rml`, existsSync(file) && existsSync(`rive/${n}/scene.rml`), file);
  if (n === 'mascot_celebrate') continue; // the fallback only: the rig plays (checked below)
  const hits = drawnPlayed.filter((x) => x.name === n);
  check(`${n}: the drawn art plays on screen`, hits.length > 0 && hits.every((x) => x.layers > 0), `${hits.length} mount(s), ${hits[0]?.layers ?? 0} leaves`);
}
// since 6c41d34 (owner 2026-12-16: "only use the new one in the celebration") the celebrations load the new rig, fitty_live.riv
check('the only Rive canvas shown is the new rig (fitty_live, no splash file)', rivePlayed.length > 0 && rivePlayed.every((x) => x.name === 'fitty_live'), `${rivePlayed.length} Rive mount(s): ${[...new Set(rivePlayed.map((x) => x.name))].join(' ')}`);
check('the only .riv file downloaded is fitty_live.riv', responses.some((r) => /\/animations\/fitty_live\.riv/.test(r.url) && r.status < 400) && !responses.some((r) => /\/animations\/(?!fitty_live\.)[a-z_]+\.riv/.test(r.url)), responses.filter((r) => /\.riv|rive\.wasm/.test(r.url)).map((r) => r.url.split('/').pop()).join(' ') || 'none');
check('Fitty on the summary is the bendable rig (fitty_live.riv, not the drawn fallback)', [w, m, s].every((r) => r.fitty === 'rive'), [w, m, s].map((r) => `${r.kind}:${r.fitty}`).join(' '));
check('the badge screens ran on the drawn crest', [w, m, s].every((r) => r.badge?.art === 'rive' && r.badge?.kind === 'drawn'), [w, m, s].map((r) => `${r.kind}:${r.badge?.kind}`).join(' '));
check('the Grand Chest ran on the drawn chest', grand.art === 'rive' && grand.kind === 'drawn', `${grand.art}/${grand.kind}`);
const rivErrors = consoleErrors.filter((e) => /rive|\.riv|wasm/i.test(e));
check('no Rive/wasm errors in the console', rivErrors.length === 0, rivErrors[0]);

section('Flame colours (unchanged since ' + BASE_REV + ')');
{
  // the category flame and the master flame, rendered once more on their own screens
  const flameHex = new Set();
  for (const sel of ['[data-testid^="cat-flame-"]', '[data-testid="master-ignite"]', '[data-testid="grand-super-flame"]']) {
    (await colorsIn(page, sel)).forEach((c) => flameHex.add(c));
  }
  // the screens are gone by now: colours were sampled during the run instead
  const sampled = [...flameHex, ...flameSamples];
  if (!sampled.length) {
    check('flame colours sampled during the run', false, 'no flame on screen when sampled (see runFlow)');
  } else {
    const off = sampled.filter((c) => !baseFlameHex.has(c) && classOf(c) !== 'neutral');
    check('every flame colour is one the flame already had', off.length === 0, off.length ? `new: ${[...new Set(off)].map((c) => `${c} in ${flameFrom.get(c) ?? '?'}`).join(' ')}` : `${sampled.length} colours`);
  }
}

section('Console');
const errs = consoleErrors.filter((e) => !/Download the React DevTools/.test(e));
const httpErr = errs.filter((e) => e.startsWith('HTTP '));
if (httpErr.length) console.log(`  ${C.d}failed requests: ${[...new Set(httpErr)].join(' | ')}${C.x}`);
check('zero console errors across the whole day', errs.length === 0, errs.length ? `${errs.length}: ${errs.slice(0, 3).join(' | ').slice(0, 300)}` : 'none');
check('every server reward was claimed once (15, 20, 25, Grand Chest)', await page.evaluate(() => (window.__claims || []).join(',')) === 'workout,meal,steps,trifecta',
  await page.evaluate(() => (window.__claims || []).join(',')));

// ════════════════════════════════════════════════════════════════════════
section('Taps: reduced motion, and the CONTROL');
/** A fresh day in its own page: one workout flow (a later win's quick jump, not the 10 s clip). */
const soloRun = async (reduce, quest = {}, opts = {}) => {
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: reduce ? 'reduce' : 'no-preference' });
  await c2.addInitScript(INSTRUMENTS);
  const pg = await c2.newPage();
  const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(`${base}/rw-harness.html`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await pg.waitForFunction(() => window.__ready === true, null, { timeout: 120000 }).catch((e) => { throw new Error(`solo page never got ready (control ${controlOn}): ${errs.slice(0, 4).join(' | ')}`); });
  await pg.waitForSelector('[data-testid="rw-home"]', { timeout: 30000 });
  await sleep(800);
  await pg.evaluate((q) => {
    if (q.delay) window.__questDelay = q.delay;
    if (q.fail) window.__questFail = true;
    const d = new Date();
    localStorage.setItem('ff_win_clip_proof', `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    window.__do.workout();
  }, quest);
  const r = await runFlow('workout', { pg, ...opts });
  const claims = await pg.evaluate(() => (window.__claims || []).join(','));
  const points = await pg.evaluate(() => window.__rw.points);
  await c2.close();
  return { r, claims, errs, points };
};
{
  const { r, claims, errs } = await soloRun(true);
  check('reduced motion: the same beats, in order, as still screens', r.seen.filter((x) => x !== 'clip').join(' > ') === 'summary > catStreak > badge > quest', r.seen.join(' > '));
  check('reduced motion: one press per screen, as in the animated flow (no extra taps for a still flow)', r.tapped.map((x) => x.split(' ')[0]).filter((s) => s !== 'clip').join(' > ') === 'summary > catStreak > badge > quest' && r.taps === r.tapped.length, `${r.taps} tap(s): ${r.tapped.join(' ; ')}`);
  // REPLACES "every still beat stays up >= 1.8 s" (their self-timed hold): since 2026-12-16 a still screen stays until its press
  const onOwnR = r.beats.filter((b, i) => b.step !== 'clip' && b.ms !== null && i < r.beats.length - 1 && !r.presses.some((p) => p.step.endsWith(`:${b.step}`)));
  check('reduced motion: no still screen leaves on its own; each stays until its press', onOwnR.length === 0, `left untapped: ${onOwnR.map((b) => b.step).join(', ') || 'none'}; ${r.beats.map((b) => `${b.step} ${b.ms}`).join(', ')}`);
  check('reduced motion: the quest chest was claimed once, and the flow closed', claims === 'workout' && r.closed, claims);
  check('reduced motion: zero page errors', errs.length === 0, errs[0]);
}
{
  // the server is slow to confirm the quest chest: nothing is paid on screen before it answers
  const { r, claims, errs } = await soloRun(false, { delay: 4000 });
  const q = r.beats.findIndex((b) => b.step === 'quest');
  const before = r.beats.slice(0, q).reduce((a, b) => a + (b.ms ?? 0), 0);
  check('slow claim (4 s): the chest step only appears once the server has confirmed it', q > 0 && before >= 4000, `quest after ${before} ms: ${r.beats.map((b) => `${b.step} ${b.ms}`).join(', ')}`);
  check('slow claim (4 s): nothing closes early, the chest still comes and is pressed last, claimed once', r.tapped.map((x) => x.split(' ')[0]).filter((s) => s !== 'clip').at(-1) === 'quest' && r.closed && claims === 'workout', `${r.taps} tap(s): ${r.tapped.join(' ; ')} claims ${claims}`);
  check('slow claim (4 s): zero page errors', errs.length === 0, errs[0]);
}
{
  // the claim fails: no chest and no Energy shown; the badge becomes the last beat, with its button
  const { r, claims, errs } = await soloRun(false, { fail: true });
  check('failed claim: no chest step and no claim recorded', !r.seen.includes('quest') && claims === '', `${r.seen.join(' > ')} claims "${claims}"`);
  check('failed claim: the badge keeps its button, and its press closes the flow', r.tapped.map((x) => x.split(' ')[0]).filter((s) => s !== 'clip').join(' > ') === 'summary > catStreak > badge' && r.closed, `${r.taps} tap(s): ${r.tapped.join(' ; ')}`);
  check('failed claim: zero page errors', errs.length === 0, errs[0]);
}
section('Every screen has a button by about 1.8 s (Codex r8): the eager user');
{
  // one workout flow, every button pressed the moment it can be pressed
  const { r, claims, errs, points } = await soloRun(false, {}, { eager: true });
  const first = r.cta.summary;
  // on the closed quest chest the button says "Tap for a chance to upgrade!" and a press is a tap on the chest (6d1aca9): the press
  // that is meant to leave is each screen's last one, and only the chest may have others before it
  const leaving = (ps) => ps.filter((p, i) => !ps.slice(i + 1).some((q) => q.step === p.step));
  const leaveBad = (ps) => leaving(ps).filter((p) => !(p.leftMs <= 600)).concat(ps.filter((p) => !leaving(ps).includes(p) && !p.step.endsWith(':quest')));
  const slowLeave = leaveBad(r.presses);
  check('CONTROL: a screen that leaves 1071 ms after its last press, or needs two presses on the summary, fails the leave check', leaveBad([{ step: 'workout:quest', leftMs: 1071 }]).length === 1 && leaveBad([{ step: 'workout:summary', leftMs: 900 }, { step: 'workout:summary', leftMs: 100 }]).length === 1 && leaveBad([{ step: 'workout:quest', leftMs: 1071 }, { step: 'workout:quest', leftMs: 299 }]).length === 0);
  const stalls = r.stalls ?? [];
  const total = r.beats.filter((b) => b.step !== 'clip').reduce((a, b) => a + (b.ms ?? 0), 0);
  // the meter is read just before the press and then until the flow has left
  // (the meter is not on screen yet when the eager press lands, so there is no "before": the whole amount is the
  // profile's total, 485 in this harness, the same number the patient run counts up to from 470)
  // Only the press that leaves is judged. Since the closed chest's button is a tap for an upgrade (6d1aca9), the reads after those
  // taps are of a chest that has not paid yet: 470 is right there (2026-12-24: they were read as the leaving press's own).
  const pressedReads = r.meter.filter((x) => x.at === 'pressed' && x.m);
  const lastPress = r.tapped.length;
  const paidAtOnce = (reads, last) => { const own = reads.filter((x) => x.press === last && x.step === 'quest').map((x) => x.m.value); return own.length > 0 && own.every((v) => v === 485); };
  const readsText = pressedReads.map((x) => `press ${x.press} "${x.text}" ${x.m.value}`).join(', ');
  check('CONTROL: a meter still at 470 on any read after the leaving press, or never read after it, fails the meter check',
    !paidAtOnce([{ press: 4, step: 'quest', m: { value: 470 } }, { press: 4, step: 'quest', m: { value: 485 } }], 4) && !paidAtOnce([{ press: 3, step: 'quest', m: { value: 485 } }], 4) && paidAtOnce([{ press: 3, step: 'quest', m: { value: 470 } }, { press: 4, step: 'quest', m: { value: 485 } }], 4));
  check('eager: the first button of the flow can be pressed 1.4-2.0 s into the summary', inCtaWindow(first?.at), `${first?.at} ms (${first?.kind})`);
  check('eager: every pressed screen settles and leaves within 0.6 s of its press', r.presses.length >= 2 && slowLeave.length === 0, r.presses.map((p) => `${p.step} ${p.leftMs} ms`).join(', '));
  // REPLACES "summary to the end of the chest in under 5 s" (two of its screens used to play by themselves).
  // Since 2026-12-16 each of the four screens has its own button, usable within 2.0 s: an eager user is through in under 9 s.
  const eagerBtn = ['summary', 'catStreak', 'badge', 'quest'].map((st) => r.cta[st]?.at ?? null);
  check('eager: every screen\'s button is usable within 2.0 s of it, so summary to the end of the chest takes under 9 s', eagerBtn.every((a) => a !== null && a <= CTA_WINDOW[1]) && total > 0 && total < 9000, `buttons ${eagerBtn.join(', ')} ms; ${total} ms: ${r.beats.map((b) => `${b.step} ${b.ms}`).join(', ')}; page frames over 250 ms: ${stalls.map((x) => `${x.step} ${Math.round(x.d)}`).join(', ') || 'none'}`);
  check('eager: CONTINUE pressed while the chest is paying: the meter shows the whole total at once (485 = 470 + 15, never a part of it) before the flow leaves', paidAtOnce(pressedReads, lastPress), `leaving press ${lastPress}; ${readsText}`);
  check('eager: the same beats in order, the quest chest claimed once, and the flow closed', r.seen.filter((x) => x !== 'clip').join(' > ') === 'summary > catStreak > badge > quest' && claims === 'workout' && r.closed, `${r.seen.join(' > ')} claims ${claims}`);
  check('eager: zero page errors', errs.length === 0, errs[0]);
}
{
  // a whole day in its own page, then the Grand Finale: its self-playing beats are left alone (their
  // buttons are timed), CLAIM REWARDS and CONTINUE are pressed the moment they can be
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await c2.addInitScript(INSTRUMENTS);
  const pg = await c2.newPage();
  const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(`${base}/rw-harness.html`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await pg.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  await pg.waitForSelector('[data-testid="rw-home"]', { timeout: 30000 });
  await sleep(800);
  await pg.evaluate(() => {
    const d = new Date();
    localStorage.setItem('ff_win_clip_proof', `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    window.__do.workout();
  });
  await runFlow('workout', { pg, eager: true });
  await pg.evaluate(() => window.__do.meal(3));
  await runFlow('meal', { pg, eager: true });
  await pg.evaluate(() => window.__do.steps(8500));
  await runFlow('steps', { pg, eager: true });
  await pg.waitForSelector('[data-testid="grand-finale"]', { timeout: 15000 }).catch(() => {});
  const gStep = () => pg.getAttribute('[data-testid="grand-finale"]', 'data-step', { timeout: 500 }).catch(() => null);
  const gCta = () => pg.evaluate(() => {
    const b = document.querySelector('[data-testid="grand-finale"] [data-testid="grand-cta"]');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    let op = 1;
    for (let e = b; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    return { usable: !b.disabled && op > 0.9 && r.height > 30, x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const tapsFrom = await tapsNow(pg);
  let meter0 = null; let meterBoost = null; let phaseAtPress = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    const st = await gStep();
    if (st === null) { if (Date.now() - t0 > 2000 && !(await pg.$('[data-testid="grand-finale"]'))) break; await sleep(40); continue; }
    // since 2026-12-16 the lockup and the boost wait for their buttons too: every screen is pressed
    if (st === 'lockup' || st === 'chest' || st === 'boost' || st === 'league') {
      if (st === 'chest' && !meter0) meter0 = await meterValue(pg);
      const c = await gCta();
      // the shut chest is tapped open first (owner, 2027-01-01)
      if (st === 'chest' && c?.usable && /tap to open/i.test(await pg.evaluate(() => [...document.querySelectorAll('[data-testid="grand-finale"] button')].map((b) => b.textContent).join('|')))) { await pg.mouse.click(c.x, c.y); await sleep(200); continue; }
      if (c?.usable) {
        if (st === 'chest') phaseAtPress = await pg.getAttribute('[data-testid="grand-chest"]', 'data-phase').catch(() => null);
        // the page's own clock samples the button every other frame: let it write this screen's button down before the press changes it
        await pg.waitForFunction(() => window.__ctaLog[window.__ctaLog.length - 1]?.at != null, null, { timeout: 400 }).catch(() => {});
        await pg.mouse.click(c.x, c.y);
        // what the meter shows before the chest screen is left
        for (let i = 0; i < 30 && (await gStep()) === st; i += 1) { const mv = await meterValue(pg); if (st === 'chest' && mv) meterBoost = mv; await sleep(30); }
      }
    }
    await sleep(30);
  }
  await sleep(600);
  const log = Object.fromEntries((await pg.evaluate(() => window.__ctaLog)).filter((e) => e.step.startsWith('G:')).map((e) => [e.step.slice(2), e]));
  const presses = await pg.evaluate((n) => window.__taps.slice(n).filter((x) => x.on !== 'background').map((x) => ({ step: x.step, leftMs: Math.round((window.__stepLog.find((e) => e.t > x.t - 100 && e.step !== x.step)?.t ?? NaN) - x.t) })), tapsFrom);
  const beats = await pg.evaluate(() => window.__stepLog.filter((e) => e.step.startsWith('G:') || e.step === 'home').map((e, i, a) => ({ step: e.step, ms: a[i + 1] ? Math.round(a[i + 1].t - e.t) : null })).filter((e) => e.step.startsWith('G:')));
  const claims = await pg.evaluate(() => (window.__claims || []).join(','));
  const home = await pg.evaluate(() => ({ step: window.__curStep(), banner: !!document.querySelector('[data-testid="perfect-trifecta"]') }));
  await c2.close();
  // since 2026-12-16 (owner): the lockup and the boost wait for their buttons ('ready'), so four presses in all
  const pressOn = (st) => presses.filter((p) => p.step === `G:${st}`).at(-1); // the chest's last press is the claim; the ones before it open it
  check('eager Grand Finale: G1 lockup has a usable button 1.4-2.0 s in, the one it waits on', inCtaWindow(log.lockup?.at) && log.lockup?.kind === 'ready', `${log.lockup?.at} ms (${log.lockup?.kind})`);
  check('eager Grand Finale: G2 CLAIM REWARDS can be pressed 1.4-2.0 s in, before its rewards have come out ("early")', inCtaWindow(log.chest?.at) && log.chest?.kind === 'early' && /ready|rattle|drop/.test(phaseAtPress ?? ''), `${log.chest?.at} ms (${log.chest?.kind}), chest phase at the press "${phaseAtPress}"`);
  check('eager Grand Finale: pressed early, the chest opens, the meter takes the whole +100 and the screen leaves within 1 s', pressOn('chest')?.leftMs <= 1000 && !!meter0 && !!meterBoost && meterBoost.value - meter0.value === 100, `left ${pressOn('chest')?.leftMs} ms, meter ${meter0?.value} -> ${meterBoost?.value}`);
  check('eager Grand Finale: G3 boost has a usable button within 2.0 s, the one it waits on, and leaves within 0.6 s of its press', log.boost?.at !== null && log.boost?.at <= CTA_WINDOW[1] && log.boost?.kind === 'ready' && pressOn('boost')?.leftMs <= 600, `${log.boost?.at} ms (${log.boost?.kind}), left ${pressOn('boost')?.leftMs} ms`);
  check('eager Grand Finale: G4 CONTINUE can be pressed 1.4-2.0 s in, as the rank locks in (it lands about 1.7 s in since 802f374, so the button can be "early" or "ready"), and the finale closes within 0.6 s of it', inCtaWindow(log.league?.at) && (log.league?.kind === 'early' || log.league?.kind === 'ready') && pressOn('league')?.leftMs <= 600, `${log.league?.at} ms (${log.league?.kind}), left ${pressOn('league')?.leftMs} ms`);
  check('eager Grand Finale: the screens come in order, every reward claimed once, and Home shows the Perfect Day', presses.map((p) => p.step).filter((x, k, a) => x !== a[k - 1]).join() === 'G:lockup,G:chest,G:boost,G:league' && claims === 'workout,meal,steps,trifecta' && home.step === 'home' && home.banner, `${presses.map((p) => p.step).join(' ; ')} claims ${claims} ${JSON.stringify(home)}`);
  check('eager Grand Finale: zero page errors', errs.length === 0, errs[0]);
}
controlOn = 'r8';
vite.moduleGraph.invalidateAll();
{
  const { r } = await soloRun(false);
  const room = r.clear ?? {};
  check('CONTROL (the button\'s clock switched off): the button checks FAIL: no button on the summary, the chest\'s only once its balls have landed', controlHits.size >= 2 && !inCtaWindow(r.cta.summary?.at) && !inCtaWindow(r.cta.quest?.at), `summary ${r.cta.summary?.at}, quest ${r.cta.quest?.at} ms`);
  check('CONTROL (the fountain given nothing to keep clear of): the 24 px check FAILS', !['headline', 'chest name', 'amount', 'meter digits'].every((z) => room[z] >= 24), JSON.stringify(room));
}
controlOn = 'auto';
vite.moduleGraph.invalidateAll();
{
  const { r } = await soloRun(false);
  const pressedC = r.tapped.map((x) => x.split(' ')[0]).filter((s) => s !== 'clip');
  const onOwnC = r.beats.filter((b, i) => b.step !== 'clip' && b.ms !== null && i < r.beats.length - 1 && !r.presses.some((p) => p.step.endsWith(`:${b.step}`)));
  check('CONTROL (the old self-playing beats put back): the "every screen waits for its own button" check FAILS', [...controlHits].some((h) => h.startsWith('auto:')) && pressedC.join(' > ') !== 'summary > catStreak > badge > quest' && onOwnC.length > 0, `${r.taps} tap(s): ${r.tapped.join(' ; ')}; left untapped: ${onOwnC.map((b) => b.step).join(', ')}`);
}
controlOn = false;

// ── 2026-12-17: the stage read, and the one-time Rive GPU warm ──
section('Reading the stage through a busy main thread; the Rive warm after a celebration');
{
  // a stage on its handoff, then a 900 ms busy main thread (as a cold summary frame on a loaded machine)
  const busyStage = async () => {
    await page.evaluate(() => {
      const d = document.createElement('div');
      d.setAttribute('data-testid', 'fitty-victory'); d.setAttribute('data-step', 'summary'); d.id = 'rw-busy-probe';
      document.body.appendChild(d);
      window.setTimeout(() => { const t = performance.now(); while (performance.now() - t < 900) { /* busy */ } }, 30);
    });
    await sleep(60);
  };
  await busyStage();
  const legacy = await readStep(page, { legacy: true });
  const legacyStage = !!(await page.$('#rw-busy-probe'));
  await page.evaluate(() => document.getElementById('rw-busy-probe')?.remove());
  await busyStage();
  const now = await readStep(page);
  await page.evaluate(() => document.getElementById('rw-busy-probe')?.remove());
  check('the stage read waits out a 900 ms busy main thread and still reads the step (the flow goes on)', now === 'summary', `read ${now}`);
  check('CONTROL (the old 500 ms read): it reads "no stage" while the stage is still up, so a flow would end early (the check FAILS on it)', !(legacy === 'summary') && legacyStage, `read ${legacy}, stage still up ${legacyStage}`);

  // the warm after a celebration (its release now resumes a stopped warm): measured below, but not checked, since
  // warmGpu ends within ~0.2 s in this harness even on a fresh page (2026-12-17, bfb3325: fresh 180 ms), so it
  // cannot tell a resumed warm from a stopped one. The idle rule (retry past full-screen moments) is checked.
  // Was: its release must let a
  // later warm play its whole move (WARM_PLAY_MS 2.7 s), not end on its first frame
  // on a fresh harness page: no celebration has run there, so no hold is left over and the warm's
  // stop starts unset (the precondition below then shows RiveAsset's hold reaches this RivePlayer)
  const wp = await ctx.newPage();
  await wp.goto(`${base}/rw-harness.html`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await wp.waitForFunction(() => window.__ready === true, null, { timeout: 120000 }).catch(() => {});
  const warmRun = await wp.evaluate(async () => {
    const A = await import('/src/components/fitty/celebrate/rive/RiveAsset.tsx');
    const P = await import('/src/components/fitty/celebrate/rive/RivePlayer.tsx');
    const buf = async () => (await fetch('/animations/fitty_live.riv')).arrayBuffer();
    const timed = async (b) => { const t = performance.now(); await P.warmGpu(b, 'mascot_celebrate', 120, 195); return Math.round(performance.now() - t); };
    A.warmRive({ gpu: false }); // RiveAsset loads its player module (the one P is, checked below)
    await new Promise((r) => setTimeout(r, 1500));
    const fresh = await timed(await buf()); // (long: nothing has stopped a warm on this page yet)
    const release = A.holdRiveWarm(); // a celebration mounts: it stops any warm ...
    const whileHeld = await timed(await buf()); // (short: RiveAsset's hold reaches this RivePlayer)
    release(); // ... and unmounts
    const afterRelease = await timed(await buf());
    P.stopGpuWarm(); // the old release: the stop was never undone
    const oldRelease = await timed(await buf());
    P.resumeGpuWarm();
    // the idle warm's rule: a full-screen moment open at idle (PushPrimer, re-entry, welcome) waits and tries again
    const open = { done: false, holds: 0, open: true, visible: true };
    const oldRule = (s) => (s.done || s.holds > 0 || s.open || !s.visible ? 'stop' : 'run');
    return { fresh, whileHeld, afterRelease, oldRelease, step: A.gpuWarmStep(open), hidden: A.gpuWarmStep({ ...open, open: false, visible: false }), held: A.gpuWarmStep({ ...open, holds: 1 }), quiet: A.gpuWarmStep({ ...open, open: false }), old: oldRule(open) };
  }).catch((e) => ({ error: String(e) }));
  await wp.close();
  check('the idle warm retries (never gives up) while a full-screen moment is open or the page is hidden, and stops only when done or held',
    warmRun.step === 'retry' && warmRun.hidden === 'retry' && warmRun.held === 'stop' && warmRun.quiet === 'run', JSON.stringify(warmRun));
  check('CONTROL (the old rule): it gives up while a full-screen moment is open (the check FAILS on it)', !(warmRun.old === 'retry'), warmRun.old);
}

await browser.close();
await vite.close();
console.log(`\n${failCount ? C.r : C.g}${passCount}/${passCount + failCount} passed${C.x}${skipCount ? ` ${C.y}(${skipCount} skipped)${C.x}` : ''}`);
if (fails.length) console.log(`${C.d}failing: ${fails.join(' | ')}${C.x}`);
process.exit(failCount ? 1 : 0);
