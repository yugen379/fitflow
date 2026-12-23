#!/usr/bin/env node
// Celebration evidence harness (Codex r10, 2026-12-14): hard numbers for the reward celebrations, so an
// outside critic does not have to take them on trust. It plays the owner's QA demo
// (zz-preview/qa/flow.html: the real src/ celebration code with demo data) end to end, three missions
// and the Grand Finale, in headless Chrome at 360 x 790, DPR 3, with the CPU throttled 4x
// (CDP Emulation.setCPUThrottlingRate), and asserts:
//
//  a) CLEAR ZONES. Every changing total ([data-total], its own box) and its label ([data-total-label],
//     its words) keeps a 24 CSS px clear rectangle. Every animation frame, every particle is measured
//     against it: the canvas particles through the dev-only window.__fxProbe hook (XpFountain's balls,
//     hero orb and flights, the Grand Chest's BallFlight, and the confetti cannon, which draws on the
//     main thread while the probe listens), and the DOM sparkles (small aria-hidden / pointer-events-none
//     pieces with no text that are moving, and expanding rings: their stroke, not their box).
//     A particle with alpha < 0.05 is not drawn. Fails on any intrusion.
//  b) ONE VALUE PER FRAME. Every frame, each [data-total] and [data-testid=odometer-flip] shows exactly one
//     visible text layer (a digit column never holds two glyphs at once), it parses as one number, and the
//     numbers it shows run monotonically to its final value. Each count (the Odometer's own first frame
//     to its final value, retargets included) takes 600-900 ms; its final value is held >= 300 ms before
//     the next beat (the screen changing, a chest phase, the quest chest's flight, another total
//     starting), and 300-500 ms where a beat is chained to the count by itself (the quest chest's
//     flight after "+N", the Grand Chest's next screen after the meter).
//  c) NO FROZEN TABLEAU. A screenshot every 100 ms (120 x 263 greyscale). On every celebration screen,
//     until its button is pressed, no stretch over 900 ms in which the frame does not change
//     (a change: >= 6 pixels differ by > 8 levels; less is sub-threshold noise).
//  d) FRAME PACING without capture overhead, in its own run (no probe, no screenshots, no
//     screencast): a rAF delta logger and PerformanceObserver (long animation frames with their
//     scripts, long tasks). Per screen p50 / p95 / max; asserts p95 <= 33 ms and no gap > 100 ms.
//     CTA tap-to-settle: the click on a main button to the first frame the dialog answered it
//     (its screen, chest phase, skip or flight changed) <= 250 ms.
//  e) Every screen's main button is usable (enabled, opaque, on screen) by 2000 ms. A screen that is
//     over sooner (the 900 ms quick jump of a later win) is reported as exempt, not passed.
//
// Each check has a CONTROL that must make it FAIL: the old spark bug put back (icon sparks falling across the number below), the
// Odometer's hidden sizer digits made visible (two layers), the screen frozen 1.5 s (a still of it laid
// over it), a 150 ms busy loop, the button clock moved to 2.6 s. Each control proves it was applied.
//
//   npm run proof:celebrate                    all runs and controls
//   node scripts/celebrate-evidence.mjs --only=pace|evidence|controls   one part
//   --out=<dir>   where the JSON goes (default: <tmp>/celebrate-evidence)   CE_DEBUG=1 for progress
//
// Needs zz-preview/ (the owner's phone demo, kept out of git). The server is its own (port 5320, its
// own Vite cache), so it never disturbs the demo the phone is using on 5299.

