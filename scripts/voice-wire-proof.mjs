#!/usr/bin/env node
// Voice wiring proof (owner /goal item 5, 2026-12-17: "Duo's reactions have voice and sound effects timed to
// the motion. Fitty's are silent."). Fitty's recorded lines (src/components/fitty/voice) must play at the real
// moments of the app, each just after the hit of the reaction it goes with.
//
// The real hosts run in headless Chrome through Vite with stand-in services (as proof:sfxsync): Home's live
// Fitty (FittyHomeCard > FittyLive, since 2026-12-17; its moves show as data-clip, like the video's did), the victory watcher and stage, the meal host (LogChestHost), the Grand Finale, the
// level-up card and the re-entry screen. The recorded clips are the real files in public/sounds/voice
// (streak, workout, meal today); the other moments have none yet. In the page every media play() and pause is
// logged, every audible media element is sampled every 5 ms, every sayMoment call is logged (a log line the
// proof injects into voicePlayer.ts; the player is otherwise the real one), and each reaction's own reference
// frame is stamped when the DOM shows it (the victory / finale step, the Home clip, the re-entry and level cards).
// The expected delays are the app's own constants, imported from the source.
//
// Checks, one day played with the sound on:
//   - each moment with clips (meal on Home, workout, meal and steps summaries, both streak screens): a line of the
//     RIGHT moment folder is played, at its constant +-150 ms after its reference frame;
//   - each moment without clips (tap, steps, chest, finale, comeback, levelup): the call is made, at its constant,
//     and nothing plays (no line, no old fallback clip), with no page error;
//   - meal: once per log action and at most once per 20 s; tap: one line in three taps, at most one per 8 s;
//   - never two voices audible at once, the whole day;
//   - the same day muted: not one voice play.
//   - a stand-in comeback clip: the line plays on its beat, pauses the re-entry hum, and the hum carries on after.
// CONTROLS (each must FAIL): the meal wiring taken out of FittyHomeCard -> the meal check fails; the player's
// three mute guards taken out -> the muted run plays (Home's meal line: the card leaves the mute to the player).
//
//   node scripts/voice-wire-proof.mjs     (npm run proof:voicewire)   VW_DEBUG=1 for the logs

import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const fails = [];
const check = (name, cond, detail = '') => {
  if (cond) pass += 1; else { fail += 1; fails.push(name); }
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const section = (s) => console.log(`\n${C.b}${s}${C.x}`);
const dbg = (...a) => { if (process.env.VW_DEBUG) console.log(C.d, ...a, C.x); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TOL_MS = 150;
const CLIP = readFileSync('public/sounds/voice/meal/meal-keeping-me-posted.mp3');

// ── the harness: the real hosts with stand-in services ──
const HARNESS = `
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { FittyVictoryWatcher } from '/src/components/fitty/FittyVictoryWatcher.tsx';
import { LogChestHost } from '/src/components/fitty/LogChestHost.tsx';
import { GrandFinaleHost } from '/src/components/fitty/celebrate/GrandFinaleHost.tsx';
import { FittyHomeCard } from '/src/components/fitty/FittyHomeCard.tsx';
import { LevelUpWatcher, LEVELUP_VOICE_MS } from '/src/components/LevelUpWatcher.tsx';
import { ReentryScreen, COMEBACK_VOICE_MS } from '/src/components/fitty/ReentryScreen.tsx';
import { celebrateTask, fittyReact, FITTY_VICTORY_EVENT, isVictoryOpen, setVictoryOpen } from '/src/components/fitty/fittyVictory.ts';
window.__vo = isVictoryOpen;
import { XP_AWARDED_EVENT } from '/src/services/xpService.ts';
import { buildMission } from '/src/services/missionUtils.ts';
import { setWinStats } from '/src/components/fitty/winStats.ts';
import { warmSfx } from '/src/components/fitty/winSfx.ts';
import { SUMMARY_VOICE_MS, STREAK_VOICE_MS } from '/src/components/fitty/WinScreens.tsx';
import { CAT_STREAK_VOICE_MS } from '/src/components/fitty/celebrate/CategoryStreakScreen.tsx';
import { CHEST_VOICE_AFTER_LID_SFX_MS } from '/src/components/fitty/FittyVictoryStage.tsx';
import { FINALE_VOICE_MS } from '/src/components/fitty/celebrate/GrandFinale.tsx';
import { moveHitMs } from '/src/components/fitty/FittyVideo.tsx';
import { POKE_HIT_MS } from '/src/components/fitty/FittyLive.tsx';
import { VOICE_AFTER_HIT_MS, MEAL_GAP_MS, TAP_EVERY, TAP_GAP_MS } from '/src/components/fitty/voice/voiceCues.ts';
const h = React.createElement;
const S = window.__rw;
window.__mission = () => buildMission({ hour: 18, goal: 'fat_loss', weightKg: 72, calorieTarget: 2000,
  caloriesConsumed: S.meals * 650, mealsLogged: S.meals, workoutsToday: S.workouts, steps: S.steps, stepGoal: 8000, streak: 14 });
window.__K = { SUMMARY_VOICE_MS, STREAK_VOICE_MS, CAT_STREAK_VOICE_MS, CHEST_VOICE_AFTER_LID_SFX_MS, FINALE_VOICE_MS, LEVELUP_VOICE_MS,
  COMEBACK_VOICE_MS, VOICE_AFTER_HIT_MS, MEAL_GAP_MS, TAP_EVERY, TAP_GAP_MS, POINT_HIT: moveHitMs('point'), PUNCH_HIT: moveHitMs('punch'), POKE_HIT: POKE_HIT_MS };
const Reentry = () => {
  const [on, setOn] = useState(false);
  useEffect(() => { const o = () => setOn(true); window.addEventListener('rw:reentry', o); return () => window.removeEventListener('rw:reentry', o); }, []);
  // as its real host does (StreakReentry.tsx): the idle Rive warm (RiveAsset gpuWarmStep) waits while this screen is up
  useEffect(() => { if (!on) return undefined; setVictoryOpen(true, 'reentry'); return () => setVictoryOpen(false, 'reentry'); }, [on]);
  return on ? h(ReentryScreen, { streak: 14, daysLeft: 3, onWorkout: () => setOn(false), onMeal: () => setOn(false), onClose: () => setOn(false) }) : null;
};
window.__do = {
  warm: () => warmSfx(),
  mealLog: (n) => {
    S.meals = n;
    // the log screen's own call (once per action), then the server's award (LogChestHost: the nod, and on the 3rd the flow)
    setWinStats('meal', { kcal: 520, protein: 38 });
    celebrateTask('meal');
    window.dispatchEvent(new CustomEvent(XP_AWARDED_EVENT, { detail: { reason: 'meal', awarded: 30, base: 30, multiplier: 1, points: S.points } }));
  },
  workout: () => { S.workouts = 1; celebrateTask('workout', { kcal: 310, completion: 100, minutes: 32, xp: Promise.resolve({ awarded: 60 }) }); },
  steps: () => { S.steps = 8000; celebrateTask('steps', { steps: 8000, km: 6.1, kcal: 320, xp: Promise.resolve({ awarded: 40 }) }); },
  streak: () => window.dispatchEvent(new CustomEvent(FITTY_VICTORY_EVENT, { detail: 'streak' })),
  // Home's water log (Home.tsx): his nod with no meal in it
  water: () => fittyReact(),
  reentry: () => window.dispatchEvent(new Event('rw:reentry')),
  level: () => { S.points += 5000; window.dispatchEvent(new Event('rw:auth')); },
};
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  h('div', { 'data-testid': 'rw-home', style: { padding: 16, background: '#000', minHeight: '100vh' } }, h(FittyHomeCard, { streak: 14 })),
  h(FittyVictoryWatcher, { uid: 'proof', streak: 14, points: 485 }), h(LogChestHost), h(GrandFinaleHost), h(LevelUpWatcher), h(Reentry)));
window.__ready = true;
`;
const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" /><link rel="icon" href="data:," /></head>
<body style="background:#000;margin:0"><div id="root"></div><script type="module" src="/@id/virtual:vw-harness"></script></body></html>`;
const STUBS = {
  auth: `import { useEffect, useState } from 'react';
const base = { uid: 'proof', streak: 14, goal: 'fat_loss', weight: 72, displayName: 'Proof', stepGoal: 8000 };
let cache = null;
const profileNow = () => { const p = window.__rw ? window.__rw.points : 485; if (!cache || cache.points !== p) cache = { ...base, points: p }; return cache; };
export const useAuth = () => {
  const [, set] = useState(0);
  useEffect(() => { const on = () => set((n) => n + 1); window.addEventListener('rw:auth', on); return () => window.removeEventListener('rw:auth', on); }, []);
  return { profile: profileNow(), user: { uid: 'proof' }, loading: false };
};
export default useAuth;`,
  xp: `export * from '/src/services/xpService.ts';
const Q = { workout: 15, meal: 20, steps: 25 };
export const comboToday = () => 1;
export const claimFullDay = async () => null;
export const claimQuestChest = async (_uid, kind) => { await new Promise((r) => setTimeout(r, 250)); return { awarded: Q[kind] || 0, points: window.__rw.points }; };
export const claimTrifecta = async () => { await new Promise((r) => setTimeout(r, 500)); return { chest: 100, bonus: 100, points: window.__rw.points, boostUntil: Date.now() + 30 * 60000 }; };
export const boostActiveUntil = () => 0;
export const awardXp = async () => null;`,
  league: `export * from '/src/services/leagueService.ts';
import { leagueWeekKey } from '/src/lib/leagueUtils.ts';
export const watchLeagueStatus = (_uid, onData) => { const id = setTimeout(() => onData({ division: 'silver', week: leagueWeekKey(Date.now()), groupId: 'g1', lastResult: null }), 50); return () => clearTimeout(id); };
const names = ['Aisha', 'Ken', 'Mei', 'Raj', 'Lina', 'Omar', 'Sara', 'Tom', 'Zoe', 'Ali', 'Ben', 'Cara'];
const rows = (me) => [...names.map((n, i) => ({ uid: 'u' + i, name: n, photoURL: '', points: 600 - i * 40, reachedAt: i })), { uid: 'proof', name: 'You', photoURL: '', points: me, reachedAt: 99 }];
export const watchLeagueGroup = (_g, onData) => { const a = setTimeout(() => onData(rows(250)), 60); const b = setTimeout(() => onData(rows(475)), 1500); return () => { clearTimeout(a); clearTimeout(b); }; };`,
  cat: `export * from '/src/components/fitty/celebrate/categoryStreaks.ts';
const C = { workout: 2, meal: 7, steps: 14 };
const week = () => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return { key: d.toISOString().slice(0, 10), date: d, state: 'done' }; });
const one = (kind) => ({ kind, count: C[kind], prev: C[kind] - 1, week: week(), firstToday: true, everBadge: false });
export const loadCatStreak = async (_p, kind) => one(kind);
export const warmCatStreaks = () => {};
export const loadAllCatStreaks = async () => ({ workout: one('workout'), meal: one('meal'), steps: one('steps') });`,
  win: `export * from '/src/components/fitty/winData.ts';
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

