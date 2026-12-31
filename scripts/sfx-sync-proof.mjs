#!/usr/bin/env node
// Sound-sync proof (Codex sensory pass, 2026-12-14): "Capture enabled SFX and haptics, then
// balance chest/step impact cues to the visible impact (within +-50 ms), avoid clipping, and keep
// any cue tail under 500 ms."
//
// The real celebration hosts play a whole day in headless Chrome (workout, meal, steps, then the
// Grand Finale), with stand-in services, exactly as the reward proof plays it. In the page:
//   - every SFX start is logged (file, ctx time, offset, rate, gain, length), every haptic
//     (navigator.vibrate, the web path of src/lib/haptics), and
//   - every VISIBLE impact is measured on the picture's own clock, never on the timer that plays
//     the sound: the DOM motion is sampled every frame (scale, translate, position), the drawn
//     chest reports the pose it painted each frame (drawn/DrawnAsset, a dev-only trace), and
//     Fitty's rig reports the frame its `celebrate` trigger really reached the file (the
//     landing frames themselves are read from rive/fitty_rig/scene.rml).
// A cue's time is when its transient is HEARD: the call time plus the position of the hit
// (first sample at -6 dB of the peak) inside the slice it plays (offset, rate, gain envelope),
// rendered offline with the app's own envelope. Then:
//   1. every impact has its cue, and |cue - impact| <= 50 ms (sound and haptic);
//   2. every sound file decodes with peak <= -1 dBFS and an audible tail under 500 ms: from its hit
//      (the first sample at -6 dB of its peak, the moment synced to the picture) to the last sample
//      above -50 dBFS; and so does every slice as played. One named exception, MULTI_HIT
//      (perfect_day, a fanfare of several notes), is measured from its last hit instead;
//   3. the whole SFX bus, every play mixed at its real time, never goes over -1 dBFS;
//   4. with the sound switched off, not one sound starts.
// CONTROLS prove each check can fail: a cue moved +120 ms (a transform of the real source, run
// through the same flow), a clipped buffer and a long-tail buffer (through the same measure),
// and a mix built to clip.
//
//   node scripts/sfx-sync-proof.mjs          (npm run proof:sfxsync)
//   SFX_DEBUG=1 for the raw event log, SFX_HEADED=1 to watch, SFX_RUNS=n (default 2) full days,
//   SFX_QUICK=1 skips the muted run and the source control (for tuning only: it exits 1), SFX_DUMP=path
//   writes each day's raw capture.

import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';