import { build, createServer as createViteServer, preview } from 'vite';
import { readdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { warmPage } from './vite-warm.mjs';
import sharp from 'sharp';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACE_INSTRUMENT, runFlow, gapStats, missionStats, bigGaps, screenTable, MISSIONS } from './celebrate-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split('=')[1] : d; };
const ONLY = arg('only', 'all');
const OUT = path.resolve(arg('out', path.join(os.tmpdir(), 'celebrate-evidence')));
const PORT = Number(arg('port', 5320));
const ONLY_MISSIONS = arg('missions', '') ? MISSIONS.filter((m) => arg('missions', '').split(',').includes(m.kind)) : MISSIONS;
const TRACE = process.argv.includes('--trace');
const PROD = process.argv.includes('--prod');
const REPEAT = Number(arg('repeat', 1));
const PROFILE = process.argv.includes('--profile');
const W = 360; const H = 790; const DPR = 3; const CPU = 4;
const CLEAR = 24;
const C = { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dbg = (...a) => { if (process.env.CE_DEBUG) console.log(C.d, ...a, C.x); };
let pass = 0; let fail = 0; const fails = [];
const check = (name, ok, detail = '') => {
  if (ok) pass += 1; else { fail += 1; fails.push(name); }
  console.log(`  ${ok ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const info = (s) => console.log(`  ${C.d}${s}${C.x}`);
const section = (s) => console.log(`\n${C.b}${s}${C.x}`);
const CELEBRATING = (s) => s !== 'menu' && s !== 'perfect-home';

if (!existsSync(path.join(ROOT, 'zz-preview/qa/flow.html')) || !existsSync(path.join(ROOT, 'zz-preview/vite.qa.mjs'))) {
  console.error('zz-preview/qa/flow.html is missing: the QA demo lives in the owner checkout (not in git). Copy zz-preview/ here first.');
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

// ── controls: source changes made in the Vite transform, for one run only ──
const CONTROLS = {
  // a) the old bug, made sure: the summary icons' sparks fly down onto the number under them, and keep
  //    doing it (a one-off 0.5 s burst can fall between two frames of a page this busy)
  clear: [
    { file: /celebrate[\\/]AnimatedIcons\.tsx$/, from: 'const a = Math.PI + 0.5 + (n > 1 ? (i / (n - 1)) : 0.5) * (Math.PI - 1);', to: 'const a = Math.PI / 2 + (i - n / 2) * 0.08;' },
    { file: /celebrate[\\/]AnimatedIcons\.tsx$/, from: 'transition={{ duration: 0.5, delay: delay + 0.22, ease: physOut }}', to: 'transition={{ duration: 0.5, delay: delay + 0.22, ease: physOut, repeat: Infinity }}' },
  ],
  // b) two digit layers: the box's hidden sizer digits made visible under the live value
  value: [{ file: /celebrate[\\/]Odometer\.tsx$/, from: 'className="invisible whitespace-nowrap"', to: 'className="whitespace-nowrap"' }],
  // f) CONTINUE on the summary leaves with its totals wherever they are (the app until 2026-12-24)
  settle: [{ file: /fitty[\\/]FittyVictoryStage\.tsx$/, from: "if (step === 'summary' && !summaryCounted && !skipped && !still) {", to: 'if (false) {' }],
  // e) the button's clock moved past 2 s
  cta: [{ file: /celebrate[\\/]motionKit\.ts$/, from: 'export const CTA_AT_MS = 1600;', to: 'export const CTA_AT_MS = 2600;' }],
};
let control = null;
const hits = new Set();
const plugin = {
  name: 'celebrate-evidence',
  enforce: 'pre',
  transform(code, id) {
    if (!control || !CONTROLS[control]) return null;
    let src = null;
    for (const c of CONTROLS[control]) {
      if (!c.file.test(id.split('?')[0])) continue;
      src ??= code.replace(/\r\n/g, '\n');
      if (!src.includes(c.from)) continue;
      hits.add(`${control}:${c.from}`);
      src = src.split(c.from).join(c.to);
    }
    return src;
  },
};

// ── the evidence instruments (the evidence run only: they cost frames) ──
const EVIDENCE_INSTRUMENT = () => {
  const E = (window.__ev = { frame: 0, intr: {}, closest: {}, probes: 0, sparks: 0, values: {}, beats: [], seenSrc: {} });
  const cur = () => window.__cur();
  const opacityOf = (el) => { let op = 1; for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); op *= Number(cs.opacity); if (cs.visibility === 'hidden' || cs.display === 'none') return 0; } return op; };
  const words = (el) => { const rg = document.createRange(); rg.selectNodeContents(el); const r = rg.getBoundingClientRect(); return r.width && r.height ? r : null; };
  // the clear zones of this frame: each total's own box, each label's words, inflated by 24 px
  let zf = -1; let zones = [];
  const zonesNow = () => {
    if (zf === E.frame) return zones;
    zf = E.frame; zones = [];
    const dlg = document.querySelector('[data-testid="grand-finale"], [data-testid="fitty-victory"]');
    if (!dlg) return zones;
    document.querySelectorAll('[data-total], [data-total-label]').forEach((el) => {
      if (opacityOf(el) < 0.2) return;
      const isLabel = !el.hasAttribute('data-total');
      const r = isLabel ? words(el) : el.getBoundingClientRect();
      if (!r || !r.width || r.bottom < 0 || r.top > innerHeight) return;
      zones.push({ name: isLabel ? `${el.getAttribute('data-total-label')}:label` : el.getAttribute('data-total'), el, l: r.left, t: r.top, r: r.right, b: r.bottom });
    });
    return zones;
  };
  const hit = (src, x, y, rad, ring) => {
    const s = cur();
    (E.seenSrc[s] ||= {})[src] = ((E.seenSrc[s] || {})[src] || 0) + 1;
    for (const z of zonesNow()) {
      const dx = Math.max(z.l - x, 0, x - z.r); const dy = Math.max(z.t - y, 0, y - z.b);
      const near = Math.hypot(dx, dy);
      let gap;
      if (ring) {
        // a ring's stroke crosses the zone when the zone spans its radius
        const far = Math.max(Math.hypot(z.l - x, z.t - y), Math.hypot(z.r - x, z.t - y), Math.hypot(z.l - x, z.b - y), Math.hypot(z.r - x, z.b - y));
        gap = near > ring.r ? near - ring.r - ring.w : far < ring.r - ring.w ? ring.r - ring.w - far : -1;
      } else gap = near - rad;
      const k = `${s}|${src}|${z.name}`;
      if (E.closest[k] === undefined || gap < E.closest[k]) E.closest[k] = Math.round(gap * 10) / 10;
      if (gap < CLEAR_PX) {
        const rec = (E.intr[k] ||= { n: 0, worst: Infinity, at: null });
        rec.n += 1;
        if (gap < rec.worst) { rec.worst = Math.round(gap * 10) / 10; rec.at = { x: Math.round(x), y: Math.round(y), r: Math.round(rad * 10) / 10, zone: [z.l, z.t, z.r, z.b].map(Math.round), wall: Date.now() }; }
      }
    }
  };
  const CLEAR_PX = 24;
  window.__fxProbe = (p) => { if (!(p.a > 0.05) || !Number.isFinite(p.x)) return; E.probes += 1; hit(p.src, p.x, p.y, p.r, null); };
  // DOM sparkles: small, text-free, decorative pieces that move; and expanding rings
  const prevBox = new WeakMap();
  const domSparks = (dlg) => {
    const totals = [...dlg.querySelectorAll('[data-total], [data-total-label], [data-testid="odometer-flip"]')];
    for (const el of dlg.querySelectorAll('span, div')) {
      if (el.childElementCount > 0 && el.textContent.trim()) continue;
      if (el.textContent.trim()) continue;
      const cs = getComputedStyle(el);
      if (cs.position !== 'absolute' && cs.position !== 'fixed') continue;
      const deco = el.closest('[aria-hidden="true"], .pointer-events-none');
      if (!deco) continue;
      if (totals.some((t) => t.contains(el))) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const was = prevBox.get(el);
      prevBox.set(el, [r.left, r.top, r.width, r.height]);
      const moving = !was || was[0] !== r.left || was[1] !== r.top || was[2] !== r.width;
      if (!moving) continue;
      const op = opacityOf(el);
      if (op < 0.05) continue;
      const bw = parseFloat(cs.borderTopWidth) || 0;
      const round = cs.borderTopLeftRadius.includes('%') || parseFloat(cs.borderTopLeftRadius) >= Math.min(r.width, r.height) / 2 - 1;
      const filled = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none';
      const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
      if (bw > 0 && round && !filled && r.width > 30) { E.sparks += 1; hit('dom-ring', cx, cy, 0, { r: r.width / 2, w: bw * (r.width / (el.offsetWidth || r.width)) }); continue; }
      if (r.width > 48 || r.height > 48 || !filled) continue;
      E.sparks += 1;
      hit('dom-spark', cx, cy, Math.max(r.width, r.height) / 2, null);
    }
  };
  // one value per frame
  let cid = 0;
  const idOf = (el) => (el.__cid ||= ++cid);
  const visibleLayers = (el) => [...el.children].filter((c) => !c.classList.contains('sr-only') && (c.textContent || '').trim() && getComputedStyle(c).visibility !== 'hidden' && opacityOf(c) > 0.05);
  const readValues = (s, now) => {
    const wall = Date.now();
    document.querySelectorAll('[data-total]').forEach((el) => {
      if (opacityOf(el) < 0.05) return;
      const layers = visibleLayers(el);
      const live = el.querySelector(':scope > [aria-hidden="true"]:last-child');
      const v = (E.values[`${idOf(el)}`] ||= { name: el.getAttribute('data-total'), step: s, kind: 'odometer', frames: 0, multi: 0, bad: [], seq: [], final: null, count: [] });
      v.frames += 1;
      v.final = (el.querySelector('.sr-only')?.textContent || '').trim();
      if (layers.length !== 1) { v.multi += 1; if (v.bad.length < 5) v.bad.push(layers.map((l) => l.textContent.trim()).join(' / ')); }
      const txt = (live?.textContent || '').trim();
      if (!v.seq.length || v.seq[v.seq.length - 1][0] !== txt) v.seq.push([txt, Math.round(now), wall]);
      const counting = live?.dataset.counting ?? '';
      const lastC = v.count[v.count.length - 1];
      if (!lastC || lastC[0] !== counting) v.count.push([counting, Math.round(now), wall]);
    });
    document.querySelectorAll('[data-testid="odometer-flip"]').forEach((el) => {
      if (opacityOf(el) < 0.05) return;
      const v = (E.values[`${idOf(el)}`] ||= { name: 'streak-flip', step: s, kind: 'flip', frames: 0, multi: 0, bad: [], seq: [], final: null, count: [] });
      v.frames += 1;
      v.final = (el.previousElementSibling?.textContent || '').trim();
      let txt = ''; let blank = false;
      for (const col of el.children) {
        const glyphs = (col.children.length ? [...col.querySelectorAll('span')].filter((g) => !g.classList.contains('invisible')) : [col])
          .filter((g) => (g.textContent || '').trim() && opacityOf(g) > 0.1);
        if (glyphs.length > 1) { v.multi += 1; if (v.bad.length < 5) v.bad.push(glyphs.map((g) => g.textContent).join('/')); }
        if (!glyphs.length) blank = true; else txt += glyphs[0].textContent.trim();
      }
      if (!blank && (!v.seq.length || v.seq[v.seq.length - 1][0] !== txt)) v.seq.push([txt, Math.round(now), wall]);
    });
  };
  // the beats a count's hold is measured to
  let lastBeat = '';
  const tick = (now) => {
    E.frame += 1;
    if (window.__pace && window.__pace.track) {
      const s = cur();
      const dlg = document.querySelector('[data-testid="grand-finale"], [data-testid="fitty-victory"]');
      const b = window.__sig();
      if (b !== lastBeat) { E.beats.push([b, Math.round(now), Date.now()]); lastBeat = b; }
      if (dlg) { readValues(s, now); domSparks(dlg); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

// ── the browser ──
const vite = await createViteServer({
  configFile: path.join(ROOT, 'zz-preview/vite.qa.mjs'),
  root: ROOT,
  cacheDir: path.join(os.tmpdir(), 'ff-celebrate-vite'),
  server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false },
  optimizeDeps: { entries: ['zz-preview/qa/flow.html'] },
  logLevel: 'error',
  plugins: [plugin],
});
await vite.listen();
const DEV_URL = `http://127.0.0.1:${PORT}/zz-preview/qa/flow.html`;
let pageURL = DEV_URL;
/** The same demo as a production build (React's production build, no dev checks, no probe: import.meta.env.DEV is false), served by vite preview. */
const prodServer = async () => {
  const out = path.join(os.tmpdir(), 'ff-celebrate-prod');
  // the dev server set NODE_ENV=development for this process, and a build then keeps import.meta.env.DEV true
  const env0 = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  await build({ configFile: path.join(ROOT, 'zz-preview/vite.qa.mjs'), root: ROOT, cacheDir: path.join(os.tmpdir(), 'ff-celebrate-vite'), logLevel: 'error', mode: 'production',
    build: { outDir: out, emptyOutDir: true, sourcemap: false, rollupOptions: { input: path.join(ROOT, 'zz-preview/qa/flow.html') } } });
  process.env.NODE_ENV = env0;
  // the production build must not carry the dev-only probe
  const leaked = readdirSync(path.join(out, 'assets')).filter((f) => f.endsWith('.js') && readFileSync(path.join(out, 'assets', f), 'utf8').includes('__fxProbe'));
  if (leaked.length) throw new Error(`the production build carries the dev-only probe: ${leaked.join(', ')}`);
  const pv = await preview({ configFile: path.join(ROOT, 'zz-preview/vite.qa.mjs'), root: ROOT, logLevel: 'error', build: { outDir: out }, preview: { port: PORT + 1, host: '127.0.0.1', strictPort: true } });
  return { pv, out, url: `http://127.0.0.1:${PORT + 1}/zz-preview/qa/flow.html` };
};
const launch = async () => {
  // --disable-gpu-compositing: headless Chrome otherwise ticks rAF at the laptop panel's 144 Hz (every gap a
  // multiple of 6.9 ms), so every rAF loop would do 2.4x a 60 Hz phone's work. With software compositing it
  // ticks at 60 Hz, and WebGL (Rive) still runs on the real GPU (ANGLE D3D11); raster stays off the main thread.
  const args = ['--autoplay-policy=no-user-gesture-required', '--lang=en-US', '--disable-gpu-compositing'];
  // real Chrome first: Playwright's own Chromium cannot play the H.264 jump clip, and the stage would fall back to its still
  for (const channel of ['chrome', 'msedge', undefined]) {
    try { return { b: await chromium.launch(channel ? { channel, args } : { args }), channel: channel || 'chromium' }; } catch { /* next */ }
  }
  throw new Error('no browser');
};
const { b: browser, channel } = await launch();
await warmPage(browser, DEV_URL);

/** A fixed busy loop and idle frames, under the throttle: a run on a machine that is busy elsewhere shows up here. */
const CALIBRATE = () => new Promise((done) => {
  let x = 0; for (let i = 0; i < 2e6; i += 1) x += Math.sqrt(i); /* once to warm the JIT, then timed */ const t = performance.now(); for (let i = 0; i < 2e6; i += 1) x += Math.sqrt(i); const busy = performance.now() - t;
  const g = []; let prev = 0;
  const f = (now) => { if (prev) g.push(now - prev); prev = now; if (g.length < 60) requestAnimationFrame(f); else { g.sort((a, b) => a - b); done({ busyMs: Math.round(busy), idleP50: Math.round(g[30] * 10) / 10, idleMax: Math.round(g[59] * 10) / 10, x: x > 0 }); } };
  requestAnimationFrame(f);
});

/** One run of the demo. kind: 'pace' | 'evidence'. */
const run = async ({ kind, missions = MISSIONS, linger, onScreen, ctl = null }) => {
  control = ctl;
  // a control's source change needs fresh modules
  if (ctl) vite.moduleGraph.invalidateAll();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR, isMobile: true, hasTouch: true, locale: 'en-US' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack || e).split('\n').slice(0, 12).join(' | ').slice(0, 400)));
  await page.addInitScript(PACE_INSTRUMENT);
  if (kind === 'evidence') await page.addInitScript(EVIDENCE_INSTRUMENT);
  const cdp = await ctx.newCDPSession(page);
  await page.goto(pageURL, { waitUntil: 'load', timeout: 120000 });
  await page.waitForSelector('[data-testid="demo-menu"]', { timeout: 120000 });
  // the demo's own warm-up (3 s in: the audio engine, the confetti cannon, the Rive files), as on a phone that opened the app a moment ago
  await sleep(4000);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const calib = [await page.evaluate(CALIBRATE)];
  const trace = [];
  if (PROFILE) await page.evaluate(() => { window.__paceMarks = true; });
  if (TRACE || PROFILE) { cdp.on('Tracing.dataCollected', (d) => trace.push(...d.value)); await cdp.send('Tracing.start', { traceConfig: { includedCategories: TRACE ? ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink', 'cc', 'v8', 'blink.user_timing'] : ['blink.user_timing'] } }); }
  if (PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 1000 }); await cdp.send('Profiler.start'); }
  await page.evaluate(() => { window.__pace.track = true; });
  const shots = [];
  let shooting = kind === 'evidence';
  const shooter = (async () => {
    while (shooting) {
      const t = Date.now();
      try {
        const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 / DPR / 3 }, captureBeyondViewport: false });
        shots.push({ wall: t, data: r.data });
      } catch { /* the page is between documents */ }
      const left = 100 - (Date.now() - t);
      if (left > 0) await sleep(left);
    }
  })();
  const api = {
    eval: (src) => page.evaluate(src),
    tap: (x, y) => page.mouse.click(x, y),
    log: dbg,
  };
  let taps = [];
  let err = null;
  try { taps = await runFlow(api, { missions, linger, onScreen: onScreen ? (c, bt) => onScreen({ page, cdp, c, b: bt, shots }) : undefined }); } catch (e) { err = e; }
  shooting = false;
  await shooter;
  const pace = await page.evaluate(() => { const P = window.__pace; P.track = false; return P; });
  if (TRACE || PROFILE) { const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await done; }
  const profile = PROFILE ? (await cdp.send('Profiler.stop')).profile : null;
  const ev = kind === 'evidence' ? await page.evaluate(() => window.__ev) : null;
  calib.push(await page.evaluate(CALIBRATE).catch(() => null));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {});
  await ctx.close();
  control = null;
  if (ctl) vite.moduleGraph.invalidateAll();
  if (err) throw err;
  return { calib, pace, ev, shots, taps, errors, profile, trace: TRACE ? traceSummary(trace) : null, marks: trace.filter((e) => /^ff:/.test(e.name) && (e.ph === 'R' || e.ph === 'I' || e.ph === 'n' || e.ph === 'b' || e.ph === 'X' || true)).map((e) => [e.name.slice(3), e.ts]).sort((a, b) => a[1] - b[1]) };
};

