#!/usr/bin/env node
// Measures the THIRD version of every live reaction (react-<r>3, at each streak tier) on a RENDER of a rig file, and compares it with
// the beat table src/components/fitty/liveBeats.ts derives from the acting timelines (x3Beats). Lead 2026-12-18: "measure them on a
// render of the merged rig's demo riv instead of deriving them from the timelines".
//
// How: the rig plays in headless Chrome (the app's own runtime, @rive-app/canvas, state machine MascotSM, the view model's `tier`
// number and react-<r>3 trigger) on a stepped clock (Playwright page.clock, 1/60 s a step), and each frame's canvas pixels give:
//   feet   the lowest lit row (lift-off: 6 px or more over the rest floor; touchdown: back within 2 px)
//   light  the lit-pixel count of bright lens/aura light (a star or burst: a jump of 25% or more within 3 frames)
//   motion the summed change from the frame before (a hit / hard stop: a frame where motion falls to under 35% of the peak of the
//          8 frames before it, after that peak was a real move)
// Frames are counted from the frame the trigger reached the file (its frame 0), on the clock, f = ms * 60 / 1000.
// Output: per reaction and tier, each planned beat with the nearest measured event of its kind and the difference in frames.
//
//   node scripts/fitty-x3-beats-measure.mjs --riv public/animations/demo/fitty_rig_D.riv [--json out.json]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const RIV = resolve(arg('--riv') ?? 'public/animations/demo/fitty_rig_D.riv');
const JSON_OUT = arg('--json');
const PORT = Number(process.env.PROOF_PORT || 5199);
const REACTIONS = (arg('--only') ?? 'workout,streak,badge,chest,rank').split(',');
const TIERS = [0, 1, 2, 3];
const FRAMES = 300;
const bytes = readFileSync(RIV);
const text = bytes.toString('latin1');
const CONTRACT = process.argv.includes('--contract');
// --v12: measure versions 1 and 2 (react-<r>, react-<r>2) and react-poke against LIVE_BEATS instead (the tables of the file at LIVE_RIG_BLOB);
// run on that file it is the detector's own control: its beats were measured there frame by frame, so they must come back within 3 frames
const V12 = process.argv.includes('--v12');
const missing = REACTIONS.filter((r) => !text.includes(`react-${r}3`));
if (missing.length && !CONTRACT && !V12) { console.log(`${RIV}: no react-<r>3 for ${missing.join(', ')}: nothing to measure (the merged rig has not landed in this file)`); process.exit(2); }
if (!CONTRACT && !V12 && !/\btier\b/.test(text)) { console.log(`${RIV}: no view model number "tier"`); process.exit(2); }

const HARNESS = `
import { Rive, Layout, Fit, Alignment } from '@rive-app/canvas';
const c = document.createElement('canvas'); c.width = 480; c.height = 780; c.style.width = '480px'; c.style.height = '780px';
document.body.appendChild(c);
const r = new Rive({ src: '/x3.riv', canvas: c, stateMachines: 'MascotSM', autoplay: true, autoBind: true,
  layout: new Layout({ fit: Fit.Contain, alignment: Alignment.BottomCenter }), onLoad: () => { r.resizeDrawingSurfaceToCanvas(); window.__loaded = true; } });
window.__isReady = () => !!(window.__loaded && r.viewModelInstance && r.viewModelInstance.trigger('celebrate'));
const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
let prev = null;
window.__contract = () => { const vm = r.viewModelInstance; const dvm = r.defaultViewModel && r.defaultViewModel();
  return { artboard: r.activeArtboard, bounds: r.bounds, stateMachines: r.stateMachineNames, animations: ((r.contents?.artboards ?? []).find((a) => a.name === 'Fitty')?.animations ?? r.animationNames),
    viewModel: dvm ? dvm.name : null, properties: vm ? vm.properties.map((p) => ({ name: p.name, type: String(p.type) })) : [] }; };
window.__fire = (name, tier) => { const vm = r.viewModelInstance; let n = null; try { n = vm.number('tier'); } catch {} if (n) n.value = tier; vm.trigger(name).trigger(); window.__at = performance.now(); prev = null; };
window.__sample = () => {
  g.canvas.width = 120; g.canvas.height = 195; g.clearRect(0, 0, 120, 195); g.drawImage(c, 0, 0, 120, 195);
  const d = g.getImageData(0, 0, 120, 195).data;
  let feet = -1, light = 0, motion = 0, lime = 0, white = 0, top = -1; const lum = new Float32Array(120 * 195);
  for (let y = 0; y < 195; y += 1) for (let x = 0; x < 120; x += 1) { const i = (y * 120 + x) * 4; const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; lum[y * 120 + x] = l; if (l >= 30) { feet = y; if (top < 0) top = y; } if (l >= 170) light += 1; if (d[i + 1] >= 150 && d[i + 2] < 110 && d[i + 1] > d[i] + 30) lime += 1; if (d[i] >= 200 && d[i + 1] >= 200 && d[i + 2] >= 200) white += 1; if (prev) motion += Math.abs(l - prev[y * 120 + x]); }
  prev = lum;
  return { t: performance.now() - window.__at, feet: feet * 4, top: top * 4, light, lime, white, motion: Math.round(motion) };
};`;
const vite = await createViteServer({ server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', cacheDir: join(tmpdir(), `fitflow-x3-vite-${PORT}`),
  plugins: [{ name: 'x3', enforce: 'pre', resolveId: (s) => (s === 'virtual:x3' ? '\0x3' : null), load: (id) => (id === '\0x3' ? HARNESS : null),
    configureServer(server) { server.middlewares.use(async (req, res, next) => {
      if (req.url === '/x3.riv') { res.setHeader('Content-Type', 'application/octet-stream'); return res.end(bytes); }
      if (req.url !== '/x3.html') return next();
      res.setHeader('Content-Type', 'text/html'); res.end(await server.transformIndexHtml(req.url, '<!DOCTYPE html><html><body style="margin:0;background:#000"><script type="module" src="/@id/virtual:x3"></script></body></html>'));
    }); } }] });