// ── source transforms: the sayMoment log (always), and the controls ──
const PLAYER = /fitty[\\/]voice[\\/]voicePlayer\.ts$/;
const HOME = /fitty[\\/]FittyHomeCard\.tsx$/;
const LIVE = /fitty[\\/]FittyLive\.tsx$/;
const STAGE = /fitty[\\/]FittyVictoryStage\.tsx$/;
const SAY_LOG = {
  file: PLAYER,
  from: 'export const sayMoment = (moment: VoiceMoment, opts: SayMomentOptions = {}): (() => void) => {',
  to: 'export const sayMoment = (moment: VoiceMoment, opts: SayMomentOptions = {}): (() => void) => {\n  (window as unknown as { __sayLog?: unknown[] }).__sayLog?.push({ moment, delayMs: opts.delayMs ?? 0, fallback: opts.fallback, t: performance.now() });',
};
const REENTRY = /fitty[\\/]ReentryScreen\.tsx$/;
// a busy mount: the re-entry screen's sound effect runs 300 ms after the screen is up (a phone under load)
const SLOW_MOUNT = { file: REENTRY, from: '  useEffect(() => {\n    if (!soundWanted()) return;', to: '  useEffect(() => {\n    { const t0 = performance.now(); while (performance.now() - t0 < 300) { /* busy */ } }\n    if (!soundWanted()) return;' };
const SFX = /fitty[\\/]liveSfx\.ts$/;
// every sound hit of Home's Fitty: when it is due, and whether it was cancelled before it started
const HIT_LOG = [
  { file: SFX, from: 'live.add(h);', to: '{ const w = { due: performance.now() + (start - c.currentTime) * 1000, sound: s, off: false }; (window as unknown as { __hits?: unknown[] }).__hits?.push(w); const stop0 = h.stop; h.stop = () => { w.off = true; stop0(); }; } live.add(h);' },
];
const CONTROLS = {
  // a line asked for before the clip questions are answered is thrown away, as before 2026-12-26
  lateProbe: [{ file: PLAYER, from: 'if (!all.length) all = bank.filter((l) => !known.has(urlOf(moment, l.id)) && l.id in SPOKEN_MS);', to: '' }],
  // his sounds are queued a frame late, after the win has already told him to be quiet (before 2026-12-24)
  lateHits: [{ file: LIVE, from: '      if (hushed()) return; // a win opened over him since the move began\n', to: '' }],
  // Home's Fitty keeps his waiting line when a win opens over him (before 2026-12-24)
  underWin: [{ file: LIVE, from: '    stopVoice.current?.(); stopVoice.current = null; cancelPending();\n  }, [paused]);', to: '  }, [paused]);' }],
  slowMount: [SLOW_MOUNT],
  // ... with his line timed from that late effect again (before the fix), not from when the screen went up
  slowMountOld: [SLOW_MOUNT, { file: REENTRY, from: 'delayMs: leftOf(COMEBACK_VOICE_MS),', to: 'delayMs: COMEBACK_VOICE_MS,' }],
  // the meal wiring on Home taken out: the arm is still taken, no line is asked for
  meal: [{ file: HOME, from: "if (takeMealVoice()) moment = 'meal';", to: 'takeMealVoice();' }],
  // a log before his file has loaded is dropped again (before the fix)
  earlyNod: [{ file: LIVE, from: "if (!reduced && !up.current && what === 'poke' && !tapped) { nod.current = true; return; }", to: '' }],
  // every Home reaction may carry the meal line again (before the fix): a water nod then says it
  stale: [{ file: HOME, from: 'reactArmed.current = pendingMeal.current;', to: 'reactArmed.current = true;' }],
  // the stage no longer stops his line when its sound button turns the sound off
  muteMid: [{ file: STAGE, from: 'useEffect(() => { if (!sound) { stopStreakLine.current(); stopChestLine.current(); } }, [sound]);', to: '' }],
  // the player's three mute guards taken out: the call, the timer, and the warm-up (without it no line is ever known)
  mute: [
    { file: PLAYER, from: 'if (!soundWanted()) return noop;', to: '' },
    { file: PLAYER, from: 'if (!soundWanted()) { end(); return; }', to: '' },
    { file: PLAYER, from: "if (!soundWanted() || typeof window === 'undefined') return Promise.resolve();", to: "if (typeof window === 'undefined') return Promise.resolve();" },
  ],
};
let control = null;
const plugin = {
  name: 'voice-wire-proof',
  enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0];
    const edits = [SAY_LOG, ...HIT_LOG, ...(control ? CONTROLS[control] : [])].filter((e) => e.file.test(file));
    if (!edits.length) return null;
    let src = code.replace(/\r\n/g, '\n');
    for (const e of edits) {
      if (!src.includes(e.from)) throw new Error(`voice-wire-proof: "${e.from}" not found in ${file}`);
      src = src.split(e.from).join(e.to);
    }
    return src;
  },
  resolveId(source, importer) {
    if (source === 'virtual:vw-harness') return '\0vw-harness';
    if (importer && importer.startsWith('\0vw-')) return null;
    for (const [re, name] of STUB_OF) if (re.test(source)) return `\0vw-${name}`;
    return null;
  },
  load(id) {
    if (id === '\0vw-harness') return HARNESS;
    if (id.startsWith('\0vw-')) return STUBS[id.slice(4)] ?? null;
    return null;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/vw-harness.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};