// ── analysis ──
const num = (s) => { const m = String(s).replace(/,/g, '').match(/-?\d+(\.\d+)?/g); return m && m.length === 1 ? Number(m[0]) : NaN; };

/** b) one value per frame, monotone, and the count / hold timings. */
const analyseValues = (ev, pace) => {
  const rows = [];
  for (const v of Object.values(ev.values)) {
    const nums = v.seq.map(([t]) => t);
    const parsed = nums.map((t) => ({ t, n: num(t), single: (String(t).replace(/,/g, '').match(/\d+(\.\d+)?/g) || []).length === 1 }));
    const bad = parsed.filter((p) => !p.single || !Number.isFinite(p.n));
    const final = num(v.final);
    const ns = parsed.map((p) => p.n).filter(Number.isFinite);
    const up = Number.isFinite(final) && ns.length ? final >= ns[0] : true;
    let mono = true;
    for (let i = 1; i < ns.length; i += 1) if (up ? ns[i] < ns[i - 1] : ns[i] > ns[i - 1]) mono = false;
    // count episodes: counting '1' .. '0' (a retarget mid-count keeps it at '1')
    const episodes = [];
    let start = null;
    for (const [c, t, wall] of v.count) {
      if (c === '1' && start === null) start = { t, wall };
      if (c === '0' && start !== null) { episodes.push({ ms: t - start.t, endWall: wall, endT: t }); start = null; }
    }
    rows.push({ name: v.name, step: v.step, kind: v.kind, frames: v.frames, values: nums.length, first: nums[0], last: nums[nums.length - 1], final: v.final, multiFrames: v.multi, multiSample: v.bad, badParse: bad.map((p) => p.t).slice(0, 5), monotone: mono, reachesFinal: !Number.isFinite(final) || ns[ns.length - 1] === final, episodes });
  }
  // the hold after each count: the first beat after its final value (a step / phase / flight change,
  // or another total on the same screen starting to count)
  const starts = rows.flatMap((r) => r.episodes.map((e) => ({ r, startWall: e.endWall - e.ms }))).map((x) => x.startWall);
  for (const r of rows) {
    for (const e of r.episodes) {
      const beat = ev.beats.find(([, , wall]) => wall > e.endWall);
      const other = starts.filter((w) => w > e.endWall + 1).sort((a, b) => a - b)[0];
      const tap = (pace.taps || []).find((t) => t.wall > e.endWall - 1);
      const nextAt = Math.min(beat ? beat[2] : Infinity, other ?? Infinity);
      e.holdMs = Number.isFinite(nextAt) ? nextAt - e.endWall : null;
      e.next = !Number.isFinite(nextAt) ? 'none' : nextAt === other ? 'another count' : beat[0];
      e.byTap = !!tap && Number.isFinite(nextAt) && tap.wall <= nextAt + 5;
      // chained to the count by itself: the quest chest's flight after "+N", the Grand Chest's next screen after the meter
      e.chained = !e.byTap && ((r.name === 'chest:amount' && /\|true(false)?$/.test(e.next ?? '') && /:quest\|/.test(e.next ?? '')) || (r.name === 'grand:meter' && /^G:(boost|league)/.test(e.next ?? '')));
    }
  }
  return rows;
};

