#!/usr/bin/env node
// Fitty's face on the summary beat: are his eyes a real emotional signal at phone size?
//
// Codex (2026-12-14, 8.5/10): "the visor eyes are tiny against the torso at phone scale, so the
// claimed eye moods/wink are not a strong emotional signal". Its numbers, which this proof holds:
//   - his body stands at 45-50% of the viewport's height (owner 2026-12-14: "make him bigger"; Codex's first band was 32-38%)
//   - the face's high-contrast eye region is at least EYE_H_MIN (6) CSS px high (24 before the 2026-12-15 A3 face), clear of bloom and particles
//   - each eye mood is visibly distinct for at least 150 ms
//   - the hero pose is held 700-900 ms, and the wink plays inside that hold
//   - 24 px between him and the reward totals and the button
//   - bloom: no brighter than the rig before this change (the -30% of round 6 is kept)
//   - Codex r11: the lenses 7:1 or more against the visor on EVERY streak tier (lime, red, cyan, gold), with the
//     eye size kept. CONTROL: the version whose lenses went under the whole-canvas tier filter (b9dce51) fails it.
//   - and the new eyes cost no frame rate (frames drawn on the real clock, against the old rig)
//
// How: the REAL win flow (FittyVictoryWatcher > FittyVictoryStage > SummaryScreen, the real
// fitty_rig.riv) runs in headless Chrome at 360 x 790, device pixel ratio 3, on a stepped clock
// (Playwright's page.clock): the page is moved on 50 ms at a time and a screenshot is taken at each
// step, so the samples are exactly 50 ms apart whatever the machine's speed. Time 0 is the frame
// the app fires the rig's `celebrate` (data-celebrate-at on the summary's Fitty box).
// Everything is measured from the screenshots' pixels, never from a data attribute:
//   - "eye pixels": the emissive lens cores, white or near-white (on the lime tier the chest reactor is
//     the only other such light; the eyes are the pair above it, inside the head's width)
//   - a frame's mood: classified from the two lenses' lit height, area and outline
//
// CONTROL: the same run with the rig as it was before this change (git show 92b6bf5:public/
// animations/fitty_rig.riv), served in place of the summary's own file (CELEBRATION_RIG). The mood and wink checks must go red on it.
//
// 2026-12-18 (the summary plays fitty_live.riv and the A3 face since 2026-12-15/16): the swap reaches the summary again; moods are
// matched to the rig's own forced poses (D0); a wide eye's split lens is one lens; the hero hold's floor is his settled stance.
//
//   node scripts/fitty-eyes-proof.mjs [--frames <dir>] [--riv <file>] [--no-control] [--json <file>] [--vw 412 --vh 915]

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import sharp from 'sharp';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', c: '\x1b[36m', x: '\x1b[0m' };
let passCount = 0;
let failCount = 0;
const check = (name, cond, detail = '') => {
  if (cond) passCount += 1; else failCount += 1;
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const FRAMES_DIR = arg('--frames');
const RIV_FILE = arg('--riv');
const JSON_OUT = arg('--json');
const NO_CONTROL = process.argv.includes('--no-control');
const REPLAY = arg('--replay');
const STREAK = Number(arg('--streak') ?? 3);

const VW = Number(arg('--vw') ?? 360), VH = Number(arg('--vh') ?? 790), DPR = 3;
const STEP_MS = 50;
const PORT = Number(process.env.PROOF_PORT || 5197);
/** The rig before this change: the control. */
const OLD_COMMIT = '92b6bf5';
/** The rig whose lenses still went through the whole-canvas tier filter: the control for the tier contrast. */
const FILTERED_COMMIT = 'b9dce51';

// ── the harness: the real watcher and stage, stand-in services (as scripts/reward-e2e-proof.mjs) ──
const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { FittyVictoryWatcher } from '/src/components/fitty/FittyVictoryWatcher.tsx';
import { celebrateTask } from '/src/components/fitty/fittyVictory.ts';
const h = React.createElement;
const streak = Number(new URLSearchParams(location.search).get('streak') || 3);
try {
  localStorage.clear();
  localStorage.setItem('ff_stickers', 'off');
  // today's jump clip has been seen: the win opens with the quick hit, then the summary
  const d = new Date(); const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  localStorage.setItem('ff_win_clip_proof', day);
  localStorage.setItem('ff_win_clip_proof_iso', d.toISOString().slice(0, 10));
} catch {}
window.__win = () => celebrateTask('workout', { kcal: 310, completion: 100, minutes: 32, xp: Promise.resolve({ awarded: 60 }) });
createRoot(document.getElementById('root')).render(h(FittyVictoryWatcher, { uid: 'proof', streak, points: 485 }));
window.__ready = true;
`;
const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" /><link rel="icon" href="data:," /></head>
<body style="background:#000;margin:0"><div id="root"></div><script type="module" src="/@id/virtual:fe-harness"></script></body></html>`;
const STUBS = {
  auth: "const profile = { uid: 'proof', points: 485, streak: 3, goal: 'fat_loss', weight: 72, displayName: 'Proof', stepGoal: 8000 }; export const useAuth = () => ({ profile, user: { uid: 'proof' }, loading: false }); export default useAuth;",
  xp: `export * from '/src/services/xpService.ts';
export const comboToday = () => 1;
export const claimFullDay = async () => null;
export const claimQuestChest = async () => ({ awarded: 15, points: 500 });
export const claimTrifecta = async () => null;
export const boostActiveUntil = () => 0;
export const awardXp = async () => null;`,
  cat: `export * from '/src/components/fitty/celebrate/categoryStreaks.ts';
const week = () => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return { key: d.toISOString().slice(0, 10), date: d, state: 'done' }; });
const one = (kind) => ({ kind, count: 3, prev: 2, week: week(), firstToday: true, everBadge: true });
// the calibration (window.__feHoldCat) keeps the streak screen's data pending, so the summary stays up after its clip
const hold = () => new Promise(() => {});
export const loadCatStreak = async (_p, kind) => (window.__feHoldCat ? hold() : one(kind));
export const warmCatStreaks = () => {};
export const loadAllCatStreaks = async () => (window.__feHoldCat ? hold() : { workout: one('workout'), meal: one('meal'), steps: one('steps') });`,
  win: `export * from '/src/components/fitty/winData.ts';
const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return { key: d.toISOString().slice(0, 10), date: d, state: i === 1 ? 'missed' : 'done' }; });
export const loadWinData = async () => ({ week, meals: 0, mission: null });`,
  data: `export * from '/src/services/dataService.ts';
export const checkAndUpdateStreak = async () => null;
export const getDailySummary = async () => null;`,
  review: 'export const maybeAskForReview = async () => {};',
};
const STUB_OF = [
  [/(^|\/)useAuth(\.tsx?)?$/, 'auth'],
  [/(^|\/)services\/xpService(\.ts)?$/, 'xp'],
  [/categoryStreaks(\.ts)?$/, 'cat'],
  [/(^|\/)winData(\.ts)?$/, 'win'],
  [/(^|\/)services\/dataService(\.ts)?$/, 'data'],
  [/(^|\/)services\/reviewService(\.ts)?$/, 'review'],
];
/** Which rig file the server hands out: null = the one on disk. */
let rivBytes = RIV_FILE ? readFileSync(resolve(RIV_FILE)) : null;
// The file the summary plays: read from the app (CELEBRATION_RIG), never assumed. Since 6c41d34 (owner 2026-12-16: "Only use
// the new one in the celebration") it is fitty_live.riv; this proof used to swap fitty_rig.riv, which the summary no longer
// loads, so every control below that serves another rig (G, H, I's filtered version) measured the shipped rig twice.
const SUMMARY_RIG = /CELEBRATION_RIG = '(\w+)'/.exec(readFileSync(resolve('src/components/fitty/FittyRigLook.tsx'), 'utf8'))?.[1];
if (!SUMMARY_RIG) throw new Error('CELEBRATION_RIG not found in src/components/fitty/FittyRigLook.tsx');
/** Every rig file the page fetched (the check that the swap reaches the summary). */
const rivServed = [];
const plugin = {
  name: 'fitty-eyes-proof',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source === 'virtual:fe-harness') return '\0fe-harness';
    if (importer && importer.startsWith('\0fe-')) return null;
    for (const [re, name] of STUB_OF) if (re.test(source)) return `\0fe-${name}`;
    return null;
  },
  load(id) {
    if (id === '\0fe-harness') return HARNESS;
    if (id.startsWith('\0fe-')) return STUBS[id.slice(4)] ?? null;
    return null;
  },
  // The calibration's lever (section D0): the summary Fitty's `mood` number can be forced from the page (event fe:mood, or
  // window.__feMood before the app starts). Without either, the summary passes its own mood exactly as it ships.
  transform(code, id) {
    if (!id.split('?')[0].endsWith('/src/components/fitty/WinScreens.tsx')) return null;
    const from = 'const rigNumbers = useMemo(() => ({ mood, lens: keyed ? 1 : 0, ribbon: 0, fx: 1 }), [mood, keyed]);';
    if (!code.includes(from)) throw new Error('fitty-eyes-proof: the summary\'s rigNumbers line moved; update the forced-mood hook');
    return code.replace(from, `const [feMood, setFeMood] = useState(typeof window.__feMood === 'number' ? window.__feMood : null);
  useEffect(() => { const f = (e) => setFeMood(e.detail); window.addEventListener('fe:mood', f); return () => window.removeEventListener('fe:mood', f); }, []);
  const rigNumbers = useMemo(() => ({ mood: feMood ?? mood, lens: keyed ? 1 : 0, ribbon: 0, fx: 1 }), [mood, keyed, feMood]);`);
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const path = req.url?.split('?')[0] ?? '';
      if (/\/animations\/[\w-]+\.riv$/.test(path)) rivServed.push({ path, swapped: !!rivBytes && path.endsWith(`/animations/${SUMMARY_RIG}.riv`) });
      if (rivBytes && path.endsWith(`/animations/${SUMMARY_RIG}.riv`)) {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store');
        return res.end(rivBytes);
      }
      if (!req.url?.startsWith('/fe-harness.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};

const vite = REPLAY ? null : await createViteServer({ server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', plugins: [plugin],
  // its own dependency cache: another proof (or worktree) rebuilding the shared one mid-run answers 504
  cacheDir: join(tmpdir(), `fitflow-fitty-eyes-vite-${PORT}`) });
await vite?.listen();
const base = `http://127.0.0.1:${PORT}`;
const launch = async (extra = []) => {
  const args = ['--autoplay-policy=no-user-gesture-required', ...extra];
  for (const channel of ['chrome', 'msedge', undefined]) {
    try { return await chromium.launch(channel ? { channel, headless: true, args } : { headless: true, args }); } catch { /* next */ }
  }
  throw new Error('no browser');
};
// The stepped screenshots draw the rig's 2D canvas in software. On the GPU-accelerated 2D canvas the lens edges came out a
// little different from run to run (headless Chrome picks its raster path by load), and the proud lens's fill sits close to its
// 0.73 cut (0.73-0.74 at rest): any extra canvas work on the page, even the sparkle aura drawing nothing at all, tipped one
// proud sample to 'between' (2026-12-17: "proud" read 2 samples with the aura, 5 without; with the aura's canvases kept but no
// pixel drawn, still 2; the aura hidden but its frame loop running, 5; and the aura hidden with one more screenshot per step,
// 2 on one run and 5 on the next). In software every run reads the same frames, aura or not.
// The real-clock runs (confetti, frame rate) keep the default browser: they measure the app's speed as it ships.
const browser = REPLAY ? null : await launch(['--disable-accelerated-2d-canvas']);
let paceBrowser = null;
const pacer = async () => { paceBrowser ??= await launch(); return paceBrowser; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── pixels ──
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** An emissive lens core: near-white with a lime tint (the lime glow around it has almost no blue). */
const isCore = (r, g, b) => g >= 225 && r >= 190 && b >= 110;
/** Lens light of any kind: the core or its lime rim. */
const isEmissive = (r, g, b) => g >= 200 && lum(r, g, b) >= 150;
/** WCAG relative luminance, 0-1. */
const relLum = (r, g, b) => { const c = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b); };
/** Any light at all (the screen is pure black). */
const isLit = (r, g, b) => lum(r, g, b) >= 28;
/** Armour or light: brighter than the aura's faint haze. */
const isBody = (r, g, b) => lum(r, g, b) >= 16;

const decode = async (png) => {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { d: data, w: info.width, h: info.height };
};

/**
 * One capture of the summary beat.
 * @returns frames [{ t, png }] every 50 ms from just before `celebrate` until the summary leaves, and the page's geometry.
 */
const capture = async ({ label, streak = STREAK, until = 3000, clock = true, onFrame = null, shrink = null, css = null, initMood = null, plan = null }) => {
  // --replay <dir>: the frames a --frames run saved (analysis work without a browser)
  if (REPLAY) {
    const st = join(REPLAY, `${label}_states.json`);
    const saved = JSON.parse(readFileSync(st, 'utf8'));
    return { label, errors: saved.errors ?? [], frames: saved.frames.map((f) => ({ ...f, png: readFileSync(join(REPLAY, f.file)) })) };
  }
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  if (initMood !== null) await ctx.addInitScript((m) => { window.__feMood = m; }, initMood);
  if (plan) await ctx.addInitScript(() => { window.__feHoldCat = true; });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  // Motion hands opacity fades to the Web Animations API, which runs on the compositor's real clock,
  // not the stepped one: without it Motion animates them in script, on the page's (stepped) clock.
  if (clock) await ctx.addInitScript(() => { try { delete Element.prototype.animate; } catch { /* keep */ } });
  if (clock) await page.clock.install({ time: new Date('2026-12-14T10:00:00') });
  const tick = async (ms) => { if (clock) await page.clock.runFor(ms); else await sleep(ms); };
  await page.goto(`${base}/fe-harness.html?streak=${streak}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const pump = async (fn, what, max = 25000) => {
    const end = Date.now() + max;
    for (;;) {
      if (await page.evaluate(fn)) return;
      if (Date.now() > end) throw new Error(`${label}: timed out waiting for ${what}${errors.length ? ` | ${errors.join(' | ')}` : ''}`);
      await tick(16); await sleep(15);
    }
  };
  await pump(() => window.__ready === true, 'the harness');
  // CONTROL only: the same rig drawn smaller, about his feet (CSS scale on the summary's canvas)
  if (css) await page.addStyleTag({ content: css });
  if (shrink) await page.addStyleTag({ content: `[data-testid="win-summary-fitty"] canvas { scale: ${shrink}; transform-origin: 50% 100%; }` });
  // from here the page's clock only moves when the proof moves it
  if (clock) await page.clock.pauseAt(new Date('2026-12-14T10:05:00'));
  // the watcher warms the rig, its player and the wasm 3 s in
  await tick(3200); await sleep(1500);
  await page.evaluate(() => window.__win());
  await pump(() => document.querySelector('[data-testid="fitty-victory"]')?.getAttribute('data-step') === 'summary', 'the summary');
  await pump(() => !!document.querySelector('[data-testid="win-summary-fitty"]')?.getAttribute('data-celebrate-at')
    , 'the rig to fire celebrate');
  const state = () => page.evaluate(() => {
    const box = document.querySelector('[data-testid="win-summary-fitty"]');
    const at = Number(box?.getAttribute('data-celebrate-at') || NaN);
    const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
    const text = (el) => { if (!el) return null; const g = document.createRange(); g.selectNodeContents(el); const b = g.getBoundingClientRect(); return b.width ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom } : r(el); };
    const cta = document.querySelector('[data-testid="fitty-victory-cta"]');
    return {
      now: performance.now(), at,
      step: document.querySelector('[data-testid="fitty-victory"]')?.getAttribute('data-step') ?? null,
      canvas: r(box?.querySelector('canvas') ?? null),
      kind: box?.getAttribute('data-art-kind') ?? null,
      cam: Number(box?.getAttribute('data-cam') || 1),
      airborne: document.querySelector('[data-testid="win-summary-camera"]')?.getAttribute('data-airborne') === 'true',
      title: text(document.querySelector('[data-testid="win-summary"] h2')),
      totals: [...document.querySelectorAll('[data-testid="win-summary"] [data-total]')].map((e) => r(e.closest('p') ?? e)),
      cards: r(document.querySelector('[data-testid="win-summary-cards"]')),
      cta: cta ? { ...r(cta), opacity: Number(getComputedStyle(cta.closest('[style*="opacity"]') ?? cta).opacity) } : null,
    };
  });
  const frames = [];
  // wait for the fire (two animation frames after the art is on screen)
  for (let i = 0; i < 400; i += 1) { const s = await state(); if (Number.isFinite(s.at)) break; await tick(4); await sleep(5); }
  if (plan) {
    // a scripted run (the calibration): `plan` moves the clock itself and takes the screenshots it wants
    const shoot = async (extra = {}) => { const s = await state(); if (s.step !== 'summary') throw new Error(`${label}: the summary left (step ${s.step})`); frames.push({ t: s.now - s.at, png: await page.screenshot({ type: 'png' }), s, ...extra }); };
    await plan({ page, tick, shoot, state });
    await ctx.close();
    return { label, frames, errors };
  }
  for (;;) {
    const s = await state();
    if (!Number.isFinite(s.at)) throw new Error(`${label}: the rig never fired celebrate (no data-celebrate-at)`);
    const t = s.now - s.at;
    if (s.step !== 'summary' || t > until) break;
    const png = await page.screenshot({ type: 'png' });
    const f = { t, png, s };
    frames.push(f);
    if (onFrame) await onFrame(f, page);
    await tick(STEP_MS);
  }
  await ctx.close();
  return { label, frames, errors };
};

// ── analysis ──
/** Connected blobs of pixels that pass `test`, in a box of the frame (device px). 8-connected with a 2 px bridge. */
const blobs = (img, x0, y0, x1, y1, test) => {
  const w = x1 - x0, h = y1 - y0;
  const mark = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const i = ((y + y0) * img.w + (x + x0)) * 4; if (test(img.d[i], img.d[i + 1], img.d[i + 2])) mark[y * w + x] = 1; }
  const out = [];
  const stack = [];
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    if (mark[y * w + x] !== 1) continue;
    mark[y * w + x] = 2; stack.push(x, y);
    const b = { x0: x, y0: y, x1: x, y1: y, n: 0, px: [] };
    while (stack.length) {
      const cy = stack.pop(), cx = stack.pop();
      b.n += 1; b.px.push(cx + x0, cy + y0);
      if (cx < b.x0) b.x0 = cx; if (cx > b.x1) b.x1 = cx; if (cy < b.y0) b.y0 = cy; if (cy > b.y1) b.y1 = cy;
      for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || mark[ny * w + nx] !== 1) continue;
        mark[ny * w + nx] = 2; stack.push(nx, ny);
      }
    }
    out.push({ x0: b.x0 + x0, y0: b.y0 + y0, x1: b.x1 + x0 + 1, y1: b.y1 + y0 + 1, n: b.n, px: b.px });
  }
  return out;
};

/**
 * The OLD rig's eyes, for the before number only: its eye images are small lime ovals, not near-white lenses, so
 * findEyes does not see them. Here: the two largest blobs of any emissive light (isEmissive) in the lower part of his
 * head (a 44 px wide box from 14 to 52 px under the top of his head, which leaves out the crest's chevrons), side by side.
 */
const limeEyes = (img, headTop, cx) => {
  if (headTop === null) return null;
  const P = DPR;
  // (the window grew with him: at 47% of the screen (2026-12-14) his face is 1.3x what it was at 37%)
  const x0 = Math.max(0, Math.round((cx - 30) * P)), x1 = Math.min(img.w, Math.round((cx + 30) * P));
  const y0 = Math.round((headTop + 18) * P), y1 = Math.min(img.h, Math.round((headTop + 70) * P));
  const bs = blobs(img, x0, y0, x1, y1, isEmissive).filter((b) => b.n >= 2 * P * P).sort((a, b) => b.n - a.n).slice(0, 2);
  if (bs.length < 2 || Math.abs((bs[0].y0 + bs[0].y1) - (bs[1].y0 + bs[1].y1)) > 8 * P) return null;
  return { h: (Math.max(bs[0].y1, bs[1].y1) - Math.min(bs[0].y0, bs[1].y0)) / P, each: bs.map((b) => [(b.x1 - b.x0) / P, (b.y1 - b.y0) / P]) };
};

/** Smallest lens blob that counts as an eye, in CSS px squared (a shut wink is a thin arch of about 20). */
const EYE_MIN_AREA = 7;
/** A lens: a blob of core light at least this big, in CSS px squared, on a dark ground. */
const LENS_MIN_AREA = 40;
/** The A3 lens-shape test's area floor (CSS px squared at z = 1): the happy arch's lit crescent is about 43 (17 x 6.4 px at 0.39 fill,
 *  1500 ms, 2026-12-18), under LENS_MIN_AREA once the camera zooms out; a crystal shard or a stray glint is a few px. */
const LENS_SHAPE_AREA = 18;

/**
 * The two eyes in a frame, from its pixels: blobs of lens-core light that sit on a dark ground
 * (the visor), side by side. Returns { L, R, region } in CSS px (L is the viewer's left), each
 * eye with its box, lit area and outline; an eye that is not there (shut) is null.
 */
const findEyes = (img, s, z = 1, prev = null) => {
  const P = DPR;
  const top = 10 * P, bottom = Math.floor((s.title ? s.title.top - 4 : VH * 0.66) * P);
  // An A3 wide eye's pupil is a dark bar right across the lens, so its light comes as two halves (2026-12-18, 150 ms: 8.7 x 7.3 and
  // 6.3 x 4.7 px side by side, 2 px apart; 4 px in the take at 200-300 ms): blobs level with each other and up to 5 CSS px apart
  // (x the zoom) are one lens. The two eyes are 9 px or more apart.
  const raw = blobs(img, 0, top, img.w, bottom, isCore);
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < raw.length && !merged; i += 1) for (let j = i + 1; j < raw.length && !merged; j += 1) {
      const p = raw[i], q = raw[j];
      const gapX = Math.max(p.x0, q.x0) - Math.min(p.x1, q.x1), overlapY = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
      if (gapX > 5 * z * P || overlapY < Math.min(p.y1 - p.y0, q.y1 - q.y0) * 0.5) continue;
      raw[i] = { x0: Math.min(p.x0, q.x0), y0: Math.min(p.y0, q.y0), x1: Math.max(p.x1, q.x1), y1: Math.max(p.y1, q.y1), n: p.n + q.n, px: p.px.concat(q.px) };
      raw.splice(j, 1); merged = true;
    }
  }
  const all = raw.filter((b) => b.n / (P * P) >= EYE_MIN_AREA * z * z);
  const px = (x, y) => { const i = (y * img.w + x) * 4; return [img.d[i], img.d[i + 1], img.d[i + 2]]; };
  // the ground: the ring 3-5 CSS px outside the blob's box must be dark, mostly (the visor plate, the black screen)
  const ground = (b) => {
    let dark = 0, n = 0, sum = 0;
    const m0 = Math.max(1, Math.round(3 * z * P)), m1 = Math.max(2, Math.round(5 * z * P));
    for (let y = b.y0 - m1; y < b.y1 + m1; y += 2) for (let x = b.x0 - m1; x < b.x1 + m1; x += 2) {
      if (x < 0 || y < 0 || x >= img.w || y >= img.h) continue;
      if (x >= b.x0 - m0 && x < b.x1 + m0 && y >= b.y0 - m0 && y < b.y1 + m0) continue;
      const [r, g, bl] = px(x, y); const l = lum(r, g, bl); n += 1; sum += l; if (l < 40) dark += 1;
    }
    return { dark: n ? dark / n : 0, lum: n ? sum / n : 0 };
  };
  const cand = all.map((b) => ({ ...b, g: ground(b), cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, area: b.n / (P * P), bw: (b.x1 - b.x0) / P, bh: (b.y1 - b.y0) / P }))
    // the sound button's icon and the beat ticks are not him
    .filter((b) => !(b.cx / P > VW - 60 && b.cy / P < 60));
  // A3 lenses (2026-12-15, owner-approved): leaf-shaped, 17-18 x 6-7 CSS px at rest on the summary (z = 1), 27 px apart centre to
  // centre, level. Lens light of another shape is not an eye: the chest reactor (one blob, 40+ px wide; it was read as a wink at
  // 100-300 ms, 2026-12-18), the crystal shards (taller than wide; read as a wink at 1200 ms) and the raised fist's lights.
  // Sizes follow the camera (z: his canvas's height against its height at rest), which zooms out to 0.74 for the jump.
  // (the ground test is looser than the visor plate's 0.3: the A3 sockets sit in the lit silver helmet, 0.15-0.3 dark around them)
  const lensLike = (b) => b.area >= LENS_SHAPE_AREA * z * z && b.bw >= 8 * z && b.bw <= 26 * z && b.bw >= b.bh * 1.3 && b.g.dark >= 0.1;
  const lensOk = cand.filter(lensLike);
  if (globalThis.__feDebug) console.log(`    [t ${globalThis.__feDebug}] z ${z.toFixed(2)} prev ${prev ? 'yes' : 'no'}: ${cand.filter((b) => b.area >= 8).map((b) => `(${(b.cx / P).toFixed(0)},${(b.cy / P).toFixed(0)} ${b.bw.toFixed(1)}x${b.bh.toFixed(1)} a${b.area.toFixed(0)} dark${b.g.dark.toFixed(2)}${lensLike(b) ? ' LENS' : ''})`).join(' ')}`);
  // the pair: two lens-shaped blobs level with each other, an eye's spacing apart, of about one width
  let best = null;
  for (const a of lensOk) for (const b of lensOk) {
    if (a === b || a.cx >= b.cx) continue;
    const dx = (b.cx - a.cx) / P, dy = Math.abs(b.cy - a.cy) / P;
    if (dy > 5 * z || dx < 18 * z || dx > 36 * z || Math.max(a.bw, b.bw) > 1.8 * Math.min(a.bw, b.bw)) continue;
    if (!best || a.area + b.area > best.n) best = { a, b, n: a.area + b.area };
  }
  let a = null, mate = null;
  if (best) { a = best.a; mate = best.b; } else if (prev) {
    // one lens (a wink, or a lens behind a lid): only where an eye was in the frames just before (none: no eyes in this frame)
    // (he moves his head into the wink: 18 px in 100 ms at 2000-2050 ms, so "near" is 24 px; an open lens is twice as wide as high or more: 18.3 x 7.7 in the forced wink, its head tilted)
    const near = (b, e) => e && Math.hypot(b.cx / P - (e.left + e.right) / 2, b.cy / P - (e.top + e.bottom) / 2) <= 24 * z;
    a = lensOk.filter((b) => (near(b, prev.L) || near(b, prev.R)) && b.bw >= 12 * z && b.bw >= b.bh * 2).sort((x, y) => y.area - x.area)[0] ?? null;
    if (a) {
      const side = near(a, prev.L) && !(near(a, prev.R) && Math.abs(a.cx / P - (prev.R.left + prev.R.right) / 2) < Math.abs(a.cx / P - (prev.L.left + prev.L.right) / 2)) ? 'L' : 'R';
      // the shut lens beside it: a thin arch of lens light, level with it (or nothing)
      const other = side === 'L' ? prev.R : prev.L;
      mate = cand.filter((b) => b !== a && near(b, other) && Math.abs(b.cy - a.cy) / P <= 6 * z).sort((x, y) => y.area - x.area)[0] ?? null;
      if (!mate) { const L = side === 'L' ? a : null, R = side === 'R' ? a : null; a = L ?? R; return finish(L, R); }
    }
  }
  if (!a) return { L: null, R: null, region: null, lenses: 0 };
  return finish(...(a.cx < mate.cx ? [a, mate] : [mate, a]));
  function finish(l, r) {
  const emissive = (x, y) => { if (x < 0 || y < 0 || x >= img.w || y >= img.h) return false; const [r, g, bl] = px(x, y); return isEmissive(r, g, bl); };
  // the lens with its lit rim: the core's box, grown while the next row or column still has rim light (3 CSS px at most)
  const withRim = (b) => {
    const o = { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 };
    const rowHas = (y) => { for (let x = o.x0; x < o.x1; x += 1) if (emissive(x, y)) return true; return false; };
    const colHas = (x) => { for (let y = o.y0; y < o.y1; y += 1) if (emissive(x, y)) return true; return false; };
    for (let i = 0; i < 3 * P && rowHas(o.y0 - 1); i += 1) o.y0 -= 1;
    for (let i = 0; i < 3 * P && rowHas(o.y1); i += 1) o.y1 += 1;
    for (let i = 0; i < 3 * P && colHas(o.x0 - 1); i += 1) o.x0 -= 1;
    for (let i = 0; i < 3 * P && colHas(o.x1); i += 1) o.x1 += 1;
    return o;
  };
  const shape = (b) => {
    if (!b) return null;
    const w = b.x1 - b.x0, h = b.y1 - b.y0;
    // the eye region is the lens CORE only: its rim is the tier colour, which on the red tier is 3.5:1 on black, not high contrast
    const lit = b;
    // a pupil: the middle of the lens is not lens light
    let mid = 0, hole = 0;
    for (let y = Math.round(b.y0 + h * 0.36); y < b.y0 + h * 0.66; y += 1) for (let x = Math.round(b.x0 + w * 0.36); x < b.x0 + w * 0.66; x += 1) { mid += 1; const [r, g, bl] = px(x, y); if (!isCore(r, g, bl)) hole += 1; }
    // the outline, column by column
    const colTop = new Int32Array(w).fill(1e9), colBot = new Int32Array(w).fill(-1);
    for (let i = 0; i < b.px.length; i += 2) { const x = b.px[i] - b.x0, y = b.px[i + 1]; if (y < colTop[x]) colTop[x] = y; if (y > colBot[x]) colBot[x] = y; }
    // a column with no lens light (a wide eye's pupil bar) takes its outline from the nearest lit column
    for (let x = 0; x < w; x += 1) if (colBot[x] < 0) { for (let d = 1; d < w; d += 1) { const c = [x - d, x + d].find((k) => k >= 0 && k < w && colBot[k] >= 0); if (c !== undefined) { colTop[x] = colTop[c]; colBot[x] = colBot[c]; break; } } }
    const at = (arr, f) => { const c = Math.min(w - 1, Math.max(0, Math.round(f * (w - 1)))); return arr[c]; };
    return {
      left: lit.x0 / P, top: lit.y0 / P, right: lit.x1 / P, bottom: lit.y1 / P, w: (lit.x1 - lit.x0) / P, h: (lit.y1 - lit.y0) / P, coreH: h / P, area: b.area, fill: b.n / (w * h),
      pupil: mid ? hole / mid : 0,
      // how far the top edge drops from a quarter in to three quarters in (px, + = lower on the right)
      topSlope: (at(colTop, 0.78) - at(colTop, 0.22)) / P,
      // how far the middle of the bottom edge sits above its two ends (px, + = an arch)
      arch: ((at(colBot, 0.12) + at(colBot, 0.88)) / 2 - at(colBot, 0.5)) / P,
      ground: b.g.lum,
    };
  };
  const L = shape(l), R = shape(r);
  const both = [L, R].filter(Boolean);
  const region = { left: Math.min(...both.map((e) => e.left)), top: Math.min(...both.map((e) => e.top)), right: Math.max(...both.map((e) => e.right)), bottom: Math.max(...both.map((e) => e.bottom)) };
  // the ground the lenses read against: everything in the eye region (2 px around it) that is not lens or rim light
  const dark = [];
  let coreSum = 0, coreN = 0;
  for (let y = Math.round((region.top - 2) * P); y < (region.bottom + 2) * P; y += 1) for (let x = Math.round((region.left - 2) * P); x < (region.right + 2) * P; x += 1) {
    if (x < 0 || y < 0 || x >= img.w || y >= img.h) continue;
    const [r, g, bl] = px(x, y);
    if (isCore(r, g, bl)) { coreSum += relLum(r, g, bl); coreN += 1; } else if (!isEmissive(r, g, bl)) dark.push(relLum(r, g, bl));
  }
  dark.sort((u, v) => u - v);
  const groundLum = dark.length ? dark[Math.floor(dark.length * 0.5)] : 0;
  const groundP90 = dark.length ? dark[Math.floor(dark.length * 0.9)] : 0;
  const coreLum = coreN ? coreSum / coreN : 0;
  return { L, R, region: { ...region, w: region.right - region.left, h: region.bottom - region.top }, lenses: lensOk.length,
    groundLum, groundP90, contrast: (coreLum + 0.05) / (groundLum + 0.05), contrastP90: (coreLum + 0.05) / (groundP90 + 0.05) };
  }
};

// ── run ──
/**
 * A lens against the visor around it, read at a known place: `ref` is the two lens boxes and the eye region of a frame
 * (CSS px). Lens = the middle 40% of each lens box; visor = the eye region plus 3 px, outside both lens boxes grown by
 * 3 px (which leaves out the rims and the glow next to them). WCAG contrast of the two median luminances; rgb is the lens mean.
 */
const patchContrast = async (png, ref) => {
  const img = await decode(png);
  const P = DPR;
  let lr = 0, lg = 0, lb = 0, ln = 0; const lens = [];
  for (const e of [ref.L, ref.R]) {
    const w = e.right - e.left, h = e.bottom - e.top;
    for (let y = Math.round((e.top + h * 0.3) * P); y < (e.top + h * 0.7) * P; y += 1) for (let x = Math.round((e.left + w * 0.3) * P); x < (e.left + w * 0.7) * P; x += 1) {
      const i = (y * img.w + x) * 4; lr += img.d[i]; lg += img.d[i + 1]; lb += img.d[i + 2]; lens.push(relLum(img.d[i], img.d[i + 1], img.d[i + 2])); ln += 1;
    }
  }
  const inBox = (e, x, y) => x >= (e.left - 3) * P && x < (e.right + 3) * P && y >= (e.top - 3) * P && y < (e.bottom + 3) * P;
  const visor = [];
  for (let y = Math.round((ref.region.top - 3) * P); y < (ref.region.bottom + 3) * P; y += 1) for (let x = Math.round((ref.region.left - 3) * P); x < (ref.region.right + 3) * P; x += 1) {
    if (x < 0 || y < 0 || x >= img.w || y >= img.h || inBox(ref.L, x, y) || inBox(ref.R, x, y)) continue;
    const i = (y * img.w + x) * 4; visor.push(relLum(img.d[i], img.d[i + 1], img.d[i + 2]));
  }
  if (!ln || !visor.length) return null;
  const mid = (l) => l.sort((u, v) => u - v)[Math.floor(l.length / 2)];
  const v = mid(visor);
  return { contrast: (mid(lens) + 0.05) / (v + 0.05), rgb: [Math.round(lr / ln), Math.round(lg / ln), Math.round(lb / ln)], visor: v };
};

const dump = async (dir, run) => {
  mkdirSync(dir, { recursive: true });
  const saved = [];
  for (const [i, f] of run.frames.entries()) {
    const file = `${run.label}_${String(Math.round(f.t)).padStart(5, '0')}${f.forced !== undefined ? `_m${f.forced}_${i}` : ''}.png`;
    writeFileSync(join(dir, file), f.png);
    const { png, ...rest } = f;
    saved.push({ ...rest, file });
  }
  writeFileSync(join(dir, `${run.label}_states.json`), JSON.stringify({ errors: run.errors, frames: saved }));
};


/** What one frame shows of him, from its pixels. */
const measure = async (f, z = 1, prev = null) => {
  const img = await decode(f.png);
  const P = DPR;
  globalThis.__feDebug = process.env.FE_DEBUG?.split(',').includes(String(Math.round(f.t))) ? Math.round(f.t) : null;
  const eyes = findEyes(img, f.s, z, prev);
  globalThis.__feDebug = null;
  const cx = eyes.region ? (eyes.region.left + eyes.region.right) / 2 : VW / 2;
  const floorMax = Math.floor(((f.s.title ? f.s.title.top : VH * 0.66) - 2) * P);
  const litAt = (x, y) => { const i = (y * img.w + x) * 4; return lum(img.d[i], img.d[i + 1], img.d[i + 2]) >= 45; };
  const rowLit = (y, xa, xb) => { let n = 0; for (let x = Math.max(0, Math.round(xa * P)); x < Math.min(img.w, Math.round(xb * P)); x += 1) if (litAt(x, y)) n += 1; return n / P; };
  // head top: the first row with 3 px of armour or light in the 40 px over his face
  let headTop = null;
  for (let y = 10 * P; y < floorMax; y += 1) if (rowLit(y, cx - 20, cx + 20) >= 3) { headTop = y / P; break; }
  // soles: the last such row under either leg
  let soles = null;
  for (let y = floorMax; y > 10 * P; y -= 1) if (rowLit(y, cx - 62, cx - 14) >= 3 || rowLit(y, cx + 14, cx + 62) >= 3) { soles = y / P; break; }
  // his raised arm: armour beside and above his head, on the viewer's right
  // The arm is a BODY measure: with the A3 video-size eyes a happy squint can fall under the lens-area floor, so the eye region is
  // null while he stands in the hero pose (2026-12-15: 1650-1950 ms read "no eyes, arm 0" with the arm plainly up). Then the eye
  // line is taken from his head instead: 35 px under the head top (A3 rest: 31-39 px, measured on the eye frames), centred on the
  // head's lit span. CONTROL (section E): the head-based reading is taken on EVERY frame too (armHead), and must agree with the
  // eye-based one wherever the eyes are found, and read the arm down (< 60) once he has dropped it (2550 ms on).
  const armAt = (top, c) => { let n = 0; const y0 = Math.max(10 * P, Math.round((top - 52) * P)), y1 = Math.round((top - 12) * P); for (let y = y0; y < y1; y += 2) n += rowLit(y, c + 30, c + 80) * 2 / P; return n; };
  let armHead = null;
  if (headTop !== null) {
    // the head's own span: the CONTIGUOUS lit run (1 px gaps allowed) through the head-top column, 10 px down (shards and aura
    // pixels beside him are not part of it)
    const y = Math.round((headTop + 10) * P);
    let seed = null;
    for (let d = 0; d <= 20 * P && seed === null; d += 1) { if (litAt(Math.round(cx * P) + d, y)) seed = Math.round(cx * P) + d; else if (litAt(Math.round(cx * P) - d, y)) seed = Math.round(cx * P) - d; }
    if (seed !== null) {
      let xa = seed, xb = seed;
      while (xa > 1 && (litAt(xa - 1, y) || litAt(xa - 2, y))) xa -= 1;
      while (xb < img.w - 2 && (litAt(xb + 1, y) || litAt(xb + 2, y))) xb += 1;
      armHead = armAt(headTop + 35, (xa + xb) / 2 / P);
    }
  }
  const armUp = eyes.region ? armAt(eyes.region.top, cx) : (armHead ?? 0);
  // haze: dim green light (the aura, the core's bloom, the glow of the ribbons), summed over his part of the screen
  let haze = 0;
  for (let y = 10 * P; y < floorMax; y += 2) for (let x = 0; x < img.w; x += 2) {
    const i = (y * img.w + x) * 4; const r = img.d[i], g = img.d[i + 1], b = img.d[i + 2]; const l = lum(r, g, b);
    if (l >= 5 && l < 70 && g > r * 1.2 && g > b * 1.5) haze += l;
  }
  return { t: f.t, eyes, lime: limeEyes(img, headTop, cx), headTop, soles, body: headTop !== null && soles !== null ? soles - headTop : null, armUp, armHead, eyed: !!eyes.region, haze: haze / 1e3, s: f.s };
};

/**
 * The mood a frame shows, from the two lenses' shapes alone (CSS px at 360 x 790):
 *   shut        no lens is lit (the blink on the impact)
 *   wink        one lens open, the other shut to a thin arch or gone
 *   wide        both open, each with a pin-point pupil in its middle
 *   determined  the top edges cut steeply down toward the nose (the lids' V)
 *   happy       two low arches: the bottom edge's middle sits above its ends
 *   proud       two flat-topped bands, half open, no arch
 *   normal      both fully open, no pupil
 *   between     a frame inside a change from one to the next
 */
/** The lens height at rest the thresholds below were set on (the summary's Fitty at 37% of the screen, 2026-12-14). */
const REST_REF = 24.7;
/** The lit-height floor (owner decision 2026-12-15, the approved A3 face): video-size eyes set in the head art's own sockets, so the
 *  floor is the A3 rest height (7.3 px at 360 x 790) minus 1 px. It was 24 px for the old visor-plate eyes. CONTROL: a 3 px eye fails it. */
const EYE_H_MIN = 6;
/**
 * The A3 face's moods, read against the rig's OWN poses (2026-12-18). The rules below were set on the visor-plate lenses of
 * 2026-12-14; the A3 leaf eyes (owner-approved 2026-12-15) draw the same moods with other shapes: the happy arch is a dark lower lid
 * across the lens's middle (the old rules took it for a wide eye's pupil), and the wink's shut lens keeps a lit edge. So each frame is
 * now matched to the nearest of the rig's own forced poses (view model `mood` 1-11, the calibration in section D0, taken on the
 * shipped summary at rest), by the two lenses' shapes: height, width, fill, pupil, the top edge's slope toward the nose, the bottom
 * edge's arch, lengths divided by the camera's zoom. The clip's own poses are bolder than the forced ones (its happy arch is 2.5-3 px against
 * the forced 1.2, 2026-12-18), so a frame takes the NEAREST pose; a pose has to hold 4 samples in a row to count, which a frame
 * caught mid-change does not. CONTROL (D0): with the mood forced to normal through the clip, the mood checks fail.
 */
const MOOD_NAMES = { 1: 'normal', 2: 'happy', 3: 'wide', 4: 'shut', 5: 'wink', 6: 'determined', 7: 'half', 8: 'proud', 9: 'sad', 10: 'look-left', 11: 'look-right' };
const featOf = (eyes, z = 1) => {
  const one = (e, sign) => (e ? [e.h / z, e.w / z, e.fill, e.pupil, (sign * e.topSlope) / z, e.arch / z] : [0, 0, 0, 0, 0, 0]);
  return [...one(eyes.L, 1), ...one(eyes.R, -1)];
};
/** templates: [{ name, vec }] (one per calibration sample). Returns the mood and the two distances. */
/** The two-lens poses celebrate plays (its eye beats), the only ones a clip frame is matched to. */
const CLIP_POSES = ['normal', 'wide', 'determined', 'happy', 'proud'];
const classify = (eyes, z, templates) => {
  // no lens lit: shut (the blink); one lens open and the other gone or a thin arch: the wink
  if (!eyes.L && !eyes.R) return { mood: 'shut', d1: null, d2: null };
  if (!eyes.L || !eyes.R) return { mood: 'wink', d1: null, d2: null };
  // (the shut lens can keep a glint: 4 x 4.7 px beside the open 18 x 5.7 at 2000-2200 ms)
  if (Math.min(eyes.L.w, eyes.R.w) <= 0.4 * Math.max(eyes.L.w, eyes.R.w)) return { mood: 'wink', d1: null, d2: null };
  if (!templates?.length) return { mood: 'between', d1: null, d2: null };
  const v = featOf(eyes, z);
  const dims = v.length;
  const sd = Array.from({ length: dims }, (_, i) => { const xs = templates.map((t) => t.vec[i]); const m = xs.reduce((a, x) => a + x, 0) / xs.length; return Math.max(i % 6 < 2 || i % 6 >= 4 ? 0.5 : 0.05, Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length)); });
  const byName = {};
  for (const t of templates) { const d = Math.sqrt(t.vec.reduce((a, x, i) => a + ((x - v[i]) / sd[i]) ** 2, 0)); if (!(t.name in byName) || d < byName[t.name]) byName[t.name] = d; }
  const [[n1, d1], [, d2] = [null, Infinity]] = Object.entries(byName).sort((a, b) => a[1] - b[1]);
  return { mood: n1, d1, d2, nearest: n1 };
};
/** The rules of 2026-12-14 (visor-plate lenses), kept for the record: no longer used. */
// eslint-disable-next-line no-unused-vars
const moodOfVisor = (eyes, k = 1) => {
  const sc = (e) => e && { ...e, h: e.h / k, topSlope: e.topSlope / k, arch: e.arch / k };
  const L = sc(eyes.L), R = sc(eyes.R);
  const open = (e) => !!e && e.h >= 20;
  if (!L && !R) return 'shut';
  // the lids' V first: its two lenses are cut to different heights (one can dip under the 'open' line), which is not a wink
  if (L && R && L.h >= 12 && R.h >= 12 && (L.topSlope - R.topSlope) / 2 >= 3.8 && (L.fill + R.fill) / 2 < 0.69 && L.pupil < 0.2 && R.pupil < 0.2) return 'determined';
  if (open(L) !== open(R)) { const shut = open(L) ? R : L; return !shut || shut.h <= 12 ? 'wink' : 'between'; }
  if (!L || !R) return 'between';
  const slope = (L.topSlope - R.topSlope) / 2;
  const arch = (L.arch + R.arch) / 2;
  const fill = (L.fill + R.fill) / 2;
  const h = (L.h + R.h) / 2;
  if (open(L) && L.pupil >= 0.35 && R.pupil >= 0.35) return 'wide';
  if (slope >= 3.8 && fill < 0.69 && L.pupil < 0.2 && R.pupil < 0.2) return 'determined';
  if (open(L)) return L.pupil < 0.15 && R.pupil < 0.15 && fill >= 0.74 ? 'normal' : 'between';
  if (h >= 8 && h < 20 && arch >= 1.2 && fill < 0.73) return 'happy';
  if (h >= 8 && h < 20 && arch < 0.8 && fill >= 0.73 && slope < 3) return 'proud';
  return 'between';
};

/** Runs of the same value, as { v, from, to, n } (times of the first and last sample). */
const runsOf = (list, key) => {
  const out = [];
  for (const m of list) { const v = key(m); const last = out[out.length - 1]; if (last && last.v === v) { last.to = m.t; last.n += 1; } else out.push({ v, from: m.t, to: m.t, n: 1 }); }
  return out;
};
const r0 = (n) => (n === null || n === undefined || Number.isNaN(n) ? 'none' : Math.round(n));
const r1 = (n) => (n === null || n === undefined || Number.isNaN(n) ? 'none' : (Math.round(n * 10) / 10).toFixed(1));

/** Everything the checks need from one run. */
/** The camera's zoom in a frame: his canvas's on-screen height against its height in the run's first frame (the camera at rest). */
const zoomOf = (f, f0) => { const h = (x) => (x?.s.canvas ? x.s.canvas.bottom - x.s.canvas.top : null); const a = h(f), b = h(f0); return a && b ? a / b : 1; };
/**
 * How far his soles may be ABOVE the floor and still be on it in the hero hold, CSS px (as before: 4). Below it is on the floor too: the
 * rig the summary plays squashes into its hero landing and its boots dip 13 px under the stance for a frame (1700 ms, 2026-12-18), where
 * the old test (4 px either way) broke the hold in two. The hop it follows clears the floor by 30 px (447 at 1550 ms against 477).
 */
const FLOOR_TOL = 4;
const analyse = async (run, templates = null) => {
  const ms = [];
  let prev = null, prevAt = -1e9;
  for (const f of run.frames) {
    const z = zoomOf(f, run.frames[0]);
    const m = await measure(f, z, f.t - prevAt <= 3 * STEP_MS ? prev : null);
    m.z = z;
    if (m.eyes.L || m.eyes.R) { prev = { L: m.eyes.L ?? prev?.L ?? null, R: m.eyes.R ?? prev?.R ?? null }; prevAt = f.t; }
    ms.push(m);
  }
  // his rest size: the first frame where he stands at rest with both lenses open: frame 0, unless an idle blink
  // happened to fall on the fire (then the next open-eyed frame in the first 300 ms, before the hop changes his eyes)
  const restAt = ms.find((m) => m.t <= 300 && m.eyes.L && m.eyes.R) ?? ms[0];
  for (const m of ms) { const c = classify(m.eyes, m.z, templates); m.mood = c.mood; m.moodD = c; }
  const gaps = ms.slice(1).map((m, i) => m.t - ms[i].t);
  // he stands, arms down: just after the start, and after the clip
  const standing = ms.filter((m) => m.body !== null && ((m.t >= 50 && m.t <= 150) || m.t >= 2550));
  const bodyPct = standing.map((m) => (m.body / VH) * 100);
  // The floor: where his soles are while he stands after the clip (2550 ms on), the median. It was the lowest sole of 50-200 ms; the
  // rig the summary plays (fitty_live.riv) crouches into its take there, its soles 15-25 px under its stance (2026-12-18: 498 at
  // 200 ms against 482-491 standing), which put the floor under every frame of the hold.
  const settled = ms.filter((m) => m.t >= 2550 && m.soles !== null).map((m) => m.soles).sort((x, y) => x - y);
  const floor = settled.length ? settled[Math.floor(settled.length / 2)] : Math.max(...ms.filter((m) => m.t >= 50 && m.t <= 200 && m.soles !== null).map((m) => m.soles));
  // The hero hold: back on the floor with his arm up, after the hop (from its apex: the highest soles after 1300 ms). Arm up = 60 or
  // more (the arm alone reads 87-203 in the hold, and 25 or less hanging down; the old 100 counted the wrist ribbons, gone since 2026-12-14)
  const late = ms.filter((m) => m.t >= 1300 && m.soles !== null);
  const apex = late.length ? late.reduce((a, m) => (m.soles < a.soles ? m : a)).t : 1300;
  const onFloor = (m) => m.soles !== null && m.soles >= floor - FLOOR_TOL;
  const hero = runsOf(ms.filter((m) => m.t >= apex), (m) => (onFloor(m) && m.armUp >= 60 ? 'hold' : 'no')).filter((r) => r.v === 'hold').sort((a, b) => b.n - a.n)[0] ?? null;
  const moods = runsOf(ms, (m) => m.mood);
  const longest = (v, from = -1e9, to = 1e9) => moods.filter((r) => r.v === v && r.to >= from && r.from <= to).sort((a, b) => b.n - a.n)[0] ?? null;
  const withEyes = ms.filter((m) => m.eyes.region);
  // open-eyed frames: the held normal and wide poses. The first and last sample of a run of 3 or more are the change into
  // and out of it (the last wide frame before the impact is already the blink closing), so they are left out.
  // A sample 100 ms or less before or after a blink is its lids moving, not a held pose (2026-12-18: the fall's wide lens is
  // 7.0-7.3 px, then 5.0 at 1050 ms, then shut at 1150 for the impact blink; the old finder lost the eyes in the jump, so it never
  // met that frame).
  const shutAt = ms.filter((m) => m.mood === 'shut').map((m) => m.t);
  const nearBlink = (m) => shutAt.some((t) => Math.abs(t - m.t) <= 2 * STEP_MS);
  const openFrames = moods.filter((r) => r.v === 'normal' || r.v === 'wide').flatMap((r) => ms.filter((m) => m.mood === r.v && !nearBlink(m) && (r.n >= 3 ? m.t > r.from && m.t < r.to : m.t >= r.from && m.t <= r.to)));
  const lit = (v) => { const fs = ms.filter((m) => m.mood === v && m.eyes.region); return fs.length ? fs.reduce((a, m) => a + m.eyes.region.h, 0) / fs.length : null; };
  const inHold = hero ? ms.filter((m) => m.t >= hero.from && m.t <= hero.to) : [];
  const canvasBottom = Math.max(...ms.map((m) => m.s.canvas?.bottom ?? 0));
  const totalsTop = Math.min(...ms.flatMap((m) => m.s.totals.map((b) => b.top)));
  const ctaTop = Math.min(...ms.filter((m) => m.s.cta).map((m) => m.s.cta.top));
  const solesMax = Math.max(...ms.filter((m) => m.t >= 50 && m.soles !== null).map((m) => m.soles));
  const hazeMean = ms.filter((m) => m.t >= 300 && m.t <= 2400).reduce((a, m, _, l) => a + m.haze / l.length, 0);
  // the room around his EYES (Codex: 24 px clear of the totals and the CTA), the closest any frame comes, edge to edge
  const gap = (a, b) => Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom));
  const nTotals = Math.max(0, ...ms.map((m) => m.s.totals.length));
  const eyeToTotals = Array.from({ length: nTotals }, (_, i) => { const d = withEyes.filter((m) => m.s.totals[i]).map((m) => gap(m.eyes.region, m.s.totals[i])); return d.length ? Math.min(...d) : null; });
  const eyeCta = withEyes.filter((m) => m.s.cta).map((m) => gap(m.eyes.region, m.s.cta));
  const eyeToCta = eyeCta.length ? Math.min(...eyeCta) : null;
  const titleTop = Math.min(...ms.filter((m) => m.s.title).map((m) => m.s.title.top));
  return {
    ms, gaps, bodyPct, standingPx: standing.map((m) => m.body), hero, moods, longest, withEyes, lit,
    rest: restAt?.eyes.region?.h ?? null,
    openMin: openFrames.length ? Math.min(...openFrames.map((m) => m.eyes.region.h)) : null,
    holdMax: inHold.filter((m) => m.eyes.region).length ? Math.max(...inHold.filter((m) => m.eyes.region).map((m) => m.eyes.region.h)) : null,
    contrastMin: withEyes.length ? Math.min(...withEyes.map((m) => m.eyes.contrast)) : null,
    groundMax: withEyes.length ? Math.max(...withEyes.map((m) => m.eyes.groundLum)) : null,
    floor, canvasBottom, totalsTop, ctaTop, solesMax, hazeMean, eyeToTotals, eyeToCta, titleTop, hazeHold: inHold.length ? inHold.reduce((a, m) => a + m.haze / inHold.length, 0) : null,
    kind: ms[0]?.s.kind ?? null, errors: run.errors,
  };
};

const MOODS = ['wide', 'determined', 'happy', 'wink', 'proud'];
/** 4 samples 50 ms apart: the mood is on screen from the first to the last, 150 ms, and longer by up to 100. */
const MIN_SAMPLES = 4;
const report = (a) => {
  const runs = MOODS.map((v) => { const r = a.longest(v); return `${v} ${r ? r0(r.to - r.from + STEP_MS) : 0}`; }).join(', ');
  console.log(`  ${C.d}eye region ${r1(a.rest)} px at rest (smallest held open ${r1(a.openMin)} px); body ${a.bodyPct.length ? `${r1(Math.min(...a.bodyPct))}-${r1(Math.max(...a.bodyPct))}` : 'none'}% of the viewport; eyes to totals ${a.eyeToTotals.map((d) => `${r0(d)}`).join(' / ')} px, to the CTA ${r0(a.eyeToCta)} px; soles to the title ${r0(a.titleTop - a.solesMax)} px; mood on screen (ms): ${runs}${C.x}`);
  const line = a.moods.filter((r) => r.v !== 'between').map((r) => `${r.v} ${r0(r.from)}-${r0(r.to)}`).join(', ');
  console.log(`  ${C.d}moods seen: ${line || 'none'}${C.x}`);
  console.log(`  ${C.d}lit eye height (CSS px): at rest ${r1(a.rest)}, ${['normal', ...MOODS].map((v) => `${v} ${r1(a.lit(v))}`).join(', ')}${C.x}`);
};

const main = async () => {
  const tiers = {};
  console.log(`\n${C.b}Fitty's eyes on the summary beat${C.x}  ${C.d}${VW} x ${VH} CSS px, device pixel ratio ${DPR}, one screenshot every ${STEP_MS} ms${C.x}\n`);
  const run = await capture({ label: RIV_FILE ? 'custom' : 'new' });
  if (FRAMES_DIR) await dump(FRAMES_DIR, run);
  // D0's calibration: the same summary, the streak screen's data held back so it stays up after the clip; once he stands at rest,
  // each of the rig's mood poses is forced in turn (view model `mood`), held 350 ms (its 80 ms blend and the wide pose's 250 ms
  // pupil pop are over by then), and shot twice, 50 ms apart.
  const calRun = await capture({ label: 'cal', plan: async ({ page, tick, shoot }) => {
    for (let i = 0; i < 90; i += 1) await tick(STEP_MS); // 4.5 s: the clip, the hero hold and the app's own proud look are over
    for (const m of Object.keys(MOOD_NAMES).map(Number)) {
      await page.evaluate((v) => window.dispatchEvent(new CustomEvent('fe:mood', { detail: v })), m);
      for (let i = 0; i < 7; i += 1) await tick(STEP_MS);
      await shoot({ forced: m }); await tick(STEP_MS); await shoot({ forced: m });
    }
  } });
  if (FRAMES_DIR) await dump(FRAMES_DIR, calRun);
  const calMs = [];
  let calPrev = null;
  for (const f of calRun.frames) {
    const z = zoomOf(f, calRun.frames[0]);
    const m = await measure(f, z, calPrev);
    if (m.eyes.L && m.eyes.R) calPrev = { L: m.eyes.L, R: m.eyes.R };
    calMs.push({ f, m, z, vec: featOf(m.eyes, z), name: MOOD_NAMES[f.forced] });
  }
  // the clip is read against the poses celebrate plays (two-lens poses; shut and wink are told by the number of lenses)
  const templates = calMs.filter((c) => CLIP_POSES.includes(c.name)).map((c) => ({ name: c.name, vec: c.vec }));
  const a = await analyse(run, templates);
  console.log(`${C.c}A. The capture${C.x}`);
  check(`the bendable rig played (${SUMMARY_RIG}.riv, not the drawn stand-in)`, a.kind === 'rive', String(a.kind));
  check(`a screenshot every ${STEP_MS} ms, from the frame celebrate fires until the summary leaves`, a.ms.length >= 50 && Math.max(...a.gaps) <= STEP_MS + 0.5 && Math.min(...a.gaps) >= STEP_MS - 0.5 && a.ms[0].t <= 5,
    `${a.ms.length} frames, ${r0(a.ms[0].t)}-${r0(a.ms[a.ms.length - 1].t)} ms, gaps ${r1(Math.min(...a.gaps))}-${r1(Math.max(...a.gaps))} ms`);
  check('zero page errors', a.errors.length === 0, a.errors.slice(0, 2).join(' | '));

  console.log(`\n${C.c}B. His size and the room around him${C.x}`);
  check('standing, his body is 45-50% of the viewport height', a.bodyPct.length >= 6 && Math.min(...a.bodyPct) >= 45 && Math.max(...a.bodyPct) <= 50,
    `${r1(Math.min(...a.bodyPct))}-${r1(Math.max(...a.bodyPct))}% (${r0(Math.min(...a.standingPx))}-${r0(Math.max(...a.standingPx))} px of ${VH}), ${a.bodyPct.length} standing frames`);
  check('24 px or more between him and the reward totals', a.totalsTop - Math.max(a.canvasBottom, a.solesMax) >= 24, `his canvas ends at ${r0(a.canvasBottom)}, his soles at ${r0(a.solesMax)}, the totals start at ${r0(a.totalsTop)}`);
  check('24 px or more between him and the button', a.ctaTop - Math.max(a.canvasBottom, a.solesMax) >= 24, `the button starts at ${r0(a.ctaTop)}`);
  check('24 px or more between his soles and the title under him, in every frame', a.titleTop - a.solesMax >= 24, `soles at ${r0(a.solesMax)}, the title starts at ${r0(a.titleTop)}`);
  check('his eye region is 24 px or more from each reward total and from the button, in every frame', a.eyeToTotals.length === 3 && a.eyeToTotals.every((d) => d !== null && d >= 24) && a.eyeToCta !== null && a.eyeToCta >= 24,
    `totals ${a.eyeToTotals.map((d) => r0(d)).join(' / ')} px, button ${r0(a.eyeToCta)} px`);

  console.log(`\n${C.c}C. The eye region${C.x}`);
  report(a);
  check(`at rest (both lenses open) the lit eye region is at least ${EYE_H_MIN} CSS px high`, a.rest !== null && a.rest >= EYE_H_MIN, `${r1(a.rest)} px`);
  check(`every held open-eyed frame of the clip (normal, wide; not the samples a pose changes on) is at least ${EYE_H_MIN} CSS px high`, a.openMin !== null && a.openMin >= EYE_H_MIN, `smallest ${r1(a.openMin)} px`);
  check(`in the hero hold the eye region reaches ${EYE_H_MIN} CSS px (the wink's open lens)`, a.holdMax !== null && a.holdMax >= EYE_H_MIN, `tallest ${r1(a.holdMax)} px`);
  check('the lenses read against a dark ground in every frame: contrast 7:1 or more (clear of bloom)', a.contrastMin !== null && a.contrastMin >= 7,
    `lowest ${r1(a.contrastMin)}:1; brightest ground ${a.groundMax === null ? 'none' : (a.groundMax * 100).toFixed(1)}% luminance`);

  console.log(`\n${C.c}D0. The rig's own mood poses (forced, at rest on the summary): what the clip is read against${C.x}`);
  for (const c of calMs) console.log(`  ${C.d}${c.name} (mood ${c.f.forced}): ${c.m.eyes.L ? `L ${r1(c.m.eyes.L.w)}x${r1(c.m.eyes.L.h)} fill ${c.m.eyes.L.fill.toFixed(2)} pupil ${c.m.eyes.L.pupil.toFixed(2)} slope ${r1(c.m.eyes.L.topSlope)} arch ${r1(c.m.eyes.L.arch)}` : 'L none'}; ${c.m.eyes.R ? `R ${r1(c.m.eyes.R.w)}x${r1(c.m.eyes.R.h)} fill ${c.m.eyes.R.fill.toFixed(2)} pupil ${c.m.eyes.R.pupil.toFixed(2)} slope ${r1(c.m.eyes.R.topSlope)} arch ${r1(c.m.eyes.R.arch)}` : 'R none'}${C.x}`);
  {
    // each forced pose, read against all the OTHER samples (its twin 50 ms later included), comes out as itself
    // (the clip's poses only: half, sad and the glances are printed above, celebrate never plays them)
    const mine = calMs.filter((c) => CLIP_POSES.includes(c.name) || c.name === 'shut' || c.name === 'wink');
    const self = mine.map((c) => ({ c, got: classify(c.m.eyes, c.z, templates.filter((t) => t.vec !== c.vec)) }));
    const wrong = self.filter((x) => x.got.mood !== x.c.name);
    check(`the calibration: all ${calMs.length} forced pose samples (${Object.keys(MOOD_NAMES).length} moods x 2) were shot, and each of the ${mine.length} of the clip's poses reads as itself against the others`,
      calMs.length === Object.keys(MOOD_NAMES).length * 2 && wrong.length === 0, wrong.length ? wrong.map((x) => `${x.c.name} read ${x.got.mood}${x.got.d1 !== null ? ` (${x.got.nearest} ${x.got.d1.toFixed(2)} / ${x.got.d2.toFixed(2)})` : ''}`).join(', ') : `${mine.length} of ${mine.length}`);
  }

  console.log(`\n${C.c}D. The moods${C.x}`);
  for (const v of MOODS) {
    const r = a.longest(v);
    check(`${v}: visibly its own shape for 150 ms or more`, !!r && r.n >= MIN_SAMPLES, r ? `${r.n} samples in a row, ${r0(r.from)}-${r0(r.to)} ms` : 'never seen');
  }
  const order = a.moods.filter((r) => r.v !== 'between' && r.n >= 2).map((r) => r.v).filter((v, i, l) => v !== l[i - 1]).join(' > ');
  check('the sequence: wide, determined, happy, wide, shut (impact), happy, wink, proud', /wide > determined > happy > wide > shut > happy > wink > proud/.test(order), order);
  if (!NO_CONTROL && !RIV_FILE) {
    // CONTROL for the pose-matched reading: the same clip with his eyes held on the rest pose (mood 1) throughout
    const flatRun = await capture({ label: 'flat', initMood: 1 });
    if (FRAMES_DIR) await dump(FRAMES_DIR, flatRun);
    const flat = await analyse(flatRun, templates);
    const flatRead = MOODS.filter((v) => { const r = flat.longest(v); return !!r && r.n >= MIN_SAMPLES; });
    const flatOrder = flat.moods.filter((r) => r.v !== 'between' && r.n >= 2).map((r) => r.v).filter((v, i, l) => v !== l[i - 1]).join(' > ');
    console.log(`  ${C.d}eyes held on the rest pose: ${flat.moods.filter((r) => r.v !== 'between').map((r) => `${r.v} ${r0(r.from)}-${r0(r.to)}`).join(', ')}${C.x}`);
    check('CONTROL: his eyes held on the rest pose through the clip FAIL the mood checks (fewer than 5 moods read for 150 ms)', flatRead.length < MOODS.length, `read: ${flatRead.join(', ') || 'none'}`);
    check('CONTROL: and FAIL the sequence', !/wide > determined > happy > wide > shut > happy > wink > proud/.test(flatOrder), flatOrder || 'none');
  }

  console.log(`\n${C.c}E. The hero hold and the wink${C.x}`);
  const hold = a.hero ? a.hero.to - a.hero.from : 0;
  check('the hero pose (on the floor, arm up) is held 700-900 ms', !!a.hero && hold >= 700 && hold <= 900, a.hero ? `${r0(a.hero.from)}-${r0(a.hero.to)} ms = ${r0(hold)} ms` : 'not found');
  const wink = a.hero ? a.longest('wink', a.hero.from, a.hero.to) : null;
  check('the wink plays inside that hold, start to finish', !!wink && !!a.hero && wink.from >= a.hero.from + 50 && wink.to <= a.hero.to - 50 && wink.n >= MIN_SAMPLES,
    wink ? `wink ${r0(wink.from)}-${r0(wink.to)} ms, hold ${r0(a.hero.from)}-${r0(a.hero.to)} ms` : 'no wink in the hold');
  if (!NO_CONTROL && !RIV_FILE) {
    // CONTROL for the hold's floor (the settled stance, FLOOR_TOL): the same clip with him lifted 40 px off his floor from 2000 ms on,
    // in the middle of the hold. A hero pose cut short that way must FAIL the 700-900 ms check.
    let lifted = false;
    const cutRun = await capture({ label: 'cut', onFrame: async (f, page) => { if (!lifted && f.t >= 2000) { lifted = true; await page.addStyleTag({ content: '[data-testid="win-summary-camera"] { translate: 0 -40px; }' }); } } });
    if (FRAMES_DIR) await dump(FRAMES_DIR, cutRun);
    const cut = await analyse(cutRun, templates);
    const cutHold = cut.hero ? cut.hero.to - cut.hero.from : 0;
    check('CONTROL: lifted off his floor from 2000 ms (the hold cut short), the hero pose FAILS the 700-900 ms check', !(cut.hero && cutHold >= 700 && cutHold <= 900), cut.hero ? `${r0(cut.hero.from)}-${r0(cut.hero.to)} ms = ${r0(cutHold)} ms` : 'not found');
  }
  {
    // CONTROL for the head-based arm line (used only on frames where no eye is found): on the frames WITH eyes it must call the arm
    // up or down exactly as the eye-based line does (on the floor, where the hold is read: in the air the eye blob can be a stray), and it must read the arm down once he drops it (2550 ms on)
    const both = a.ms.filter((m) => m.t >= 1300 && m.eyed && m.armHead !== null && m.soles !== null && m.soles >= a.floor - FLOOR_TOL);
    const disagree = both.filter((m) => (m.armUp >= 60) !== (m.armHead >= 60));
    const late = a.ms.filter((m) => m.t >= 2550 && m.armHead !== null);
    const lateUp = late.filter((m) => m.armHead >= 60);
    check('CONTROL: the head-based arm line agrees with the eye-based one (up/down) on every frame with eyes, and reads the dropped arm as down',
      both.length >= 10 && disagree.length <= 1 && late.length >= 4 && lateUp.length === 0,
      `${both.length} frames compared, ${disagree.length} disagree${disagree.length ? ` (${disagree.map((m) => `${r0(m.t)} ms ${r0(m.armUp)}/${r0(m.armHead)}`).join(', ')})` : ''}; after 2550 ms ${late.length} frames, ${lateUp.length} read up`);
  }

  // ── the confetti, on the real clock (its worker does not follow the stepped one) ──
  console.log(`\n${C.c}F. Particles${C.x}`);
  const eyeBoxes = a.ms.filter((m) => m.eyes.region).map((m) => ({ t: m.t, ...m.eyes.region }));
  const conf = await confettiRun(eyeBoxes);
  const pace = await confettiRun(eyeBoxes, false);
  console.log(`  ${C.d}frames on the real clock, celebrate to 3 s: ${pace.frames}, gap p95 ${r1(pace.gapP95)} ms, longest ${r1(pace.gapMax)} ms; longest before celebrate ${r1(pace.openGap)} ms${C.x}`);
  check('confetti was fired and seen', conf.seen > 0, `${conf.samples} samples, ${conf.seen} with confetti on screen`);
  check('no confetti piece ever comes within 8 px of the eye region', conf.seen > 0 && conf.hits === 0, `${conf.hits} samples with a piece there; closest ${r0(conf.closest)} px`);
  const winkAt = a.longest('wink')?.from ?? null;
  check('the confetti is gone 200 ms or more before the wink (its frames follow the machine, so the time moves a little)', conf.seen > 0 && winkAt !== null && conf.lastSeen <= winkAt - 200, `last piece at ${r0(conf.lastSeen)} ms, wink from ${r0(winkAt)} ms`);
  // the wall-clock end (lead, 2026-12-19): the pieces live a number of frames, so a slow device stretches them in ms;
  // the shot is ended by 1750 ms whatever the frame rate. A slow phone, a 4x-throttled CPU here, must pass too, and the
  // same shot without its end must fail there (or the check could not see the drift).
  if (!REPLAY) {
    const slow = await confettiRun(eyeBoxes, true, 3, null, { throttle: 4 });
    const slowRaw = await confettiRun(eyeBoxes, true, 3, null, { throttle: 4, noCap: true });
    const rawFull = await confettiRun(eyeBoxes, true, 3, null, { noCap: true });
    console.log(`  ${C.d}without the end: last piece at ${r0(rawFull.lastSeen)} ms at full speed (${rawFull.samples} frames read), ${r0(slowRaw.lastSeen)} ms on the 4x clock (${slowRaw.samples}); with it: ${r0(conf.lastSeen)} ms (${conf.samples}) and ${r0(slow.lastSeen)} ms (${slow.samples})${C.x}`);
    check('the 4x clock is really slower (fewer frames read than at full speed)', slowRaw.samples > 0 && slowRaw.samples < rawFull.samples * 0.7,
      `${slowRaw.samples} frames on the 4x clock, ${rawFull.samples} at full speed`);
    const gone = (r) => r.seen > 0 && winkAt !== null && r.lastSeen <= Math.min(winkAt - 200, 1750 + 50);
    check('with its wall-clock end the confetti is gone by 1750 ms (one frame of slack) and 200 ms before the wink, at full speed and on a 4x-throttled CPU',
      gone(conf) && gone(slow), `full speed ${r0(conf.lastSeen)} ms, 4x ${r0(slow.lastSeen)} ms, wink from ${r0(winkAt)} ms`);
    check('the same pieces at full speed: as many shots seen with and without the end (the end only cuts the tail)', rawFull.seen > 0 && conf.seen > 0 && Math.abs(rawFull.seen - conf.seen) <= Math.max(3, rawFull.seen * 0.25),
      `${conf.seen} frames with confetti with the end, ${rawFull.seen} without`);
    check('CONTROL: without the end, the 4x-throttled CPU leaves confetti falling into the wink (FAILS the 200 ms check)', slowRaw.seen > 0 && winkAt !== null && slowRaw.lastSeen > winkAt - 200,
      `last piece at ${r0(slowRaw.lastSeen)} ms, wink from ${r0(winkAt)} ms`);
  }

  // ── CONTROL: the rig as it was ──
  let old = null;
  if (!NO_CONTROL && !RIV_FILE) {
    console.log(`\n${C.c}G. CONTROL: the same run with the rig before this change (${OLD_COMMIT}: the small eye images)${C.x}`);
    rivBytes = execFileSync('git', ['show', `${OLD_COMMIT}:public/animations/fitty_rig.riv`], { maxBuffer: 64 * 1024 * 1024 });
    const servedFrom = rivServed.length;
    const oldRun = await capture({ label: 'old' });
    const servedOld = rivServed.slice(servedFrom);
    check(`CONTROL: the old rig really reached the summary (the page fetched ${SUMMARY_RIG}.riv and got the swapped bytes)`, servedOld.some((x) => x.swapped),
      servedOld.map((x) => `${x.path}${x.swapped ? ' (swapped)' : ''}`).join(', ') || 'no rig fetched');
    const oldPace = await confettiRun(eyeBoxes, false);
    console.log(`  ${C.d}old rig, frames on the real clock: ${oldPace.frames}, gap p95 ${r1(oldPace.gapP95)} ms, longest ${r1(oldPace.gapMax)} ms; longest before celebrate ${r1(oldPace.openGap)} ms${C.x}`);
    rivBytes = null;
    if (FRAMES_DIR) await dump(FRAMES_DIR, oldRun);
    old = await analyse(oldRun, templates);
    report(old);
    check('CONTROL: the old rig played', old.kind === 'rive' && old.ms.length >= 50, `${old.ms.length} frames`);
    const oldLime = old.ms.filter((m) => m.t >= 50 && m.t <= 150 && m.lime).map((m) => m.lime.h);
    console.log(`  ${C.d}old rig: body ${r1(Math.min(...old.bodyPct))}-${r1(Math.max(...old.bodyPct))}% of the viewport; its eyes are not lens light, so by a looser test (any emissive light in the lower head) they are ${oldLime.length ? r1(Math.max(...oldLime)) : 'not found'} CSS px high at rest${C.x}`);
    old.limeRest = oldLime.length ? Math.max(...oldLime) : null;
    check('CONTROL: by that looser test the old eyes are found, and are under 24 px', old.limeRest !== null && old.limeRest < 24, `${r1(old.limeRest)} px`);
    // (not asserted since the A3 floor of 2026-12-15: at 6 px the old visor eyes, 15.7 px by the loose test above, are over it as well;
    // the control that guards the 6 px floor is G2, the new rig drawn at 40%)
    console.log(`  ${C.d}old eyes by the lens test: ${r1(old.rest)} px at rest, ${r1(old.holdMax)} px tallest in the hold (printed, not asserted)${C.x}`);
    const oldMoods = MOODS.filter((v) => { const r = old.longest(v); return !!r && r.n >= MIN_SAMPLES; });
    check('CONTROL: the old eyes FAIL the mood checks (fewer than 5 moods read)', oldMoods.length < MOODS.length, `read: ${oldMoods.join(', ') || 'none'}`);
    const oldWink = old.hero ? old.longest('wink', old.hero.from, old.hero.to) : null;
    check('CONTROL: the old wink FAILS the in-hold check', !(oldWink && old.hero && oldWink.from >= old.hero.from + 50 && oldWink.to <= old.hero.to - 50 && oldWink.n >= MIN_SAMPLES), oldWink ? `wink ${r0(oldWink.from)}-${r0(oldWink.to)}` : 'no wink read in the hold');
    console.log(`\n${C.c}G2. CONTROL: the NEW rig drawn at 40% (a 3 px eye: it must fail the ${EYE_H_MIN} px floor)${C.x}`);
    const smallRun = await capture({ label: 'small', shrink: 0.4 });
    if (FRAMES_DIR) await dump(FRAMES_DIR, smallRun);
    const small = await analyse(smallRun, templates);
    report(small);
    check('CONTROL: the shrunk eyes are about 3 px or not found at all', small.rest === null || small.rest <= 4, `at rest ${r1(small.rest)} px`);
    check(`CONTROL: the shrunk (3 px) eyes FAIL the ${EYE_H_MIN} px check`, !(small.rest !== null && small.rest >= EYE_H_MIN) && !(small.openMin !== null && small.openMin >= EYE_H_MIN), `at rest ${r1(small.rest)} px`);
    check('CONTROL: the shrunk body FAILS the 45-50% check', small.bodyPct.length > 0 && Math.max(...small.bodyPct) < 45, `${r1(Math.min(...small.bodyPct))}-${r1(Math.max(...small.bodyPct))}%`);
    // CONTROLS for the room checks: the same Fitty dropped 100 px, onto the title; and the cards pulled up under his eyes
    const lowRun = await capture({ label: 'low', css: '[data-testid="win-summary-camera"] { translate: 0 100px; }' });
    if (FRAMES_DIR) await dump(FRAMES_DIR, lowRun);
    const low = await analyse(lowRun, templates);
    report(low);
    check('CONTROL: Fitty dropped onto the title FAILS the 24 px soles-to-title check', low.titleTop - low.solesMax < 24, `soles at ${r0(low.solesMax)}, title at ${r0(low.titleTop)}`);
    const crowdRun = await capture({ label: 'crowd', css: '[data-testid="win-summary-cards"] { translate: 0 -475px; }' });
    if (FRAMES_DIR) await dump(FRAMES_DIR, crowdRun);
    const crowd = await analyse(crowdRun, templates);
    check('CONTROL: the totals pulled up to his eyes are measured, and FAIL the eyes-to-totals check', crowd.eyeToTotals.length === 3 && crowd.eyeToTotals.some((d) => d !== null && d < 24), `totals ${crowd.eyeToTotals.map((d) => r0(d)).join(' / ')} px`);
    console.log(`\n${C.c}H. Bloom, against that rig${C.x}`);
    check('his haze (aura, core bloom, ribbon glow) is no brighter than before, over the clip [PENDING FINAL PHONE FPS: red until the final rig\'s phone check; lead 2026-12-18: rebase to it only at 55 fps or more with no pops]', a.hazeMean <= old.hazeMean * 1.02, `now ${r0(a.hazeMean)}, before ${r0(old.hazeMean)} (${r0((a.hazeMean / old.hazeMean - 1) * 100)}%)`);
    // the same 800 ms of the clip in both runs (the old rig's hold cannot be found from its eyes)
    const oldHold = a.hero ? old.ms.filter((m) => m.t >= a.hero.from && m.t <= a.hero.to) : [];
    const oldHazeHold = oldHold.length ? oldHold.reduce((n, m) => n + m.haze / oldHold.length, 0) : null;
    // The lenses must not cost frames (two real-clock runs: run this proof on a quiet machine, a busy one moves both): with a clip on each lid (4 more clips) this read 85 frames against 303.
    check('he draws as many frames as before on the real clock (the new eyes cost no frame rate): 85% or more of the old rig\'s [PENDING FINAL PHONE FPS]', pace.frames >= oldPace.frames * 0.85, `now ${pace.frames} frames (gap p95 ${r1(pace.gapP95)} ms), before ${oldPace.frames} (gap p95 ${r1(oldPace.gapP95)} ms), celebrate to 3 s`);
    check('nor in the hero hold', a.hazeHold !== null && oldHazeHold !== null && a.hazeHold <= oldHazeHold * 1.02, `now ${r0(a.hazeHold)}, before ${r0(oldHazeHold)} (${oldHazeHold ? r0((a.hazeHold / oldHazeHold - 1) * 100) : 'none'}%)`);
  }
  // ── every streak tier: the lenses stay white-hot, whatever the body's tint ──
  // The tier tint used to be a CSS filter over his whole canvas, which dimmed the lenses with the body (3.8:1 on the
  // red tier). Now, on a tinted tier, the rig draws its lens cores in a key colour and the summary's SVG filter lights
  // them after the tint. Day 1-6 has no tint and no filter: the rig's own white lenses.
  if (!NO_CONTROL && !RIV_FILE) {
    console.log(`\n${C.c}I. The lenses on every streak tier (Day 7: red, Day 14: cyan, Day 30: gold)${C.x}`);
    const rigFilters = Object.fromEntries([...readFileSync(resolve('src/components/fitty/fittyTier.ts'), 'utf8').split('const RIG_FILTER')[1].split('};')[0].matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[1], m[2]]));
    const ref = (x) => { const m = x.ms[0]; return m?.eyes.L && m?.eyes.R ? { L: m.eyes.L, R: m.eyes.R, region: m.eyes.region } : null; };
    const at50 = (r) => r.frames[0];
    const spark = ref(a);
    const sparkPatch = spark ? await patchContrast(at50(run).png, spark) : null;
    check('Day 1-6 (lime): the lens is 7:1 or more against the visor around it', !!sparkPatch && sparkPatch.contrast >= 7, sparkPatch ? `${r1(sparkPatch.contrast)}:1, lens rgb ${sparkPatch.rgb.join(',')}` : 'eyes not found');
    for (const [tier, streak] of [['blaze', 7], ['frost', 14], ['legend', 30]]) {
      const tRun = await capture({ label: tier, streak });
      if (FRAMES_DIR) await dump(FRAMES_DIR, tRun);
      const t = await analyse(tRun, templates);
      report(t);
      const box = ref(t);
      const patch = box ? await patchContrast(at50(tRun).png, box) : null;
      check(`${tier} (streak ${streak}): the white lens core alone is ${EYE_H_MIN} CSS px or more, at rest and in every open-eyed frame`, t.rest !== null && t.rest >= EYE_H_MIN && t.openMin !== null && t.openMin >= EYE_H_MIN, `at rest ${r1(t.rest)} px, smallest open-eyed ${r1(t.openMin)} px`);
      check(`${tier}: the lens is 7:1 or more against the visor around it`, !!patch && patch.contrast >= 7, patch ? `${r1(patch.contrast)}:1, lens rgb ${patch.rgb.join(',')}` : 'eyes not found');
      check(`${tier}: the lens is white-hot (every channel 235 or more), not a tinted grey`, !!patch && Math.min(...patch.rgb) >= 235, patch ? `lens rgb ${patch.rgb.join(',')}` : 'eyes not found');
      check(`${tier}: and 7:1 or more against everything in the eye box (visor, rim, lids), in every frame of the clip`, t.contrastMin !== null && t.contrastMin >= 7, `lowest ${r1(t.contrastMin)}:1`);
      const read = MOODS.filter((v) => { const r = t.longest(v); return !!r && r.n >= MIN_SAMPLES; });
      check(`${tier}: all five moods read for 150 ms or more`, read.length === MOODS.length, `read: ${read.join(', ') || 'none'}`);
      const wink = t.longest('wink');
      check(`${tier}: the wink is inside the hero hold's window`, !!wink && !!a.hero && wink.from >= a.hero.from + 50 && wink.to <= a.hero.to - 50, wink ? `wink ${r0(wink.from)}-${r0(wink.to)} ms` : 'no wink');
      // CONTROL: the version before this change. The rig of b9dce51 (lime-white lens cores) under the tier's CSS filter
      // on the whole canvas, read at the same place in the same frame.
      rivBytes = execFileSync('git', ['show', `${FILTERED_COMMIT}:public/animations/fitty_rig.riv`], { maxBuffer: 64 * 1024 * 1024 });
      const cRun = await capture({ label: `${tier}_filtered`, streak, css: `[data-testid="win-summary-camera"] > * { filter: ${rigFilters[tier]} !important; }` });
      rivBytes = null;
      if (FRAMES_DIR) await dump(FRAMES_DIR, cRun);
      const cPatch = box ? await patchContrast(at50(cRun).png, box) : null;
      // (the gold tier's filter has no brightness cut, so its filtered lens already passed: it is printed, not asserted)
      if (tier === 'legend') console.log(`  ${C.d}legend, filtered version: ${cPatch ? r1(cPatch.contrast) : 'none'}:1, lens rgb ${cPatch ? cPatch.rgb.join(',') : 'none'}${C.x}`);
      // (at 47% of the screen the teal tier's filtered lens is 7.1:1, so the control asks for both: 7:1 AND white-hot)
      else check(`CONTROL ${tier}: the filtered version (lens under the whole-canvas tier filter) FAILS 7:1-and-white-hot`, !!cPatch && cPatch.contrast > 1.5 && (cPatch.contrast < 7 || Math.min(...cPatch.rgb) < 235), cPatch ? `${r1(cPatch.contrast)}:1, lens rgb ${cPatch.rgb.join(',')}` : 'not read');
      tiers[tier] = { frames: t.ms.map((m) => ({ t: m.t, mood: m.mood, h: m.eyes.region?.h ?? null, L: m.eyes.L?.h ?? null, R: m.eyes.R?.h ?? null })), rest: t.rest, openMin: t.openMin, contrast: patch?.contrast ?? null, lens: patch?.rgb ?? null, contrastMin: t.contrastMin, filtered: cPatch?.contrast ?? null, filteredLens: cPatch?.rgb ?? null };
    }
    tiers.spark = { rest: a.rest, openMin: a.openMin, contrast: sparkPatch?.contrast ?? null, lens: sparkPatch?.rgb ?? null, contrastMin: a.contrastMin };
    // the filter's cost, where Codex watches (the red tier): the SVG filter against the CSS filter it replaces
    const svgPace = await confettiRun(eyeBoxes, false, 7);
    const cssPace = await confettiRun(eyeBoxes, false, 7, `[data-testid="win-summary-camera"] > * { filter: ${rigFilters.blaze} !important; }`);
    check('the lens filter costs no frame rate on the red tier: 85% or more of the frames the CSS tier filter drew', svgPace.frames >= cssPace.frames * 0.85, `SVG filter ${svgPace.frames} frames (gap p95 ${r1(svgPace.gapP95)} ms), CSS filter ${cssPace.frames} (gap p95 ${r1(cssPace.gapP95)} ms), celebrate to 3 s`);
  }
  if (JSON_OUT) {
    const pack = (x) => x && ({ limeRest: x.limeRest ?? null, bodyPct: [Math.min(...x.bodyPct), Math.max(...x.bodyPct)], rest: x.rest, openMin: x.openMin, holdMax: x.holdMax, contrastMin: x.contrastMin, hero: x.hero, hazeMean: x.hazeMean, hazeHold: x.hazeHold,
      moods: x.moods, lit: Object.fromEntries(['normal', ...MOODS].map((v) => [v, x.lit(v)])), frames: x.ms.map((m) => ({ t: m.t, mood: m.mood, region: m.eyes.region, L: m.eyes.L, R: m.eyes.R, body: m.body, soles: m.soles, headTop: m.headTop, armUp: m.armUp, armHead: m.armHead, haze: m.haze, contrast: m.eyes.contrast, mood: m.mood, moodD: m.moodD, z: m.z, groundLum: m.eyes.groundLum, titleTop: m.s.title?.top ?? null, canvasBottom: m.s.canvas?.bottom ?? null, airborne: m.s.airborne, cam: m.s.cam })), floor: x.floor });
    writeFileSync(resolve(JSON_OUT), JSON.stringify({ now: pack(a), before: pack(old), confetti: conf, tiers }, null, 1));
  }
  console.log(`\n${failCount ? C.r : C.g}${C.b}${passCount}/${passCount + failCount} passed${C.x}`);
};

/**
 * The confetti on the real clock: its canvas is read back every animation frame while the clip plays.
 * `eyeBoxes` are the eye regions the stepped run measured, by time.
 */
async function confettiRun(eyeBoxes, probeOn = true, streak = 3, css = null, { throttle = 1, noCap = false } = {}) {
  if (REPLAY) return { samples: 0, seen: 0, hits: 0, lastSeen: -1, closest: 1e9, frames: 0, gapP95: null, gapMax: null, openGap: 0 };
  const ctx = await (await pacer()).newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  // the control: the summary's confetti without its wall-clock end (confettiWorker, dev only)
  if (noCap) await page.addInitScript(() => { window.__confettiNoCap = true; });
  // A throttled CPU does not slow a worker's frames (the shipping cannon draws in one, and its pieces lasted 1527 ms
  // unthrottled vs 1641 ms at 4x, no stretch). The slow-clock runs therefore draw the same shot on the main thread
  // (confettiWorker's dev probe cannon, the same canvas-confetti options on the same layer), which the throttle slows,
  // as a slow phone slows both.
  if (throttle > 1) await page.addInitScript(() => { window.__fxProbe = () => {}; });
  await page.goto(`${base}/fe-harness.html?streak=${streak}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  if (css) await page.addStyleTag({ content: css });
  await sleep(4500);
  // a slow device: the CPU throttled once the page is up, so the clip and its confetti run on the slow clock
  if (throttle > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await page.evaluate(({ boxes, probeOn }) => {
    window.__conf = { samples: 0, seen: 0, hits: 0, lastSeen: -1, closest: 1e9, gaps: [], openGap: 0 };
    let last = performance.now();
    const probe = document.createElement('canvas'); probe.width = 180; probe.height = 395; // half CSS size
    const g = probe.getContext('2d', { willReadFrequently: true });
    const tick = () => {
      requestAnimationFrame(tick);
      const nowT = performance.now(); const gap = nowT - last; last = nowT;
      const box = document.querySelector('[data-testid="win-summary-fitty"]');
      const at = Number(box?.getAttribute('data-celebrate-at') || NaN);
      const cv = [...document.querySelectorAll('body > canvas')].find((c) => c.style.zIndex === '170');
      if (!Number.isFinite(at)) { if (gap > window.__conf.openGap) window.__conf.openGap = gap; return; }
      const t = performance.now() - at;
      if (t > 3000) return;
      window.__conf.gaps.push(gap);
      if (!cv || !probeOn) return;
      g.clearRect(0, 0, 180, 395);
      try { g.drawImage(cv, 0, 0, 180, 395); } catch { return; }
      const d = g.getImageData(0, 0, 180, 395).data;
      const eye = boxes.reduce((best, b) => (Math.abs(b.t - t) < Math.abs(best.t - t) ? b : best), boxes[0]);
      // a piece is seen through its layer's opacity (the confetti's wall-clock end fades the whole layer out)
      const op = Number(getComputedStyle(cv).opacity);
      const cut = 40 / Math.max(op, 1e-3);
      let any = false, hit = false;
      for (let y = 0; y < 395; y += 1) for (let x = 0; x < 180; x += 1) {
        if (d[(y * 180 + x) * 4 + 3] < cut) continue;
        any = true;
        const px = x * 2, py = y * 2;
        const dx = Math.max(eye.left - px, 0, px - eye.right), dy = Math.max(eye.top - py, 0, py - eye.bottom);
        const dist = Math.hypot(dx, dy);
        if (dist < window.__conf.closest) window.__conf.closest = dist;
        if (dist < 8) hit = true;
      }
      window.__conf.samples += 1;
      if (any) { window.__conf.seen += 1; window.__conf.lastSeen = t; }
      if (hit) window.__conf.hits += 1;
    };
    requestAnimationFrame(tick);
    window.__win();
  }, { boxes: eyeBoxes, probeOn });
  await page.waitForFunction(() => { const b = document.querySelector('[data-testid="win-summary-fitty"]'); const at = Number(b?.getAttribute('data-celebrate-at') || NaN); return Number.isFinite(at) && performance.now() - at > 3000; }, null, { timeout: 60000 }).catch(() => {});
  const out = await page.evaluate(() => window.__conf);
  await ctx.close();
  const g = out.gaps.slice(1).sort((x, y) => x - y);
  return { ...out, gaps: undefined, frames: g.length, gapP95: g.length ? g[Math.floor(g.length * 0.95)] : null, gapMax: g.length ? g[g.length - 1] : null };
}

try { await main(); } finally { await browser?.close(); await paceBrowser?.close(); await vite?.close(); }
process.exit(failCount ? 1 : 0);
