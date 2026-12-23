#!/usr/bin/env node
// Fitty's face on the summary beat: are his eyes a real emotional signal at phone size?
//
// Codex (2026-12-14, 8.5/10): "the visor eyes are tiny against the torso at phone scale, so the
// claimed eye moods/wink are not a strong emotional signal". Its numbers, which this proof holds:
//   - his body stands at 45-50% of the viewport's height (owner 2026-12-14: "make him bigger"; Codex's first band was 32-38%)
//   - the face's high-contrast eye region is at least EYE_H_MIN (6) CSS px high (24 before the 2026-12-15 A3 face), clear of bloom and particles
//   - each expression is visibly distinct for at least 150 ms, and both eyes always show the same one
//   - the hero pose is held 700-900 ms, and he is happy through all of it (until 2026-12-22 a wink played in it)
//   - 24 px between him and the reward totals and the button
//   - bloom: no brighter than the rig before this change (the -30% of round 6 is kept)
//   - Codex r11: the lenses 7:1 or more against the visor on EVERY streak tier (lime, red, cyan, gold), with the
//     eye size kept. CONTROL: the version whose lenses went under the whole-canvas tier filter (b9dce51) fails it.
//   - and the new eyes cost no frame rate (frames drawn on the real clock, against the old rig)
//
// How: the REAL win flow (FittyVictoryWatcher > FittyVictoryStage > SummaryScreen, the real
// fitty_live.riv) runs in headless Chrome at 360 x 790, device pixel ratio 3, on a stepped clock
// (Playwright's page.clock): the page is moved on 50 ms at a time and a screenshot is taken at each
// step, so the samples are exactly 50 ms apart whatever the machine's speed. Time 0 is the frame
// the app fires the rig's `celebrate` (data-celebrate-at on the summary's Fitty box).
// Everything is measured from the screenshots' pixels, never from a data attribute:
//   - "eye pixels": blobs of his lens paint (LENS_PAINT), a level pair an eye's spacing apart
//   - an eye's expression: its lit shape against the rig's own forced poses (D0), each eye read by itself
//
// 2026-12-22 (the owner's bigger eyes, rigs 400fcad7 and combo5, and the close-up on his face after the hero landing): round surprised eyes and
// happy arches; no wink and no proud half lids in the win. A held frame is one the rig's KEYS hold (HOLDS), so a bad frame cannot drop
// out of the count, and a missing lens fails. His size, soles and hero hold are read with the close-up off (NO_FACE_BEAT); the
// close-up has its own checks (B2).
//
// CONTROLS (section G): the rig before those eyes (5ba2999), read against the shipped rig's poses; his eyes held on the rest pose; one
// lens painted out; a round eye beside an arch; dimmed lenses; a hazed visor; the rig at 40%; the close-up framed wrong. Each must fail its check.
//
//   node scripts/fitty-eyes-proof.mjs [--parts clip,controls,confetti,tiers] [--no-control] [--frames <dir>] [--replay <dir>]
//        [--riv <file>] [--json <file>] [--vw 412 --vh 915]
//   Fast while working on the eyes: --parts clip (4 captures side by side). --replay reads a --frames run again without a browser.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
// The file the summary plays: read from the app (CELEBRATION_RIG), never assumed. Since 6c41d34 (owner 2026-12-16: "Only use
// the new one in the celebration") it is fitty_live.riv; this proof used to swap fitty_rig.riv, which the summary no longer
// loads, so every control below that serves another rig (G, H, I's filtered version) measured the shipped rig twice.
const SUMMARY_RIG = /CELEBRATION_RIG = '(\w+)'/.exec(readFileSync(resolve('src/components/fitty/FittyRigLook.tsx'), 'utf8'))?.[1];
if (!SUMMARY_RIG) throw new Error('CELEBRATION_RIG not found in src/components/fitty/FittyRigLook.tsx');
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
 * The face beat is a CSS transition since 2026-12-22 (the phone's compositor runs it), and a CSS transition runs on the browser's own clock,
 * which the stepped one does not move. So on every frame of the page's (stepped) clock, each running transition is held and set to the time that has
 * passed on that clock since it was first seen. Only the clock is changed: its length, its ease and its end stay the app's own (B2 checks them).
 */
const DRIVE_TRANSITIONS = () => {
  const began = new WeakMap();
  const step = () => {
    requestAnimationFrame(step);
    const now = performance.now();
    for (const a of document.getAnimations()) {
      if (!(a instanceof CSSTransition)) continue;
      if (!began.has(a)) { began.set(a, now); a.pause(); }
      const end = Number(a.effect.getComputedTiming().endTime), t = now - began.get(a);
      if (t >= end) a.finish(); else a.currentTime = t;
    }
  };
  requestAnimationFrame(step);
};
/** The face beat off (WinScreens, 2026-12-22: the camera's 1.85x move in on his head): the same clip on the standing camera. */
const NO_FACE_BEAT = '[data-testid="win-summary-face"] { transform: none !important; } div:has(> [data-testid="win-summary-face"]) { clip-path: none !important; } [data-testid="win-summary-face"] + [aria-hidden] { opacity: 0 !important; }';
/**
 * One capture of the summary beat.
 * @returns frames [{ t, png }] every 50 ms from just before `celebrate` until the summary leaves, and the page's geometry.
 */
const capture = async ({ label, streak = STREAK, until = 3000, clock = true, onFrame = null, shrink = null, css = null, initMood = null, plan = null, rig = null, faceBeat = true, fine = null }) => {
  // --replay <dir>: the frames a --frames run saved (analysis work without a browser)
  if (REPLAY) {
    const st = join(REPLAY, `${label}_states.json`);
    const saved = JSON.parse(readFileSync(st, 'utf8'));
    return { label, errors: saved.errors ?? [], swapped: saved.swapped, left: saved.left ?? null, stamp: saved.stamp, frames: saved.frames.map((f) => ({ ...f, png: readFileSync(join(REPLAY, f.file)) })) };
  }
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  // another rig in place of the summary's own file: per page, so captures can run side by side
  let swapped = 0;
  if (rig) await page.route(`**/animations/${SUMMARY_RIG}.riv*`, (r) => { swapped += 1; return r.fulfill({ body: rig, contentType: 'application/octet-stream', headers: { 'Cache-Control': 'no-store' } }); });
  if (initMood !== null) await ctx.addInitScript((m) => { window.__feMood = m; }, initMood);
  if (plan) await ctx.addInitScript(() => { window.__feHoldCat = true; });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  // Motion hands opacity fades to the Web Animations API, which runs on the compositor's real clock,
  // not the stepped one: without it Motion animates them in script, on the page's (stepped) clock.
  if (clock) await ctx.addInitScript(() => { try { delete Element.prototype.animate; } catch { /* keep */ } });
  if (clock) await ctx.addInitScript(DRIVE_TRANSITIONS);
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
  if (!faceBeat) await page.addStyleTag({ content: NO_FACE_BEAT });
  if (shrink) await page.addStyleTag({ content: `[data-testid="win-summary-fitty"] canvas { scale: ${shrink}; transform-origin: 50% 100%; }` });
  // from here the page's clock only moves when the proof moves it
  if (clock) await page.clock.pauseAt(new Date('2026-12-14T10:05:00'));
  // the watcher warms the rig, its player and the wasm 3 s in
  await tick(3200); await sleep(1500);
  await page.evaluate(() => window.__win());
  await pump(() => document.querySelector('[data-testid="fitty-victory"]')?.getAttribute('data-step') === 'summary', 'the summary');
  await pump(() => !!document.querySelector('[data-testid="win-summary-fitty"]')?.getAttribute('data-celebrate-at')
    , 'the rig to fire celebrate');
  // lossless PNG at zlib's fast setting; the same pixels as page.screenshot, checked on the first one
  const cdp = await ctx.newCDPSession(page);
  const snap = async () => Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })).data, 'base64');
  // the browser can hand back one 1x picture before the phone scale reaches it (seen 2026-12-23); the page clock is paused here, so asking again changes nothing
  { let m; for (let i = 0; i < 5; i += 1) { m = await sharp(await snap()).metadata(); if (m.width === VW * DPR && m.height === VH * DPR) break; await cdp.send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: DPR, mobile: true }); await sleep(200); } if (m.width !== VW * DPR || m.height !== VH * DPR) throw new Error(`${label}: the screenshot is ${m.width} x ${m.height}`); }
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
      nums: [...document.querySelectorAll('[data-testid="win-summary"] [data-total]')].map((e) => (e.closest('p') ?? e).textContent),
      cards: r(document.querySelector('[data-testid="win-summary-cards"]')),
      cta: cta ? { ...r(cta), opacity: Number(getComputedStyle(cta.closest('[style*="opacity"]') ?? cta).opacity) } : null,
    };
  });
  const frames = [];
  let left = null;
  // wait for the fire (two animation frames after the art is on screen)
  for (let i = 0; i < 400; i += 1) { const s = await state(); if (Number.isFinite(s.at)) break; await tick(4); await sleep(5); }
  if (plan) {
    // a scripted run (the calibration): `plan` moves the clock itself and takes the screenshots it wants
    const shoot = async (extra = {}) => { const s = await state(); if (s.step !== 'summary') throw new Error(`${label}: the summary left (step ${s.step})`); frames.push({ t: s.now - s.at, png: await snap(), s, ...extra }); };
    await plan({ page, tick, shoot, state });
    await ctx.close();
    return { label, frames, errors, swapped };
  }
  for (;;) {
    const s = await state();
    if (!Number.isFinite(s.at)) throw new Error(`${label}: the rig never fired celebrate (no data-celebrate-at)`);
    const t = s.now - s.at;
    if (s.step !== 'summary' || t > until) { if (s.step !== 'summary') left = t; break; }
    if (fine && t < fine.from - 0.5) { await tick(Math.min(STEP_MS, fine.from - t)); continue; }
    const png = await snap();
    const f = { t, png, s };
    frames.push(f);
    if (onFrame) await onFrame(f, page);
    await tick(fine ? fine.step : STEP_MS);
  }
  await ctx.close();
  return { label, frames, errors, swapped, left };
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
/**
 * His lens paint. The rig draws every lens (slanted, round and arch alike) in one flat light, E6FFD6 (rgb 230,255,214, 2026-12-22: 225-233,
 * 251-255, 209-218 measured over the clip; white on a tinted tier), and nothing else on his head has it: the forehead crest is 214-227,
 * 250, 177-204, the silver plates 218-226, 225-245, 220-245, the chest 250,255,115-160. So a blob is a lens by its median colour, not
 * by its shape: the old shape rule (1.3 times wider than high, for the leaf lenses of 2026-12-15) could not see a round eye or a
 * determined wedge, and it took his two boot lights for eyes at 1050 ms (6.0 x 3.0 px at y 469: the "5.0:1" of 2026-12-22).
 */