/** c) frozen stretches per screen, from the 100 ms screenshots. */
const analyseFrozen = async (shots, pace, taps) => {
  const SW = 120; const SH = 263;
  const frames = [];
  for (const s of shots) frames.push({ wall: s.wall, g: await sharp(Buffer.from(s.data, 'base64')).resize(SW, SH, { fit: 'fill' }).greyscale().raw().toBuffer() });
  const steps = pace.steps;
  const stepAt = (wall) => { let s = null; for (const x of steps) { if (x.wall <= wall) s = x; else break; } return s; };
  const out = {};
  let ref = null; let refWall = 0; let refStep = null;
  const close = (until) => {
    if (!refStep || !CELEBRATING(refStep.step)) return;
    const o = (out[refStep.step] ||= { longest: 0, at: 0, frames: 0 });
    // stop at a tap on this screen: a screen that waits after its button was pressed is the user's choice
    const tap = taps.find((t) => t.step === refStep.step && t.wall >= refWall);
    const end = tap ? Math.min(until, tap.wall) : until;
    const len = end - refWall;
    if (len > o.longest) { o.longest = len; o.at = refWall - refStep.wall; }
  };
  for (const f of frames) {
    const s = stepAt(f.wall);
    if (s && CELEBRATING(s.step)) (out[s.step] ||= { longest: 0, at: 0, frames: 0 }).frames += 1;
    if (!ref || s !== refStep) { close(f.wall); ref = f.g; refWall = f.wall; refStep = s; continue; }
    let n = 0;
    for (let p = 0; p < f.g.length; p += 1) if (Math.abs(f.g[p] - ref[p]) > 8) { n += 1; if (n >= 6) break; }
    if (n >= 6) { close(f.wall); ref = f.g; refWall = f.wall; }
  }
  if (frames.length) close(frames[frames.length - 1].wall);
  return out;
};