await vite.listen();
const browser = await chromium.launch({ headless: true, args: ['--disable-accelerated-2d-canvas'] });
const { x3Beats, LIVE_BEATS } = await import('../src/components/fitty/liveBeats.ts');

/** The events of one render, in frames. */
const events = (s) => {
  const f = s.map((x) => ({ ...x, f: (x.t * 60) / 1000 }));
  const rest = f.slice(0, 8).reduce((a, x) => Math.max(a, x.feet), 0);
  const out = { go: [], land: [], star: [], stop: [] };
  let up = false;
  for (const x of f) { if (!up && x.feet < rest - 6) { up = true; out.go.push(x.f); } else if (up && x.feet >= rest - 2) { up = false; out.land.push(x.f); } }
  for (let i = 3; i < f.length; i += 1) if (f[i].light >= Math.max(40, f[i - 3].light * 1.25) && !out.star.some((v) => f[i].f - v < 20)) out.star.push(f[i].f);
  const peak = Math.max(...f.map((x) => x.motion));
  for (let i = 8; i < f.length; i += 1) { const before = Math.max(...f.slice(i - 8, i).map((x) => x.motion)); if (before >= peak * 0.2 && f[i].motion < before * 0.35 && !out.stop.some((v) => f[i].f - v < 10)) out.stop.push(f[i].f); }
  return out;
};
const results = [];
if (CONTRACT) {
  // --contract: what src drives (FittyLive, FittyRigLook, WinScreens, StreakFitty) must all be in the file, by name and type
  const NEED = { trigger: ['celebrate', 'hype', 'react-poke', ...REACTIONS.flatMap((x) => [`react-${x}`, `react-${x}2`, `react-${x}3`])],
    number: ['mood', 'lens', 'ribbon', 'fx', 'lookX', 'lookY', 'handPose', 'tier'] };
  let c;
  try {
    const page = await (await browser.newContext({ viewport: { width: 480, height: 780 } })).newPage();
    page.on('console', (m) => { if (m.type() === 'error') console.log('page:', m.text()); }); page.on('pageerror', (e) => console.log('page error:', e.message));
    await page.goto(`http://127.0.0.1:${PORT}/x3.html`, { waitUntil: 'commit', timeout: 120000 });
    await page.waitForFunction(() => window.__isReady && window.__isReady(), null, { timeout: 120000 });
    c = await page.evaluate(() => window.__contract());
  } finally { await browser.close(); await vite.close(); }
  const has = (n, ty) => c.properties.some((p) => p.name === n && p.type.toLowerCase().includes(ty));
  const lacks = Object.entries(NEED).flatMap(([ty, list]) => list.filter((n) => !has(n, ty)).map((n) => `${ty} ${n}`));
  const b = c.bounds ?? {};
  console.log(`contract ${RIV}\n  artboard ${c.artboard} ${b.maxX - b.minX}x${b.maxY - b.minY}; view model ${c.viewModel}; state machines ${c.stateMachines.join(', ')}`);
  console.log(`  ${c.properties.length} properties: ${c.properties.map((p) => `${p.name}:${p.type}`).join(', ')}`);
  console.log(`  ${c.animations.length} timelines (this runtime does not give their names or lengths: check those in the rig source)`);
  const notInBytes = Object.values(NEED).flat().filter((n) => !text.includes(n));
  if (notInBytes.length) lacks.push(...notInBytes.map((n) => `bytes ${n}`));
  const ok = c.artboard === 'Fitty' && b.maxX - b.minX === 480 && b.maxY - b.minY === 720 && c.viewModel === 'MascotVM' && c.stateMachines.includes('MascotSM') && !lacks.length;
  console.log(lacks.length ? `  MISSING: ${lacks.join(', ')}` : '  every name src drives is there');
  console.log(ok ? 'CONTRACT OK' : 'CONTRACT FAIL');
  if (JSON_OUT) writeFileSync(resolve(JSON_OUT), JSON.stringify({ riv: RIV, ...c, lacks }, null, 1));
  process.exit(ok ? 0 : 1);
}
try {
  const jobs = V12
    ? [...REACTIONS.flatMap((r) => ['', '2'].map((v) => ({ name: `react-${r}${v}`, tier: 0, plan: LIVE_BEATS[`react-${r}${v}`].filter((b) => b.kind !== 'ui') }))), { name: 'react-poke', tier: 0, plan: LIVE_BEATS['react-poke'].filter((b) => b.kind !== 'ui') }]
    : REACTIONS.flatMap((r) => TIERS.map((tier) => ({ name: `react-${r}3`, tier, plan: x3Beats(r, tier) })));
  for (const { name, tier, plan } of jobs) {
    const r = name.replace(/^react-/, '');
    const render = async () => {
      const ctx = await browser.newContext({ viewport: { width: 480, height: 780 }, deviceScaleFactor: 1 });
      try {
        const page = await ctx.newPage();
        await page.clock.install({ time: new Date('2026-12-18T10:00:00') });
        await page.goto(`http://127.0.0.1:${PORT}/x3.html`, { waitUntil: 'commit', timeout: 120000 });
        for (let i = 0; i < 400 && !(await page.evaluate(() => !!(window.__isReady && window.__isReady()))); i += 1) { await page.clock.runFor(16); await new Promise((ok) => setTimeout(ok, 10)); }
        await page.clock.pauseAt(new Date('2026-12-18T10:01:00'));
        for (let i = 0; i < 90; i += 1) await page.clock.runFor(1000 / 60); // 1.5 s of idle: the rest pose
        await page.evaluate(([n, t]) => window.__fire(n, t), [name, tier]);
        const out = [];
        for (let i = 0; i < FRAMES; i += 1) { await page.clock.runFor(1000 / 60); out.push(await page.evaluate(() => window.__sample())); }
        return out;
      } finally { await ctx.close(); }
    };
    let s = null;
    for (let attempt = 1; !s; attempt += 1) { try { s = await render(); } catch (e) { if (attempt >= 3) throw e; console.log(`${name} tier ${tier}: render failed (${String(e.message).split('\n')[0]}), again`); } }
    const ev = events(s);
    const rows = plan.map((b) => { const list = ev[b.kind] ?? []; const near = list.length ? list.reduce((a, v) => (Math.abs(v - b.f) < Math.abs(a - b.f) ? v : a)) : null; return { ...b, measured: near === null ? null : Math.round(near), diff: near === null ? null : Math.round(near - b.f) }; });
    results.push({ trigger: name, reaction: r, tier, events: Object.fromEntries(Object.entries(ev).map(([k, v]) => [k, v.map(Math.round)])), rows, samples: s.map((x) => [Math.round(x.t), x.feet, x.top, x.light, x.lime, x.white, x.motion]) });
    console.log(`${name}${V12 ? '' : ` tier ${tier}`}: ${rows.map((x) => `${x.kind} ${x.s} plan f${x.f} render ${x.measured === null ? 'none' : `f${x.measured} (${x.diff >= 0 ? '+' : ''}${x.diff})`}`).join('; ')}`);
  }
} finally { await browser.close(); await vite.close(); }
if (JSON_OUT) { mkdirSync(resolve(JSON_OUT, '..'), { recursive: true }); writeFileSync(resolve(JSON_OUT), JSON.stringify({ riv: RIV, results }, null, 1)); }
const off = results.flatMap((x) => x.rows.filter((b) => b.diff === null || Math.abs(b.diff) > 3).map((b) => `${x.trigger}${V12 ? '' : `@${x.tier}`} ${b.kind} f${b.f} -> ${b.measured ?? 'none'}`));
console.log(off.length ? `\n${off.length} planned beats more than 3 frames from the render:\n  ${off.join('\n  ')}` : '\nevery planned beat is within 3 frames of the render');
process.exit(0);