const LENS_PAINT = (r, g, b) => r >= 221 && g >= 248 && b >= 206;
/** The same light pixel by pixel, tighter: the crest's edge touches a round lens (the forced wide pose, 2026-12-22) and core light alone joins
 *  the two into one blob. All three cuts are read, and the pair of eyes that is largest and most alike wins. */
const isPaint = (r, g, b) => r >= 212 && g >= 240 && b >= 190;
const isPureLens = (r, g, b) => r >= 220 && g >= 248 && b >= 203;

/**
 * The two eyes in a frame, from its pixels: blobs of lens paint, level with each other and an eye's spacing apart. Returns
 * { L, R, region } in CSS px (L is the viewer's left), each eye with its box, lit area and outline; an eye that is not there is null.
 */
const findEyes = (img, s, z = 1, prev = null) => {
  const P = DPR;
  const top = 10 * P, bottom = Math.floor((s.title ? s.title.top - 4 : VH * 0.66) * P);
  const px = (x, y) => { const i = (y * img.w + x) * 4; return [img.d[i], img.d[i + 1], img.d[i + 2]]; };
  const paint = (b) => {
    const c = [[], [], []];
    for (let i = 0; i < b.px.length; i += 2) { const p = px(b.px[i], b.px[i + 1]); c[0].push(p[0]); c[1].push(p[1]); c[2].push(p[2]); }
    return c.map((v) => v.sort((m, n) => m - n)[v.length >> 1]);
  };
  // the sound button's icon is not him; specks under 1.5 px are nothing
  const lenses = (test) => {
    const raw = blobs(img, 0, top, img.w, bottom, test)
      .filter((b) => b.n / (P * P) >= 1.5 && !(b.x0 / P > VW - 60 && b.y1 / P < 60) && LENS_PAINT(...paint(b)));
    // A pupil can cut a lens in two (and a glint sits inside it): pieces of lens paint level with each other and up to 5 CSS px apart
    // (x the zoom) are one lens. The two eyes are 9 px or more apart.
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
    return raw.map((b) => ({ ...b, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, area: b.n / (P * P), bw: (b.x1 - b.x0) / P, bh: (b.y1 - b.y0) / P }))
      .filter((b) => b.area >= EYE_MIN_AREA * z * z && b.bw <= 26 * z && b.bh <= 26 * z);
  };
  const cuts = [lenses(isCore), lenses(isPaint), lenses(isPureLens)];
  const cand = cuts[0];
  if (globalThis.__feDebug) for (const c of cuts) console.log(`    [t ${globalThis.__feDebug}] z ${z.toFixed(2)}: ${c.map((b) => `(${(b.cx / P).toFixed(0)},${(b.cy / P).toFixed(0)} ${b.bw.toFixed(1)}x${b.bh.toFixed(1)} a${b.area.toFixed(0)})`).join(' ')}`);
  // the pair: level (he tilts his head up to 20 degrees), an eye's spacing apart; the largest and most alike
  let best = null;
  const alike = (m, n) => Math.min(m, n) / Math.max(m, n);
  for (const set of cuts) for (const a of set) for (const b of set) {
    if (a === b || a.cx >= b.cx) continue;
    const dx = (b.cx - a.cx) / P, dy = Math.abs(b.cy - a.cy) / P;
    if (dy > dx * 0.36 || dx < 18 * z || dx > 36 * z) continue;
    const n = (a.area + b.area) * (alike(a.bw, b.bw) * alike(a.bh, b.bh)) ** 2;
    if (!best || n > best.n) best = { a, b, n };
  }
  if (best) return finish(best.a, best.b);
  // both lenses a shade off their paint (a cross-fade): the same two blobs where they were in the frame before (8 px, a third of their
  // size either way), each still lit enough to be core light. They are his eyes, and their contrast is then measured as it is.
  if (prev?.L && prev?.R) {
    const was = (b, e) => { const w = (b.x1 - b.x0) / P, h = (b.y1 - b.y0) / P; return Math.hypot((b.x0 + b.x1) / 2 / P - (e.left + e.right) / 2, (b.y0 + b.y1) / 2 / P - (e.top + e.bottom) / 2) <= 8 * z && Math.abs(w - e.w) <= e.w / 3 && Math.abs(h - e.h) <= e.h / 3; };
    const lit = blobs(img, 0, top, img.w, bottom, isCore);
    const l = lit.find((b) => was(b, prev.L)), r = lit.find((b) => was(b, prev.R));
    if (l && r && l !== r) return finish(l, r);
  }
  // one lens only (a wink, or an eye that is missing): where an eye was in the frames just before
  if (prev) {
    const near = (b, e) => (e ? Math.hypot(b.cx / P - (e.left + e.right) / 2, b.cy / P - (e.top + e.bottom) / 2) : 1e9);
    const one = cand.filter((b) => Math.min(near(b, prev.L), near(b, prev.R)) <= 24 * z).sort((x, y) => y.area - x.area)[0];
    if (one) return near(one, prev.L) <= near(one, prev.R) ? finish(one, null) : finish(null, one);
  }
  return { L: null, R: null, region: null };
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
      left: lit.x0 / P, top: lit.y0 / P, right: lit.x1 / P, bottom: lit.y1 / P, w: (lit.x1 - lit.x0) / P, h: (lit.y1 - lit.y0) / P, coreH: h / P, area: b.n / (P * P), fill: b.n / (w * h),
      pupil: mid ? hole / mid : 0,
      // how far the top edge drops from a quarter in to three quarters in (px, + = lower on the right)
      topSlope: (at(colTop, 0.78) - at(colTop, 0.22)) / P,
      // how far the middle of the bottom edge sits above its two ends (px, + = an arch)
      arch: ((at(colBot, 0.12) + at(colBot, 0.88)) / 2 - at(colBot, 0.5)) / P,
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
  return { L, R, region: { ...region, w: region.right - region.left, h: region.bottom - region.top }, 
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

/** What a capture was taken of: the rig the summary plays and the screen's code. Saved with the frames, so frames of two versions are never mixed. */
const stampNow = () => [`public/animations/${SUMMARY_RIG}.riv`, 'src/components/fitty/WinScreens.tsx'].map((f) => createHash('sha256').update(readFileSync(resolve(f))).digest('hex').slice(0, 8)).join(' ');
const dump = async (dir, run) => {
  mkdirSync(dir, { recursive: true });
  const saved = [];
  for (const [i, f] of run.frames.entries()) {
    const file = `${run.label}_${String(Math.round(f.t)).padStart(5, '0')}${f.forced !== undefined ? `_m${f.forced}_${i}` : ''}.png`;
    writeFileSync(join(dir, file), f.png);
    const { png, ...rest } = f;
    saved.push({ ...rest, file });
  }
  writeFileSync(join(dir, `${run.label}_states.json`), JSON.stringify({ errors: run.errors, swapped: run.swapped, left: run.left ?? null, stamp: run.stamp, frames: saved }));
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
  // his head's box: its top; the lit span at the eye line (a gap of 8 px x the zoom ends it: the dark sockets are narrower; the screen's edge met before such a gap cuts him); and his chin,
  // 0.9 of the way below his eyes that the top of his head is above them (0.78 measured on the close-up, 2026-12-22)
  const er = eyes.region ?? (prev?.L && prev?.R ? { left: prev.L.left, right: prev.R.right, top: prev.L.top, bottom: prev.L.bottom } : null);
  let head = null;
  if (er && headTop !== null) {
    const ey = (er.top + er.bottom) / 2, row = Math.round(ey * P), gapMax = 8 * z * P;
    let xa = Math.round(er.left * P), xb = Math.round(er.right * P);
    for (let x = xa, dark = 0; x >= 0 && dark < gapMax; x -= 1) { if (litAt(x, row)) { xa = x; dark = 0; } else dark += 1; if (x === 0) xa = 0; }
    for (let x = xb, dark = 0; x < img.w && dark < gapMax; x += 1) { if (litAt(x, row)) { xb = x; dark = 0; } else dark += 1; if (x === img.w - 1) xb = x; }
    head = { top: headTop, left: xa / P, right: (xb + 1) / P, chin: ey + 0.9 * (ey - headTop) };
  }
  const armUp = eyes.region ? armAt(eyes.region.top, cx) : (armHead ?? 0);
  // haze: dim green light (the aura, the core's bloom, the glow of the ribbons), summed over his part of the screen
  let haze = 0;
  for (let y = 10 * P; y < floorMax; y += 2) for (let x = 0; x < img.w; x += 2) {
    const i = (y * img.w + x) * 4; const r = img.d[i], g = img.d[i + 1], b = img.d[i + 2]; const l = lum(r, g, b);
    if (l >= 5 && l < 70 && g > r * 1.2 && g > b * 1.5) haze += l;
  }
  return { t: f.t, eyes, lime: limeEyes(img, headTop, cx), headTop, soles, body: headTop !== null && soles !== null ? soles - headTop : null, armUp, armHead, head, eyed: !!eyes.region, haze: haze / 1e3, s: f.s };
};

/** The lit-height floor (owner decision 2026-12-15, the approved A3 face): video-size eyes set in the head art's own sockets, so the
 *  floor is the A3 rest height (7.3 px at 360 x 790) minus 1 px. It was 24 px for the old visor-plate eyes. CONTROL: a 3 px eye fails it. */
const EYE_H_MIN = 6;
/**
 * What each eye shows, read against the rig's OWN poses (section D0 forces every mood at rest on the summary and shoots it). Since
 * 2026-12-22 the two eyes are read ONE BY ONE (the right one mirrored), so "both eyes show the same expression" is measured and not
 * assumed, and an eye that is near none of the poses reads 'between' (the old reading always took the nearest pose, however far).
 * Shape: lit height, width, fill, pupil, the top edge's slope toward the nose, the bottom edge's arch; lengths divided by the zoom.
 */
const MOOD_NAMES = { 1: 'normal', 2: 'happy', 3: 'wide', 4: 'shut', 5: 'wink', 6: 'determined', 7: 'half', 8: 'proud', 9: 'sad', 10: 'look-left', 11: 'look-right' };
const featOf = (e, sign, z = 1) => [e.h / z, e.w / z, e.fill, e.pupil, (sign * e.topSlope) / z, e.arch / z];
/** One step of each measure (CSS px at zoom 1; shares for fill and pupil): the size of a frame-to-frame wobble of a held pose, times two. */
const FEAT_STEP = [2, 2, 0.1, 0.4, 2, 2];
/** Farther than this from every pose: no readable expression. */
const POSE_MAX = 2.6;
/** The poses an open eye is matched to. */
const EYE_POSES = ['normal', 'wide', 'determined', 'happy', 'proud'];
const eyeRead = (e, sign, z, templates) => {
  if (!e) return { mood: 'none', d: null };
  let best = { mood: 'between', d: Infinity };
  const v = featOf(e, sign, z);
  for (const t of templates) { const d = Math.sqrt(t.vec.reduce((a, x, i) => a + ((x - v[i]) / FEAT_STEP[i]) ** 2, 0)); if (d < best.d) best = { mood: t.name, d }; }
  return best.d <= POSE_MAX ? best : { mood: 'between', d: best.d, nearest: best.mood };
};
/** A frame: 'shut' (no lens lit), 'wink' (one lens lit), one expression on both eyes, 'mixed' (two different ones) or 'between'. */
const classify = (eyes, z, templates) => {
  const l = eyeRead(eyes.L, 1, z, templates), r = eyeRead(eyes.R, -1, z, templates);
  let mood = 'mixed';
  if (!eyes.L && !eyes.R) mood = 'shut';
  else if (!eyes.L || !eyes.R || Math.min(eyes.L.area, eyes.R.area) < 0.3 * Math.max(eyes.L.area, eyes.R.area)) mood = 'wink';
  else if (l.mood === r.mood) mood = l.mood;
  else if (l.mood === 'between' || r.mood === 'between') mood = 'between';
  // how unlike the two shapes are (the right one mirrored), whatever they show
  const apart = eyes.L && eyes.R ? Math.sqrt(featOf(eyes.L, 1, z).reduce((a, x, i, v) => a + ((x - featOf(eyes.R, -1, z)[i]) / FEAT_STEP[i]) ** 2, 0)) : eyes.L || eyes.R ? Infinity : 0;
  return { mood, l, r, apart };
};
/** Both eyes of every forced open pose, as templates. */
const templatesOf = (calMs) => calMs.filter((c) => EYE_POSES.includes(c.name)).flatMap((c) => [[c.m.eyes.L, 1], [c.m.eyes.R, -1]].filter(([e]) => e).map(([e, sign]) => ({ name: c.name, of: c, vec: featOf(e, sign, c.z) })));

/** Runs of the same value, as { v, from, to, n } (times of the first and last sample). */
const runsOf = (list, key) => {
  const out = [];
  for (const m of list) { const v = key(m); const last = out[out.length - 1]; if (last && last.v === v) { last.to = m.t; last.n += 1; } else out.push({ v, from: m.t, to: m.t, n: 1 }); }
  return out;
};
const r0 = (n) => (n === null || n === undefined || Number.isNaN(n) ? 'none' : Math.round(n));
const r1 = (n) => (n === null || n === undefined || Number.isNaN(n) ? 'none' : (Math.round(n * 10) / 10).toFixed(1));

/** Everything the checks need from one run. */
/** The camera's zoom in a frame: his canvas's on-screen height against its height on the shipped clip's first frame (the camera at rest). */
let restCanvas = null;
const zoomOf = (f) => { const c = f?.s.canvas; return c && restCanvas ? (c.bottom - c.top) / restCanvas : 1; };
/**
 * How far his soles may be ABOVE the floor and still be on it in the hero hold, CSS px (as before: 4). Below it is on the floor too: the
 * rig the summary plays squashes into its hero landing and its boots dip 13 px under the stance for a frame (1700 ms, 2026-12-18), where
 * the old test (4 px either way) broke the hold in two. The hop it follows clears the floor by 30 px (447 at 1550 ms against 477).
 */
const FLOOR_TOL = 4;
/**
 * What the clip is meant to show, and when: the rig's own keys in `celebrate` (60 fps; face_demo/build_combo5/scene.rml, the same keys as combo4, 2026-12-22), NOT
 * what this proof read, so a bad frame inside a hold cannot drop out of it. determined: the lids' V, frames 9-23; happy arches (23:5)
 * 26-51; round surprised eyes (23:9) 51-67; the impact blink; happy arches from frame 74 on, which the app's happy mood takes over
 * (WinScreens MOOD_HAPPY_MS) until the summary leaves. A hold is read from 50 ms after its first key (one sample: the pose arrives)
 * to one frame (17 ms) before its last.
 */
const F60 = 1000 / 60;
const HOLDS = [
  { name: 'determined', mood: 'determined', from: 9 * F60 + 50, to: 23 * F60 - F60 },
  { name: 'happy in the air', mood: 'happy', from: 26 * F60 + 50, to: 51 * F60 - F60 },
  { name: 'wide', mood: 'wide', from: 55 * F60 + F60, // they spring open (23:11): fully open at frame 55
    to: 67 * F60 - F60 },
  { name: 'happy from the landing on', mood: 'happy', from: 74 * F60 + 50, to: Infinity },
];
const holdOf = (t) => HOLDS.find((h) => t >= h.from - 0.5 && t <= h.to + 0.5) ?? null;
/** The sequence his eyes play (runs of 2 samples or more): it ends on happy, with nothing after it. */
const SEQUENCE = /(^|> )determined > happy > wide > shut > happy$/;
/** The camera's face beat (WinScreens: hero landing 1615 + FACE_AT_MS 130, then 300 ms in): it has arrived. */
const NEAR_AT = 1615 + 130 + 300 + 50;

const orderOf = (a) => a.moods.filter((r) => r.v !== 'between' && r.n >= 2).map((r) => r.v).filter((v, i, l) => v !== l[i - 1]).join(' > ');

/** The contrast at a place where no eye was found: the brightest fifth of the pixels in the nearest found eyes' boxes against the dark half around them. */
const dimContrast = (img, box, k) => {
  if (!box) return null;
  const P = DPR, v = [];
  for (const e of [box.L, box.R]) { if (!e) continue; for (let y = Math.round((e.top - 2) * P); y < (e.bottom + 2) * P; y += 1) for (let x = Math.round((e.left - 2) * P); x < (e.right + 2) * P; x += 1) { if (x < 0 || y < 0 || x >= img.w || y >= img.h) continue; const i = (y * img.w + x) * 4; v.push(relLum(img.d[i], img.d[i + 1], img.d[i + 2])); } }
  if (!v.length) return null;
  v.sort((m, n) => m - n);
  return (v[Math.floor(v.length * 0.9)] + 0.05) / (v[Math.floor(v.length * 0.3)] + 0.05) * (k ?? 1);
};

const analyse = async (run, templates) => {
  const ms = [];
  let prev = null, prevAt = -1e9;
  for (const f of run.frames) {
    const z = zoomOf(f);
    const m = await measure(f, z, f.t - prevAt <= 3 * STEP_MS ? prev : null);
    m.z = z;
    if (m.eyes.L || m.eyes.R) { prev = { L: m.eyes.L ?? prev?.L ?? null, R: m.eyes.R ?? prev?.R ?? null }; prevAt = f.t; }
    m.read = classify(m.eyes, z, templates); m.mood = m.read.mood;
    m.hold = holdOf(f.t);
    ms.push(m);
  }
  // his rest size: the clip's first frame, before the pupils come (33 ms)
  const restAt = ms.find((m) => m.t <= 300 && m.eyes.L && m.eyes.R) ?? ms[0];
  const gaps = ms.slice(1).map((m, i) => m.t - ms[i].t);
  // he stands, arms down: just after the start, and after the clip
  const standing = ms.filter((m) => m.body !== null && ((m.t >= 50 && m.t <= 150) || m.t >= 2550));
  const bodyPct = standing.map((m) => (m.body / VH) * 100);
  // The floor: where his soles are while he stands after the clip (2550 ms on), the median.
  const settled = ms.filter((m) => m.t >= 2550 && m.soles !== null).map((m) => m.soles).sort((x, y) => x - y);
  const floor = settled.length ? settled[Math.floor(settled.length / 2)] : Math.max(...ms.filter((m) => m.t >= 50 && m.t <= 200 && m.soles !== null).map((m) => m.soles));
  // The hero hold: back on the floor with his arm up, after the hop (from its apex: the highest soles after 1300 ms). Arm up = 60 or
  // more (the arm alone reads 87-203 in the hold, and 25 or less hanging down)
  const late = ms.filter((m) => m.t >= 1300 && m.soles !== null);
  const apex = late.length ? late.reduce((a, m) => (m.soles < a.soles ? m : a)).t : 1300;
  const onFloor = (m) => m.soles !== null && m.soles >= floor - FLOOR_TOL;
  const hero = runsOf(ms.filter((m) => m.t >= apex), (m) => (onFloor(m) && m.armUp >= 60 ? 'hold' : 'no')).filter((r) => r.v === 'hold').sort((a, b) => b.n - a.n)[0] ?? null;
  const moods = runsOf(ms, (m) => m.mood);
  const longest = (v, from = -1e9, to = 1e9) => moods.filter((r) => r.v === v && r.to >= from && r.from <= to).sort((a, b) => b.n - a.n)[0] ?? null;
  const withEyes = ms.filter((m) => m.eyes.region);
  // Every held frame, by the rig's keys. A lens that is missing in one has no height and fails; its contrast is read where the nearest frame had it.
  const held = ms.filter((m) => m.hold);
  for (const m of held) {
    m.lensH = m.eyes.L && m.eyes.R ? Math.min(m.eyes.L.h, m.eyes.R.h) : 0;
    if (m.eyes.L && m.eyes.R) m.contrast = m.eyes.contrast;
    else {
      const near = ms.filter((x) => x.eyes.L && x.eyes.R).sort((x, y) => Math.abs(x.t - m.t) - Math.abs(y.t - m.t))[0];
      m.contrast = near ? dimContrast(await decode(run.frames[ms.indexOf(m)].png), near.eyes) : 0;
    }
  }
  const lit = (v) => { const fs = ms.filter((m) => m.mood === v && m.eyes.region); return fs.length ? fs.reduce((a, m) => a + m.eyes.region.h, 0) / fs.length : null; };
  const inHold = hero ? ms.filter((m) => m.t >= hero.from && m.t <= hero.to) : [];
  const canvasBottom = Math.max(...ms.map((m) => m.s.canvas?.bottom ?? 0));
  const totalsTop = Math.min(...ms.flatMap((m) => m.s.totals.map((b) => b.top)));
  const ctaTop = Math.min(...ms.filter((m) => m.s.cta).map((m) => m.s.cta.top));
  const solesMax = Math.max(...ms.filter((m) => m.t >= 50 && m.soles !== null).map((m) => m.soles));
  const hazeMean = ms.filter((m) => m.t >= 300 && m.t <= 2400).reduce((a, m, _, l) => a + m.haze / l.length, 0);
  // the room around his EYES (Codex: 24 px clear of the title, the totals and the CTA), the closest any frame comes, edge to edge
  const gap = (a, b) => Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom));
  const least = (l) => (l.length ? Math.min(...l) : null);
  const nTotals = Math.max(0, ...ms.map((m) => m.s.totals.length));
  const eyeToTotals = Array.from({ length: nTotals }, (_, i) => least(withEyes.filter((m) => m.s.totals[i]).map((m) => gap(m.eyes.region, m.s.totals[i]))));
  const eyeToCta = least(withEyes.filter((m) => m.s.cta).map((m) => gap(m.eyes.region, m.s.cta)));
  const eyeToCards = least(withEyes.filter((m) => m.s.cards).map((m) => gap(m.eyes.region, m.s.cards)));
  const eyeToTitle = least(withEyes.filter((m) => m.s.title).map((m) => gap(m.eyes.region, m.s.title)));
  const titleTop = Math.min(...ms.filter((m) => m.s.title).map((m) => m.s.title.top));
  // the close-up: every frame after the camera has arrived, his head's box against the screen and the title
  const close = ms.filter((m) => m.t >= NEAR_AT);
  return {
    ms, gaps, bodyPct, standingPx: standing.map((m) => m.body), hero, moods, longest, withEyes, lit, held, close,
    rest: restAt?.eyes.region?.h ?? null,
    contrastMin: held.length ? Math.min(...held.map((m) => m.contrast ?? 0)) : null,
    floor, canvasBottom, totalsTop, ctaTop, solesMax, hazeMean, eyeToTotals, eyeToCta, eyeToCards, eyeToTitle, titleTop, hazeHold: inHold.length ? inHold.reduce((a, m) => a + m.haze / inHold.length, 0) : null,
    kind: ms[0]?.s.kind ?? null, errors: run.errors, left: run.left ?? null,
  };
};