// ── in-page instruments, installed before any app code ──
const INSTRUMENTS = () => {
  // init scripts also run in same-origin frames (about:blank): there they would wipe the page's storage
  if (window.top !== window) return;
  const W = window;
  W.__rw = { workouts: 0, meals: 0, steps: 0, points: 485 };
  W.__plays = []; W.__pauses = []; W.__sayLog = []; W.__hits = []; W.__marks = []; W.__maxAudible = 0; W.__overlaps = [];
  // main-thread stalls (a late line's cause), for the timing details
  W.__long = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) W.__long.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: true }); } catch { /* no longtask API */ }
  try {
    localStorage.clear();
    localStorage.setItem('ff_stickers', 'off'); localStorage.setItem('ff_fitty_show', 'off'); // his self-started moves: proof:movebag
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    // every win today is the quick hit (no voiced video clip): the summary speaks
    localStorage.setItem('ff_win_clip_proof', today);
    if (new URLSearchParams(location.search).get('mute') === '1') localStorage.setItem('ff_victory_sound', 'off');
  } catch { /* */ }
  const els = new Set();
  const audible = (e) => !e.paused && !e.ended && !e.muted && e.volume > 0;
  const sample = () => {
    const on = [...els].filter(audible);
    if (on.length > W.__maxAudible) W.__maxAudible = on.length;
    if (on.length > 1 && W.__overlaps.length < 20) W.__overlaps.push({ t: Math.round(performance.now()), srcs: on.map((e) => (e.currentSrc || e.src).split('/').pop()) });
  };
  setInterval(sample, 5);
  const orig = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function play() {
    els.add(this);
    W.__plays.push({ src: decodeURIComponent(this.currentSrc || this.src || ''), t: performance.now(), muted: this.muted, video: this instanceof HTMLVideoElement, key: (() => { try { return localStorage.getItem('ff_victory_sound'); } catch { return '?'; } })() });
    if (!this.__hooked) {
      this.__hooked = true;
      this.addEventListener('playing', sample);
      this.addEventListener('pause', () => W.__pauses.push({ src: decodeURIComponent(this.currentSrc || this.src || ''), t: performance.now(), ended: this.ended }));
    }
    return orig.call(this);
  };
  // each tap on the stage's sound button, with how much of his streak line was still to be heard at that moment
  W.__soundTaps = [];
  W.addEventListener('click', (e) => {
    if (!e.target?.closest?.('[data-testid="fitty-victory-sound"]')) return;
    const line = [...els].find((x) => audible(x) && (x.currentSrc || x.src).includes('/sounds/voice/streak/'));
    W.__soundTaps.push({ t: performance.now(), left: line ? Math.round((line.duration - line.currentTime) * 1000) : 0 });
  }, true);
  // each reaction's reference frame, as the DOM shows it
  const last = {};
  const read = () => {
    const v = document.querySelector('[data-testid="fitty-victory"]');
    const g = document.querySelector('[data-testid="grand-finale"]');
    const c = document.querySelector('[data-testid="fitty-live"]');
    const parts = {
      V: v ? `${v.getAttribute('data-kind')}:${v.getAttribute('data-step')}` : '-',
      G: g ? g.getAttribute('data-step') : '-',
      C: c ? c.getAttribute('data-clip') : '-',
      R: document.querySelector('[data-testid="streak-reentry"]') ? '1' : '-',
      // the master streak screen itself (it mounts once the week has loaded, after its step shows)
      S: document.querySelector('[data-testid="win-streak"]') ? '1' : '-',
      L: document.querySelector('div[role="dialog"][aria-label*="Level"]') ? '1' : '-',
    };
    const t = performance.now();
    for (const [k, val] of Object.entries(parts)) if (last[k] !== val) { last[k] = val; W.__marks.push({ k: `${k}=${val}`, t }); }
  };
  document.addEventListener('DOMContentLoaded', () => {
    new MutationObserver(read).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-step', 'data-clip', 'data-kind'] });
    read();
  });
};