/** A CPU profile's self time per function (diagnosis only: --profile). */
const topSelf = (prof) => {
  const byId = new Map(prof.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const dt = prof.timeDeltas;
  prof.samples.forEach((id, i) => { const n = byId.get(id); const f = n.callFrame; const k = `${f.functionName || '(anon)'} ${String(f.url).replace(/^.*\/(src|deps)\//, '$1/').replace(/\?.*$/, '')}:${f.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + (dt[i] || 0) / 1000); });
  const parent = new Map(); prof.nodes.forEach((n) => (n.children || []).forEach((c) => parent.set(c, n.id)));
  // inclusive time per app function (the innermost src/ or scripts frame on the stack), and per library
  const app = new Map(); const lib = new Map();
  prof.samples.forEach((id, i) => {
    const ms = (dt[i] || 0) / 1000;
    let k = null; let l = null;
    for (let c = id; c !== undefined; c = parent.get(c)) {
      const f = byId.get(c).callFrame; const u = String(f.url);
      if (!l && /deps\//.test(u)) l = u.replace(/^.*deps\//, '').replace(/\?.*$/, '');
      if (/\/src\//.test(u) || /^(?!http)/.test(u) && u === '' && false) { k = `${f.functionName || '(anon)'} ${u.replace(/^.*\/src\//, 'src/').replace(/\?.*$/, '')}:${f.lineNumber + 1}`; break; }
    }
    const top = byId.get(id).callFrame.functionName;
    k ||= top === '(program)' || top === '(idle)' || top === '(garbage collector)' ? top : '(outside src) ' + (l || byId.get(id).callFrame.url.slice(-40));
    app.set(k, (app.get(k) || 0) + ms);
  });
  return { self: [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, ms]) => [Math.round(ms), k]), app: [...app.entries()].sort((a, b) => b[1] - a[1]).slice(0, 50).map(([k, ms]) => [Math.round(ms), k]) };
};
/** Main-thread time per trace event name (diagnosis only: --trace). Nested events are counted in their own row too. */
const traceSummary = (ev) => {
  const main = new Set(ev.filter((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain').map((e) => `${e.pid}:${e.tid}`));
  const by = {};
  for (const e of ev) { if (e.ph !== 'X' || !main.has(`${e.pid}:${e.tid}`)) continue; const k = e.name; (by[k] ||= { n: 0, ms: 0, max: 0 }); by[k].n += 1; by[k].ms += (e.dur || 0) / 1000; by[k].max = Math.max(by[k].max, (e.dur || 0) / 1000); }
  return Object.entries(by).sort((a, b) => b[1].ms - a[1].ms).slice(0, 40).map(([k, v]) => [Math.round(v.ms), v.n, Math.round(v.max), k]);
};
/** App-attributed time per screen, the samples lined up with the screens' user-timing marks. */
const perStep = (prof, marks) => {
  const byId = new Map(prof.nodes.map((n) => [n.id, n]));
  const parent = new Map(); prof.nodes.forEach((n) => (n.children || []).forEach((c) => parent.set(c, n.id)));
  const out = {};
  let t = prof.startTime; let mi = -1;
  prof.samples.forEach((id, i) => {
    t += prof.timeDeltas[i] || 0;
    while (mi + 1 < marks.length && marks[mi + 1][1] <= t) mi += 1;
    const step = mi >= 0 ? marks[mi][0] : 'before';
    const ms = (prof.timeDeltas[i] || 0) / 1000;
    let k = null; let lib = null;
    for (let c = id; c !== undefined; c = parent.get(c)) {
      const f = byId.get(c).callFrame; const u = String(f.url);
      if (!lib && /deps\//.test(u)) lib = u.replace(/^.*deps\//, '').replace(/\?.*$/, '').replace(/\.js$/, '');
      if (/\/src\//.test(u)) { k = `${f.functionName || '(anon)'} ${u.replace(/^.*\/src\//, '').replace(/\?.*$/, '')}`; break; }
    }
    const top = byId.get(id).callFrame.functionName;
    k ||= /^\((program|idle|garbage collector)\)$/.test(top) ? top : `[${lib || 'native'}]`;
    const o = (out[step] ||= {}); o[k] = (o[k] || 0) + ms;
  });
  return Object.fromEntries(Object.entries(out).map(([s, o]) => [s, Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${Math.round(v)} ${k}`)]));
};
const report = {};
const save = () => writeFileSync(path.join(OUT, 'celebrate-evidence.json'), JSON.stringify(report, null, 1));

const pacingChecks = (pace, label, { assert = true } = {}) => {
  const stats = gapStats(pace.gaps);
  const screens = screenTable(pace);
  const big = bigGaps(pace, 33.4);
  const table = Object.entries(stats).map(([s, v]) => `${s} p50 ${v.p50} p95 ${v.p95} max ${v.max}`);
  table.forEach(info);
  if (!assert) return { stats, screens, big };
  for (const [s, v] of Object.entries(stats)) if (s !== 'ALL') check(`${label} ${s}: p95 <= 33 ms, no gap > 100 ms`, v.p95 <= 33.4 && v.max <= 100, `p50 ${v.p50} p95 ${v.p95} max ${v.max}, ${v.frames} frames`);
  check(`${label} the rAF clock is a 60 Hz one (flow p50 15-18.5 ms)`, stats.ALL && stats.ALL.p50 >= 15 && stats.ALL.p50 <= 18.5, `p50 ${stats.ALL?.p50}`);
  for (const t of pace.taps) check(`${label} tap-to-settle "${t.text}" on ${t.step} <= 250 ms`, t.settleMs !== null && t.settleMs >= 0 && t.settleMs <= 250, `${t.settleMs} ms`);
  return { stats, screens, big };
};
const ctaChecks = (pace, label) => {
  for (const s of screenTable(pace)) {
    if (s.lengthMs < 2000 && (s.ctaMs === null || s.ctaMs > s.lengthMs)) { info(`EXEMPT ${s.step}: over in ${s.lengthMs} ms, before 2000 ms (cta ${s.ctaMs ?? 'never'})`); continue; }
    check(`${label} ${s.step}: button usable by 2000 ms`, s.ctaMs !== null && s.ctaMs <= 2000, `${s.ctaMs ?? 'never'} ms (${s.cta ?? '-'}), screen up ${s.lengthMs} ms`);
  }
};
const clearChecks = (ev, label) => {
  const bad = Object.entries(ev.intr);
  check(`${label} no particle within 24 px of a total or its label`, bad.length === 0, bad.length ? bad.slice(0, 6).map(([k, v]) => `${k} x${v.n} worst ${v.worst}px at ${JSON.stringify(v.at)}`).join('; ') : `${ev.probes} canvas particles + ${ev.sparks} DOM sparkles measured`);
  return bad;
};
/** What the QA demo's wins are worth (zz-preview/qa/flow.tsx STATS and its awards). The page's own "final" is 0 for a total whose turn to count has
 *  not come, so a total left at 0 read as finished (the workout's and the steps' kcal, 2026-12-23): the real values are held here. */
const SUMMARY_REAL = {
  'workout:summary': { 'summary:xp': 60, 'summary:done': 100, 'summary:kcal': 310 },
  'meal:summary': { 'summary:xp': 30, 'summary:kcal': 520, 'summary:protein': 38 },
  'steps:summary': { 'summary:xp': 50, 'summary:steps': 8500, 'summary:kcal': 340 },
};
const unsettled = (rows) => rows.filter((r) => /:summary$/.test(r.step) && /^summary:/.test(r.name) && num(r.last) !== SUMMARY_REAL[r.step]?.[r.name]);
const valueChecks = (rows, label, { timing = true } = {}) => {
  const multi = rows.filter((r) => r.multiFrames > 0);
  check(`${label} one visible text layer per total, every frame`, multi.length === 0, multi.length ? multi.slice(0, 4).map((r) => `${r.step} ${r.name}: ${r.multiFrames} frames e.g. ${r.multiSample[0]}`).join('; ') : `${rows.length} totals, ${rows.reduce((s, r) => s + r.frames, 0)} frames`);
  const parse = rows.filter((r) => r.badParse.length);
  check(`${label} every frame parses as one number`, parse.length === 0, parse.map((r) => `${r.name}: ${r.badParse.join(',')}`).join('; '));
  const mono = rows.filter((r) => !r.monotone || !r.reachesFinal);
  check(`${label} every total runs monotonically to its final value`, mono.length === 0, mono.map((r) => `${r.step} ${r.name}: ${r.first}..${r.last} final ${r.final}`).join('; '));
  const short0 = unsettled(rows);
  check(`${label} every summary total shows its real value before its screen is gone, however early CONTINUE is pressed`, rows.some((r) => /:summary$/.test(r.step)) && short0.length === 0, short0.map((r) => `${r.step} ${r.name}: ${r.last}, real ${SUMMARY_REAL[r.step]?.[r.name]}`).join('; '));
  if (!timing) return;
  const counted = rows.filter((r) => r.values >= 3);
  check(`${label} the counts really animated (totals that showed >= 3 values)`, counted.length >= 6, `${counted.length} of ${rows.length}`);
  const eps = rows.flatMap((r) => r.episodes.map((e) => ({ ...e, name: r.name, step: r.step })));
  const slow = eps.filter((e) => e.ms < 600 || e.ms > 900);
  check(`${label} every count takes 600-900 ms`, eps.length > 0 && slow.length === 0, slow.length ? slow.map((e) => `${e.step} ${e.name} ${e.ms} ms`).join('; ') : `${eps.length} counts, ${Math.min(...eps.map((e) => e.ms))}-${Math.max(...eps.map((e) => e.ms))} ms`);
  const short = eps.filter((e) => e.holdMs !== null && !e.byTap && e.holdMs < 300);
  check(`${label} every final value is held >= 300 ms before the next beat`, short.length === 0, short.length ? short.map((e) => `${e.step} ${e.name} ${e.holdMs} ms -> ${e.next}`).join('; ') : `${eps.filter((e) => e.holdMs !== null).length} holds measured`);
  const chained = eps.filter((e) => e.chained);
  const off = chained.filter((e) => e.holdMs < 300 || e.holdMs > 500);
  check(`${label} a beat chained to a count waits 300-500 ms`, chained.length > 0 && off.length === 0, off.length ? off.map((e) => `${e.step} ${e.name} ${e.holdMs} ms -> ${e.next}`).join('; ') : chained.map((e) => `${e.name} ${e.holdMs} ms`).join(', '));
};
const frozenChecks = (frozen, label) => {
  for (const [s, v] of Object.entries(frozen)) check(`${label} ${s}: no unchanged stretch over 900 ms`, v.longest <= 900, `longest ${v.longest} ms at +${v.at} ms, ${v.frames} shots`);
};

try {
  // ── d) + e) pacing, no capture ──
  if (ONLY === 'all' || ONLY === 'pace') {
    let prod = null;
    if (PROD) { prod = await prodServer(); pageURL = prod.url; }
    section(`Pacing run (${PROD ? 'production build' : 'dev server'}, ${channel}, ${W}x${H} DPR ${DPR}, CPU x${CPU}; rAF logger + PerformanceObserver only, no screenshots; ${REPEAT} run(s), the median one is judged)`);
    const runs = [];
    for (let i = 0; i < REPEAT; i += 1) {
      const one = await run({ kind: 'pace', linger: 1200, missions: ONLY_MISSIONS });
      const st = gapStats(one.pace.gaps);
      info(`run ${i + 1}: flow p95 ${st.ALL?.p95} max ${st.ALL?.max}; calibration before ${JSON.stringify(one.calib[0])} after ${JSON.stringify(one.calib[1])}`);
      runs.push({ one, p95: st.ALL?.p95 ?? Infinity, per: Object.fromEntries(Object.entries(st).map(([k, v]) => [k, [v.p50, v.p95, v.max]])) });
    }
    const r = [...runs].sort((a, b) => a.p95 - b.p95)[Math.floor((runs.length - 1) / 2)].one;
    if (prod) { await prod.pv.close(); pageURL = DEV_URL; }
    const [c0, c1] = r.calib;
    check('pace run: the machine was not busy elsewhere (idle frames at 60 Hz before and after, the fixed busy loop within 1.5x)', !!c0 && !!c1 && c0.idleP50 >= 15 && c0.idleP50 <= 18.5 && c1.idleP50 >= 15 && c1.idleP50 <= 18.5 && Math.max(c0.busyMs, c1.busyMs) / Math.max(1, Math.min(c0.busyMs, c1.busyMs)) <= 1.5, `before ${JSON.stringify(c0)} after ${JSON.stringify(c1)}`);
    const v = pacingChecks(r.pace, 'pace');
    ctaChecks(r.pace, 'cta');
    check('the first win played the real jump clip (the video advanced, no still fallback)', r.pace.video.max > 3 && !r.pace.video.still, `video reached ${r.pace.video.max.toFixed(1)} s, still=${r.pace.video.still}`);
    check('pace run: no page errors', r.errors.length === 0, r.errors.slice(0, 2).join(' | '));
    if (r.profile) { report.profile = topSelf(r.profile); report.profileBy = perStep(r.profile, r.marks); }
    if (r.trace) report.trace = r.trace;
    report.paceRuns = runs.map((x) => ({ p95: x.p95, per: x.per, calib: x.one.calib }));
    report.pace = { build: PROD ? 'production' : 'dev', gaps: r.pace.gaps, steps: r.pace.steps, stats: v.stats, perMission: missionStats(r.pace.gaps), screens: v.screens, bigGaps: v.big, taps: r.pace.taps, loaf: r.pace.loaf, video: r.pace.video, errors: r.errors };
    save();
  }
  // ── a) b) c) evidence, with probes and screenshots ──
  if (ONLY === 'all' || ONLY === 'evidence') {
    section('Evidence run (probe + screenshots every 100 ms; waits 2.2 s on every screen that waits for its button)');
    const r = await run({ kind: 'evidence', linger: 2200, missions: ONLY_MISSIONS });
    const bad = clearChecks(r.ev, 'clear');
    const rows = analyseValues(r.ev, r.pace);
    valueChecks(rows, 'value');
    const frozen = await analyseFrozen(r.shots, r.pace, r.taps);
    frozenChecks(frozen, 'frozen');
    check('evidence run: screenshots every ~100 ms', r.shots.length > 0 && (r.shots[r.shots.length - 1].wall - r.shots[0].wall) / r.shots.length < 160, `${r.shots.length} shots`);
    check('evidence run: the probe saw canvas particles on the chest screens', Object.entries(r.ev.seenSrc).some(([s, o]) => /quest|G:chest/.test(s) && (o.flight || o['grand-flight'])), JSON.stringify(r.ev.seenSrc));
    check('evidence run: the confetti was seen by the probe', Object.values(r.ev.seenSrc).some((o) => o.confetti), '');
    check('evidence run: no page errors', r.errors.length === 0, r.errors.slice(0, 2).join(' | '));
    report.evidence = { intrusions: Object.fromEntries(bad), closest: r.ev.closest, seen: r.ev.seenSrc, values: rows, frozen, screens: screenTable(r.pace), taps: r.taps, errors: r.errors };
    save();
  }
  // ── controls: each must make its check fail ──
  if (ONLY === 'all' || ONLY === 'controls') {
    const one = [MISSIONS[0]];
    section('CONTROL a: the summary icon sparks falling across their numbers again (the old bug)');
    {
      const r = await run({ kind: 'evidence', missions: one, linger: 300, ctl: 'clear' });
      const applied = [...hits].some((h) => h.startsWith('clear:'));
      const n = Object.keys(r.ev.intr).length;
      check('CONTROL clear: applied, and the clear-zone check FAILS', applied && n > 0, `applied=${applied}, ${n} intrusions; closest sparks ${JSON.stringify(Object.fromEntries(Object.entries(r.ev.closest).filter(([k]) => /spark/.test(k))))}; seen ${JSON.stringify(r.ev.seenSrc)}`);
    }
    section('CONTROL b: two digit layers in every total');
    {
      const r = await run({ kind: 'evidence', missions: one, linger: 300, ctl: 'value' });
      const applied = [...hits].some((h) => h.startsWith('value:'));
      const multi = analyseValues(r.ev, r.pace).filter((x) => x.multiFrames > 0).length;
      check('CONTROL value: applied, and the one-layer check FAILS', applied && multi > 0, `applied=${applied}, ${multi} totals with two layers`);
    }
    section('CONTROL c: the screen frozen for 1.5 s (a still of it laid over it)');
    {
      let frozenOn = null;
      const r = await run({
        kind: 'evidence', missions: one, linger: 2600,
        onScreen: async ({ page, c, b }) => {
          if (frozenOn || !b || !b.usable || b.kind !== 'ready') return;
          frozenOn = c;
          const png = await page.screenshot({ type: 'png' });
          await page.evaluate((src) => {
            const img = document.createElement('img');
            img.src = src; img.setAttribute('data-freeze', '1');
            Object.assign(img.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', zIndex: '2147483647', pointerEvents: 'none' });
            document.body.appendChild(img);
            setTimeout(() => img.remove(), 1500);
          }, `data:image/png;base64,${png.toString('base64')}`);
        },
      });
      const frozen = await analyseFrozen(r.shots, r.pace, r.taps);
      const worst = frozenOn && frozen[frozenOn] ? frozen[frozenOn].longest : 0;
      check('CONTROL frozen: applied, and the no-frozen-tableau check FAILS', !!frozenOn && worst > 900, `frozen on ${frozenOn}, longest ${worst} ms`);
    }
    section('CONTROL d: a 150 ms busy loop on the summary');
    {
      let busy = false;
      const r = await run({
        kind: 'pace', missions: one, linger: 300,
        onScreen: async ({ page, c }) => {
          if (busy || !/:summary$/.test(c)) return;
          busy = true;
          await page.evaluate(() => { setTimeout(() => { const t = performance.now(); while (performance.now() - t < 150) { /* busy */ } }, 0); });
        },
      });
      const st = gapStats(r.pace.gaps);
      const sum = Object.entries(st).find(([s]) => /:summary$/.test(s));
      check('CONTROL pacing: applied, and the gap check FAILS', busy && !!sum && sum[1].max > 100, `summary max gap ${sum?.[1].max} ms`);
    }
    section('CONTROL f: CONTINUE on the summary leaves its totals wherever they are');
    {
      const r = await run({ kind: 'evidence', missions: one, linger: 300, ctl: 'settle' });
      const applied = [...hits].some((h) => h.startsWith('settle:'));
      const left = unsettled(analyseValues(r.ev, r.pace));
      check('CONTROL settle: applied, and the "real value before its screen is gone" check FAILS', applied && left.length > 0, `applied=${applied}, ${left.map((x) => `${x.name} ${x.last}`).join(', ')}`);
    }
    section('CONTROL e: the button clock at 2.6 s');
    {
      const r = await run({ kind: 'pace', missions: one, linger: 300, ctl: 'cta' });
      const applied = [...hits].some((h) => h.startsWith('cta:'));
      const late = screenTable(r.pace).filter((s) => s.lengthMs >= 2000 && (s.ctaMs === null || s.ctaMs > 2000));
      check('CONTROL cta: applied, and the 2000 ms button check FAILS', applied && late.length > 0, `applied=${applied}, late: ${late.map((s) => `${s.step} ${s.ctaMs}`).join(', ')}`);
    }
  }
} catch (e) {
  check('the harness ran to the end', false, String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
} finally {
  report.summary = { pass, fail, fails, channel, viewport: `${W}x${H}@${DPR}`, cpu: CPU };
  save();
  await browser.close().catch(() => {});
  await vite.close().catch(() => {});
}
console.log(`\n${fail ? C.r : C.g}${pass} passed, ${fail} failed${C.x}  ${C.d}${path.join(OUT, 'celebrate-evidence.json')}${C.x}`);
if (fail) console.log(`${C.r}failed: ${fails.join('; ')}${C.x}`);
process.exit(fail ? 1 : 0);