/** The expressions of the clip (2026-12-22, the owner's bigger eyes): determined, happy, round surprised eyes. The wink and the proud half lids are out of it. */
const MOODS = ['determined', 'wide', 'happy'];
/** 4 samples 50 ms apart: the mood is on screen from the first to the last, 150 ms, and longer by up to 100. */
const MIN_SAMPLES = 4;

// ── the checks on the eyes, as functions, so each control runs the very same test ──
const at = (l) => l.slice(0, 5).map((m) => `${r0(m.t)} ms`).join(', ') + (l.length > 5 ? ` and ${l.length - 5} more` : '');
/** His head's top in the close-up: under the row of beat ticks. (The head is looked for from 10 px down, so one cut off by the screen's edge reads 10.) */
const HEAD_TOP_MIN = 14;
const T = {
  height: (a) => { const bad = a.held.filter((m) => m.lensH < EYE_H_MIN); const ok = a.held.filter((m) => m.lensH > 0).map((m) => m.lensH); return [a.held.length >= 40 && !bad.length, `${a.held.length} held frames, smallest lens ${ok.length ? r1(Math.min(...ok)) : 'none'} px${bad.length ? `; under ${EYE_H_MIN} px or not there: ${at(bad)}` : ''}`, bad]; },
  contrast: (a) => { const bad = a.held.filter((m) => !(m.contrast >= 7) || !m.lensH); const low = a.held.length ? a.held.reduce((p, m) => ((m.contrast ?? 0) < (p.contrast ?? 0) ? m : p)) : null; return [a.held.length >= 40 && !bad.length, `lowest ${low ? `${r1(low.contrast)}:1 at ${r0(low.t)} ms` : 'none'}${bad.length ? `; under 7:1 or a lens missing: ${at(bad)}` : ''}`, bad]; },
  same: (a) => { const bad = a.ms.filter((m) => m.read.apart > POSE_MAX || (m.hold && (m.read.l.mood !== m.read.r.mood || m.read.l.mood === 'between' || m.read.l.mood === 'none'))); const far = a.ms.reduce((p, m) => (m.read.apart > p.read.apart ? m : p)); return [a.held.length >= 40 && !bad.length, bad.length ? bad.slice(0, 6).map((m) => `${r0(m.t)} ms: ${m.read.l.mood} / ${m.read.r.mood}`).join(', ') + (bad.length > 6 ? ` and ${bad.length - 6} more` : '') : `${a.ms.length} frames, ${a.held.length} held; most unlike ${r1(far.read.apart)} at ${r0(far.t)} ms, limit ${POSE_MAX}`, bad]; },
  holds: (a) => { const bad = a.held.filter((m) => m.mood !== m.hold.mood); return [a.held.length >= 40 && !bad.length, bad.length ? bad.slice(0, 6).map((m) => `${r0(m.t)} ms: ${m.mood}, meant ${m.hold.mood}`).join(', ') + (bad.length > 6 ? ` and ${bad.length - 6} more` : '') : HOLDS.map((h) => `${h.name} ${a.held.filter((m) => m.hold === h).length}`).join(', '), bad]; },
  mood: (a, v) => { const r = a.longest(v); return [!!r && r.n >= MIN_SAMPLES, r ? `${r.n} samples in a row, ${r0(r.from)}-${r0(r.to)} ms` : 'never seen']; },
  order: (a) => { const o = orderOf(a); return [SEQUENCE.test(o), o || 'none']; },
  counting: (a) => {
    // from the landing until the last total has counted up (its text no longer changes)
    const texts = a.ms.map((m) => (m.s.nums ?? []).join('|')); let end = 0;
    for (let i = 1; i < texts.length; i += 1) if (texts[i] !== texts[i - 1]) end = i;
    const settledAll = (texts.length - 1 - end >= 3 || a.left !== null) && /310$/.test(texts[texts.length - 1]); /* the harness's 310 kcal, the last total */ const upto = a.ms[end]?.t ?? 0;
    const l = a.ms.filter((m) => m.t >= HOLDS[3].from && m.t <= upto); const bad = l.filter((m) => m.mood !== 'happy');
    return [settledAll && l.length >= 20 && !bad.length, `the last total ends at ${r0(upto)} ms; ${l.length - bad.length} of ${l.length} samples happy${bad.length ? `; not at ${bad.slice(0, 5).map((m) => `${r0(m.t)} ms (${m.mood})`).join(', ')}` : ''}`, bad];
  },
  headIn: (a) => { const bad = a.close.filter((m) => !m.head || m.head.top < HEAD_TOP_MIN || m.head.left < 4 || m.head.right > VW - 4 || m.head.chin > (m.s.title?.top ?? VH) - 24); const h = a.close.filter((m) => m.head).map((m) => m.head); return [a.close.length >= 8 && !bad.length, h.length ? `top ${r0(Math.min(...h.map((x) => x.top)))}, sides ${r0(Math.min(...h.map((x) => x.left)))}-${r0(Math.max(...h.map((x) => x.right)))} of ${VW}, chin ${r0(Math.max(...h.map((x) => x.chin)))}, title ${r0(a.titleTop)}; ${a.close.length} frames${bad.length ? `, out at ${at(bad)}` : ''}` : 'no head found', bad]; },
  eyesClear: (a) => { const l = [a.eyeToTitle, a.eyeToCards, a.eyeToCta, ...a.eyeToTotals]; return [a.eyeToTotals.length === 3 && l.every((d) => d !== null && d >= 24), `title ${r0(a.eyeToTitle)}, cards ${r0(a.eyeToCards)}, totals ${a.eyeToTotals.map((d) => r0(d)).join(' / ')}, button ${r0(a.eyeToCta)} px`]; },
  move: (a) => {
    // his canvas's size on the screen, from 1% into the zoom to 98% of it: with the app's ease that part of its 300 ms is about 225 ms,
    // 150-350 as 50 ms samples see it (owner, 2026-12-23: 300 ms; the 750 ms move before it read 600 and fails this). The slow first and last bits hide in his breathing.
    const w = a.ms.filter((m) => m.t >= 1600 && m.s.canvas).map((m) => ({ t: m.t, z: m.z })); const end = Math.max(0, ...w.map((m) => m.z));
    const from = w.filter((m) => m.z <= 1.01).at(-1)?.t, to = w.find((m) => m.z >= 1.83)?.t; /* 1.85 less a hair: his breathing adds up to 0.03 on top after it */ const mid = w.filter((m) => m.t > from && m.t < to);
    const back = mid.filter((m, i) => i && m.z < mid[i - 1].z - 0.005).length;
    return [end >= 1.8 && mid.length >= 2 && to - from >= 150 && to - from <= 350 && !back, `1.00 to ${end.toFixed(2)} in ${r0(to - from)} ms (${r0(from)}-${r0(to)}), ${mid.length} samples in between, ${back} going back`];
  },
  near: (a) => { const w = a.close.filter((m) => m.eyes.L && m.eyes.R).map((m) => m.eyes.region.w); const w0 = a.ms[0]?.eyes.region?.w; return [!!w0 && w.length >= 8 && Math.min(...w) >= w0 * 1.6, `the pair of eyes is ${r0(w0)} px wide at rest, ${w.length ? `${r0(Math.min(...w))}-${r0(Math.max(...w))}` : 'none'} px in the close-up`]; },
};
const report = (a) => {
  console.log(`  ${C.d}read: ${a.moods.map((r) => `${r.v} ${r0(r.from)}-${r0(r.to)}`).join(', ')}${C.x}`);
  console.log(`  ${C.d}lit eye height (CSS px): at rest ${r1(a.rest)}, ${MOODS.map((v) => `${v} ${r1(a.lit(v))}`).join(', ')}; lowest held contrast ${r1(a.contrastMin)}:1; the summary ${a.left === null ? 'was still up at the last sample' : `left at ${r0(a.left)} ms`}${C.x}`);
};
/** Paint on a run's own frames (the PNG controls): `paint(img, m)` changes the pixels of the frames it wants and returns true. */
const tampered = async (run, a, paint) => {
  const frames = [];
  for (const [i, f] of run.frames.entries()) {
    const img = await decode(f.png);
    frames.push(paint(img, a.ms[i], i) ? { ...f, png: await sharp(img.d, { raw: { width: img.w, height: img.h, channels: 4 } }).png({ compressionLevel: 1 }).toBuffer() } : f);
  }
  return { ...run, frames };
};
const eachPx = (img, e, pad, fn) => { const P = DPR; for (let y = Math.max(0, Math.round((e.top - pad) * P)); y < Math.min(img.h, (e.bottom + pad) * P); y += 1) for (let x = Math.max(0, Math.round((e.left - pad) * P)); x < Math.min(img.w, (e.right + pad) * P); x += 1) { const i = (y * img.w + x) * 4; fn(i, x, y); } };