const PORT = Number(process.env.PROOF_PORT) || 5347;
const vite = await createViteServer({ cacheDir: join(tmpdir(), `ff-voicewire-vite-${PORT}`), server: { port: PORT, host: '127.0.0.1', strictPort: false, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin] });
await vite.listen();
const addr = vite.httpServer?.address();
const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : PORT}`;
const launch = async () => {
  const args = ['--autoplay-policy=no-user-gesture-required'];
  for (const channel of ['chrome', 'msedge', undefined]) {
    try { return await chromium.launch(channel ? { channel, headless: !process.env.VW_HEADED, args } : { headless: !process.env.VW_HEADED, args }); } catch { /* next */ }
  }
  throw new Error('no browser');
};
const browser = await launch();
await warmPage(browser, `${base}/vw-harness.html`);

const RIG_UP = () => !!document.querySelector('[data-testid="fitty-live"] [data-rive-name][data-rive="playing"] canvas');
const openPage = async ({ mute = false, comebackClip = false, slowRig = 0, slowProbe = 0 } = {}) => {
  vite.moduleGraph.invalidateAll();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript(INSTRUMENTS);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|404/.test(m.text())) errors.push(m.text()); });
  // a stand-in comeback line (the owner records the real ones later): served only when asked
  if (comebackClip) {
    await page.route('**/sounds/voice/comeback/**', (r) => r.fulfill({ status: 200, headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' }, body: r.request().method() === 'HEAD' ? '' : CLIP }));
  }
  if (slowRig) await page.route('**/fitty_live.riv*', async (r) => { await sleep(slowRig); await r.continue().catch(() => {}); });
  // the question "does this clip exist" is answered late; the clip itself is not held up
  if (slowProbe) await page.route('**/sounds/voice/meal/**', async (r) => { if (r.request().method() === 'HEAD') await sleep(slowProbe); await r.continue().catch(() => {}); });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await page.goto(`${base}/vw-harness.html${mute ? '?mute=1' : ''}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
      await page.waitForSelector('[data-testid="fitty-live"]', { timeout: 30000 });
      // the day starts with him loaded; a log before that has its own section (slowRig)
      if (!slowRig) await page.waitForFunction(RIG_UP, null, { timeout: 60000 });
      break;
    } catch (e) {
      if (attempt === 1) throw new Error(`harness did not load: ${errors.join(' | ') || e.message}`);
    }
  }
  return { ctx, page, errors };
};