const C = { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let passCount = 0;
let failCount = 0;
const fails = [];
const check = (name, cond, detail = '') => {
  if (cond) passCount += 1; else { failCount += 1; fails.push(name); }
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const section = (s) => console.log(`\n${C.b}${s}${C.x}`);
const dbg = (...a) => { if (process.env.SFX_DEBUG) console.log(C.d, ...a, C.x); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();

const SYNC_MS = 50;
const PEAK_DBFS = -1;
const TAIL_MS = 500;
/** Fanfares of several notes: their tail runs from their last hit (see 2. above). */
const MULTI_HIT = new Set(['perfect_day']);
const tailOf = (file, st) => (MULTI_HIT.has(file) ? st.releaseMs : st.tailMs);
const FLOOR_DBFS = -50;
/** An Energy ball whose last paint is farther than this from the meter's icon end did not reach it (they close at about 2 px/ms there, so this is two to three frames of travel; a ball culled farther out would fail). */
const BALL_CLOSE_PX = 90;
/** A lockup badge has landed when it is first this close to its seat. */
const SEAT_PX = 4;
/** The Odometer's run of counting ends after this long with no change (celebrate/Odometer.tsx ROLL_IDLE_MS). */
const ROLL_IDLE_MS = 400;
/** The same file due twice within this long (one frame) is heard as one sound (winSfx SAME_FRAME_MS). */
const SAME_FRAME_MS = 10;
const RUNS = Math.max(1, Number(process.env.SFX_RUNS) || 2);
const SOUND_FILES = readdirSync('public/sounds').filter((f) => f.endsWith('.mp3')).map((f) => f.replace(/\.mp3$/, '')).sort();

// ── the authored art: the frames the visuals land on, read from their own sources ──
/** Fitty's rig: the Jump node's y track in `celebrate` (liftoffs and touchdowns, in frames). */
const rigBeats = (() => {
  const rml = readFileSync('rive/fitty_rig/scene.rml', 'utf8');
  const jumpId = rml.match(/<Node[^>]*name="Jump"[^>]*id="([^"]+)"/)[1];
  const anim = rml.slice(rml.indexOf('name="celebrate"'));
  const body = anim.slice(0, anim.indexOf('</LinearAnimation>'));
  const obj = body.slice(body.indexOf(`objectId="${jumpId}"`));
  const yTrack = obj.slice(obj.indexOf('property="y"'), obj.indexOf('</KeyedProperty>'));
  const keys = [...yTrack.matchAll(/value="([-\d.]+)" frame="(\d+)"/g)].map((m) => ({ v: Number(m[1]), f: Number(m[2]) }));
  const out = { liftoff: [], touchdown: [] };
  keys.forEach((k, i) => {
    const next = keys[i + 1]; const prev = keys[i - 1];
    if (k.v === 0 && next && next.v < 0) out.liftoff.push(k.f);
    if (k.v === 0 && prev && prev.v < 0) out.touchdown.push(k.f);
  });
  return out;
})();
/** The owner's footage: the hits its taps follow (FittyVictoryStage's CUES: seconds into the clip, and the tap). */
const clipCues = (() => {
  const src = readFileSync('src/components/fitty/FittyVictoryStage.tsx', 'utf8');
  const from = src.indexOf('const CUES');
  return [...src.slice(from, src.indexOf('];', from)).matchAll(/\[([\d.]+), '(\w+)'\]/g)].map((m) => ({ s: Number(m[1]), name: m[2] }));
})();
/** The Grand Finale lockup: each badge's seat (GrandFinale's SEAT, px from the middle) in the order they are drawn (ORDER). */
const lockup = (() => {
  const src = readFileSync('src/components/fitty/celebrate/GrandFinale.tsx', 'utf8');
  const seat = {};
  for (const m of src.slice(src.indexOf('const SEAT:')).split('\n')[0].matchAll(/(\w+): \{ x: (-?\d+), y: (-?\d+) \}/g)) seat[m[1]] = { x: Number(m[2]), y: Number(m[3]) };
  const order = src.match(/const ORDER: CatKind\[\] = \[([^\]]+)\]/)[1].split(',').map((s) => s.trim().replace(/'/g, ''));
  if (Object.keys(seat).length !== 3 || order.length !== 3) throw new Error('GrandFinale SEAT / ORDER not parsed');
  return { seat, order };
})();
/** The drawn chest: object index of each named layer (drawn/scenes/chest.ts). */
const chestObj = (() => {
  const src = readFileSync('src/components/fitty/celebrate/drawn/scenes/chest.ts', 'utf8');
  const scene = JSON.parse(src.slice(src.indexOf('= {') + 2, src.lastIndexOf('}') + 1));
  const names = {};
  const walk = (items) => { for (const it of items) { if (it.n !== undefined) { if (it.o !== undefined && names[it.n] === undefined) names[it.n] = it.o; if (it.c) walk(it.c); } } };
  walk(scene.tree);
  return names;
})();

// ── the harness: the real hosts with stand-in services (as scripts/reward-e2e-proof.mjs) ──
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
import { sfx, warmSfx } from '/src/components/fitty/winSfx.ts';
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
window.__warm = () => warmSfx();
window.__sfx = sfx;
window.__do = {
  workout: () => { S.workouts = 1; bump(); celebrateTask('workout', { kcal: 310, completion: 100, minutes: 32, xp: Promise.resolve({ awarded: 60 }) }); },
  meal: (n) => {
    S.meals = n; bump();
    setWinStats('meal', { kcal: 520, protein: 38 });
    celebrateTask('meal');
    S.points += 30;
    window.dispatchEvent(new CustomEvent(XP_AWARDED_EVENT, { detail: { reason: 'meal', awarded: 30, base: 30, multiplier: 1, points: S.points } }));
  },
  steps: (n) => { S.steps = n; bump(); },
};
try {
  localStorage.clear();
  localStorage.setItem('ff_stickers', 'off');
  if (new URLSearchParams(location.search).get('mute') === '1') localStorage.setItem('ff_victory_sound', 'off');
} catch {}
createRoot(document.getElementById('root')).render(h(React.Fragment, null,
  h(Home), h(FittyVictoryWatcher, { uid: 'proof', streak: 14, points: 485 }), h(LogChestHost), h(GrandFinaleHost)));
window.__ready = true;
`;
const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" /><link rel="icon" href="data:," /></head>
<body style="background:#000;margin:0"><div id="root"></div><script type="module" src="/@id/virtual:sfx-harness"></script></body></html>`;
const CAT_COUNT = { workout: 2, meal: 7, steps: 14 };
const STUBS = {
  auth: "const profile = { uid: 'proof', points: 485, streak: 14, goal: 'fat_loss', weight: 72, displayName: 'Proof', stepGoal: 8000 }; export const useAuth = () => ({ profile, user: { uid: 'proof' }, loading: false }); export default useAuth;",
  xp: `export * from '/src/services/xpService.ts';
const Q = { workout: 15, meal: 20, steps: 25 };
export const comboToday = () => 1;
export const claimFullDay = async () => null;
export const claimQuestChest = async (_uid, kind) => { await new Promise((r) => setTimeout(r, 250)); window.__rw.points += Q[kind] || 0; return { awarded: Q[kind] || 0, points: window.__rw.points }; };
export const claimTrifecta = async () => { await new Promise((r) => setTimeout(r, 500)); window.__rw.points += 200; return { chest: 100, bonus: 100, points: window.__rw.points, boostUntil: Date.now() + 30 * 60000 }; };
export const boostActiveUntil = () => 0;
export const awardXp = async () => null;`,
  league: `export * from '/src/services/leagueService.ts';
import { leagueWeekKey } from '/src/lib/leagueUtils.ts';
export const watchLeagueStatus = (_uid, onData) => { const id = setTimeout(() => onData({ division: 'silver', week: leagueWeekKey(Date.now()), groupId: 'g1', lastResult: null }), 50); return () => clearTimeout(id); };
const names = ['Aisha', 'Ken', 'Mei', 'Raj', 'Lina', 'Omar', 'Sara', 'Tom', 'Zoe', 'Ali', 'Ben', 'Cara'];
const rows = (me) => [...names.map((n, i) => ({ uid: 'u' + i, name: n, photoURL: '', points: 600 - i * 40, reachedAt: i })), { uid: 'proof', name: 'You', photoURL: '', points: me, reachedAt: 99 }];
export const watchLeagueGroup = (_g, onData) => { const a = setTimeout(() => onData(rows(250)), 60); const m = setTimeout(() => onData(rows(275)), 700); const b = setTimeout(() => onData(rows(475)), 1500); return () => { clearTimeout(a); clearTimeout(m); clearTimeout(b); }; };`,
  cat: `export * from '/src/components/fitty/celebrate/categoryStreaks.ts';
const C = ${JSON.stringify(CAT_COUNT)};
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
// CONTROL: one cue moved 120 ms late, in the real source (the badge's clang and its heavy tap).
const CONTROLS = {
  // CONTROL per class of cue: each one moved 120 ms late in its real source, all on one day; every class must fail
  classes: [
    { cls: 'tick', file: /celebrate[\\/]Odometer\.tsx$/, from: "if (fresh) { r.mask |= fresh; sfxOr('tick', () => {}, r.ticks); r.ticks += 1; }", to: "if (fresh) { r.mask |= fresh; const k = r.ticks; window.setTimeout(() => { sfxOr('tick', () => {}, k); }, 120); r.ticks += 1; }" },
    { cls: 'energy', file: /celebrate[\\/]motionKit\.ts$/, from: "  if (typeof collect === 'function') collect(n); else sfx.orb(n);\n  void haptic(last ? 'success' : 'light');", to: "  window.setTimeout(() => { if (typeof collect === 'function') collect(n); else sfx.orb(n); void haptic(last ? 'success' : 'light'); }, 120);" },
    { cls: 'firework', file: /celebrate[\\/]GrandFinale\.tsx$/, from: "crownPop(stage, w(), i); sfxOr('fireworkPop', () => {}, i); }", to: "crownPop(stage, w(), i); window.setTimeout(() => { sfxOr('fireworkPop', () => {}, i); }, 120); }" },
    { cls: 'lockupTap', file: /celebrate[\\/]GrandFinale\.tsx$/, from: "    seated.current.add(k);\n    void haptic('light');", to: "    seated.current.add(k);\n    window.setTimeout(() => { void haptic('light'); }, 120);" },
    { cls: 'success', file: /celebrate[\\/]GrandFinale\.tsx$/, from: "crownBurst(stage, w()); void haptic('success'); }", to: "crownBurst(stage, w()); window.setTimeout(() => { void haptic('success'); }, 120); }" },
    { cls: 'success', file: /fitty[\\/]ChestScreen\.tsx$/, from: "        void haptic('success');\n      }),", to: "        window.setTimeout(() => { void haptic('success'); }, 120);\n      })," },
    { cls: 'success', file: /celebrate[\\/]BoostScreen\.tsx$/, from: "    ringed.current = true;\n    void haptic('success');", to: "    ringed.current = true;\n    window.setTimeout(() => { void haptic('success'); }, 120);" },
    { cls: 'success', file: /celebrate[\\/]BadgeScreen\.tsx$/, from: "at(CLANG_MS + 260, () => { void haptic('success'); });", to: "at(CLANG_MS + 380, () => { void haptic('success'); });" },
    { cls: 'xpChime', file: /fitty[\\/]WinScreens\.tsx$/, from: "xpChimed.current = true; sfx.chime(); void haptic('medium'); };", to: "xpChimed.current = true; window.setTimeout(() => { sfx.chime(); void haptic('medium'); }, 120); };" },
    { cls: 'clipTap', file: /fitty[\\/]FittyVictoryStage\.tsx$/, from: "if (due) void haptic(due);", to: "if (due) { const d = due; window.setTimeout(() => { void haptic(d); }, 120); }" },
    { cls: 'burstChime', file: /fitty[\\/]FittyVictoryStage\.tsx$/, from: "const onQuickBurst = useCallback(() => { void haptic('success'); sfx.chime(); }, []);", to: "const onQuickBurst = useCallback(() => { window.setTimeout(() => { void haptic('success'); sfx.chime(); }, 120); }, []);" },
  ],
  // the counter's old rule: a pause of 400 ms looked for on every frame, so a page frozen mid-count ticked its digits again
  idle: [{ file: /celebrate[\\/]Odometer\.tsx$/, from: 'if (!begun && now - r.last > ROLL_IDLE_MS)', to: 'if (now - r.last > ROLL_IDLE_MS)' }],
  // the one-frame guard in winSfx.sample() switched off
  noguard: [{ file: /fitty[\\/]winSfx\.ts$/, from: '    const stack = stackGain(name);\n    if (stack === null) return true;\n    level *= stack;\n', to: '' }],
  shift: [{ file: /celebrate[\\/]BadgeScreen\.tsx$/, from: 'at(CLANG_MS, () => { sfx.badgeClang(); void haptic(\'heavy\'); hit(); });', to: 'at(CLANG_MS, () => { hit(); }); at(CLANG_MS + 120, () => { sfx.badgeClang(); void haptic(\'heavy\'); });' }],
};
let controlOn = false;
const controlTally = [];
let guardTally = null;
const controlHits = new Set();
const plugin = {
  name: 'sfx-sync-proof',
  enforce: 'pre',
  transform(code, id) {
    if (!controlOn) return null;
    let src = null;
    for (const c of CONTROLS[controlOn]) {
      if (!c.file.test(id.split('?')[0])) continue;
      src ??= code.replace(/\r\n/g, '\n');
      if (!src.includes(c.from)) continue;
      controlHits.add(`${controlOn}:${c.cls ?? ''}:${c.from}`);
      src = src.replace(c.from, c.to);
    }
    return src;
  },
  resolveId(source, importer) {
    if (source === 'virtual:sfx-harness') return '\0sfx-harness';
    if (importer && importer.startsWith('\0sfx-')) return null;
    for (const [re, name] of STUB_OF) if (re.test(source)) return `\0sfx-${name}`;
    return null;
  },
  load(id) {
    if (id === '\0sfx-harness') return HARNESS;
    if (id.startsWith('\0sfx-')) return STUBS[id.slice(5)] ?? null;
    return null;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/sfx-harness.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};

// ── in-page instruments, installed before any app code runs ──
const INSTRUMENTS = () => {
  const W = window;
  W.__plays = []; W.__synth = []; W.__haptics = []; W.__trace = []; W.__dom = {}; W.__stepLog = []; W.__milestone = {}; W.__frames = [];
  W.__curStep = () => {
    const g = document.querySelector('[data-testid="grand-finale"]');
    if (g) return `G:${g.getAttribute('data-step')}`;
    const v = document.querySelector('[data-testid="fitty-victory"]');
    if (v) return `${v.getAttribute('data-kind')}:${v.getAttribute('data-step')}`;
    return 'home';
  };
  // which file each decoded buffer came from
  const abUrl = new WeakMap();
  W.__bufUrl = new WeakMap();
  const oAB = Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer = async function arrayBuffer() { const ab = await oAB.call(this); try { abUrl.set(ab, this.url); } catch { /* */ } return ab; };
  W.__decoded = [];
  const BAC = W.BaseAudioContext || W.AudioContext;
  const oDec = BAC.prototype.decodeAudioData;
  BAC.prototype.decodeAudioData = function decodeAudioData(ab, ...rest) {
    const url = abUrl.get(ab);
    return Promise.resolve(oDec.call(this, ab, ...rest)).then((b) => { if (url && b && !(this instanceof OfflineAudioContext)) { W.__bufUrl.set(b, url); W.__decoded.push(url); } return b; });
  };
  // the gain a play is scaled by: the first value scheduled on the gain node it feeds
  const oSet = AudioParam.prototype.setValueAtTime;
  // the level a play is held at: the largest value set on its gain (a 4 ms fade-in starts it near 0)
  AudioParam.prototype.setValueAtTime = function setValueAtTime(v, t) { this.__first = Math.max(this.__first ?? 0, v); return oSet.call(this, v, t); };
  const oConnect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function connect(dest, ...rest) { if (this instanceof AudioBufferSourceNode && dest instanceof GainNode) this.__gain = dest; return oConnect.call(this, dest, ...rest); };
  const live = (ctx) => !(ctx instanceof OfflineAudioContext);
  const oStart = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function start(when = 0, offset = 0, ...rest) {
    if (live(this.context)) {
      const rec = { t: performance.now(), ctxNow: this.context.currentTime, when, offset, rate: this.playbackRate.value, url: (this.buffer && W.__bufUrl.get(this.buffer)) || 'buffer', step: W.__curStep() };
      rec.gain = this.__gain ? this.__gain.gain.__first : 1;
      this.__rec = rec;
      W.__plays.push(rec);
    }
    return oStart.call(this, when, offset, ...rest);
  };
  const oStop = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.stop = function stop(when = 0) { if (this.__rec) this.__rec.stopWhen = when; return oStop.call(this, when); };
  const oOsc = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function start(...a) { if (live(this.context)) W.__synth.push({ t: performance.now(), step: W.__curStep() }); return oOsc.apply(this, a); };
  // haptics: the web path of src/lib/haptics (navigator.vibrate), named back from its pattern
  const NAME = { 10: 'light', 20: 'medium', 40: 'heavy', 5: 'selection', '15,50,30': 'success', '25,50,25': 'warning', '40,30,40,30,40': 'error' };
  const vib = function vibrate(p) { W.__haptics.push({ t: performance.now(), name: NAME[Array.isArray(p) ? p.join(',') : p] ?? String(p), step: W.__curStep() }); return true; };
  try { Object.defineProperty(Navigator.prototype, 'vibrate', { value: vib, configurable: true, writable: true }); } catch { /* */ }
  try { Object.defineProperty(navigator, 'vibrate', { value: vib, configurable: true, writable: true }); } catch { /* */ }
  // the art players' own clocks (src/components/fitty/celebrate/impactTrace.ts, dev only)
  W.__keep = null; // object indices of the drawn chest to keep from each painted frame
  W.__impactTrace = (kind, name, data) => {
    const t = performance.now();
    if (kind === 'drawn') {
      if (name !== 'reward_chest' || !W.__keep) return;
      const s = data.store;
      W.__trace.push({ t, kind, name, id: data.id, step: W.__curStep(), states: data.states.join(' '), v: W.__keep.map(([o, p]) => s[o * 6 + p]) });
      return;
    }
    W.__trace.push({ t, kind, name, data, step: W.__curStep() });
  };
  // the energy balls as painted (celebrate/fxProbe.ts, dev only): each flight's leading sprite, and how far it is
  // from the meter's icon end (the [data-xp-anchor] box's left edge less METER_INSET_PX, where the balls aim)
  W.__balls = [];
  let meterAt = -1; let meter = null;
  W.__fxProbe = (p) => {
    if (p.i == null || (p.src !== 'flight' && p.src !== 'grand-flight')) return;
    const t = performance.now();
    if (t - meterAt > 8) { meterAt = t; const r = document.querySelector('[data-xp-anchor]')?.getBoundingClientRect(); meter = r && r.width ? { x: r.left - 10, y: r.top + r.height / 2 } : null; }
    W.__balls.push({ t, src: p.src, i: p.i, x: p.x, y: p.y, r: p.r, d: meter ? Math.hypot(p.x - meter.x, p.y - meter.y) : null, step: W.__curStep() });
  };
  // every number an odometer shows, as it is written (the text it paints), and every video frame as it is presented
  W.__digits = []; W.__vframes = [];
  const odoId = new WeakMap(); let odoN = 0; const lastText = new WeakMap();
  const seenVideo = new WeakSet();
  const lum = document.createElement('canvas'); lum.width = 24; lum.height = 24; let lumCtx = null;
  const watchVideo = (v) => {
    if (seenVideo.has(v) || typeof v.requestVideoFrameCallback !== 'function') return;
    seenVideo.add(v);
    const name = v.dataset.testid || 'video';
    const onFrame = (now, md) => {
      let y = null;
      // the burst's light: the frame's mean luminance (it is screen-blended on black, so light is all it adds)
      if (name === 'win-burst') {
        try { lumCtx ||= lum.getContext('2d', { willReadFrequently: true }); lumCtx.drawImage(v, 0, 0, 24, 24); const d = lumCtx.getImageData(0, 0, 24, 24).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; y = s / (d.length / 4); } catch { y = null; }
      }
      W.__vframes.push({ t: md.expectedDisplayTime ?? now, media: md.mediaTime, name, y, step: W.__curStep() });
      if (v.isConnected) v.requestVideoFrameCallback(onFrame);
    };
    v.requestVideoFrameCallback(onFrame);
  };
  new MutationObserver((recs) => {
    const t = performance.now();
    for (const r of recs) {
      for (const n of r.addedNodes) if (n.nodeType === 1) { if (n.tagName === 'VIDEO') watchVideo(n); else n.querySelectorAll?.('video').forEach(watchVideo); }
      const el = r.target.nodeType === 3 ? r.target.parentElement : r.target;
      if (!el || el.getAttribute?.('aria-hidden') !== 'true' || el.classList.contains('invisible')) continue;
      const odo = el.parentElement;
      if (!odo || odo.dataset?.testid !== 'odometer') continue;
      const text = el.textContent || '';
      // keyed by the odometer, not its text span: a gleam starting mid-count swaps the span for a new one
      if (lastText.get(odo) === text) continue;
      lastText.set(odo, text);
      if (!odoId.has(odo)) odoId.set(odo, (odoN += 1));
      W.__digits.push({ t, id: odoId.get(odo), total: odo.dataset.total || 'count', text, step: W.__curStep() });
    }
  }).observe(document, { subtree: true, childList: true, characterData: true });
  // DOM motion, sampled every frame: [t, scaleX, scaleY, translateX, translateY, opacity, top]
  const SEL = {
    card: '[data-testid="win-summary-cards"] > *',
    flame: '[data-testid^="cat-flame-"]',
    master: '[data-testid="master-ignite"]',
    stamp: '[data-testid="cat-week"] > :last-child > span:first-child > span:nth-child(2)',
    medal: '[data-testid="badge-medal"]',
    crestRattle: '[data-testid="badge-medal"] > div',
    amount: '[data-testid="chest-amount"] > p',
    amountPop: '[data-testid="chest-amount"] [data-testid="odometer"]',
    lockupBadge: '[data-testid="grand-lockup-workout"], [data-testid="grand-lockup-steps"], [data-testid="grand-lockup-meal"]',
    boostRing: '[data-testid="grand-boost-ring"]',
    xpOdo: '[data-testid="odometer"][data-total="summary:xp"]',
    crown: '[data-testid="grand-crown"]',
    potion: '[data-testid="grand-boost-potion"]',
    leagueMe: '[data-testid="grand-league-me"]',
    leagueResult: '[data-testid="grand-league-result"] > p',
  };
  const tf = (el) => {
    const cs = getComputedStyle(el);
    const m = cs.transform;
    let sx = 1; let sy = 1; let tx = 0; let ty = 0;
    if (m && m !== 'none') {
      const v = m.slice(m.indexOf('(') + 1, -1).split(',').map(Number);
      if (m.startsWith('matrix3d')) { sx = Math.hypot(v[0], v[1], v[2]); sy = Math.hypot(v[4], v[5], v[6]); tx = v[12]; ty = v[13]; } else { sx = Math.hypot(v[0], v[1]); sy = Math.hypot(v[2], v[3]); tx = v[4]; ty = v[5]; }
    }
    const rot = m && m !== 'none' && !m.startsWith('matrix3d') ? (Math.atan2(Number(m.slice(7).split(',')[1]), Number(m.slice(7).split(',')[0])) * 180) / Math.PI : 0;
    const num = Number((el.textContent || '').replace(/[^0-9]/g, '').slice(0, 9)) || 0;
    return [sx, sy, tx, ty, Number(cs.opacity), el.getBoundingClientRect().top, rot, num];
  };
  let lastStep = 'home';
  // The page's own motion (framer, the stage) updates in rAF callbacks that run after this one, so a read here
  // sees the frame before. The read waits for a task posted from this frame's rAF: it runs once every callback
  // of the frame has updated the page, and it is stamped with the frame it shows (the latest frame begun).
  let frameT = 0;
  const port = new MessageChannel();
  port.port1.onmessage = () => sample(frameT);
  const tick = (now) => {
    frameT = now;
    const cur = W.__curStep();
    if (cur !== lastStep) { lastStep = cur; W.__stepLog.push({ t: now, step: cur }); }
    if (cur !== 'home') { W.__frames.push(now); port.port2.postMessage(0); }
    requestAnimationFrame(tick);
  };
  const sample = (now) => {
    const cur = W.__curStep();
    if (cur !== 'home') {
      if (cur.endsWith(':badge')) { const b = document.querySelector('[data-testid="badge-screen"]'); if (b) W.__milestone[cur] = b.dataset.milestone === 'true'; }
      for (const [k, sel] of Object.entries(SEL)) {
        const els = document.querySelectorAll(sel);
        els.forEach((el, i) => { const key = `${cur}|${k}|${i}`; const s = (W.__dom[key] ||= []); if (!s.length || s[s.length - 1][0] !== now) s.push([now, ...tf(el)]); });
      }
    }
  };
  requestAnimationFrame(tick);

  // ── measuring sound: the same code measures the files, the slices as played, the mix and the controls ──
  const RATE = 44100;
  const FLOOR = 10 ** (-50 / 20);
  /** peak (linear), its time, the hit (first sample at -6 dB of the peak), the onset and the last sample above the -50 dBFS floor, in ms */
  W.__stats = (chans, rate) => {
    let peak = 0; let peakAt = 0;
    const n = chans[0].length;
    for (const ch of chans) for (let i = 0; i < n; i += 1) { const a = Math.abs(ch[i]); if (a > peak) { peak = a; peakAt = i; } }
    let hit = -1; let onset = -1; let last = -1;
    for (let i = 0; i < n; i += 1) {
      let a = 0; for (const ch of chans) a = Math.max(a, Math.abs(ch[i]));
      if (onset < 0 && a >= FLOOR) onset = i;
      if (a >= FLOOR) last = i;
    }
    // the hit: the first sample at -6 dB of the peak; the last hit: the last one (a fanfare's final note)
    let lastHit = 0;
    for (let i = 0; i < n; i += 1) { let a = 0; for (const ch of chans) a = Math.max(a, Math.abs(ch[i])); if (a >= peak / 2) { if (hit < 0) hit = i; lastHit = i; } }
    hit = Math.max(0, hit);
    const ms = (i) => (i * 1000) / rate;
    return { peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity, peakMs: ms(peakAt), hitMs: ms(hit), onsetMs: onset < 0 ? null : ms(onset), lastMs: last < 0 ? null : ms(last), tailMs: last < 0 ? 0 : Math.max(0, ms(last) - ms(hit)), releaseMs: last < 0 ? 0 : Math.max(0, ms(last) - ms(lastHit)), lastHitMs: ms(lastHit), durMs: ms(n) };
  };
  const chansOf = (buf) => Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  const cache = {};
  W.__file = async (url) => {
    if (cache[url]) return cache[url];
    const ab = await (await fetch(url)).arrayBuffer();
    const oc = new OfflineAudioContext(1, 1, RATE);
    const buf = await oc.decodeAudioData(ab);
    cache[url] = buf;
    return buf;
  };
  /** One play rendered offline with the app's envelope (winSfx.sample): a 4 ms fade-in for a slice that starts
   *  0.05 s or more inside its file, gain held, then a fade into the cut. */
  const renderPlay = async (oc, buf, p, at) => {
    const src = oc.createBufferSource(); src.buffer = buf; src.playbackRate.value = p.rate;
    const g = oc.createGain();
    const len = Math.max(0.005, (p.stopWhen ?? (p.when + buf.duration)) - p.when - 0.02);
    if (p.offset >= 0.05) { g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(p.gain, at + 0.004); } else g.gain.setValueAtTime(p.gain, at);
    g.gain.setValueAtTime(p.gain, at + Math.max(0, len - Math.min(0.12, len * 0.4)));
    g.gain.linearRampToValueAtTime(0.0001, at + len);
    src.connect(g).connect(oc.destination);
    src.start(at, p.offset);
    src.stop(at + len + 0.02);
  };
  W.__measureFiles = async (urls) => {
    const out = {};
    for (const u of urls) { const buf = await W.__file(u); out[u] = { ...W.__stats(chansOf(buf), buf.sampleRate), channels: buf.numberOfChannels, rate: buf.sampleRate }; }
    return out;
  };
  /** Each play as heard: its hit (ms after the call), peak and tail. */
  W.__measurePlays = async (plays) => {
    const out = [];
    for (const p of plays) {
      if (!/\.mp3/.test(p.url)) { out.push(null); continue; }
      const buf = await W.__file(p.url);
      const len = (p.stopWhen ?? (p.when + buf.duration)) - p.when;
      const oc = new OfflineAudioContext(1, Math.ceil((len + 0.1) * RATE), RATE);
      await renderPlay(oc, buf, p, 0);
      const r = await oc.startRendering();
      // the call is at ctxNow; it was asked to start at `when` (the same moment unless scheduled ahead)
      out.push({ ...W.__stats([r.getChannelData(0)], RATE), lead: Math.max(0, (p.when - p.ctxNow) * 1000) });
    }
    return out;
  };
  /** Every play mixed at its real time on one bus: the loudest moment of the whole session. */
  W.__measureMix = async (plays) => {
    const ps = plays.filter((p) => /\.mp3/.test(p.url));
    if (!ps.length) return null;
    const t0 = Math.min(...ps.map((p) => p.when));
    const end = Math.max(...ps.map((p) => (p.stopWhen ?? p.when + 2) - t0)) + 0.2;
    const oc = new OfflineAudioContext(1, Math.ceil(end * RATE), RATE);
    for (const p of ps) await renderPlay(oc, await W.__file(p.url), p, p.when - t0);
    const r = await oc.startRendering();
    const d = r.getChannelData(0);
    let peak = 0; let at = 0;
    for (let i = 0; i < d.length; i += 1) { const a = Math.abs(d[i]); if (a > peak) { peak = a; at = i; } }
    const tAt = t0 + at / RATE;
    const near = ps.filter((p) => p.when <= tAt && (p.stopWhen ?? p.when + 2) >= tAt).map((p) => `${p.url.split('/').pop()}@${p.step}`);
    return { peakDb: 20 * Math.log10(peak || 1e-9), atS: Math.round((at / RATE) * 100) / 100, near };
  };
  /** CONTROLS: synthetic buffers through the same measure. */
  W.__controlBuffers = () => {
    const mk = (fn, secs) => { const n = Math.round(secs * RATE); const d = new Float32Array(n); for (let i = 0; i < n; i += 1) d[i] = fn(i / RATE); return d; };
    const clipped = mk((t) => 1.25 * Math.sin(2 * Math.PI * 440 * t) * Math.exp(-t * 18), 0.3);
    const longTail = mk((t) => 0.5 * Math.sin(2 * Math.PI * 660 * t) * Math.exp(-t * 3), 2.0);
    // held loud for 2 s and then cut: no release at all, but 2 s from its hit
    const held = mk((t) => 0.5 * Math.sin(2 * Math.PI * 330 * t), 2.0);
    return { clipped: W.__stats([clipped], RATE), longTail: W.__stats([longTail], RATE), held: W.__stats([held], RATE) };
  };
  W.__controlMix = async () => {
    // two plays of a -3 dBFS hit at full gain on the same frame: the sum clips
    const oc = new OfflineAudioContext(1, RATE, RATE);
    const b = oc.createBuffer(1, RATE / 4, RATE); const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = 0.708 * Math.sin(2 * Math.PI * 220 * (i / RATE)) * Math.exp(-(i / RATE) * 12);
    for (let k = 0; k < 2; k += 1) { const s = oc.createBufferSource(); s.buffer = b; s.connect(oc.destination); s.start(0.1); }
    const r = await oc.startRendering();
    return W.__stats([r.getChannelData(0)], RATE).peakDb;
  };
};

// ── node side: driving the day ──
const PORT = Number(process.env.PROOF_PORT) || 5320;
const vite = await createViteServer({ cacheDir: `node_modules/.vite-sfxsync-${PORT}`, server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin] });
await vite.listen();
const addr = vite.httpServer?.address();
const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 5326}`;
const launch = async () => {
  const args = ['--autoplay-policy=no-user-gesture-required'];
  const headless = !process.env.SFX_HEADED;
  for (const channel of ['chrome', 'msedge', undefined]) {
    try { return await chromium.launch(channel ? { channel, headless, args } : { headless, args }); } catch { /* next */ }
  }
  throw new Error('no browser');
};
const browser = await launch();
await warmPage(browser, `${base}/sfx-harness.html`);

const openPage = async (query = '') => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript(INSTRUMENTS);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // a cold Vite can take a while for the first page: one retry
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await page.goto(`${base}/sfx-harness.html${query}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
      await page.waitForSelector('[data-testid="rw-home"]', { timeout: 30000 });
      // the drawn chest's layers the proof reads from each painted frame: DropRig.y, ShakeRig.rotation, LidClosed.y, LidClosed.scaleY
      await page.evaluate((k) => { window.__keep = k; }, [[chestObj.DropRig, 1], [chestObj.ShakeRig, 2], [chestObj.LidClosed, 1], [chestObj.LidClosed, 4]]);
      break;
    } catch (e) {
      if (attempt === 1) { console.error(`${C.r}harness did not load${C.x}: ${errors.join(' | ') || e.message}`); process.exit(2); }
    }
  }
  return { ctx, page, errors };
};

/** How long a ready button is up before the reader presses it (ms). */
const READ_MS = Number(process.env.SFX_READ_MS ?? 1500); // SFX_READ_MS=0: the old first-poll press (its control run)
/** Plays whatever celebration is up to its end, pressing only the button the flow waits on. */
const playThrough = async (page, timeout = 90000) => {
  const t0 = Date.now();
  let seen = false;
  while (Date.now() - t0 < timeout) {
    const s = await page.evaluate(() => {
      const g = document.querySelector('[data-testid="grand-finale"]');
      const b = g ? g.querySelector('[data-testid="grand-cta"]') : document.querySelector('[data-testid="fitty-victory-cta"]');
      const up = !!(g || document.querySelector('[data-testid="fitty-victory"]'));
      if (!b) return { up };
      const r = b.getBoundingClientRect();
      let op = 1;
      for (let e = b; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
      const usable = !b.disabled && op > 0.9 && r.height > 30 && r.top >= 0 && r.bottom <= innerHeight + 2;
      // the win clip waits for its CONTINUE since 2026-12-16 (it used to move on as it ended): its footage hits are judged, so it plays out
      const vid = document.querySelector('video[data-testid="fitty-victory-video"]');
      const clip = !!vid && !vid.ended && !vid.paused;
      return { up, kind: /tap|chance/i.test(b.textContent || '') ? 'ready' : b.getAttribute('data-cta') /* a shut chest waits for its tap (owner, 2027-01-01) */, usable: usable && !clip, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    if (s.up) seen = true;
    const now = await page.evaluate(() => window.__curStep());
    if (process.env.SFX_DEBUG && Date.now() - (playThrough.at ?? 0) > 4000) { playThrough.at = Date.now(); dbg('   ', now, JSON.stringify(s), await page.evaluate(() => document.querySelector('[data-testid="grand-chest"]')?.getAttribute('data-phase') ?? '')); }
    if (now !== playThrough.last) { playThrough.last = now; dbg(`  [${((Date.now() - T0) / 1000).toFixed(1)} s] ${now} ${s.kind ?? ''}`); }
    if (!s.up && seen) return true;
    // A reader: the button is pressed once it has been up and ready for READ_MS (as proof:grandprize's runFlow, linger 1500).
    // REPLACES (2026-12-17) a press on the first poll the button was 'ready': until 2026-12-16 a self-playing beat's button was
    // 'optional' and never pressed here; since every screen waits for its CONTINUE (b10d307, 53ec649) the beats' buttons are
    // 'ready' from CTA_AT_MS, so that press cut every beat short of its own impacts (25 failures, "every sound ... belongs to
    // a visible impact"). The 120 ms-late controls below still fail with the reader.
    if (s.up && s.usable && s.kind === 'ready') {
      const key = `${now}|${s.x}|${s.y}`;
      if (key !== playThrough.readyKey) { playThrough.readyKey = key; playThrough.readySince = Date.now(); }
      if (Date.now() - playThrough.readySince >= READ_MS) { playThrough.readyKey = ''; await page.mouse.click(s.x, s.y); await sleep(700); continue; }
    } else playThrough.readyKey = '';
    await sleep(120);
  }
  return false;
};
const waitFor = (page, fn, timeout = 20000) => page.waitForFunction(fn, null, { timeout }).then(() => true, () => false);

/** One whole day: the three missions and the Grand Finale. */
const playDay = async (page) => {
  await page.evaluate(() => window.__warm());
  await page.waitForFunction((n) => new Set(window.__decoded.map((u) => u.split('/').pop())).size >= n, SOUND_FILES.length, { timeout: 30000 }).catch(() => {});
  await sleep(3500); // the watcher warms the art 3 s after it opens
  await page.evaluate(() => window.__do.workout());
  await waitFor(page, () => !!document.querySelector('[data-testid="fitty-victory"]'));
  const a = await playThrough(page);
  for (const n of [1, 2, 3]) { await page.evaluate((k) => window.__do.meal(k), n); await sleep(900); }
  await waitFor(page, () => !!document.querySelector('[data-testid="fitty-victory"]'), 8000);
  const b = await playThrough(page);
  await page.evaluate(() => window.__do.steps(8000));
  await waitFor(page, () => !!document.querySelector('[data-testid="fitty-victory"]'));
  // the step flow hands straight over to the Grand Finale (no frame of Home between them)
  const c = await playThrough(page);
  if (await page.evaluate(() => !!document.querySelector('[data-testid="grand-finale"]'))) await playThrough(page);
  const d = await page.evaluate(() => ['G:lockup', 'G:chest', 'G:boost', 'G:league'].every((st) => window.__stepLog.some((e) => e.step === st)) && !document.querySelector('[data-testid="grand-finale"]'));
  return [a, b, c, d];
};

const collect = async (page) => {
  dbg('collecting');
  const raw = await page.evaluate(() => ({ plays: window.__plays, synth: window.__synth, haptics: window.__haptics, trace: window.__trace, dom: window.__dom, steps: window.__stepLog, badgeMilestone: window.__milestone, decoded: [...new Set(window.__decoded)], balls: window.__balls, digits: window.__digits, vframes: window.__vframes, frames: window.__frames }));
  raw.heard = await page.evaluate((p) => window.__measurePlays(p), raw.plays);
  raw.mix = await page.evaluate((p) => window.__measureMix(p), raw.plays);
  return raw;
};

// ── finding the impacts ──
const series = (raw, step, key, col) => Object.entries(raw.dom).filter(([k]) => k.split('|')[0] === step && k.split('|')[1] === key)
  .sort(([a], [b]) => Number(a.split('|')[2]) - Number(b.split('|')[2])).map(([, v]) => v.map((r) => ({ t: r[0], v: r[col] })));
const COL = { sx: 1, sy: 2, tx: 3, ty: 4, op: 5, top: 6, rot: 7, num: 8 };
/** first sample at or past `target`, coming from the far side (more than `far` away) */
const arrive = (s, target, eps = 0.5, far = 3) => {
  let away = false;
  for (let i = 0; i < s.length; i += 1) {
    const d = s[i].v - target;
    if (Math.abs(d) > far) away = true;
    if (away && (Math.abs(d) <= eps || (i > 0 && Math.sign(d) !== Math.sign(s[i - 1].v - target) && s[i - 1].v !== target))) return s[i].t;
  }
  return null;
};
/** first sample that has moved more than `eps` from the value at `from` (or the first sample) */
const onset = (s, eps, from = -Infinity) => {
  const w = s.filter((p) => p.t >= from);
  if (!w.length) return null;
  const v0 = w[0].v;
  return w.find((p) => Math.abs(p.v - v0) > eps)?.t ?? null;
};
/** the sample where the value is lowest (or highest) inside [a, b] */
const extreme = (s, kind, a = -Infinity, b = Infinity) => {
  const w = s.filter((p) => p.t >= a && p.t <= b);
  if (!w.length) return null;
  return w.reduce((m, p) => ((kind === 'min' ? p.v < m.v : p.v > m.v) ? p : m)).t;
};
/** the first sample where the value is lowest inside [a, b] after which it rises (a local minimum below `below`) */
const localMins = (s, below) => {
  const out = [];
  for (let i = 1; i < s.length - 1; i += 1) if (s[i].v < below && s[i].v <= s[i - 1].v && s[i].v < s[i + 1].v) out.push(s[i].t);
  return out;
};
/** the first time the value is within eps of its final value and stays there */
const settle = (s, eps) => {
  if (!s.length) return null;
  const fin = s[s.length - 1].v;
  let at = null;
  for (const p of s) { if (Math.abs(p.v - fin) <= eps) { at ??= p.t; } else at = null; }
  return at;
};
/** a drop touches down: the first sample, after it was far below its rest, where it stops coming down (y stops rising) */
const touchdown = (s, far = 50) => {
  if (s.length < 2) return null;
  const rest = s[s.length - 1].v;
  let away = false;
  for (let i = 0; i < s.length - 1; i += 1) {
    if (rest - s[i].v > far) away = true;
    if (away && rest - s[i].v < far / 2 && s[i + 1].v <= s[i].v) return s[i].t;
  }
  return null;
};
/** the lid's knocks in a rattle: it is kicked off its seat (leaves its rest by 0.5 px), then each time it slams back
 *  down onto it and is kicked up again (a top of y within 4 px of the rest that the lid then leaves by 0.8 px or more
 *  inside 60 ms; a dropped frame can hide the exact top, so the band is wide) before the lid opens */
const knocks = (lidY, from, until) => {
  const w = lidY.filter((p) => p.t >= from && (until == null || p.t < until));
  if (!w.length) return [];
  const rest = w[0].v;
  const k = w.findIndex((p) => rest - p.v > 0.5);
  if (k < 0) return [];
  const out = [w[k].t];
  for (let i = k + 1; i < w.length - 1; i += 1) {
    if (rest - w[i].v > 4 || w[i].v < w[i - 1].v || w[i].v <= w[i + 1].v) continue;
    const next = w.filter((p) => p.t > w[i].t && p.t - w[i].t <= 60);
    if (next.length && Math.min(...next.map((p) => p.v)) < w[i].v - 0.8) out.push(w[i].t);
  }
  return out;
};
/** the first painted sample at or past `level` (a value between two frames is never on screen, so it is not interpolated) */
const crossAt = (s, level, from = -Infinity) => {
  for (let i = 1; i < s.length; i += 1) {
    if (s[i].t < from) continue;
    const a = s[i - 1].v - level; const b = s[i].v - level;
    if (a === 0) return s[i - 1].t;
    if (Math.sign(a) !== Math.sign(b)) return s[i].t;
  }
  return null;
};
/** the first frame painted at or after t (an authored keyframe is seen on the first frame drawn once it is due) */
const paintedAt = (raw, t) => {
  if (t == null) return null;
  const f = raw.frames ?? [];
  let lo = 0; let hi = f.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (f[mid] < t - 0.5) lo = mid + 1; else hi = mid; }
  return lo < f.length ? f[lo] : t;
};
const stepStart = (raw, step) => raw.steps.find((e) => e.step === step)?.t ?? null;

const fileOf = (u) => u.split('/').pop().replace(/\.mp3$/, '');
/**
 * Every visual impact of the day, each with the cue it must carry.
 * anchor: what the moment is on the picture. cue: the file heard there (nearest play of it), haptic: the tap felt there.
 */
const impactsOf = (raw) => {
  const out = [];
  const add = (beat, step, at, anchor, cues, haptic, cls = 'impact') => { out.push({ beat, step, at: at ?? null, stepAt: stepStart(raw, step), anchor, cues, haptic, cls, missing: at == null }); };
  const paints = (step) => raw.trace.filter((e) => e.kind === 'paint' && e.name === 'burst' && e.step === step);
  // each energy ball reaching the meter: its leading sprite's last painted frame, at the meter's icon end
  const ballRows = (step, src) => {
    const bs = (raw.balls ?? []).filter((b) => b.step === step && b.src === src);
    if (!bs.length) return;
    const n = Math.max(...bs.map((b) => b.i)) + 1;
    for (let i = 0; i < n; i += 1) {
      const mine = bs.filter((b) => b.i === i);
      const last = mine[mine.length - 1]; const prev = mine[mine.length - 2];
      // the ball closes on the meter's icon end over its last painted frames; the next frame is the first without
      // it: it has gone into the meter there
      const next = last ? (raw.frames ?? []).find((f) => f > last.t + 0.5) : null;
      const closing = last && prev && last.d != null && prev.d != null && last.d < prev.d;
      const reaches = closing && next != null && last.d <= BALL_CLOSE_PX;
      add(`Energy ball ${i + 1} of ${n} reaches the meter`, step, reaches ? next : null, "the first frame without the ball, after it closed on the meter's icon end (its last paint was within " + BALL_CLOSE_PX + " px of it)", ['energy_collect'], i === n - 1 ? 'success' : 'light', 'energy');
    }
  };
  const kinds = ['workout', 'meal', 'steps'];
  const drawnFrames = (step) => raw.trace.filter((e) => e.kind === 'drawn' && e.step === step);
  for (const k of kinds) {
    const sum = `${k}:summary`;
    if (stepStart(raw, sum) != null) {
      const fire = raw.trace.find((e) => e.kind === 'rive-fire' && e.step === sum && e.data === 'celebrate');
      const f2ms = (f) => (fire ? paintedAt(raw, fire.t + (f * 1000) / 60) : null);
      // a meal plays its own move (react-foryou: his hands open to you, no jump), so it has one beat, not the jump's four
      const offer = raw.trace.find((e) => e.kind === 'rive-fire' && e.step === sum && e.data === 'react-foryou');
      if (k === 'meal') add('Fitty opens his hands to you', sum, offer ? paintedAt(raw, offer.t + (58 * 1000) / 60) : null, 'rig f58 (react-foryou: hands fully open)', ['hero_sparkle'], 'light');
      else {
      add('Fitty leaves the floor', sum, f2ms(rigBeats.liftoff[0]), `rig f${rigBeats.liftoff[0]} (Jump.y leaves 0)`, ['fitty_launch'], null);
      add('Fitty lands (impact squash)', sum, f2ms(rigBeats.touchdown[0]), `rig f${rigBeats.touchdown[0]} (Jump.y back to 0)`, ['fitty_land'], 'medium');
      add('Fitty rebound hop', sum, f2ms(rigBeats.liftoff[1]), `rig f${rigBeats.liftoff[1]}`, ['fitty_hop'], null);
      add('Fitty hero landing', sum, f2ms(rigBeats.touchdown[1]), `rig f${rigBeats.touchdown[1]}`, ['fitty_land', 'hero_sparkle'], 'light');
      }
      series(raw, sum, 'card', COL.tx).forEach((s, i) => add(`stat card ${i + 1} lands`, sum, arrive(s, 0, 0.75, 4), 'card reaches its place (translateX 0)', ['card_pop'], 'light'));
      // the Energy card (when the server awarded some): its count reaches the award and its number pops
      const xpTxt = (raw.digits ?? []).filter((d) => d.step === sum && d.total === 'summary:xp');
      const xpTo = xpTxt.length ? Number(xpTxt[xpTxt.length - 1].text.replace(/[^0-9]/g, '')) : 0;
      if (xpTo > 0) {
        const pop = (series(raw, sum, 'xpOdo', COL.sx)[0] ?? []).find((p) => p.t > xpTxt[0].t && p.v > 1.01);
        add('the Energy card counts up to its award', sum, pop?.t ?? null, "the Energy count's final pop starts (its scale leaves 1)", ['hero_sparkle'], 'medium', 'xpChime');
      }
    }
    const cs = `${k}:catStreak`;
    if (stepStart(raw, cs) != null) {
      const fl = series(raw, cs, 'flame', COL.sy)[0] ?? [];
      // the crouch (its anticipation) bottoms out, then it stretches up as it catches. Its tap is medium on a routine
      // day and heavy only when the count crosses into a new tier (7, 14, 30: audit item 62)
      const crouch = extreme(fl, 'min', -Infinity, (fl[0]?.t ?? 0) + 600);
      add('flame ignites (stretch from the crouch)', cs, onset(fl, 0.015, crouch ?? -Infinity), 'flame scaleY leaves its crouch', ['flame_ignite'], [7, 14, 30].includes(CAT_COUNT[k]) ? 'heavy' : 'medium');
      const ms = series(raw, cs, 'master', COL.sx)[0];
      if (ms) add('daily streak flame pops', cs, onset(ms, 0.01), 'header flame scale starts its pop', ['card_pop'], 'medium');
      const st = series(raw, cs, 'stamp', COL.sx)[0] ?? [];
      add("today's circle stamps", cs, extreme(st, 'min', -Infinity, (st[0]?.t ?? 0) + 400), 'stamp scale bottoms out (2.4 -> 0.82)', ['card_pop'], 'medium');
    }
    const bd = `${k}:badge`;
    if (stepStart(raw, bd) != null) {
      const md = series(raw, bd, 'medal', COL.ty)[0] ?? [];
      add('medal hits the floor', bd, arrive(md, 0, 0.75, 6), 'medal translateY reaches 0', ['badge_clang'], 'heavy');
      // a medal day: the old shell rattles (its rotation) before it turns and cracks
      if (raw.badgeMilestone?.[bd]) {
        const rt = series(raw, bd, 'crestRattle', COL.rot)[0] ?? [];
        add('old medal starts to rattle (crack)', bd, onset(rt, 0.5), 'crest rotation leaves 0', ['chest_shake'], 'medium');
        const clang = arrive(md, 0, 0.75, 6);
        add('new medal lands from its bounce', bd, clang == null ? null : arrive(md.filter((p) => p.t > clang + 80), 0, 0.75, 3), 'medal translateY back to 0 after its first bounce', [], 'success', 'success');
      }
    }
    const q = `${k}:quest`;
    if (stepStart(raw, q) != null) {
      const fr = drawnFrames(q);
      const yS = fr.map((e) => ({ t: e.t, v: e.v[0] })); const rS = fr.map((e) => ({ t: e.t, v: e.v[1] })); const lidSy = fr.map((e) => ({ t: e.t, v: e.v[3] }));
      add('quest chest lands', q, touchdown(yS), 'drawn DropRig.y touches down', ['card_pop', 'fitty_land'], 'medium');
      const qShake = fr.find((e) => /shake/.test(e.states))?.t ?? null;
      const qLid = fr.map((e) => ({ t: e.t, v: e.v[2] }));
      add('quest chest rattles (first lid knock)', q, qShake == null ? null : knocks(qLid, qShake)[0] ?? null, 'drawn LidClosed.y kicked off its seat', ['chest_shake'], 'heavy');
      void rS;
      add('quest chest lid bursts', q, arrive(lidSy, 0, 0.05, 0.5), 'drawn LidClosed scaleY reaches 0 (the lid snaps off)', ['chest_open'], 'heavy');
      const am = series(raw, q, 'amount', COL.op)[0] ?? [];
      add('"+N" appears', q, am.length ? am[0].t : null, '"+N" mounts over the orb', ['hero_sparkle'], 'medium');
      add('the Energy bursts out of the chest', q, paints(q).find((e) => e.data?.kind === 'spark' && e.data?.n === 10)?.t ?? null, 'the reward sparks are first drawn', [], 'success', 'success');
      ballRows(q, 'flight');
    }
  }
  // the Grand Finale
  const L = 'G:lockup';
  if (stepStart(raw, L) != null) {
    // the three badges snap into the middle and vanish as the crown flashes in where they meet: one impact
    const cr = series(raw, L, 'crown', COL.op)[0] ?? [];
    add('badges meet, the crown flashes in', L, cr.length ? crossAt(cr, 0.1) : null, 'crown opacity crosses 0.1', ['combo_stamp', 'hero_sparkle', 'flame_ignite'], 'heavy');
    const bx = series(raw, L, 'lockupBadge', COL.tx); const by = series(raw, L, 'lockupBadge', COL.ty);
    lockup.order.forEach((k, i) => {
      const seat = lockup.seat[k];
      const dist = (bx[i] ?? []).map((p, j) => ({ t: p.t, v: Math.hypot(p.v - seat.x, (by[i]?.[j]?.v ?? Infinity) - seat.y) }));
      add(`${k} badge lands on its seat`, L, dist.find((p) => p.v <= SEAT_PX)?.t ?? null, `badge first within ${SEAT_PX} px of its seat`, [], 'light', 'lockupTap');
    });
    const pb = paints(L);
    add('the crown bursts (foil and sparks)', L, pb.find((e) => e.data?.n === 16 || e.data?.n === 20)?.t ?? null, "the crown burst's first particles are drawn", [], 'success', 'success');
    const pops = [];
    for (const e of pb.filter((x) => x.data?.n === 10 || x.data?.n === 4)) if (!pops.length || e.t - pops[pops.length - 1] > 60) pops.push(e.t);
    [0, 1, 2].forEach((i) => add(`firework ${i + 1} bursts`, L, pops[i] ?? null, "the pop's first particles are drawn", ['firework_pop'], null, 'firework'));
  }
  const G = 'G:chest';
  if (stepStart(raw, G) != null) {
    const fr = drawnFrames(G);
    const yS = fr.map((e) => ({ t: e.t, v: e.v[0] })); const lidY = fr.map((e) => ({ t: e.t, v: e.v[2] })); const lidSy = fr.map((e) => ({ t: e.t, v: e.v[3] }));
    add('Grand Chest lands', G, touchdown(yS), 'drawn DropRig.y touches down', ['card_pop', 'fitty_land'], 'heavy');
    const shake = fr.find((e) => /shake/.test(e.states))?.t ?? null;
    const open = arrive(lidSy, 0, 0.05, 0.5);
    const lidOff = lidSy.find((p) => p.v < 0.999)?.t ?? open;
    const ks = shake == null ? [] : knocks(lidY, shake, lidOff);
    ['light', 'medium', 'heavy'].forEach((h, i) => add(`Grand Chest rattle ${i + 1} (lid knock)`, G, ks[i] ?? null, i ? 'drawn LidClosed.y slams back onto its seat' : 'drawn LidClosed.y kicked off its seat', ['chest_shake'], h));
    add('Grand Chest lid bursts', G, open, 'drawn LidClosed scaleY reaches 0', ['chest_open'], 'success');
    ballRows(G, 'grand-flight');
  }
  const B = 'G:boost';
  if (stepStart(raw, B) != null) {
    const p = series(raw, B, 'potion', COL.sy)[0] ?? [];
    const t0 = stepStart(raw, B);
    const sq = onset(p, 0.01, t0 + 200);
    add('potion squashes (anticipation)', B, sq, 'potion scaleY starts its squash', [], 'light');
    add('potion bursts', B, extreme(p, 'min', t0, t0 + 1200), 'potion squash bottoms out, the burst starts', ['boost_power'], 'heavy');
    const ring = series(raw, B, 'boostRing', COL.sx)[0] ?? [];
    add('the boost ring pulses out', B, onset(ring, 0.01, t0 + 300), 'the lime ring starts to grow (its scale leaves 0.7)', [], 'success', 'success');
  }
  const LG = 'G:league';
  if (stepStart(raw, LG) != null) {
    const top = series(raw, LG, 'leagueMe', COL.top)[0] ?? [];
    const num = series(raw, LG, 'leagueMe', COL.num)[0] ?? [];
    const sy = series(raw, LG, 'leagueMe', COL.sy)[0] ?? [];
    // the user's Energy starts counting up in their row
    add('your Energy starts to count up', LG, num.find((p) => p.v !== num[0].v)?.t ?? null, "the row's number changes", ['boost_power'], 'light');
    // the climb: the first fast rise (15 px inside 100 ms), timed where it has left its place by 3 px
    const j = top.findIndex((p, i) => top.some((q) => q.t > p.t && q.t - p.t <= 100 && p.v - q.v > 15) && i > 0);
    const climb = j > 0 ? crossAt(top, top[j].v - 3, top[j].t) : null;
    add('your row starts to climb', LG, climb, 'row leaves its old place (3 px)', ['fitty_launch'], 'medium');
    // the lock: once it has arrived (within 5 px of its new place), the row's lock squash starts
    const fin = top.length ? top[top.length - 1].v : 0;
    const arrived = climb == null ? null : top.find((p) => p.t > climb && Math.abs(p.v - fin) <= 5)?.t ?? null;
    add('your row locks into its new rank', LG, arrived == null ? null : onset(sy, 0.015, arrived + 100), 'row lock squash starts (scaleY leaves 1)', ['league_surge'], 'success');
    void settle;
  }
  // the clip screens: the owner's footage (each tap on the presented frame of its authored hit) and the quick win's burst
  for (const st of [...new Set(raw.steps.map((e) => e.step))].filter((s) => s.endsWith(':clip'))) {
    const vf = (raw.vframes ?? []).filter((f) => f.step === st && f.name === 'fitty-victory-video');
    if (vf.length > 5) clipCues.forEach((c, i) => add(`footage hit ${i + 1} (${c.s.toFixed(2)} s into the clip)`, st, vf.find((f) => f.media >= c.s - 0.002)?.t ?? null, 'the footage frame at the authored hit, as presented (requestVideoFrameCallback)', [], c.name, 'clipTap'));
    const bf = (raw.vframes ?? []).filter((f) => f.step === st && f.name === 'win-burst' && f.y != null);
    if (bf.length > 3) {
      // it is bright from its first frame (about half its peak): a quarter of the peak keeps the anchor off that edge
      const peak = Math.max(...bf.map((f) => f.y));
      add('the burst flashes (a quick win)', st, bf.find((f) => f.y >= peak / 4)?.t ?? null, "the burst video's first presented frame at a quarter of its peak light or more (from black)", ['hero_sparkle'], 'success', 'burstChime');
    }
  }
  // every odometer: each digit place's first change in a run of counting (a run ends after 400 ms with no change),
  // read from the text it paints; places that first change on one frame are one roll
  // a frozen page (a frame gap over 120 ms) is not a pause in the count: the app counts on frames, so that time is left out
  const ft = (raw.frames ?? []).map((f) => (typeof f === 'number' ? f : f.t ?? f[0]));
  const frozen = (a, b) => { let ms = 0; for (let i = 1; i < ft.length && ft[i - 1] < b; i += 1) if (ft[i] - ft[i - 1] > 120) ms += Math.max(0, Math.min(b, ft[i]) - Math.max(a, ft[i - 1])); return ms; };
  // a summary card can still be counting when CONTINUE has already brought the next screen: the beat keeps the summary's name on every day, and is paired with its tick on the screen it played on
  const ownStep = (d) => (String(d.total).startsWith('summary:') ? d.step.replace(/:.*$/, ':summary') : d.step);
  const byEl = new Map();
  for (const d of raw.digits ?? []) { if (d.step === 'home') continue; if (!byEl.has(d.id)) byEl.set(d.id, []); byEl.get(d.id).push(d); }
  for (const ds of byEl.values()) {
    let base = null; let prev = null; let prevT = -Infinity; let rolled = new Set();
    for (const d of ds) {
      const dig = d.text.replace(/[^0-9]/g, '');
      if (!dig) { prev = null; continue; }
      if (prev == null) { prev = dig; prevT = d.t; base = dig; rolled = new Set(); continue; }
      if (d.t - prevT - frozen(prevT, d.t) > ROLL_IDLE_MS) { base = prev; rolled = new Set(); }
      const fresh = [];
      for (let p = 0; p < Math.max(base.length, dig.length); p += 1) {
        const a = base[base.length - 1 - p] ?? '0'; const b = dig[dig.length - 1 - p] ?? '0';
        if (a !== b && !rolled.has(p)) fresh.push(p);
      }
      fresh.forEach((p) => rolled.add(p));
      if (fresh.length) add(`${ownStep(d).split(':')[1]} ${d.total} count: a digit place starts to roll`, d.step, d.t, 'the frame a digit place first changes on screen', ['odometer_tick'], null, 'tick');
      prev = dig; prevT = d.t;
    }
  }
  return out;
};

/**
 * Order-keeping matching: in one screen, the n-th impact of a kind goes with the n-th cue of that
 * file (or tap of that name) near it. Among the matchings that keep both in time order, with every
 * pair inside +-PAIR_MS, the one with the smallest total |delta| wins (so two close beats cannot
 * swap cues the way a nearest-first match could). Returns, per impact index, the chosen item.
 */
const PAIR_MS = 300;
const matchInOrder = (ims, items) => {
  const n = ims.length; const m = items.length;
  const INF = 1e15;
  // best[i][j]: the least cost of matching the first i impacts using the first j items; an unmatched impact costs 1e6
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(INF));
  const how = Array.from({ length: n + 1 }, () => new Int8Array(m + 1));
  for (let j = 0; j <= m; j += 1) best[0][j] = 0;
  for (let i = 1; i <= n; i += 1) {
    for (let j = 0; j <= m; j += 1) {
      let v = best[i - 1][j] + 1e6; let h = 1; // impact i-1 left without a cue
      if (j > 0 && best[i][j - 1] < v) { v = best[i][j - 1]; h = 2; } // item j-1 not used
      if (j > 0) { const d = Math.abs(items[j - 1].at - ims[i - 1].at); if (d <= PAIR_MS && best[i - 1][j - 1] + d < v) { v = best[i - 1][j - 1] + d; h = 3; } }
      best[i][j] = v; how[i][j] = h;
    }
  }
  const out = new Array(n).fill(null);
  for (let i = n, j = m; i > 0;) {
    const h = how[i][j];
    if (h === 3) { out[i - 1] = items[j - 1]; i -= 1; j -= 1; } else if (h === 2) j -= 1; else i -= 1;
  }
  return out;
};
const pairUp = (raw, impacts) => {
  const plays = raw.plays.map((p, i) => ({ ...p, i, file: fileOf(p.url), heard: raw.heard[i], hit: raw.heard[i] ? p.t + raw.heard[i].lead + raw.heard[i].hitMs : null }));
  const haps = raw.haptics.map((h, i) => ({ ...h, i }));
  const rows = impacts.map((im) => ({ ...im, cueRows: [], hap: null }));
  const used = new Set();
  const usedH = new Set();
  const groups = new Map();
  rows.forEach((r, k) => {
    if (r.at == null) return;
    for (const fl of r.cues) { const g = `c|${r.step}|${fl}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(k); }
    if (r.haptic) { const g = `h|${r.step}|${r.haptic}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(k); }
  });
  const chosen = new Map();
  for (const [g, ks] of groups) {
    const [kind, step, name] = g.split('|');
    const sorted = [...ks].sort((x, y) => rows[x].at - rows[y].at);
    // the same file due twice on one frame is heard as one sound (winSfx SAME_FRAME_MS): those impacts share one play
    const clusters = [];
    for (const k of sorted) { const c = clusters[clusters.length - 1]; if (kind === 'c' && c && rows[k].at - rows[c[0]].at <= SAME_FRAME_MS) c.push(k); else clusters.push([k]); }
    const ims = clusters.map((c) => ({ at: rows[c[0]].at }));
    const order = clusters;
    const items = kind === 'c'
      ? plays.filter((p) => p.file === name && p.step === step && p.hit != null).map((p) => ({ at: p.hit, p }))
      : haps.filter((h) => h.step === step && h.name === name).map((h) => ({ at: h.t, h }));
    items.sort((x, y) => x.at - y.at);
    matchInOrder(ims, items).forEach((it, n) => order[n].forEach((k) => chosen.set(`${kind}|${k}|${name}`, it)));
  }
  rows.forEach((row, k) => {
    if (row.at == null) return;
    for (const fl of row.cues) {
      const best = chosen.get(`c|${k}|${fl}`)?.p ?? null;
      if (best) used.add(best.i);
      row.cueRows.push({ file: fl, delta: best ? Math.round(best.hit - row.at) : null, call: best ? Math.round(best.t - row.at) : null, peak: best?.heard?.peakDb, tail: best?.heard ? tailOf(fl, best.heard) : null });
    }
    if (row.haptic) {
      const h = chosen.get(`h|${k}|${row.haptic}`)?.h ?? null;
      if (h) usedH.add(h.i);
      row.hap = { name: row.haptic, delta: h ? Math.round(h.t - row.at) : null };
    }
  });
  const orphans = plays.filter((p) => !used.has(p.i) && p.step !== 'home');
  const hapOrphans = haps.filter((h) => !usedH.has(h.i) && h.step !== 'home');
  return { rows, orphans, hapOrphans };
};

const fmtD = (d) => (d == null ? 'none' : `${d > 0 ? '+' : ''}${d} ms`);

// ════════════════════════════════════════════════════════════════════════
section('Sound files (public/sounds): decoded by the browser that plays them');
const { page: p0, ctx: c0, errors: e0 } = await openPage();
const files = await p0.evaluate((names) => window.__measureFiles(names.map((n) => `/sounds/${n}.mp3`)), SOUND_FILES);
const fileStat = Object.fromEntries(Object.entries(files).map(([u, s]) => [fileOf(u), s]));
for (const n of SOUND_FILES) {
  const s = fileStat[n];
  check(`${n}.mp3: peak <= ${PEAK_DBFS} dBFS (no clipping)`, s.peakDb <= PEAK_DBFS, `${s.peakDb.toFixed(2)} dBFS`);
  const multi = MULTI_HIT.has(n);
  if (multi) check(`${n}.mp3 (a fanfare of notes, kept): its release, the final note's hit to the last sample above ${FLOOR_DBFS} dBFS, is at most ${TAIL_MS} ms; its full musical tail is disclosed`, s.releaseMs <= TAIL_MS, `release ${Math.round(s.releaseMs)} ms; full musical tail (first hit to silence) ${Math.round(s.tailMs)} ms, ${Math.round(s.durMs)} ms long`);
  else check(`${n}.mp3: audible tail (its hit to the last sample above ${FLOOR_DBFS} dBFS) under ${TAIL_MS} ms`, tailOf(n, s) < TAIL_MS, `${Math.round(tailOf(n, s))} ms (from the hit ${Math.round(s.tailMs)}, from the last hit ${Math.round(s.releaseMs)}), ${Math.round(s.durMs)} ms long, hit at ${Math.round(s.hitMs)} ms`);
}
const ctl = await p0.evaluate(() => window.__controlBuffers());
check('CONTROL: a clipped buffer (1.25 x full scale) fails the peak check', !(ctl.clipped.peakDb <= PEAK_DBFS), `${ctl.clipped.peakDb.toFixed(2)} dBFS`);
check('CONTROL: a long-tail buffer (2 s decay) fails the tail check', !(ctl.longTail.tailMs < TAIL_MS), `tail ${Math.round(ctl.longTail.tailMs)} ms`);
check('CONTROL: a buffer held loud for 2 s, then cut, fails the tail check', !(ctl.held.tailMs < TAIL_MS), `tail ${Math.round(ctl.held.tailMs)} ms (its release alone: ${Math.round(ctl.held.releaseMs)} ms)`);
const ctlMix = await p0.evaluate(() => window.__controlMix());
check('CONTROL: two -3 dBFS hits on one frame fail the mix check', !(ctlMix <= PEAK_DBFS), `${ctlMix.toFixed(2)} dBFS`);
await c0.close();
void e0;

// ════════════════════════════════════════════════════════════════════════
const allRows = [];
const allPlays = [];
let worstMix = null;
const runErrors = [];
/**
 * The page's frame pacing over a day: the median time between painted frames while a celebration is up.
 * Sync is judged to 50 ms, so a day the page itself ran slower than 50 fps (the machine was busy with
 * something else: other browsers, builds) cannot be judged; it is played again, up to BUSY_RETRIES times.
 */
const BUSY_MEDIAN_MS = 20;
/** ...and 99% of its frames within this (a quiet machine: p99 21-28 ms; another job on the machine: 60-260 ms, with stalls of seconds) */
const BUSY_P99_MS = 40;
const BUSY_RETRIES = 6;
const smoothEnough = (p) => p.median <= BUSY_MEDIAN_MS && p.p99 <= BUSY_P99_MS;
const pacing = (raw) => {
  // the frames that sampled a moving element (the same series the 2026-12 baselines were measured on: a quiet
  // machine gives median 7 ms, p99 21-28 ms)
  const ts = new Set();
  for (const v of Object.values(raw.dom)) for (const r of v) ts.add(r[0]);
  const t = [...ts].sort((a, b) => a - b);
  const g = [];
  for (let i = 1; i < t.length; i += 1) { const d = t[i] - t[i - 1]; if (d < 500) g.push(d); }
  g.sort((a, b) => a - b);
  return { median: g.length ? g[Math.floor((g.length - 1) / 2)] : Infinity, p99: g.length ? g[Math.floor((g.length - 1) * 0.99)] : Infinity };
};
{
  // CONTROL: the pacing gate must catch a busy page (a 30 fps run, like the one that prompted it) and pass a smooth one.
  const series = (step) => ({ dom: { x: Array.from({ length: 200 }, (_, i) => [1000 + i * step]) } });
  const busy = pacing(series(34.7)); const smooth = pacing(series(7));
  check('CONTROL: the pacing gate flags a page painting every 34.7 ms, and passes one painting every 7 ms', !smoothEnough(busy) && smoothEnough(smooth), `busy median ${busy.median.toFixed(1)} ms, smooth ${smooth.median.toFixed(1)} ms`);
  // a page at 7 ms with a stall every 40 frames (the median alone passed a day like that, run23)
  const frames = []; let at = 1000; for (let i = 0; i < 400; i += 1) { at += i % 40 === 39 ? 260 : 7; frames.push(at); }
  const stally = pacing({ dom: { x: frames.map((f) => [f]) } });
  check('CONTROL: the pacing gate flags a page with a 260 ms stall every 40 frames', !smoothEnough(stally), `median ${stally.median.toFixed(1)} ms, p99 ${stally.p99.toFixed(1)} ms`);
}
for (let run = 1; run <= RUNS; run += 1) {
  section(`Day ${run} of ${RUNS}: workout, meal, steps, Grand Finale (sound on)`);
  let page; let ctx; let errors; let done; let raw; let pace;
  for (let attempt = 0; ; attempt += 1) {
    ({ page, ctx, errors } = await openPage());
    done = await playDay(page);
    raw = await collect(page);
    pace = pacing(raw);
    if (smoothEnough(pace) || attempt >= BUSY_RETRIES) break;
    console.log(`  ${C.y}day ${run}: the page painted a frame every ${pace.median.toFixed(1)} ms (median), p99 ${pace.p99.toFixed(1)} ms: the machine is busy, so this day is not judged; playing it again in 30 s${C.x}`);
    await ctx.close();
    await sleep(30000);
  }
  check(`day ${run}: the page ran smoothly enough to judge 50 ms (median frame <= ${BUSY_MEDIAN_MS} ms, p99 <= ${BUSY_P99_MS} ms)`, smoothEnough(pace), `median ${pace.median.toFixed(1)} ms, p99 ${pace.p99.toFixed(1)} ms`);
  check(`day ${run}: all four celebrations played to their end`, done.every(Boolean), done.join(', '));
  if (process.env.SFX_DUMP) writeFileSync(process.env.SFX_DUMP.replace(/(\.json)?$/, `-${run}.json`), JSON.stringify(raw));
  if (process.env.SFX_DEBUG === '2') dbg(JSON.stringify({ steps: raw.steps, plays: raw.plays.map((p) => `${Math.round(p.t)} ${fileOf(p.url)} ${p.step}`), haptics: raw.haptics.map((h) => `${Math.round(h.t)} ${h.name} ${h.step}`), fires: raw.trace.filter((e) => e.kind !== 'drawn') }, null, 1));
  check(`day ${run}: every cue was a sound file (no synth fallback: all ${SOUND_FILES.length} files decoded first)`, raw.synth.length === 0 && SOUND_FILES.every((n) => raw.decoded.some((u) => u.endsWith(`/${n}.mp3`))), `${raw.synth.length} synth starts; ${raw.decoded.length} decoded`);
  check(`day ${run}: haptics were captured`, raw.haptics.length > 10, `${raw.haptics.length} haptics`);
  const { rows, orphans, hapOrphans } = pairUp(raw, impactsOf(raw));
  rows.forEach((r) => { r.run = run; });
  allRows.push(...rows);
  raw.plays.forEach((p, i) => allPlays.push({ ...p, heard: raw.heard[i] }));
  if (!worstMix || (raw.mix && raw.mix.peakDb > worstMix.peakDb)) worstMix = raw.mix;
  runErrors.push(...errors);
  check(`day ${run}: every sound of the celebrations belongs to a visible impact measured on the picture (${raw.plays.filter((p) => p.step !== 'home').length} plays)`, orphans.length === 0, orphans.map((o) => `${o.file}@${o.step}+${Math.round(o.t - (stepStart(raw, o.step) ?? o.t))}`).join(', ') || 'all paired');
  check(`day ${run}: every tap of the celebrations belongs to a visible impact measured on the picture (${raw.haptics.filter((h) => h.step !== 'home').length} taps)`, hapOrphans.length === 0, hapOrphans.map((h) => `${h.name}@${h.step}+${Math.round(h.t - (stepStart(raw, h.step) ?? h.t))}`).join(', ') || 'all paired');
  await ctx.close();
}

// ONE SOURCE OF TRUTH for the tally (Codex r13/r15 "422/422 vs 426/426"): the number of checks this proof prints is
// made of the beats it measured, so two runs can only print different totals if (a) they measured different beats or
// (b) the proof itself changed (424 at 6a06778, 426 at fde32d5: each commit added checks). (a) is now a failing check:
// every day must measure the SAME inventory of beats with the SAME cues; (b) is pinned by printing the proof's own
// fingerprint and the inventory next to the total, so any N/N quoted can be tied to one proof version.
section('Beat inventory: every day measured the same beats with the same cues (the tally is one number)');
const inventoryOf = (rows) => [...new Set(rows.map((r) => `${r.step.split(':')[0] === 'G' ? 'grand' : r.step.split(':')[0]} | ${r.beat} | ${(r.cues ?? []).join('+')} | ${r.haptic ?? '-'}`))].sort();
const inventoryDiff = (a, b) => [...a.filter((x) => !b.includes(x)).map((x) => `only day A: ${x}`), ...b.filter((x) => !a.includes(x)).map((x) => `only day B: ${x}`)];
const invByDay = Array.from({ length: RUNS }, (_, i) => inventoryOf(allRows.filter((r) => r.run === i + 1)));
const invDiffs = invByDay.slice(1).flatMap((inv) => inventoryDiff(invByDay[0], inv));
const INV_BEATS = invByDay[0].length;
const INV_SOUNDS = invByDay[0].reduce((n, x) => n + (x.split(' | ')[2] ? x.split(' | ')[2].split('+').length : 0), 0);
const INV_TAPS = invByDay[0].filter((x) => !x.endsWith('| -')).length;
check(`all ${RUNS} days measured the same ${INV_BEATS} beats (${INV_SOUNDS} sound cues, ${INV_TAPS} haptic cues)`, RUNS < 2 ? true : invDiffs.length === 0, invDiffs.slice(0, 4).join(' ; ') || 'identical');
{
  // CONTROL: one beat dropped from a copy of day 1 (as a run that missed it would) must be reported
  const dropped = invByDay[0].slice(1);
  const d = inventoryDiff(invByDay[0], dropped);
  check('CONTROL: a day missing one beat is caught by the inventory check', d.length === 1, d[0] ?? 'not caught');
}
const PROOF_FP = (await import('node:crypto')).createHash('sha1').update(readFileSync(new URL(import.meta.url))).digest('hex').slice(0, 8);

section(`Impacts: |cue - visible impact| <= ${SYNC_MS} ms (worst of ${RUNS} days)`);
const byBeat = new Map();
for (const r of allRows) { const k = `${r.step.split(':')[0] === 'G' ? 'grand' : r.step.split(':')[0]} | ${r.beat}`; if (!byBeat.has(k)) byBeat.set(k, []); byBeat.get(k).push(r); }
const table = [];
for (const [k, rs] of byBeat) {
  const missing = rs.some((r) => r.missing);
  check(`${k}: the impact is seen on the picture`, !missing, missing ? 'not measured' : rs[0].anchor);
  if (missing) continue;
  const cueFiles = rs[0].cues;
  for (const f of cueFiles) {
    const ds = rs.map((r) => r.cueRows.find((c) => c.file === f)?.delta ?? null);
    const worst = ds.reduce((m, d) => (d == null || m == null ? null : Math.abs(d) > Math.abs(m) ? d : m), 0);
    check(`${k}: ${f} lands on it`, ds.every((d) => d != null && Math.abs(d) <= SYNC_MS), ds.map(fmtD).join(' / '));
    const cr = rs[0].cueRows.find((c) => c.file === f);
    const vis = Math.round(rs[0].at - (rs[0].stepAt ?? rs[0].at));
    table.push({ beat: k, anchor: rs[0].anchor, visual: vis, cueMs: cr?.delta == null ? null : vis + cr.delta, cue: `${f}.mp3`, delta: worst, peak: cr?.peak, tail: cr?.tail });
  }
  if (rs[0].haptic) {
    const ds = rs.map((r) => r.hap?.delta ?? null);
    const worst = ds.reduce((m, d) => (d == null || m == null ? null : Math.abs(d) > Math.abs(m) ? d : m), 0);
    check(`${k}: ${rs[0].haptic} haptic lands on it`, ds.every((d) => d != null && Math.abs(d) <= SYNC_MS), ds.map(fmtD).join(' / '));
    const vis = Math.round(rs[0].at - (rs[0].stepAt ?? rs[0].at));
    table.push({ beat: k, anchor: rs[0].anchor, visual: vis, cueMs: rs[0].hap?.delta == null ? null : vis + rs[0].hap.delta, cue: `haptic ${rs[0].haptic}`, delta: worst });
  }
}

section('Sounds as played: every slice the app plays, and the whole SFX bus');
const slices = allPlays.filter((p) => p.heard);
const loud = slices.filter((p) => !(p.heard.peakDb <= PEAK_DBFS));
check(`every slice as played peaks at or under ${PEAK_DBFS} dBFS (${slices.length} plays)`, loud.length === 0, loud.map((p) => `${fileOf(p.url)} ${p.heard.peakDb.toFixed(1)}`).join(', ') || `loudest ${Math.max(...slices.map((p) => p.heard.peakDb)).toFixed(2)} dBFS`);
const longS = slices.filter((p) => !(tailOf(fileOf(p.url), p.heard) < TAIL_MS));
check(`every slice as played has its audible tail under ${TAIL_MS} ms`, longS.length === 0, [...new Set(longS.map((p) => `${fileOf(p.url)} ${Math.round(tailOf(fileOf(p.url), p.heard))} ms`))].join(', ') || `longest ${Math.round(Math.max(...slices.map((p) => tailOf(fileOf(p.url), p.heard))))} ms`);
check(`the SFX bus, every play mixed at its real time, stays at or under ${PEAK_DBFS} dBFS`, !!worstMix && worstMix.peakDb <= PEAK_DBFS, worstMix ? `${worstMix.peakDb.toFixed(2)} dBFS at ${worstMix.atS} s (${worstMix.near.join(' + ')})` : 'no plays');
check('zero page errors on the sound-on days', runErrors.length === 0, runErrors.slice(0, 3).join(' | '));

// ════════════════════════════════════════════════════════════════════════
section('Sound switched off (ff_victory_sound = off): the whole day, every celebration');
if (!process.env.SFX_QUICK) {
  const { page, ctx } = await openPage('?mute=1');
  const done = await playDay(page);
  const raw = await collect(page);
  const heard = raw.haptics.filter((h) => h.step !== 'home').length;
  check('muted: all four celebrations played to their end', done.every(Boolean), done.join(', '));
  check('muted: not one sound started all day (no file, no synth fallback, no tick, no chime)', raw.plays.length === 0 && raw.synth.length === 0, `${raw.plays.length} plays, ${raw.synth.length} synth`);
  check('muted: the haptics still play (the sound switch is for sound)', heard > 50, `${heard} taps`);
  await ctx.close();
}

section('CONTROL: every new class of cue moved 120 ms late in its real source (one day)');
if (!process.env.SFX_QUICK) {
  controlOn = 'classes';
  controlHits.clear();
  vite.moduleGraph.invalidateAll();
  let page; let ctx; let raw;
  for (let attempt = 0; ; attempt += 1) {
    ({ page, ctx } = await openPage());
    await playDay(page);
    raw = await collect(page);
    if (smoothEnough(pacing(raw)) || attempt >= BUSY_RETRIES) break;
    await ctx.close();
    await sleep(30000);
  }
  const { rows } = pairUp(raw, impactsOf(raw));
  check(`CONTROL: all ${CONTROLS.classes.length} shifts were applied to the real source`, controlHits.size === CONTROLS.classes.length, `${controlHits.size} applied`);
  for (const cls of [...new Set(CONTROLS.classes.map((c) => c.cls))]) {
    const mine = rows.filter((r) => r.cls === cls && !r.missing);
    const off = mine.filter((r) => r.cueRows.some((c) => c.delta == null || Math.abs(c.delta) > SYNC_MS) || (r.hap && (r.hap.delta == null || Math.abs(r.hap.delta) > SYNC_MS)));
    check(`CONTROL: ${cls} cues moved 120 ms late FAIL the 50 ms check`, mine.length > 0 && off.length > 0, `${off.length} of ${mine.length} impacts off`);
    controlTally.push({ cls, off: off.length, of: mine.length });
  }
  await ctx.close();
  controlOn = false;
  controlHits.clear();
}

// 2026-12-23: day 1 had one odometer_tick with no digit (workout:summary+1769, the end of the first card's count). A page frozen for over 400 ms
// between two frames of one count was taken for a pause in it. Here the page is frozen on purpose, at the same place, in every full run.
section('A page frozen for 450 ms in the middle of a count: no digit place ticks twice');
if (!process.env.SFX_QUICK) {
  const frozenCount = async () => {
    vite.moduleGraph.invalidateAll();
    const { page, ctx } = await openPage();
    await page.evaluate(() => window.__warm());
    await page.waitForFunction((n) => new Set(window.__decoded.map((u) => u.split('/').pop())).size >= n, SOUND_FILES.length, { timeout: 30000 }).catch(() => {});
    await sleep(3500);
    await page.evaluate(() => {
      window.__froze = null;
      // the long jump clip has been seen today: the win opens on its quick hit, so the summary comes by itself
      const day = new Date(); localStorage.setItem('ff_win_clip_proof', `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`);
      const watch = () => {
        const el = document.querySelector('[data-total="summary:xp"] > [aria-hidden="true"]:last-child');
        const v = Number((el?.textContent ?? '').replace(/[^0-9]/g, ''));
        if (v >= 45 && v < 60) { const t = performance.now(); while (performance.now() - t < 450) { /* frozen */ } window.__froze = { v, t }; return; }
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
      window.__do.workout();
    });
    await waitFor(page, () => !!window.__froze, 30000);
    await waitFor(page, () => /60/.test(document.querySelector('[data-total="summary:xp"] > [aria-hidden="true"]:last-child')?.textContent ?? ''), 5000);
    await sleep(200);
    const froze = await page.evaluate(() => window.__froze);
    const raw = await collect(page);
    await ctx.close();
    const { orphans } = pairUp(raw, impactsOf(raw));
    if (process.env.SFX_DUMP) writeFileSync(process.env.SFX_DUMP.replace(/(\.json)?$/, `-frozen-${controlOn || 'now'}.json`), JSON.stringify(raw));
    return { froze, ticks: raw.plays.filter((p) => fileOf(p.url) === 'odometer_tick' && p.step === 'workout:summary').length, extra: orphans.filter((o) => o.file === 'odometer_tick' && o.step === 'workout:summary') };
  };
  const text = (x) => `frozen at ${x.froze ? `+${x.froze.v}` : 'nothing'}, ${x.ticks} ticks, ${x.extra.length} with no digit${x.extra.length ? ` (${x.extra.map((o) => `${Math.round(o.t - x.froze.t)} ms after the freeze began`).join(', ')})` : ''}`;
  const now = await frozenCount();
  check('a count frozen for 450 ms: every tick belongs to a digit place that starts to roll', !!now.froze && now.ticks > 0 && now.extra.length === 0, text(now));
  controlOn = 'idle';
  controlHits.clear();
  const old = await frozenCount();
  check('CONTROL: with the old rule back in the real Odometer source, the same freeze plays a tick with no digit (the check FAILS on it)', controlHits.size === 1 && !!old.froze && old.extra.length > 0, text(old));
  controlOn = false;
  controlHits.clear();
}

section('CONTROL: the one-frame guard: three card_pops, three ticks and a chime started in one task (a stall\'s worth)');
if (!process.env.SFX_QUICK) {
  const res = {};
  for (const mode of ['guard', 'noguard']) {
    controlOn = mode === 'noguard' ? 'noguard' : false;
    controlHits.clear();
    vite.moduleGraph.invalidateAll();
    const { page, ctx } = await openPage();
    await page.evaluate(() => window.__warm());
    await page.waitForFunction((n) => new Set(window.__decoded.map((u) => u.split('/').pop())).size >= n, SOUND_FILES.length, { timeout: 30000 }).catch(() => {});
    await sleep(1500);
    const from = await page.evaluate(() => window.__plays.length);
    await page.evaluate(() => { for (let i = 0; i < 3; i += 1) window.__sfx.pop(i); for (let i = 0; i < 3; i += 1) window.__sfx.tick(i); window.__sfx.chime(); });
    await sleep(800);
    const plays = await page.evaluate((n) => window.__plays.slice(n), from);
    const mix = await page.evaluate((p) => window.__measureMix(p), plays);
    res[mode] = { n: plays.length, peak: mix?.peakDb ?? null, hit: controlHits.size };
    await ctx.close();
  }
  controlOn = false;
  controlHits.clear();
  check(`the one-frame guard: the stack plays one card_pop, one tick and the chime, and the bus stays at or under ${PEAK_DBFS} dBFS`, res.guard.n === 3 && res.guard.peak != null && res.guard.peak <= PEAK_DBFS, `${res.guard.n} plays, ${res.guard.peak?.toFixed(2)} dBFS`);
  // (disclosed: without the guard this stack peaks under -1 dBFS too, so the control asserts what the guard does,
  // seven plays down to three and the bus 3 dB or more quieter, not that the limit depends on it)
  check('CONTROL: with the guard switched off in the real winSfx source, the same stack plays all 7, at least 3 dB louder on the bus', res.noguard.hit === 1 && res.noguard.n === 7 && res.noguard.peak != null && res.guard.peak != null && res.noguard.peak - res.guard.peak >= 3, `${res.noguard.n} plays, ${res.noguard.peak?.toFixed(2)} dBFS (with the guard ${res.guard.peak?.toFixed(2)} dBFS)`);
  guardTally = res;
}

section('CONTROL: the badge clang and its tap moved 120 ms late in the source');
if (!process.env.SFX_QUICK) {
  controlOn = 'shift';
  vite.moduleGraph.invalidateAll();
  const { page, ctx } = await openPage();
  await page.evaluate(() => window.__warm());
  await page.waitForFunction((n) => new Set(window.__decoded.map((u) => u.split('/').pop())).size >= n, SOUND_FILES.length, { timeout: 30000 }).catch(() => {});
  await sleep(3500);
  await page.evaluate(() => window.__do.workout());
  await waitFor(page, () => !!document.querySelector('[data-testid="fitty-victory"]'));
  await playThrough(page);
  const raw = await collect(page);
  const { rows } = pairUp(raw, impactsOf(raw).filter((im) => im.step === 'workout:badge'));
  const r = rows.find((x) => x.beat === 'medal hits the floor');
  const d = r?.cueRows[0]?.delta;
  check('CONTROL: the shift was applied to the real BadgeScreen source', controlHits.size === 1, [...controlHits].join(' | ').slice(0, 80));
  check('CONTROL: the moved clang FAILS the 50 ms check', d == null || Math.abs(d) > SYNC_MS, fmtD(d));
  check('CONTROL: the moved heavy tap FAILS the 50 ms check', r?.hap?.delta == null || Math.abs(r.hap.delta) > SYNC_MS, fmtD(r?.hap?.delta));
  await ctx.close();
  controlOn = false;
}

// ── the table for docs/SFX_SYNC.md ──
const cell = (b) => b.replace(' | ', ': ');
const rowsOut = table.map((t) => `| ${cell(t.beat)} | ${t.visual} | ${t.cueMs ?? 'none'} | ${fmtD(t.delta)} | ${t.cue} | ${t.peak == null ? '' : `${t.peak.toFixed(1)} dBFS`} | ${t.tail == null ? '' : `${Math.round(t.tail)} ms`} |`);
const anchors = [...new Map(table.map((t) => [t.beat.split(' | ').pop(), t.anchor])).entries()].map(([b, a]) => `| ${b} | ${a} |`);
const fileRows = SOUND_FILES.map((n) => `| ${n}.mp3 | ${fileStat[n].peakDb.toFixed(2)} dBFS | ${Math.round(fileStat[n].hitMs)} ms | ${Math.round(fileStat[n].tailMs)} ms | ${Math.round(fileStat[n].releaseMs)} ms${MULTI_HIT.has(n) ? ' (the rule for this fanfare)' : ''} | ${Math.round(fileStat[n].durMs)} ms |`);
mkdirSync('scripts/.tmp', { recursive: true });
writeFileSync('scripts/.tmp/sfx-sync-table.md', [
  `Measured ${new Date().toLocaleDateString('en-CA')}, ${RUNS} day(s), proof ${PROOF_FP}, ${INV_BEATS} beats (${INV_SOUNDS} sound cues, ${INV_TAPS} haptic cues). Visual and cue ms: from the screen's start, day 1 (the cue: when its hit is heard, or the tap fires). Delta: cue - visual, the worst of the days.`, '',
  '| Beat | Visual ms | Cue ms | Delta | File | Peak (as played) | Tail (as played) |',
  '| --- | ---: | ---: | ---: | --- | ---: | ---: |', ...rowsOut, '',
  '| Beat | The visual impact, as measured |', '| --- | --- |', ...anchors, '',
  '| File | Peak | Hit | Tail (hit to -50 dBFS) | Release (last hit to -50 dBFS) | Length |', '| --- | ---: | ---: | ---: | ---: | ---: |', ...fileRows, '',
  `SFX bus peak, all plays mixed: ${worstMix ? `${worstMix.peakDb.toFixed(2)} dBFS` : 'n/a'}`,
  '', '| Control class (cues moved 120 ms late in the source) | Impacts off by more than 50 ms |', '| --- | ---: |', ...controlTally.map((c) => `| ${c.cls} | ${c.off} of ${c.of} |`),
  ...(guardTally ? ['', `One-frame guard (3 card_pop + 3 odometer_tick + 1 hero_sparkle in one task): with it ${guardTally.guard.n} plays, ${guardTally.guard.peak?.toFixed(2)} dBFS; without it ${guardTally.noguard.n} plays, ${guardTally.noguard.peak?.toFixed(2)} dBFS.`] : []),
].join('\n'));

await browser.close();
await vite.close();
// SFX_ROWS=path: every measured impact row and the control tally as JSON (proof:grandprize judges its Grand Finale rows)
if (process.env.SFX_ROWS) writeFileSync(process.env.SFX_ROWS, JSON.stringify({ rows: allRows.map(({ step, beat, cls, anchor, missing, cueRows, hap, haptic }) => ({ step, beat, cls, anchor, missing, haptic, hap: hap ? { delta: hap.delta } : null, cueRows: (cueRows || []).map((c) => ({ file: c.file, delta: c.delta })) })), controls: controlTally, pass: passCount, fail: failCount, fails }));
console.log(`\n${C.d}tally source: proof ${PROOF_FP} (sha1 of scripts/sfx-sync-proof.mjs), ${RUNS} days, ${INV_BEATS} beats / ${INV_SOUNDS} sound cues / ${INV_TAPS} haptic cues${C.x}`);
console.log(`\n${failCount ? C.r : C.g}${C.b}${passCount}/${passCount + failCount} passed${C.x}${failCount ? `\n${C.r}failed:${C.x}\n  - ${fails.join('\n  - ')}` : ''}`);
if (process.env.SFX_QUICK) console.log(`${C.y}SFX_QUICK: the muted run and the source control were skipped; this is not a pass${C.x}`);
process.exit(failCount || process.env.SFX_QUICK ? 1 : 0);