/** The proof's parts (--parts a,b): the clip and the calibration always run; `controls` H needs the rig of 92b6bf5, `tiers` the three tinted streaks. */
const PARTS = (arg('--parts') ?? (NO_CONTROL || RIV_FILE ? 'clip,confetti' : 'clip,controls,confetti,tiers')).split(',');
const part = (p) => PARTS.includes(p);
const gitRig = (ref) => (REPLAY ? null : execFileSync('git', ['show', ref], { maxBuffer: 64 * 1024 * 1024 }));
/** The rig before the bigger eyes (the commit the eyes were merged on). */
const PRE_EYES = '5ba2999';
const rigFilters = Object.fromEntries([...readFileSync(resolve('src/components/fitty/fittyTier.ts'), 'utf8').split('const RIG_FILTER')[1].split('};')[0].matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[1], m[2]]));
const TIERS = [['blaze', 7], ['frost', 14], ['legend', 30]];

const main = async () => {
  const tiers = {};
  console.log(`\n${C.b}Fitty's eyes on the summary beat${C.x}  ${C.d}${VW} x ${VH} CSS px, device pixel ratio ${DPR}, one screenshot every ${STEP_MS} ms; parts: ${PARTS.join(', ')}${C.x}\n`);
  const own = RIV_FILE && !REPLAY ? readFileSync(resolve(RIV_FILE)) : null;
  // D0's calibration: the same summary, the streak screen's data held back so it stays up after the clip; once he stands at rest,
  // each of the rig's mood poses is forced in turn (view model `mood`), held 350 ms (its 160 ms blend and the wide pose's 250 ms
  // pupil pop are over by then), and shot twice, 50 ms apart. Always the SHIPPED rig: another one (--riv) is read against it, never against itself.
  const calPlan = async ({ page, tick, shoot }) => {
    for (let i = 0; i < 90; i += 1) await tick(STEP_MS); // 4.5 s: the clip and the hero hold are over
    for (const m of Object.keys(MOOD_NAMES).map(Number)) {
      await page.evaluate((v) => window.dispatchEvent(new CustomEvent('fe:mood', { detail: v })), m);
      for (let i = 0; i < 7; i += 1) await tick(STEP_MS);
      await shoot({ forced: m }); await tick(STEP_MS); await shoot({ forced: m });
    }
  };
  // (no total counts while the camera moves in, so the last one has counted up near 4300 ms: the clip is read to 4700)
  // Every stepped capture. Their clock is the proof's own, so they run four at a time without changing a frame; what is measured on
  // the real clock (confetti, frame rate) runs alone, after them.
  const lifted = {};
  const jobs = {
    clip: { until: 4700, rig: own },
    cal: { faceBeat: false, plan: calPlan },
    // his size, his floor and the hero hold are read with the camera's face beat off (the standing camera, as before 2026-12-22)
    still: { faceBeat: false, rig: own },
    // the hand-over from the clip's happy eyes to the app's happy mood, every 10 ms
    seam: { fine: { from: 2600, step: 10 }, until: 2900, rig: own },
    ...(part('controls') ? {
      head: { rig: gitRig(`${PRE_EYES}:public/animations/fitty_live.riv`) },
      flat: { initMood: 1, until: 4700 },
      small: { shrink: 0.4, faceBeat: false },
      cut: { faceBeat: false, onFrame: async (f, page) => { if (!lifted.cut && f.t >= 2000) { lifted.cut = true; await page.addStyleTag({ content: '[data-testid="win-summary-camera"] { translate: 0 -40px; }' }); } } },
      low: { until: 300, faceBeat: false, css: '[data-testid="win-summary-camera"] { translate: 0 100px; }' },
      crowd: { until: 300, css: '[data-testid="win-summary-cards"] { translate: 0 -475px; }' },
      high: { fine: { from: 2550, step: STEP_MS }, css: '[data-testid="win-summary-face"] { translate: 0 -90px; }' },
      jump: { fine: { from: 1600, step: STEP_MS }, css: '[data-testid="win-summary-face"] { transition: none !important; }' },
      side: { fine: { from: 2550, step: STEP_MS }, css: '[data-testid="win-summary-face"] { translate: 110px 0; }' },
      sunk: { fine: { from: 2550, step: STEP_MS }, css: '[data-testid="win-summary-face"] { translate: 0 290px; }' },
      old: { rig: gitRig(`${OLD_COMMIT}:public/animations/fitty_rig.riv`), faceBeat: false },
    } : {}),
    ...(part('tiers') ? Object.fromEntries(TIERS.flatMap(([tier, streak]) => [[tier, { streak }],
      [`${tier}_filtered`, { streak, until: 60, rig: gitRig(`${FILTERED_COMMIT}:public/animations/fitty_rig.riv`), css: `[data-testid="win-summary-camera"] > * { filter: ${rigFilters[tier]} !important; }` }]])) : {}),
  };
  const got = {};
  // --shoot a,b,c --frames <dir>: only those captures, saved; --replay <dir> then reads the whole proof from them
  const only = arg('--shoot')?.split(',');
  if (only) for (const k of Object.keys(jobs)) if (!only.includes(k)) delete jobs[k];
  const queue = Object.keys(jobs), t0 = Date.now();
  const worker = async () => { while (queue.length) { const label = queue.shift(); const stamp = stampNow(); got[label] = await capture({ label, ...jobs[label] }); if (!REPLAY) got[label].stamp = stampNow() === stamp ? stamp : `${stamp} changed during the capture`; if (FRAMES_DIR) await dump(FRAMES_DIR, got[label]); } };
  await Promise.all([worker(), worker(), worker(), worker()]);

  if (only) { for (const [k, g] of Object.entries(got)) console.log(`  ${k}: ${g.frames.length} frames, ${g.stamp}${g.errors.length ? `, errors: ${g.errors.slice(0, 2).join(' | ')}` : ''}`); console.log(`shot ${Object.keys(got).length} captures in ${Math.round((Date.now() - t0) / 1000)} s`); return; }
  console.log(`${C.d}${Object.keys(jobs).length} stepped captures in ${Math.round((Date.now() - t0) / 1000)} s${C.x}`);
  { const c = got.clip.frames[0].s.canvas; restCanvas = c.bottom - c.top; }
  const calMs = [];
  let calPrev = null;
  for (const f of got.cal.frames) {
    const z = zoomOf(f);
    const m = await measure(f, z, calPrev);
    if (m.eyes.L && m.eyes.R) calPrev = { L: m.eyes.L, R: m.eyes.R };
    calMs.push({ f, m, z, name: MOOD_NAMES[f.forced] });
  }
  const templates = templatesOf(calMs);
  const run = got.clip;
  const a = await analyse(run, templates);
  const st = await analyse(got.still, templates);
  /** One of the eye checks, on the shipped clip. */
  const ask = (name, key, ...rest) => { const [ok, detail] = T[key](a, ...rest); check(name, ok, detail); };
  /** A control: the same check on a broken run must be red, and for the break's own sake: at samples the shipped clip passes. */
  const refuse = (name, key, x, ...rest) => {
    const [ok, detail, bad] = T[key](x, ...rest); const was = new Set((T[key](a, ...rest)[2] ?? []).map((m) => Math.round(m.t)));
    const fresh = bad?.filter((m) => !was.has(Math.round(m.t))).length ?? null;
    check(`CONTROL: ${name}`, !ok && fresh !== 0, `${fresh === null ? '' : `${fresh} samples the shipped clip passes; `}${detail}`);
  };

  console.log(`${C.c}A. The capture${C.x}`);
  check(`the bendable rig played (${SUMMARY_RIG}.riv, not the drawn stand-in)`, a.kind === 'rive', String(a.kind));
  check(`a screenshot every ${STEP_MS} ms, from the frame celebrate fires until the summary leaves`, a.ms.length >= 50 && Math.max(...a.gaps) <= STEP_MS + 0.5 && Math.min(...a.gaps) >= STEP_MS - 0.5 && a.ms[0].t <= 5,
    `${a.ms.length} frames, ${r0(a.ms[0].t)}-${r0(a.ms[a.ms.length - 1].t)} ms, gaps ${r1(Math.min(...a.gaps))}-${r1(Math.max(...a.gaps))} ms`);
  { const stamps = [...new Set(Object.values(got).map((g) => g.stamp))]; check('every capture is of one version, the one on disk (rig, WinScreens.tsx)', stamps.length === 1 && stamps[0] === stampNow(), `${stamps.join(' / ')}; on disk ${stampNow()}`); }
  check('zero page errors', a.errors.length === 0 && st.errors.length === 0, [...a.errors, ...st.errors].slice(0, 2).join(' | '));

  console.log(`\n${C.c}B. His size and the room around him (the standing camera: the face beat off)${C.x}`);
  check('standing, his body is 45-50% of the viewport height', st.bodyPct.length >= 6 && Math.min(...st.bodyPct) >= 45 && Math.max(...st.bodyPct) <= 50,
    `${r1(Math.min(...st.bodyPct))}-${r1(Math.max(...st.bodyPct))}% (${r0(Math.min(...st.standingPx))}-${r0(Math.max(...st.standingPx))} px of ${VH}), ${st.bodyPct.length} standing frames`);
  check('24 px or more between him and the reward totals', st.totalsTop - Math.max(st.canvasBottom, st.solesMax) >= 24, `his canvas ends at ${r0(st.canvasBottom)}, his soles at ${r0(st.solesMax)}, the totals start at ${r0(st.totalsTop)}`);
  check('24 px or more between him and the button', st.ctaTop - Math.max(st.canvasBottom, st.solesMax) >= 24, `the button starts at ${r0(st.ctaTop)}`);
  check('24 px or more between his soles and the title under him, in every frame', st.titleTop - st.solesMax >= 24, `soles at ${r0(st.solesMax)}, the title starts at ${r0(st.titleTop)}`);

  console.log(`\n${C.c}B2. The close-up on his face (as it ships)${C.x}`);
  ask('the camera moves in on him smoothly, never back: 150-350 ms from 1% to 98% of the zoom (the app\'s 300 ms with its ease)', 'move');
  ask('the camera moves in: his eyes are 1.6 times their resting width or more, in every frame from its arrival on', 'near');
  ask(`his whole head stays inside the screen (${HEAD_TOP_MIN} px or more from the top, 4 from the sides) and 24 px above the title`, 'headIn');
  ask('his eyes are 24 px or more from the title, the cards, each total and the button, in every frame', 'eyesClear');

  console.log(`\n${C.c}D0. The rig's own mood poses (forced, at rest on the summary): what the clip is read against${C.x}`);
  const eyeText = (e) => (e ? `${r1(e.w)}x${r1(e.h)} fill ${e.fill.toFixed(2)} pupil ${e.pupil.toFixed(2)} slope ${r1(e.topSlope)} arch ${r1(e.arch)}` : 'none');
  {
    // each forced pose, read against all the OTHER samples (its twin 50 ms later included), comes out as itself
    // (half, sad and the glances are printed; the win never plays them)
    const mine = calMs.filter((c) => EYE_POSES.includes(c.name) || c.name === 'shut' || c.name === 'wink');
    const self = calMs.map((c) => ({ c, got: classify(c.m.eyes, c.z, templates.filter((t) => t.of !== c)) }));
    for (const { c, got: g } of self) console.log(`  ${C.d}${c.name} (mood ${c.f.forced}): L ${eyeText(c.m.eyes.L)}; R ${eyeText(c.m.eyes.R)}; read ${g.mood}${C.x}`);
    const wrong = self.filter((x) => mine.includes(x.c) && x.got.mood !== x.c.name);
    check(`the calibration: all ${Object.keys(MOOD_NAMES).length * 2} forced pose samples (${Object.keys(MOOD_NAMES).length} moods x 2) were shot, and each of the ${mine.length} of the poses a win screen uses reads as itself against the others`,
      calMs.length === Object.keys(MOOD_NAMES).length * 2 && wrong.length === 0, wrong.length ? wrong.map((x) => `${x.c.name} read ${x.got.mood} (${x.got.l.mood} ${r1(x.got.l.d)} / ${x.got.r.mood} ${r1(x.got.r.d)})`).join(', ') : `${mine.length} of ${mine.length}`);
  }

  console.log(`\n${C.c}C. The eyes, in every frame the rig holds an expression${C.x}`);
  report(a);
  check(`at rest (both lenses open) the lit eye region is at least ${EYE_H_MIN} CSS px high`, a.rest !== null && a.rest >= EYE_H_MIN, `${r1(a.rest)} px`);
  ask(`both lenses are there and at least ${EYE_H_MIN} CSS px high in every held frame`, 'height');
  ask('the lenses read against the visor in every held frame: contrast 7:1 or more', 'contrast');
  ask('both eyes show the same expression: one readable expression in every held frame, the same shape in every other', 'same');

  console.log(`\n${C.c}D. The expressions${C.x}`);
  for (const v of MOODS) ask(`${v}: visibly its own shape for 150 ms or more`, 'mood', v);
  ask('each hold shows the expression its keys mean, in every sample', 'holds');
  ask('the sequence: determined, happy, wide, shut (impact), happy, and nothing after it', 'order');
  ask('he is happy from the landing until the last total has counted up, in every sample', 'counting');
  const seam = await analyse(got.seam, templates);
  {
    const bad = seam.ms.filter((m) => m.mood !== 'happy');
    check('the clip\'s happy eyes hand over to the app\'s happy mood without a gap (2600-2900 ms, every 10 ms)', seam.ms.length >= 25 && !bad.length, bad.length ? `no readable happy eyes in ${bad.length} of ${seam.ms.length} samples, ${r0(bad[0].t)}-${r0(bad[bad.length - 1].t)} ms` : `${seam.ms.length} samples`);
  }

  console.log(`\n${C.c}E. The hero hold${C.x}`);
  const holdMs = (x) => (x.hero ? x.hero.to - x.hero.from : 0);
  const holdText = (x) => (x.hero ? `${r0(x.hero.from)}-${r0(x.hero.to)} ms = ${r0(holdMs(x))} ms` : 'not found');
  const holdOk = (x) => !!x.hero && holdMs(x) >= 700 && holdMs(x) <= 900;
  check('the hero pose (on the floor, arm up) is held 700-900 ms', holdOk(st), holdText(st));
  {
    const l = st.hero ? a.ms.filter((m) => m.t >= st.hero.from && m.t <= st.hero.to) : []; const bad = l.filter((m) => m.mood !== 'happy');
    check('he is happy through that hold, in every sample', l.length >= 14 && !bad.length, `${l.length - bad.length} of ${l.length}${bad.length ? `; not at ${at(bad)}` : ''}`);
    // CONTROL for the head-based arm line (used only on frames where no eye is found): on the frames WITH eyes it must call the arm
    // up or down exactly as the eye-based line does, and it must read the arm down once he drops it (2550 ms on)
    const both = st.ms.filter((m) => m.t >= 1300 && m.eyed && m.armHead !== null && m.soles !== null && m.soles >= st.floor - FLOOR_TOL);
    const disagree = both.filter((m) => (m.armUp >= 60) !== (m.armHead >= 60));
    const late = st.ms.filter((m) => m.t >= 2550 && m.armHead !== null);
    const lateUp = late.filter((m) => m.armHead >= 60);
    check('CONTROL: the head-based arm line agrees with the eye-based one (up/down) on every frame with eyes, and reads the dropped arm as down',
      both.length >= 10 && disagree.length <= 1 && late.length >= 4 && lateUp.length === 0,
      `${both.length} frames compared, ${disagree.length} disagree${disagree.length ? ` (${disagree.map((m) => `${r0(m.t)} ms ${r0(m.armUp)}/${r0(m.armHead)}`).join(', ')})` : ''}; after 2550 ms ${late.length} frames, ${lateUp.length} read up`);
  }

  let old = null;
  if (part('controls')) {
    console.log(`\n${C.c}G. CONTROLS: the same checks on broken runs (each must be red)${C.x}`);
    if (!REPLAY) check('CONTROL: the other rigs really reached the summary (the page asked for the rig and got the swapped bytes)', got.head.swapped > 0 && got.old.swapped > 0, `${PRE_EYES}: ${got.head.swapped}, ${OLD_COMMIT}: ${got.old.swapped}`);
    const head = await analyse(got.head, templates);
    console.log(`  ${C.d}the rig before the bigger eyes (${PRE_EYES}), read against the shipped rig's poses:${C.x}`); report(head);
    refuse('the rig before the bigger eyes FAILS the holds', 'holds', head);
    refuse('and the sequence', 'order', head);
    refuse('and its wide eyes are not the round ones', 'mood', head, 'wide');
    const flat = await analyse(got.flat, templates);
    console.log(`  ${C.d}his eyes held on the rest pose (mood 1) through the clip:${C.x}`); report(flat);
    for (const v of MOODS) refuse(`eyes held on the rest pose FAIL "${v}"`, 'mood', flat, v);
    refuse('and the sequence', 'order', flat);
    refuse('and "happy until the last total has counted up"', 'counting', flat);
    // painted on the clip's own frames: one thing broken at a time, so each check is seen to fail for its own reason
    const paintRun = async (paint) => analyse(await tampered(run, a, paint), templates);
    const inAir = (m) => m.t >= 550 && m.t <= 800 && m.eyes.L && m.eyes.R;
    const hidden = await paintRun((img, m) => { if (!inAir(m)) return false; eachPx(img, m.eyes.R, 3, (i) => { img.d[i] = 10; img.d[i + 1] = 18; img.d[i + 2] = 8; }); return true; });
    refuse('his right-hand lens painted out (550-800 ms) FAILS "both eyes the same"', 'same', hidden);
    refuse('and the height of both lenses', 'height', hidden);
    // a round eye beside a happy arch: the round lens of 1000 ms copied over one arch (both frames are on the same zoomed-out camera)
    const donor = a.ms.findIndex((m) => m.mood === 'wide' && m.t >= 950 && m.t <= 1000);
    if (donor >= 0) {
      const src = await decode(run.frames[donor].png); const de = a.ms[donor].eyes.R;
      const mixed = await paintRun((img, m) => {
        if (!inAir(m)) return false;
        const e = m.eyes.R, dx = Math.round(((de.left + de.right) / 2 - (e.left + e.right) / 2) * DPR), dy = Math.round(((de.top + de.bottom) / 2 - (e.top + e.bottom) / 2) * DPR);
        const box = { left: (e.left + e.right) / 2 - de.w / 2, right: (e.left + e.right) / 2 + de.w / 2, top: (e.top + e.bottom) / 2 - de.h / 2, bottom: (e.top + e.bottom) / 2 + de.h / 2 };
        eachPx(img, box, 2, (i, x, y) => { const j = ((y + dy) * src.w + (x + dx)) * 4; for (let c = 0; c < 3; c += 1) img.d[i + c] = src.d[j + c]; });
        return true;
      });
      refuse('a round eye pasted beside a happy arch (both lit, 550-800 ms) FAILS "both eyes the same"', 'same', mixed);
      check('CONTROL: and that run still passes the height check (only the expression is wrong)', mixed.held.filter(inAir).every((m) => m.lensH >= EYE_H_MIN), `${mixed.held.filter(inAir).length} pasted frames`);
    } else check('CONTROL: a round eye pasted beside a happy arch', false, 'no wide frame to copy from');
    const region = (m, pad) => ({ left: m.eyes.region.left - pad, right: m.eyes.region.right + pad, top: m.eyes.region.top - pad, bottom: m.eyes.region.bottom + pad });
    const dimmed = await paintRun((img, m) => { if (!inAir(m)) return false; eachPx(img, region(m, 2), 0, (i) => { if (isEmissive(img.d[i], img.d[i + 1], img.d[i + 2])) for (let c = 0; c < 3; c += 1) img.d[i + c] = Math.round(img.d[i + c] * 0.5); }); return true; });
    refuse('his lenses dimmed to half (550-800 ms) FAIL 7:1', 'contrast', dimmed);
    check('CONTROL: and their contrast is measured under 7:1, not only missed', dimmed.contrastMin !== null && dimmed.contrastMin > 1 && dimmed.contrastMin < 7, `${r1(dimmed.contrastMin)}:1`);
    const hazed = await paintRun((img, m) => { if (!inAir(m)) return false; eachPx(img, region(m, 3), 0, (i) => { if (!isCore(img.d[i], img.d[i + 1], img.d[i + 2])) for (let c = 0; c < 3; c += 1) img.d[i + c] = Math.max(img.d[i + c], 115); }); return true; });
    refuse('a grey haze over the visor, the lenses untouched (550-800 ms), FAILS 7:1', 'contrast', hazed);
    check('CONTROL: with both lenses still found', hazed.held.filter(inAir).length > 0 && hazed.held.filter((m) => m.t >= 550 && m.t <= 800).every((m) => m.lensH >= EYE_H_MIN), `lowest ${r1(hazed.contrastMin)}:1`);
    const small = await analyse(got.small, templates);
    refuse(`the same rig drawn at 40% FAILS the ${EYE_H_MIN} px height`, 'height', small);
    check('CONTROL: and the 45-50% body', small.bodyPct.length > 0 && Math.max(...small.bodyPct) < 45, `${r1(Math.min(...small.bodyPct))}-${r1(Math.max(...small.bodyPct))}%`);
    const cut = await analyse(got.cut, templates);
    check('CONTROL: lifted off his floor from 2000 ms (the hold cut short), the hero pose FAILS the 700-900 ms check', !holdOk(cut), holdText(cut));
    const low = await analyse(got.low, templates);
    check('CONTROL: Fitty dropped onto the title FAILS the 24 px soles-to-title check', low.titleTop - low.solesMax < 24, `soles at ${r0(low.solesMax)}, title at ${r0(low.titleTop)}`);
    refuse('the cards pulled up to his eyes FAIL the room around his eyes', 'eyesClear', await analyse(got.crowd, templates));
    refuse('the close-up framed 90 px too high FAILS "his whole head inside the screen"', 'headIn', await analyse(got.high, templates));
    refuse('the close-up framed 110 px to the side FAILS it too', 'headIn', await analyse(got.side, templates));
    const sunk = await analyse(got.sunk, templates);
    refuse('the close-up framed 290 px too low, his face on the title, FAILS "his whole head inside the screen"', 'headIn', sunk);
    refuse('the standing camera (no face beat) FAILS "the camera moves in"', 'near', st);
    refuse('and the smooth move', 'move', st);
    refuse('the same move with its transition taken away (a hard cut) FAILS it too', 'move', await analyse(got.jump, templates));
    old = await analyse(got.old, templates);
  }

  // ── the confetti, on the real clock (its worker does not follow the stepped one) ──
  let conf = null;
  if (part('confetti') && !REPLAY) {
    console.log(`\n${C.c}F. Particles${C.x}`);
    const eyeBoxes = a.ms.filter((m) => m.eyes.region).map((m) => ({ t: m.t, ...m.eyes.region }));
    conf = await confettiRun(eyeBoxes);
    const pace = await confettiRun(eyeBoxes, false);
    console.log(`  ${C.d}frames on the real clock, celebrate to 3 s: ${pace.frames}, gap p95 ${r1(pace.gapP95)} ms, longest ${r1(pace.gapMax)} ms; longest before celebrate ${r1(pace.openGap)} ms${C.x}`);
    check('confetti was fired and seen', conf.seen > 0, `${conf.samples} samples, ${conf.seen} with confetti on screen`);
    check('no confetti piece ever comes within 8 px of the eye region', conf.seen > 0 && conf.hits === 0, `${conf.hits} samples with a piece there; closest ${r0(conf.closest)} px`);
    // the wall-clock end (lead, 2026-12-19): the pieces live a number of frames, so a slow device stretches them in ms; the shot is
    // ended by 1750 ms whatever the frame rate, before the camera moves in on his face (1745 ms on). The limit used to be "200 ms before
    // the wink" as well, which came to the same 1800 ms; the wink is gone. A slow phone, a 4x-throttled CPU here, must pass too, and the
    // same shot without its end must fail there (or the check could not see the drift).
    const GONE_BY = 1750 + 50;
    const slow = await confettiRun(eyeBoxes, true, 3, null, { throttle: 4 });
    const slowRaw = await confettiRun(eyeBoxes, true, 3, null, { throttle: 4, noCap: true });
    const rawFull = await confettiRun(eyeBoxes, true, 3, null, { noCap: true });
    const gone = (r) => r.seen > 0 && r.lastSeen <= GONE_BY;
    console.log(`  ${C.d}without the end: last piece at ${r0(rawFull.lastSeen)} ms at full speed (${rawFull.samples} frames read), ${r0(slowRaw.lastSeen)} ms on the 4x clock (${slowRaw.samples}); with it: ${r0(conf.lastSeen)} ms (${conf.samples}) and ${r0(slow.lastSeen)} ms (${slow.samples})${C.x}`);
    check('the 4x clock is really slower (fewer frames read than at full speed)', slowRaw.samples > 0 && slowRaw.samples < rawFull.samples * 0.7,
      `${slowRaw.samples} frames on the 4x clock, ${rawFull.samples} at full speed`);
    check('the confetti is gone by 1750 ms (one frame of slack), before the camera is in on his face, at full speed', gone(conf), `last piece at ${r0(conf.lastSeen)} ms`);
    check('and on a 4x-throttled CPU', gone(slow), `last piece at ${r0(slow.lastSeen)} ms`);
    check('the same pieces at full speed: as many shots seen with and without the end (the end only cuts the tail)', rawFull.seen > 0 && conf.seen > 0 && Math.abs(rawFull.seen - conf.seen) <= Math.max(3, rawFull.seen * 0.25),
      `${conf.seen} frames with confetti with the end, ${rawFull.seen} without`);
    check('CONTROL: without the end, the 4x-throttled CPU leaves confetti falling over the close-up (FAILS the 1750 ms check)', slowRaw.seen > 0 && !gone(slowRaw), `last piece at ${r0(slowRaw.lastSeen)} ms`);
    if (part('controls')) {
      const oldPace = await confettiRun(eyeBoxes, false, 3, null, { rig: gitRig(`${OLD_COMMIT}:public/animations/fitty_rig.riv`) });
      // The lenses must not cost frames (two real-clock runs: run this proof on a quiet machine, a busy one moves both): with a clip on each lid (4 more clips) this read 85 frames against 303.
      check('he draws as many frames as before on the real clock (the new eyes cost no frame rate): 85% or more of the old rig\'s [PENDING FINAL PHONE FPS]', pace.frames >= oldPace.frames * 0.85, `now ${pace.frames} frames (gap p95 ${r1(pace.gapP95)} ms), before ${oldPace.frames} (gap p95 ${r1(oldPace.gapP95)} ms), celebrate to 3 s`);
    }
  }
  if (old) {
    console.log(`\n${C.c}H. Bloom, against the rig of ${OLD_COMMIT} (both on the standing camera)${C.x}`);
    check('CONTROL: the old rig played', old.kind === 'rive' && old.ms.length >= 50, `${old.ms.length} frames`);
    check('his haze (aura, core bloom, ribbon glow) is no brighter than before, over the clip [PENDING FINAL PHONE FPS: red until the final rig\'s phone check; lead 2026-12-18: rebase to it only at 55 fps or more with no pops]', st.hazeMean <= old.hazeMean * 1.02, `now ${r0(st.hazeMean)}, before ${r0(old.hazeMean)} (${r0((st.hazeMean / old.hazeMean - 1) * 100)}%)`);
    // the same 800 ms of the clip in both runs
    const oldHold = st.hero ? old.ms.filter((m) => m.t >= st.hero.from && m.t <= st.hero.to) : [];
    const oldHazeHold = oldHold.length ? oldHold.reduce((n, m) => n + m.haze / oldHold.length, 0) : null;
    check('nor in the hero hold', st.hazeHold !== null && oldHazeHold !== null && st.hazeHold <= oldHazeHold * 1.02, `now ${r0(st.hazeHold)}, before ${r0(oldHazeHold)} (${oldHazeHold ? r0((st.hazeHold / oldHazeHold - 1) * 100) : 'none'}%)`);
  }

  // ── every streak tier: the lenses stay white-hot, whatever the body's tint ──
  // The tier tint used to be a CSS filter over his whole canvas, which dimmed the lenses with the body (3.8:1 on the
  // red tier). Now, on a tinted tier, the rig draws its lens cores in a key colour and the summary's SVG filter lights
  // them after the tint. Day 1-6 has no tint and no filter: the rig's own white lenses.
  if (part('tiers')) {
    console.log(`\n${C.c}I. The lenses on every streak tier (Day 7: red, Day 14: cyan, Day 30: gold)${C.x}`);
    const ref = (x) => { const m = x.ms[0]; return m?.eyes.L && m?.eyes.R ? { L: m.eyes.L, R: m.eyes.R, region: m.eyes.region } : null; };
    const spark = ref(a);
    const sparkPatch = spark ? await patchContrast(run.frames[0].png, spark) : null;
    check('Day 1-6 (lime): the lens is 7:1 or more against the visor around it', !!sparkPatch && sparkPatch.contrast >= 7, sparkPatch ? `${r1(sparkPatch.contrast)}:1, lens rgb ${sparkPatch.rgb.join(',')}` : 'eyes not found');
    for (const [tier, streak] of TIERS) {
      const t = await analyse(got[tier], templates);
      report(t);
      const say = (name, key, ...rest) => { const [ok, detail] = T[key](t, ...rest); check(`${tier}${name}`, ok, detail); };
      const box = ref(t);
      const patch = box ? await patchContrast(got[tier].frames[0].png, box) : null;
      check(`${tier}: the lens is 7:1 or more against the visor around it`, !!patch && patch.contrast >= 7, patch ? `${r1(patch.contrast)}:1, lens rgb ${patch.rgb.join(',')}` : 'eyes not found');
      check(`${tier}: the lens is white-hot (every channel 235 or more), not a tinted grey`, !!patch && Math.min(...patch.rgb) >= 235, patch ? `lens rgb ${patch.rgb.join(',')}` : 'eyes not found');
      say(` (streak ${streak}): both lenses are ${EYE_H_MIN} CSS px or more in every held frame`, 'height');
      say(': and 7:1 or more in every held frame', 'contrast');
      say(': both eyes show the same expression in every held frame', 'same');
      say(': each hold shows its expression', 'holds');
      say(': the sequence', 'order');
      // CONTROL: the version before this change. The rig of b9dce51 (lime-white lens cores) under the tier's CSS filter
      // on the whole canvas, read at the same place in the same frame.
      const cPatch = box ? await patchContrast(got[`${tier}_filtered`].frames[0].png, box) : null;
      // (the gold tier's filter has no brightness cut, so its filtered lens already passed: it is printed, not asserted)
      if (tier === 'legend') console.log(`  ${C.d}legend, filtered version: ${cPatch ? r1(cPatch.contrast) : 'none'}:1, lens rgb ${cPatch ? cPatch.rgb.join(',') : 'none'}${C.x}`);
      // (at 47% of the screen the teal tier's filtered lens is 7.1:1, so the control asks for both: 7:1 AND white-hot)
      else check(`CONTROL ${tier}: the filtered version (lens under the whole-canvas tier filter) FAILS 7:1-and-white-hot`, !!cPatch && cPatch.contrast > 1.5 && (cPatch.contrast < 7 || Math.min(...cPatch.rgb) < 235), cPatch ? `${r1(cPatch.contrast)}:1, lens rgb ${cPatch.rgb.join(',')}` : 'not read');
      tiers[tier] = { rest: t.rest, contrast: patch?.contrast ?? null, lens: patch?.rgb ?? null, contrastMin: t.contrastMin, moods: t.moods, filtered: cPatch?.contrast ?? null, filteredLens: cPatch?.rgb ?? null };
    }
    tiers.spark = { rest: a.rest, contrast: sparkPatch?.contrast ?? null, lens: sparkPatch?.rgb ?? null, contrastMin: a.contrastMin };
    if (!REPLAY) {
      // the filter's cost, where Codex watches (the red tier): the SVG filter against the CSS filter it replaces
      const eyeBoxes = a.ms.filter((m) => m.eyes.region).map((m) => ({ t: m.t, ...m.eyes.region }));
      const svgPace = await confettiRun(eyeBoxes, false, 7);
      const cssPace = await confettiRun(eyeBoxes, false, 7, `[data-testid="win-summary-camera"] > * { filter: ${rigFilters.blaze} !important; }`);
      check('the lens filter costs no frame rate on the red tier: 85% or more of the frames the CSS tier filter drew', svgPace.frames >= cssPace.frames * 0.85, `SVG filter ${svgPace.frames} frames (gap p95 ${r1(svgPace.gapP95)} ms), CSS filter ${cssPace.frames} (gap p95 ${r1(cssPace.gapP95)} ms), celebrate to 3 s`);
    }
  }
  if (JSON_OUT) {
    const pack = (x) => x && ({ rest: x.rest, contrastMin: x.contrastMin, hero: x.hero, hazeMean: x.hazeMean, hazeHold: x.hazeHold, moods: x.moods, left: x.left,
      frames: x.ms.map((m) => ({ t: m.t, mood: m.mood, l: m.read.l, r: m.read.r, hold: m.hold?.name ?? null, region: m.eyes.region, L: m.eyes.L, R: m.eyes.R, head: m.head, body: m.body, soles: m.soles, armUp: m.armUp, contrast: m.contrast ?? m.eyes.contrast ?? null, z: m.z })), floor: x.floor });
    writeFileSync(resolve(JSON_OUT), JSON.stringify({ now: pack(a), still: pack(st), seam: seam.ms.map((m) => ({ t: m.t, mood: m.mood })), before: pack(old), confetti: conf, tiers }, null, 1));
  }
  console.log(`\n${failCount ? C.r : C.g}${C.b}${passCount}/${passCount + failCount} passed${C.x}`);
};

/**
 * The confetti on the real clock: its canvas is read back every animation frame while the clip plays.
 * `eyeBoxes` are the eye regions the stepped run measured, by time.
 */
async function confettiRun(eyeBoxes, probeOn = true, streak = 3, css = null, { throttle = 1, noCap = false, rig = null } = {}) {
  if (REPLAY) return { samples: 0, seen: 0, hits: 0, lastSeen: -1, closest: 1e9, frames: 0, gapP95: null, gapMax: null, openGap: 0 };
  const ctx = await (await pacer()).newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  if (rig) await page.route(`**/animations/${SUMMARY_RIG}.riv*`, (r) => r.fulfill({ body: rig, contentType: 'application/octet-stream', headers: { 'Cache-Control': 'no-store' } }));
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