const waitFor = (page, fn, timeout = 20000) => page.waitForFunction(fn, null, { timeout }).then(() => true, () => false);
/** Plays whatever celebration is up to its end, pressing its button once it has been ready for 2.5 s (the line is out by then). */
const playThrough = async (page, timeout = 90000) => {
  const t0 = Date.now();
  let seen = false; let readyKey = ''; let readySince = 0;
  while (Date.now() - t0 < timeout) {
    const s = await page.evaluate(() => {
      const g = document.querySelector('[data-testid="grand-finale"]');
      const b = g ? g.querySelector('[data-testid="grand-cta"]') : document.querySelector('[data-testid="fitty-victory-cta"]');
      const up = !!(g || document.querySelector('[data-testid="fitty-victory"]'));
      const step = g ? `G:${g.getAttribute('data-step')}` : document.querySelector('[data-testid="fitty-victory"]')?.getAttribute('data-step') ?? '';
      if (!b) return { up, step };
      const r = b.getBoundingClientRect();
      let op = 1;
      for (let e = b; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
      const usable = !b.disabled && op > 0.9 && r.height > 30 && r.top >= 0 && r.bottom <= innerHeight + 2;
      return { up, step, tap: /tap|chance/i.test(b.textContent) && !g, kind: /tap|chance/i.test(b.textContent) ? 'ready' : b.getAttribute('data-cta'), /* a shut chest waits for its tap (owner, 2027-01-01) */ usable, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    if (s.up) seen = true;
    if (!s.up && seen) return true;
    if (s.up && s.usable && s.kind === 'ready') {
      const key = `${s.step}|${s.x}|${s.y}`;
      if (key !== readyKey) { readyKey = key; readySince = Date.now(); }
      if (Date.now() - readySince >= (s.tap ? 700 : 2500)) { dbg(`  press ${s.step}`); readyKey = ''; await page.mouse.click(s.x, s.y); await sleep(600); continue; }
    } else readyKey = '';
    await sleep(120);
  }
  return false;
};
const clipIdle = (page) => waitFor(page, () => document.querySelector('[data-testid="fitty-live"]')?.getAttribute('data-clip') === 'idle', 15000);
const now = (page) => page.evaluate(() => performance.now());

/** One day. `parts` picks the scenes (controls run only the ones they need). */
const playDay = async (page, parts) => {
  const T = {};
  await page.evaluate(() => window.__do.warm());
  await sleep(3500); // Home warms his lines 2.5 s in; the watcher warms the art 3 s in
  if (parts.has('meal')) {
    T.meal1 = await now(page);
    await page.evaluate(() => window.__do.mealLog(1));
    await sleep(3000);
    await clipIdle(page);
    // a second log 3 s later: inside MEAL_GAP_MS, so no second line
    T.meal2 = await now(page);
    await page.evaluate(() => window.__do.mealLog(2));
    await sleep(3000);
    await clipIdle(page);
    T.mealEnd = await now(page);
  }
  if (parts.has('tap')) {
    T.tap = await now(page);
    for (let i = 0; i < 3; i += 1) {
      await clipIdle(page);
      await page.click('[data-testid="fitty-live"]');
      await sleep(400);
    }
    await sleep(2000);
    await clipIdle(page);
    T.tapEnd = await now(page);
  }
  if (parts.has('workout')) {
    T.workout = await now(page);
    await page.evaluate(() => window.__do.workout());
    await waitFor(page, () => !!document.querySelector('[data-testid="fitty-victory"]'));
    T.workoutOk = await playThrough(page);
    await sleep(800);
  }
  if (parts.has('mealFlow')) {
    T.meal3 = await now(page);
    await page.evaluate(() => window.__do.mealLog(3));
    await waitFor(page, () => !!document.querySelector('[data-testid="fitty-victory"]'), 10000);
    T.mealFlowOk = await playThrough(page);
    await sleep(800);
  }
  if (parts.has('steps')) {
    T.steps = await now(page);
    await page.evaluate(() => window.__do.steps());
    await waitFor(page, () => !!document.querySelector('[data-testid="fitty-victory"]'));
    T.stepsOk = await playThrough(page);
    // the last mission done: the Grand Finale follows the step flow
    if (await waitFor(page, () => !!document.querySelector('[data-testid="grand-finale"]'), 6000)) T.finaleOk = await playThrough(page, 120000);
    await sleep(800);
  }
  if (parts.has('streak')) {
    T.streak = await now(page);
    await page.evaluate(() => window.__do.streak());
    await waitFor(page, () => !!document.querySelector('[data-testid="fitty-victory"]'));
    T.streakOk = await playThrough(page);
    await sleep(800);
  }
  if (parts.has('muteMid')) {
    // the workout's activity streak: once his line is playing, the stage's sound button is tapped
    T.muteMid = await now(page);
    await page.evaluate(() => window.__do.workout());
    // press on (as playThrough) until his streak line is playing
    const t0 = Date.now();
    let readySince = 0; let box = null;
    while (Date.now() - t0 < 45000) {
      // the sound button's place comes with the same read, so the tap needs no more reads once he speaks
      const s = await page.evaluate(() => {
        const sr = document.querySelector('[data-testid="fitty-victory-sound"]')?.getBoundingClientRect();
        const box = sr && sr.width ? { x: sr.left, y: sr.top, width: sr.width, height: sr.height } : null;
        if (window.__plays.some((p) => p.src.includes('/sounds/voice/streak/'))) return { done: true, box };
        const b = document.querySelector('[data-testid="fitty-victory-cta"]');
        if (!b || b.getAttribute('data-cta') !== 'ready' || b.disabled) return { done: false, box };
        const r = b.getBoundingClientRect();
        return { done: false, box, x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      if (s.box) box = s.box;
      if (s.done) { T.muteLine = true; break; }
      if (s.x) { if (!readySince) readySince = Date.now(); if (Date.now() - readySince > 2500) { await page.mouse.click(s.x, s.y); readySince = 0; await sleep(600); } } else readySince = 0;
      await sleep(100);
    }
    await sleep(250);
    T.muteClick = await now(page);
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await sleep(1500);
    T.muteMidEnd = await now(page);
  }
  if (parts.has('stale')) {
    // the 4th meal (Meals 3/3 done today: no nod, by design), then a water log on Home a few seconds later
    await clipIdle(page);
    T.stale = await now(page);
    await page.evaluate(() => window.__do.mealLog(4));
    await sleep(1500);
    await page.evaluate(() => window.__do.water());
    await sleep(2500);
    await clipIdle(page);
    T.staleEnd = await now(page);
  }
  if (parts.has('reentry')) {
    T.reentry = await now(page);
    await page.evaluate(() => window.__do.reentry());
    await waitFor(page, () => !!document.querySelector('[data-testid="streak-reentry"]'));
    await sleep(5000);
    await page.getByRole('button', { name: 'Later' }).click();
    await sleep(500);
  }
  if (parts.has('level')) {
    T.level = await now(page);
    T.levelBefore = await page.evaluate(() => ({ open: window.__vo(), points: window.__rw.points, seen: localStorage.getItem('ff_level_seen_proof') }));
    await page.evaluate(() => window.__do.level());
    await waitFor(page, () => !!document.querySelector('div[role="dialog"][aria-label*="Level"]'), 10000);
    T.levelAfter = await page.evaluate(() => ({ open: window.__vo(), points: window.__rw.points, seen: localStorage.getItem('ff_level_seen_proof') }));
    await sleep(2500);
  }
  T.end = await now(page);
  const raw = await page.evaluate(() => ({ plays: window.__plays, pauses: window.__pauses, says: window.__sayLog, hits: window.__hits, marks: window.__marks, maxAudible: window.__maxAudible, overlaps: window.__overlaps, K: window.__K, long: window.__long, soundTaps: window.__soundTaps }));
  return { T, ...raw };
};

// ── reading the day ──
const isLine = (p, moment) => !p.video && p.src.includes(`/sounds/voice/${moment}/`);
const isFallback = (p) => !p.video && /\/(goodjob|champ)[^/]*\.mp3/.test(p.src);
const isVoice = (p) => (!p.video && (p.src.includes('/sounds/voice/') || isFallback(p) || /reentry-/.test(p.src))) || (p.video && !p.muted);
const markAfter = (d, k, from = 0, to = Infinity) => d.marks.find((m) => m.k === k && m.t >= from && m.t <= to) ?? null;
const r0 = (n) => (n == null ? '-' : Math.round(n));

/** A moment with clips: its first line after `mark`, at `expect` ms +-TOL_MS. */
const lineCheck = (d, name, moment, mark, expect, to = Infinity) => {
  if (!mark) { check(name, false, 'its reference frame never showed'); return null; }
  const p = d.plays.find((x) => x.t >= mark.t && x.t <= to && isLine(x, moment));
  const wrong = d.plays.find((x) => x.t >= mark.t && x.t <= (p ? p.t : to) && !x.video && x.src.includes('/sounds/voice/') && !isLine(x, moment));
  const dt = p ? p.t - mark.t : null;
  // when its call was made, and the main-thread stalls between the frame and the line (a late timer's cause)
  const call = d.says.find((s) => s.moment === moment && s.t >= mark.t - 300);
  const stalls = p ? (d.long || []).filter((l) => l.t + l.d > mark.t && l.t < p.t) : [];
  const why = p ? `; call at +${call ? r0(call.t - mark.t) : '-'} ms; stalls ${stalls.length ? `${r0(stalls.reduce((s, l) => s + l.d, 0))} ms (longest ${r0(Math.max(...stalls.map((l) => l.d)))} ms at +${r0(stalls.reduce((a, l) => (l.d > a.d ? l : a)).t - mark.t)})` : 'none'}` : '';
  check(name, !!p && !wrong && Math.abs(dt - expect) <= TOL_MS,
    p ? `${p.src.split('/sounds/voice/')[1]} at +${r0(dt)} ms after ${mark.k}, expected +${expect} +-${TOL_MS}${why}${wrong ? `; another moment played first: ${wrong.src}` : ''}` : `no /sounds/voice/${moment}/ line after ${mark.k}; ${call ? `asked at +${r0(call.t - mark.t)} ms` : 'never asked'}`);
  return p;
};
/** A moment without clips yet: the call is made at its constant, and nothing plays for it. */
const silentCheck = (d, name, moment, mark, expect, to = Infinity, viaDelay = true) => {
  if (!mark) { check(name, false, 'its reference frame never showed'); return; }
  // a mount effect runs in the commit, before the MutationObserver's microtask stamps the frame: look a little earlier
  const call = d.says.find((s) => s.moment === moment && s.t >= mark.t - 300 && s.t <= to);
  const due = call ? (viaDelay ? call.t - mark.t + call.delayMs : call.t - mark.t) : null;
  const until = call ? call.t + call.delayMs + 1500 : to;
  const played = d.plays.filter((x) => x.t >= mark.t && x.t <= until && (isLine(x, moment) || isFallback(x)));
  check(name, !!call && played.length === 0 && Math.abs(due - expect) <= TOL_MS,
    call ? `sayMoment('${moment}', delay ${call.delayMs}, fallback ${call.fallback}) due +${r0(due)} ms after ${mark.k}, expected +${expect}; plays: ${played.length}` : `no sayMoment('${moment}') after ${mark.k}`);
};

const report = (d, errors) => {
  const K = d.K;
  const T = d.T;
  section('Meal on Home (the nod a log gets)');
  const nod = markAfter(d, 'C=poke', T.meal1, T.meal2);
  lineCheck(d, 'meal: a meal line, just after the nod (his poke) lands', 'meal', nod, K.POKE_HIT + K.VOICE_AFTER_HIT_MS, T.meal2);
  const second = d.plays.filter((p) => p.t >= T.meal2 && p.t <= T.mealEnd && isLine(p, 'meal'));
  const secondCalls = d.says.filter((s) => s.moment === 'meal' && s.t >= T.meal2 && s.t <= T.mealEnd);
  check(`meal: a second log within ${K.MEAL_GAP_MS / 1000} s says nothing`, second.length === 0 && secondCalls.length === 0 && !!markAfter(d, 'C=poke', T.meal2, T.mealEnd),
    `nod ${markAfter(d, 'C=poke', T.meal2, T.mealEnd) ? 'played' : 'missing'}; meal calls ${secondCalls.length}, meal lines ${second.length}`);

  section('Tap on Home');
  const tapMove = markAfter(d, 'C=poke', T.tap, T.tapEnd);
  lineCheck(d, 'tap: one line asked on the first tap, after his poke lands', 'tap', tapMove, K.POKE_HIT + K.VOICE_AFTER_HIT_MS, T.tapEnd);
  const tapCalls = d.says.filter((s) => s.moment === 'tap' && s.t >= T.tap && s.t <= T.tapEnd);
  check(`tap: three taps ask for one line (1 in ${K.TAP_EVERY}, ${K.TAP_GAP_MS / 1000} s apart)`, tapCalls.length === 1, `tap calls ${tapCalls.length}`);

  section('Workout flow (quick win)');
  lineCheck(d, 'workout: a workout line just after he lands on the summary', 'workout', markAfter(d, 'V=workout:summary', T.workout), K.SUMMARY_VOICE_MS);
  const under = hitsUnderWin(d);
  check('workout: none of Home\'s sound effects play under the win', under.all > 0 && !!under.under && under.under.length === 0, under.text);
  const said = winLines(d);
  check('workout: he says one line in the win, not two (Home stays quiet under it)', said.length === 1, said.join(', ') || 'none');
  lineCheck(d, 'streak: a streak line just after today\'s stamp (activity streak)', 'streak', markAfter(d, 'V=workout:catStreak', T.workout), K.CAT_STREAK_VOICE_MS);
  const quest = markAfter(d, 'V=workout:quest', T.workout);
  const chestCall = quest && d.says.find((s) => s.moment === 'chest' && s.t >= quest.t);
  lineCheck(d, 'chest: the quest chest asks for a line just after its lid', 'chest', chestCall ? { k: 'quest chest openNow', t: chestCall.t } : quest, 120 + K.CHEST_VOICE_AFTER_LID_SFX_MS, T.meal3);

  section('Meal flow (the 3rd meal: Meals 3/3)');
  lineCheck(d, 'meal: a meal line just after he lands on the meal summary', 'meal', markAfter(d, 'V=meal:summary', T.meal3), K.SUMMARY_VOICE_MS);
  const homeMeal3 = d.plays.filter((p) => p.t >= T.meal3 && isLine(p, 'meal'));
  check('meal: the Home nod under the meal flow stays quiet (one meal line for the 3rd meal)', homeMeal3.length === 1, `meal lines after the 3rd log: ${homeMeal3.length}`);

  section('Steps flow and the Grand Finale');
  lineCheck(d, 'steps: the step summary asks for a steps line on his landing', 'steps', markAfter(d, 'V=steps:summary', T.steps), K.SUMMARY_VOICE_MS);
  lineCheck(d, 'finale: the finale asks for a line just after the crown bursts', 'finale', markAfter(d, 'G=lockup', T.steps), K.FINALE_VOICE_MS);
  const gChest = markAfter(d, 'G=chest', T.steps);
  const gCall = gChest && d.says.find((s) => s.moment === 'chest' && s.t >= gChest.t);
  lineCheck(d, 'chest: the Grand Chest asks for a line as its rewards rise', 'chest', gCall ? { k: 'grand chest opened', t: gCall.t } : gChest, K.VOICE_AFTER_HIT_MS);

  section('Master streak screen');
  lineCheck(d, 'streak: a streak line just after today\'s stamp (master streak)', 'streak', markAfter(d, 'S=1', T.streak), K.STREAK_VOICE_MS);

  section('A later log that is not a meal');
  check('meal: the 4th meal (no nod) then a water log: the water nod says no meal line', staleOk(d),
    `water nod ${markAfter(d, 'C=poke', T.stale, T.staleEnd) ? 'played' : 'missing'}; meal calls ${d.says.filter((s) => s.moment === 'meal' && s.t >= T.stale && s.t <= T.staleEnd).length}`);

  section('Re-entry and level-up');
  const re = markAfter(d, 'R=1', T.reentry);
  lineCheck(d, 'comeback: the re-entry asks for a line just after its beat', 'comeback', re, K.COMEBACK_VOICE_MS);
  const humPaused = re && d.pauses.some((p) => p.t > re.t && p.t < re.t + 4500 && /reentry-before/.test(p.src));
  check('comeback: the hum makes way for his line', !!re && humPaused, humPaused ? 'hum paused' : 'hum ran on');
  dbg(`level before ${JSON.stringify(T.levelBefore)} after ${JSON.stringify(T.levelAfter)}`);
  lineCheck(d, 'levelup: the level card asks for a line just after it pops in', 'levelup', markAfter(d, 'L=1', T.level), K.LEVELUP_VOICE_MS);

  section('Whole day');
  check('never two voices audible at once', d.maxAudible <= 1, `max audible ${d.maxAudible}${d.overlaps.length ? `; ${JSON.stringify(d.overlaps.slice(0, 3))}` : ''}`);
  // the finale takes over from the step flow; it is usually played through inside the step flow's own run
  if (T.finaleOk === undefined) T.finaleOk = !!T.stepsOk && !!markAfter(d, 'G=lockup', T.steps) && !!markAfter(d, 'G=-', T.steps, T.streak);
  check('every flow played through to its end', [T.workoutOk, T.mealFlowOk, T.stepsOk, T.finaleOk, T.streakOk].every(Boolean),
    `workout ${T.workoutOk}, meal ${T.mealFlowOk}, steps ${T.stepsOk}, finale ${T.finaleOk}, streak ${T.streakOk}`);
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'none');
  const lines = d.plays.filter((p) => !p.video && p.src.includes('/sounds/voice/'));
  dbg(lines.map((p) => `${r0(p.t)} ${p.src.split('/sounds/voice/')[1]}`).join('\n'));
  dbg(d.says.map((s) => `${r0(s.t)} say ${s.moment} +${s.delayMs}`).join('\n'));
  dbg(d.marks.map((m) => `${r0(m.t)} ${m.k}`).join('\n'));
  return lines.length;
};

const ALL = new Set(['meal', 'tap', 'workout', 'mealFlow', 'steps', 'streak', 'stale', 'reentry', 'level']);
// the water nod played, and no meal line was asked for in that window
const staleOk = (d) => !!markAfter(d, 'C=poke', d.T.stale, d.T.staleEnd)
  && !d.says.some((s) => s.moment === 'meal' && s.t >= d.T.stale && s.t <= d.T.staleEnd);
const mutedVoices = (d) => d.plays.filter(isVoice);
// the streak line that was playing pauses (not ends) within 300 ms of the sound button
const muteMidRead = (d) => {
  const line = d.plays.find((p) => p.t >= d.T.muteMid && isLine(p, 'streak'));
  const stopped = line && d.T.muteClick && d.pauses.find((p) => p.src === line.src && p.t >= d.T.muteClick && p.t <= d.T.muteClick + 300);
  // a tap after he has finished (or in his last 300 ms) proves nothing either way: 2026-12-22 it landed 2676 ms into a 2378 ms line
  const tap = d.T.muteClick && (d.soundTaps || []).find((x) => x.t >= d.T.muteClick);
  const left = tap ? tap.left : 0;
  return {
    live: !!line && left > 300,
    ok: !!line && !!stopped && !stopped.ended,
    detail: line ? `${left > 300 ? `${left} ms of the line left at the tap` : 'NOT a valid run: the tap missed his line'}; ${line.src.split('/sounds/voice/')[1]} started, sound tapped +${r0(d.T.muteClick - line.t)} ms in, ${stopped ? `paused +${r0(stopped.t - d.T.muteClick)} ms after the tap${stopped.ended ? ' (it had ended)' : ''}` : 'not paused within 300 ms'}` : 'no streak line played',
  };
};
/** The mid-line mute on a fresh page, until the tap lands while he is speaking (3 tries). The first valid run is the answer, pass or fail. */
const muteMidRun = async () => {
  const errors = [];
  for (let i = 1; ; i += 1) {
    const o = await openPage();
    const r = muteMidRead(await playDay(o.page, new Set(['muteMid'])));
    errors.push(...o.errors);
    await o.ctx.close();
    if (r.live || i === 3) return { r, errors };
    console.log(`  ${C.d}mute run ${i} not valid, again: ${r.detail}${C.x}`);
  }
};
/** The workout lines started from the moment the win opens until its streak page: exactly one, the win's own. */
const winLines = (d) => {
  const from = markAfter(d, 'V=workout:clip', d.T.workout), sum = markAfter(d, 'V=workout:summary', d.T.workout);
  return from && sum ? d.plays.filter((p) => p.t >= from.t && p.t <= sum.t + 3500 && isLine(p, 'workout')).map((p) => `${p.src.split('/').pop()} at +${r0(p.t - sum.t)} ms`) : [];
};
/** Home's sound hits: all of them, and those heard after the win has opened (100 ms for the opening itself). */
const hitsUnderWin = (d) => {
  const from = markAfter(d, 'V=workout:clip', d.T.workout), all = d.hits || [];
  const under = from ? all.filter((h) => !h.off && h.due > from.t + 100 && h.due < from.t + 5000) : null;
  return { all: all.length, under, text: `${all.length} hits that day; under the win: ${under ? under.map((h) => `${h.sound} +${r0(h.due - from.t)} ms`).join(', ') || 'none' : 'no win seen'}` };
};
const mealOk = (d) => {
  const nod = markAfter(d, 'C=poke', d.T.meal1, d.T.meal2);
  const p = nod && d.plays.find((x) => x.t >= nod.t && x.t <= d.T.meal2 && isLine(x, 'meal'));
  return !!p && Math.abs(p.t - nod.t - (d.K.POKE_HIT + d.K.VOICE_AFTER_HIT_MS)) <= TOL_MS;
};

try {
  section('A meal logged before he has loaded (his file held back 9 s)');
  for (const c of [null, 'earlyNod']) {
    control = c;
    const { ctx, page, errors } = await openPage({ slowRig: 9000 });
    await page.evaluate(() => window.__do.warm());
    await sleep(3500); // his lines are warm, he is not here yet
    const early = await page.evaluate((up) => { const loaded = new Function(`return (${up})()`)(); const t = performance.now(); window.__do.mealLog(1); return { loaded, t }; }, RIG_UP.toString());
    const came = await waitFor(page, RIG_UP, 60000);
    const upAt = await now(page);
    await sleep(6000);
    const d = await page.evaluate(() => ({ plays: window.__plays, says: window.__sayLog, marks: window.__marks, long: window.__long, K: window.__K }));
    const nod = markAfter(d, 'C=poke', early.t);
    const lines = d.plays.filter((x) => x.t >= early.t && isLine(x, 'meal'));
    const detail = `loaded at the log: ${early.loaded}; he came ${came ? `+${r0(upAt - early.t)} ms` : 'never'}; nod ${nod ? `+${r0(nod.t - early.t)} ms` : 'missing'}; meal lines ${lines.length}`;
    if (!c) {
      check('early: the log came before he was loaded, and he loaded after it', !early.loaded && came, detail);
      check('early: he nods once he is up, not before', !!nod && nod.t >= upAt - 1000, detail);
      lineCheck(d, 'early: one meal line, just after that nod lands', 'meal', nod, d.K.POKE_HIT + d.K.VOICE_AFTER_HIT_MS);
      check('early: the line is said once', lines.length === 1, detail);
      check('early: no page errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'none');
    } else check('control earlyNod (a log before he has loaded is dropped, as before) is caught by the early check', !early.loaded && came && !nod && lines.length === 0, detail);
    await ctx.close();
  }
  control = null;
  if (process.env.VW_PART === 'early') throw new Error('stopped after the early part on request (VW_PART=early): not a full run');

  section('A meal logged before his clips are looked up (answer held 30 s)');
  for (const c of [null, 'lateProbe']) {
    control = c;
    const { ctx, page } = await openPage({ slowProbe: 30000 });
    const d = await playDay(page, new Set(['meal']));
    const nod = markAfter(d, 'C=poke', d.T.meal1, d.T.meal2);
    if (!c) lineCheck(d, 'late lookup: the meal line still plays after the nod', 'meal', nod, d.K.POKE_HIT + d.K.VOICE_AFTER_HIT_MS, d.T.meal2);
    else check('control lateProbe (the line is thrown away while the lookup is open) is caught', !!nod && d.says.some((s) => s.moment === 'meal') && !mealOk(d), `asked ${d.says.filter((s) => s.moment === 'meal').length}, lines ${d.plays.filter((p) => isLine(p, 'meal')).length}`);
    await ctx.close();
  }
  control = null;

  section('Sound on: one day');
  {
    const { ctx, page, errors } = await openPage();
    const d = await playDay(page, ALL);
    if (process.env.VW_DEBUG) { try { mkdirSync('tmp', { recursive: true }); writeFileSync('tmp/voicewire-day.json', JSON.stringify(d, null, 1)); } catch { /* a help, not a check */ } }
    const n = report(d, errors);
    console.log(`  ${C.d}recorded lines played this day: ${n}${C.x}`);
    await ctx.close();
  }

  section('Muted: the same day');
  {
    const { ctx, page, errors } = await openPage({ mute: true });
    const d = await playDay(page, ALL);
    if (process.env.VW_DEBUG) { try { mkdirSync('tmp', { recursive: true }); writeFileSync('tmp/voicewire-muted.json', JSON.stringify(d, null, 1)); } catch { /* a help, not a check */ } }
    const v = mutedVoices(d);
    check('muted: not one voice plays (lines, old clips, re-entry sounds, voiced video)', v.length === 0, `${v.length} voice plays${v.length ? `: ${v.slice(0, 3).map((p) => p.src.split('/').pop()).join(', ')}` : ''}`);
    check('muted: no page errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'none');
    await ctx.close();
  }

  section('A stand-in comeback clip (the owner records the real ones later)');
  {
    const { ctx, page, errors } = await openPage({ comebackClip: true });
    const d = await playDay(page, new Set(['reentry']));
    const re = markAfter(d, 'R=1', d.T.reentry);
    lineCheck(d, 'comeback: the line plays just after the re-entry beat', 'comeback', re, d.K.COMEBACK_VOICE_MS);
    const line = re && d.plays.find((p) => p.t >= re.t && isLine(p, 'comeback'));
    const paused = line && d.pauses.find((p) => /reentry-before/.test(p.src) && Math.abs(p.t - line.t) < 100);
    const resumed = line && d.plays.find((p) => /reentry-before/.test(p.src) && p.t > line.t + 200);
    check('comeback: the line pauses the hum, and the hum carries on after it', !!paused && !!resumed,
      `hum paused ${paused ? `at +${r0(paused.t - line.t)} ms` : 'no'}, resumed ${resumed ? `+${r0(resumed.t - line.t)} ms after the line` : 'no'}`);
    check('comeback: never two voices audible at once', d.maxAudible <= 1, `max audible ${d.maxAudible}`);
    check('comeback: no page errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'none');
    await ctx.close();
  }

  section('A busy mount (the re-entry screen\'s effects run 300 ms late)');
  for (const c of ['slowMount', 'slowMountOld']) {
    control = c;
    const { ctx, page } = await openPage({ comebackClip: true });
    const d = await playDay(page, new Set(['reentry']));
    const re = markAfter(d, 'R=1', d.T.reentry);
    if (c === 'slowMount') lineCheck(d, 'comeback: on a busy mount the line still plays on the beat (timed from the screen going up)', 'comeback', re, d.K.COMEBACK_VOICE_MS);
    else {
      const p = re && d.plays.find((x) => x.t >= re.t && isLine(x, 'comeback'));
      const dt = p ? p.t - re.t : null;
      check('control slowMountOld (his line timed from the late effect, as before) is caught by the busy-mount check', !(p && Math.abs(dt - d.K.COMEBACK_VOICE_MS) <= TOL_MS), `line at +${r0(dt)} ms, expected +${d.K.COMEBACK_VOICE_MS} +-${TOL_MS}`);
    }
    await ctx.close();
  }
  control = null;

  section('Sound turned off while he speaks');
  {
    const { r, errors } = await muteMidRun();
    check('mute: the stage\'s sound button stops his streak line at once', r.live && r.ok, r.detail);
    check('mute: no page errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'none');
  }

  section('Controls (each must FAIL)');
  {
    control = 'meal';
    const { ctx, page } = await openPage();
    const d = await playDay(page, new Set(['meal']));
    check('control meal (the meal wiring taken out of FittyHomeCard) is caught by the meal check', !mealOk(d),
      `meal check would say ${mealOk(d) ? 'PASS' : 'FAIL'}; meal lines ${d.plays.filter((p) => isLine(p, 'meal')).length}`);
    await ctx.close();
  }
  {
    control = 'stale';
    const { ctx, page } = await openPage();
    // Meals 3/3 already done today, as after the meal flow: the 4th meal gets no nod
    await page.evaluate(() => { const d = new Date(); localStorage.setItem('ff_meal_mission_proof', `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); });
    const d = await playDay(page, new Set(['stale']));
    check('control stale (every Home reaction may carry the meal line) is caught by the water-log check', !staleOk(d),
      `check would say ${staleOk(d) ? 'PASS' : 'FAIL'}; meal calls ${d.says.filter((s) => s.moment === 'meal').length}`);
    await ctx.close();
  }
  {
    control = 'muteMid';
    const { r } = await muteMidRun();
    check('control muteMid (the stage no longer stops his line on its sound button) is caught by the mid-line mute check', r.live && !r.ok, `check would say ${r.ok ? 'PASS' : 'FAIL'}: ${r.detail}`);
  }
  {
    control = 'underWin';
    const { ctx, page } = await openPage();
    const said = winLines(await playDay(page, new Set(['workout'])));
    check('control underWin (Home keeps its waiting line under a win) is caught by the one-line check', said.length > 1, said.join(', ') || 'none');
    await ctx.close();
  }
  {
    control = 'lateHits';
    const { ctx, page } = await openPage();
    const u = hitsUnderWin(await playDay(page, new Set(['tap', 'workout'])));
    check('control lateHits (his sounds are queued after the win opened) is caught by the sound check', !!u.under && u.under.length > 0, u.text);
    await ctx.close();
  }
  {
    control = 'mute';
    const { ctx, page } = await openPage({ mute: true });
    const d = await playDay(page, new Set(['meal', 'workout']));
    const v = mutedVoices(d);
    check('control mute (the player\'s mute guards taken out) is caught by the muted check', v.length > 0, `${v.length} voice plays while muted: ${v.slice(0, 3).map((p) => p.src.split('/').pop()).join(', ')}`);
    await ctx.close();
  }
  control = null;
} catch (e) {
  check('proof ran', false, String(e?.stack || e));
} finally {
  await browser.close();
  await vite.close();
}

console.log(`\n${fail ? C.r : C.g}${pass}/${pass + fail} passed${C.x}${fails.length ? ` - failed: ${fails.join('; ')}` : ''}`);
process.exit(fail ? 1 : 0);
