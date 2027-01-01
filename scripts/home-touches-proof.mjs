#!/usr/bin/env node
// Home: the live touches AROUND the video Fitty (src/components/fitty/FittyHomeTouches.tsx).
//
// Owner, 2026-12-17: "Video Fitty + live touches": keep the original video Fitty and add small live
// responses around him, not to him ("motion or animation around him, not to him ... Don't overdo it").
//
// The REAL FittyHomeCard (with the real FittyVideo clips) runs in headless Chrome at 360 x 790, DPR 2.
// Since 2026-12-17 Home shows the live Fitty (FittyLive, with its own particle aura, FittyAura) and keeps the video as
// the fallback when the rig cannot load; the touches' motes and sparks are drawn only in that fallback. So this proof
// makes /animations/fitty_live.riv unavailable (the app's own fallback path) and checks the touches around the video.
// Checks, each with a CONTROL that re-injects the bad behaviour into the component's source (served
// through a Vite transform, src/ is never changed) and must go red:
//   1 tap ripple: appears AT the tap point (DOM geometry and pixels) and fades out    controls: no ripple, ripple 60 px off, ripple that never fades
//   2 away: sleepy after the idle time (shortened by the same transform) and wakes on a touch   controls: idle timer removed, wake removed
//   3 long time in the background: back sleepy; a short one brightens instead           control: hidden timer removed
//   4 scroll back to him: a brief brighten                                               control: brighten removed
//   5 a log: a spark burst                                                               control: burst removed
//   6 nothing covers his face: every touch pinned at full strength ON his eyes leaves the eye pixels unchanged
//                                                                                        control: the touch layer put in front of him
//   7 Low Flow: dim and tired, never dead (glow lit, motes moving)                       control: Low Flow glow and motes off
//   8 reduced motion: nothing moves                                                      control: the reduced-motion switch ignored
//   9 only transform and opacity animate                                                control: a ripple animating left/top/width
//  10 frame p95 <= 16.7 ms while touches run (rAF timestamps)                             control: per-frame work during the ripple
//
//   node scripts/home-touches-proof.mjs [--shots <dir>]

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';
import sharp from 'sharp';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let passCount = 0, failCount = 0;
const check = (name, cond, detail = '') => {
  if (cond) passCount += 1; else failCount += 1;
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
/** A control: the check run on the bad build must FAIL. */
const control = (name, checkFailed, detail = '') => check(`CONTROL ${name}: the check goes red on the bad build`, checkFailed, detail);
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const SHOTS = arg('--shots');
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const PORT = Number(process.env.PROOF_PORT || 5213);
const VW = 360, VH = 790, DPR = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (n) => Math.round(n * 10) / 10;

// ── source edits: test timings, and the bad builds for the controls ──
const S = String.fromCharCode(96); // backtick
const EDITS = {
  fastAway: [['AWAY_AFTER_MS = 28_000', 'AWAY_AFTER_MS = 1_500'], ['}, 2000);', '}, 250);']],
  fastHidden: [['LONG_HIDDEN_MS = 10 * 60_000', 'LONG_HIDDEN_MS = 3_000']],
  noripple: [['const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {', 'const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => { return;']],
  offset: [['const x = e.clientX - r.left + BLEED,', 'const x = e.clientX - r.left + BLEED + 60,']],
  stuck: [[`{ opacity: 0, transform: ${S}\${at} scale(1)${S} }],\n      { duration: RIPPLE_MS }`, `{ opacity: 0.9, transform: ${S}\${at} scale(1)${S} }],\n      { fill: 'forwards', duration: RIPPLE_MS }`]],
  noaway: [['&& Date.now() - lastTouch.current >= AWAY_AFTER_MS) setAway(true);', '&& false) setAway(true);']],
  nowake: [['if (away.current) { setAway(false); flash(0.9, 900); }', '']],
  nohidden: [['if (gone > LONG_HIDDEN_MS) setAway(true);\n      else ', '']],
  nobright: [['if (out && en.intersectionRatio >= 0.6) { out = false; if (!away.current) flash(0.8); }', '']],
  nospark: [['if (!burstKey || reduced) return;', 'return;']],
  front: [["inset: -BLEED, zIndex: 0,", "inset: -BLEED, zIndex: 2,"]],
  noreduced: [['const reduced = !!useReducedMotion();', 'const reduced = false && !!useReducedMotion();']],
  layout: [[`[{ opacity: 0.9, transform: ${S}\${at} scale(0.15)${S}, easing: 'ease-out' }, { opacity: 0.75, transform: ${S}\${at} scale(0.6)${S}, offset: 0.4, easing: 'ease-in' }, { opacity: 0, transform: ${S}\${at} scale(1)${S} }]`,
    `[{ opacity: 0.9, left: (x - 8) + 'px', top: (y - 8) + 'px', width: '16px', height: '16px' }, { opacity: 0, left: (x - RING) + 'px', top: (y - RING) + 'px', width: RING * 2 + 'px', height: RING * 2 + 'px' }]`]],
  busy: [['const i = nextRing.current++ % rings.current.length;',
    'const i = nextRing.current++ % rings.current.length; { const t0 = performance.now(); const burn = () => { const s = performance.now(); while (performance.now() - s < 22) { /* per-frame work */ } if (performance.now() - t0 < RIPPLE_MS) requestAnimationFrame(burn); }; requestAnimationFrame(burn); }']],
};
let flags = [];
const transformTouches = (code) => {
  let out = code.replace(/\r\n/g, '\n');
  for (const f of flags) for (const [from, to] of EDITS[f]) {
    if (!out.includes(from)) throw new Error(`edit ${f}: source text not found: ${from.slice(0, 80)}`);
    out = out.replace(from, to);
  }
  return out;
};

const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { FittyHomeCard } from '/src/components/fitty/FittyHomeCard.tsx';
import { fittyReact } from '/src/components/fitty/fittyVictory.ts';
const h = React.createElement;
const q = new URLSearchParams(location.search);
const streak = Number(q.get('streak') || 3);
const tired = q.get('tired') === '1';
try { localStorage.setItem('ff_fitty_show', 'off'); localStorage.setItem('ff_theme', 'dark'); sessionStorage.setItem('ff_fitty_rest', '1'); } catch {}
const input = tired ? { recoveryScore: 12, workoutsToday: 0, sleepHours: 4, steps: 200, waterMl: 0 } : { recoveryScore: 82, workoutsToday: 1, sleepHours: 8, steps: 9000, waterMl: 2000 };
window.__log = () => fittyReact();
createRoot(document.getElementById('root')).render(h('main', { style: { background: '#000', padding: '300px 16px 24px' } },
  h(FittyHomeCard, { streak, input, activeToday: true }),
  h('div', { id: 'spacer', style: { height: 2400 } })));
window.__ready = true;
`;
const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" /><link rel="icon" href="data:," /></head>
<body style="background:#000;margin:0"><div id="root"></div><script type="module" src="/@id/virtual:ht-harness"></script></body></html>`;
const plugin = {
  name: 'home-touches-proof',
  enforce: 'pre',
  resolveId(source) {
    if (source === 'virtual:ht-harness') return '\0ht-harness';
    if (/(^|\/)useAuth(\.tsx?)?$/.test(source)) return '\0ht-auth';
    return null;
  },
  load(id) {
    if (id === '\0ht-harness') return HARNESS;
    if (id === '\0ht-auth') return "const profile = { uid: 'proof', points: 485, streak: 3, goal: 'fat_loss', weight: 72 }; export const useAuth = () => ({ profile, user: { uid: 'proof' }, loading: false }); export default useAuth;";
    return null;
  },
  transform(code, id) {
    if (id.split('?')[0].replace(/\\/g, '/').endsWith('/components/fitty/FittyHomeTouches.tsx') && flags.length) return transformTouches(code);
    return null;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/ht-harness.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};
const vite = await createViteServer({ server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin],
  cacheDir: join(tmpdir(), `fitflow-home-touches-vite-${PORT}`) });
await vite.listen();
const base = `http://127.0.0.1:${PORT}`;
const launch = async () => {
  const args = ['--autoplay-policy=no-user-gesture-required'];
  for (const channel of ['chrome', 'msedge', undefined]) {
    try { return { b: await chromium.launch(channel ? { channel, headless: true, args } : { headless: true, args }), channel: channel || 'chromium' }; } catch { /* next */ }
  }
  throw new Error('no browser');
};
const { b: browser, channel } = await launch();
await warmPage(browser, `${base}/ht-harness.html`);
console.log(`${C.b}Home live touches proof${C.x} ${C.d}(${channel}, ${VW}x${VH} @${DPR}x)${C.x}`);

/** Open the harness with these source edits. */
const open = async ({ edits = [], query = '', reduced = false } = {}) => {
  flags = edits;
  // every page gets the component built with its own edits
  vite.moduleGraph.invalidateAll();
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR, colorScheme: 'dark', reducedMotion: reduced ? 'reduce' : 'no-preference', hasTouch: false });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // the rig cannot load: Home falls back to the video Fitty, around which the touches draw their motes and sparks
  await page.route('**/animations/fitty_live.riv', (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto(`${base}/ht-harness.html?${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready && document.querySelector('[data-testid="fitty-touches"] [data-testid="fitty-video"], [data-testid="fitty-touches"] [data-testid="fitty-live-still"]'), null, { timeout: 60000 });
  await page.waitForTimeout(400);
  return { page, ctx, errors, close: () => ctx.close() };
};
const boxOf = (page) => page.evaluate(() => { const r = document.querySelector('[data-testid="fitty-touches"]').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
/** His frame: the touches box, or on Home's hero (a tall box whose top is headroom, owner-approved variant A 2026-12-18)
 *  the square video Fitty standing on its floor. Taps and his eyes are placed in it; the back layer still spans the box. */
const frameOf = (page) => page.evaluate(() => {
  const t = document.querySelector('[data-testid="fitty-touches"]');
  const tr = t.getBoundingClientRect();
  const v = t.querySelector('[data-testid="fitty-video"]');
  const r = tr.height > tr.width * 1.05 && v ? v.getBoundingClientRect() : tr;
  return { x: r.left, y: r.top, w: r.width, h: r.height, tall: r !== tr };
});
/** The tap in a corner of his frame, where his video is masked to nothing (a tap swaps his clip, so only the touches may
 *  show there) and the touches still show: the old square's lower-left corner; on the tall hero box the video square's
 *  UPPER-left corner, since its lower corners are also the tall box's, where the touch layer's own soft edge hides them. */
const edgeTap = (f) => (f.tall ? { x: f.x + 24, y: f.y + 30 } : { x: f.x + 24, y: f.y + f.h - 30 });
/** Raw RGB pixels of a page region (CSS px). */
const grab = async (page, clip) => {
  const png = await page.screenshot({ clip });
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
};
const diff = (a, b) => {
  let sum = 0; const per = [];
  for (let i = 0; i < a.data.length; i += 3) {
    const d = (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2])) / 3;
    sum += d; per.push(d);
  }
  per.sort((x, y) => x - y);
  return { mean: sum / per.length, p99: per[Math.floor(per.length * 0.99)], max: per[per.length - 1] };
};
/** Pixels in the tier colour (#9DFF00 lime) that were not there before. */
const newLime = (before, after) => {
  let n = 0;
  const lime = (d, i) => d[i + 1] > 120 && d[i + 1] > d[i] * 1.25 && d[i + 1] > d[i + 2] * 2.2;
  for (let i = 0; i < after.data.length; i += 3) if (lime(after.data, i) && !lime(before.data, i)) n++;
  return n;
};
/** Freeze Fitty's own motion so only the touches can change pixels: videos paused at a fixed frame, his breath and face layer still. */
const freezeFitty = async (page) => {
  // his own turn toward the finger (FittyVideo's rig transform) is held still too
  await page.addStyleTag({ content: '.ff-breathe{animation:none!important} [data-testid="fitty-face"]{visibility:hidden!important} [data-testid="fitty-video"] > div{transform:none!important} [data-move]{visibility:hidden!important}' });
  await page.evaluate(async () => {
    // a tap on him starts his point/punch clip: kept still, only the touches may change pixels
    HTMLMediaElement.prototype.play = function play() { return Promise.resolve(); };
    const vids = [...document.querySelectorAll('[data-testid="fitty-video"] video')];
    await Promise.all(vids.map((v) => new Promise((res) => { v.pause(); if (v.readyState < 1) return res(); v.addEventListener('seeked', () => res(), { once: true }); v.currentTime = 0.5; setTimeout(res, 1500); })));
  });
  await page.waitForTimeout(300);
};
/** Every animation inside the touches box, with the properties it animates. */
const touchAnims = (page) => page.evaluate(() => {
  const root = document.querySelector('[data-testid="fitty-touches"]');
  const layer = root.querySelector('[data-touch-layer="back"]');
  return (layer ? layer.getAnimations({ subtree: true }) : []).map((a) => ({
    kind: a.constructor.name, name: a.animationName || null, state: a.playState,
    target: a.effect?.target?.className || a.effect?.target?.getAttribute?.('data-touch') || '',
    props: [...new Set((a.effect?.getKeyframes?.() || []).flatMap((k) => Object.keys(k).filter((p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p))))],
  }));
});

// ═════ 1 tap ripple ═════
/** Tap near his lower-left edge (inside the soft edge of his frame); returns what the check needs. */
const rippleRun = async (edits, label) => {
  const s = await open({ edits });
  const { page } = s;
  await freezeFitty(page);
  const bx = await boxOf(page);
  const fr0 = await frameOf(page);
  // the tall hero box spreads its drifting motes over the tap's clip: held off here, this check is about the ripple only
  if (fr0.tall) await page.addStyleTag({ content: '.ff-touch-motes{display:none!important}' });
  const tap = edgeTap(fr0);
  const clip = { x: Math.round(tap.x - 40), y: Math.round(tap.y - 40), width: 80, height: 80 };
  const before = await grab(page, clip);
  await page.mouse.click(tap.x, tap.y);
  await page.waitForTimeout(140);
  const ringAt = await page.evaluate(() => {
    const rings = [...document.querySelectorAll('[data-touch="ring"]')].filter((el) => el.getAnimations().length && Number(getComputedStyle(el).opacity) > 0.05);
    if (!rings.length) return null;
    const r = rings[0].getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, op: Number(getComputedStyle(rings[0]).opacity) };
  });
  const during = await grab(page, clip);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `ripple-${label}.png`), clip: { x: bx.x - 24, y: bx.y - 24, width: bx.w + 48, height: bx.h + 48 } });
  await page.waitForTimeout(800);
  const after = await grab(page, clip);
  if (process.env.HT_DEBUG) {
    // which layer still holds tier colour at 940 ms: grab again with each one hidden
    const probe = async (css) => { const h = await page.addStyleTag({ content: css }); await page.waitForTimeout(60); const g = await grab(page, clip); await h.evaluate((n) => n.remove()); return newLime(before, g); };
    const info = await page.evaluate((c) => {
      const out = [];
      for (const el of document.querySelectorAll('[data-testid="fitty-touches"] *')) {
        const r = el.getBoundingClientRect(); if (!r.width || r.right < c.x || r.left > c.x + c.width || r.bottom < c.y || r.top > c.y + c.height) continue;
        const cs = getComputedStyle(el); const an = el.getAnimations().map((a) => `${a.animationName || a.constructor.name}:${a.playState}`).join(',');
        if (Number(cs.opacity) > 0.01 && (an || el.tagName === 'SPAN' || el.tagName === 'CANVAS' || el.tagName === 'VIDEO')) out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 30)}[${el.getAttribute('data-touch') || el.getAttribute('data-touch-layer') || ''}] op ${cs.opacity} ${an}`);
      }
      return out;
    }, clip);
    console.log('HT_DEBUG', label, JSON.stringify({ limeAfter: newLime(before, after), backHidden: await probe('[data-touch-layer="back"]{visibility:hidden!important}'), fittyHidden: await probe('[data-touch-layer="fitty"]{visibility:hidden!important}'), videoHidden: await probe('[data-testid="fitty-video"] video{visibility:hidden!important}'), els: info }, null, 1));
    if (SHOTS) { await page.screenshot({ path: join(SHOTS, `ripple-${label}-940.png`), clip }); }
  }
  const left = await page.evaluate(() => [...document.querySelectorAll('[data-touch="ring"],[data-touch="dot"]')].map((el) => Number(getComputedStyle(el).opacity)).reduce((m, o) => Math.max(m, o), 0));
  await s.close();
  const dist = ringAt ? Math.hypot(ringAt.x - tap.x, ringAt.y - tap.y) : Infinity;
  const limeDuring = newLime(before, during), limeAfter = newLime(before, after);
  return {
    at: !!ringAt && dist <= 4 && limeDuring >= 40,
    fades: !!ringAt && left < 0.02 && limeAfter <= 10,
    detail: `ring centre ${ringAt ? `${r1(dist)} px from the finger, opacity ${r1(ringAt.op)}` : 'none'}; new tier-colour pixels at 140 ms ${limeDuring}, at 940 ms ${limeAfter}; strongest touch opacity at 940 ms ${r1(left)}`,
  };
};
console.log(`\n${C.b}1 tap ripple${C.x}`);
{
  const ok = await rippleRun([], 'ok');
  check('the ripple appears at the tap point (centre within 4 px, tier-colour pixels around the finger)', ok.at, ok.detail);
  check('the ripple fades out by 0.94 s', ok.fades, ok.detail);
  const no = await rippleRun(['noripple'], 'noripple');
  control('no ripple', !no.at, no.detail);
  const off = await rippleRun(['offset'], 'offset');
  control('ripple 60 px off the finger', !off.at, off.detail);
  const stuck = await rippleRun(['stuck'], 'stuck');
  control('ripple that never fades', !stuck.fades, stuck.detail);
}

// ═════ 2 away (idle) and wake ═════
const awayRun = async (edits) => {
  const s = await open({ edits: ['fastAway', ...edits] });
  const { page } = s;
  const t0 = Date.now();
  let sleptAt = null;
  while (Date.now() - t0 < 6000) {
    if (await page.evaluate(() => document.querySelector('[data-testid="fitty-touches"]').dataset.away === '1')) { sleptAt = Date.now() - t0; break; }
    await sleep(100);
  }
  const breath = sleptAt == null ? [] : (await touchAnims(page)).filter((a) => a.name === 'ff-touch-breathe' && a.state === 'running');
  // the user comes back: one tap on the page (not on Fitty)
  await page.mouse.click(VW / 2, VH - 40);
  await page.waitForTimeout(250);
  const woke = await page.evaluate(() => document.querySelector('[data-testid="fitty-touches"]').dataset.away === '0');
  const flashAfterWake = (await touchAnims(page)).some((a) => a.target.includes('ff-touch-flash'));
  await s.close();
  return { slept: sleptAt != null && breath.length > 0, woke: sleptAt != null && woke, detail: `sleepy after ${sleptAt ?? 'never (6 s)'} ms with the idle time at 1.5 s, breathing glow ${breath.length ? 'running' : 'none'}; after a tap away=${woke ? '0' : '1'}, wake brighten ${flashAfterWake ? 'ran' : 'none'}` };
};
console.log(`\n${C.b}2 away and wake${C.x} ${C.d}(idle time shortened 28 s -> 1.5 s by the proof's source edit)${C.x}`);
{
  const ok = await awayRun([]);
  check('left alone, he turns sleepy (dim, slow breathing glow)', ok.slept, ok.detail);
  check('one interaction wakes him', ok.woke, ok.detail);
  const noaway = await awayRun(['noaway']);
  control('idle timer removed', !noaway.slept, noaway.detail);
  const nowake = await awayRun(['nowake']);
  control('wake removed', !nowake.woke, nowake.detail);
}

// ═════ 3 back from the background ═════
const hiddenRun = async (edits) => {
  const s = await open({ edits: ['fastHidden', ...edits] });
  const { page } = s;
  const setVis = (v) => page.evaluate((st) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => st }); document.dispatchEvent(new Event('visibilitychange')); }, v);
  // short trip (1 s): a brighten, not sleepy
  await setVis('hidden'); await sleep(1000); await setVis('visible');
  await page.waitForTimeout(120);
  const short = await page.evaluate(() => document.querySelector('[data-testid="fitty-touches"]').dataset.away);
  const shortFlash = (await touchAnims(page)).some((a) => a.target.includes('ff-touch-flash'));
  await page.waitForTimeout(900);
  // long trip (3.5 s with the 10 min shortened to 3 s): back sleepy, waiting for a touch
  await setVis('hidden'); await sleep(3500); await setVis('visible');
  await page.waitForTimeout(150);
  const long = await page.evaluate(() => document.querySelector('[data-testid="fitty-touches"]').dataset.away);
  await page.mouse.click(VW / 2, VH - 40);
  await page.waitForTimeout(200);
  const after = await page.evaluate(() => document.querySelector('[data-testid="fitty-touches"]').dataset.away);
  await s.close();
  return { ok: short === '0' && shortFlash && long === '1' && after === '0', longSleepy: long === '1', detail: `short trip: away=${short}, brighten ${shortFlash ? 'ran' : 'none'}; long trip: away=${long}; after a tap away=${after}` };
};
console.log(`\n${C.b}3 back from the background${C.x} ${C.d}(10 min shortened to 3 s)${C.x}`);
{
  const ok = await hiddenRun([]);
  check('a short trip away brightens him; a long one brings him back sleepy until a touch', ok.ok, ok.detail);
  const bad = await hiddenRun(['nohidden']);
  control('hidden timer removed', !bad.longSleepy, bad.detail);
}

// ═════ 4 scroll back ═════
const scrollRun = async (edits) => {
  const s = await open({ edits });
  const { page } = s;
  await page.evaluate(() => window.scrollTo(0, 1600));
  await page.waitForTimeout(400);
  const runOff = await page.evaluate(() => document.querySelector('[data-testid="fitty-touches"]').dataset.run);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  const flash = (await touchAnims(page)).filter((a) => a.target.includes('ff-touch-flash'));
  const runOn = await page.evaluate(() => document.querySelector('[data-testid="fitty-touches"]').dataset.run);
  await s.close();
  return { ok: flash.length > 0, detail: `off-screen data-run=${runOff}, back on screen data-run=${runOn}, brighten animations ${flash.length}` , paused: runOff === '0' && runOn === '1' };
};
console.log(`\n${C.b}4 scroll back to him${C.x}`);
{
  const ok = await scrollRun([]);
  check('scrolling back to him brightens his light once', ok.ok, ok.detail);
  check('off-screen the touches pause, and run again on screen', ok.paused, ok.detail);
  const bad = await scrollRun(['nobright']);
  control('brighten removed', !bad.ok, bad.detail);
}

// ═════ 5 a log: spark burst ═════
const sparkRun = async (edits, label) => {
  const s = await open({ edits });
  const { page } = s;
  await page.evaluate(() => window.__log());
  await page.waitForTimeout(260);
  const sparks = await page.evaluate(() => [...document.querySelectorAll('[data-touch="spark"]')].filter((el) => el.getAnimations().some((a) => a.playState === 'running')).length);
  const bx = await boxOf(page);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `spark-${label}.png`), clip: { x: bx.x - 24, y: bx.y - 24, width: bx.w + 48, height: bx.h + 48 } });
  await page.waitForTimeout(1000);
  const left = await page.evaluate(() => [...document.querySelectorAll('[data-touch="spark"]')].filter((el) => el.getAnimations().length).length);
  await s.close();
  return { ok: sparks >= 8 && left === 0, detail: `sparks moving at 260 ms: ${sparks}; still running at 1.26 s: ${left}` };
};
console.log(`\n${C.b}5 a log${C.x}`);
{
  const ok = await sparkRun([], 'ok');
  check('a log plays a short spark burst (0.5-1.2 s) around him', ok.ok, ok.detail);
  const bad = await sparkRun(['nospark'], 'nospark');
  control('burst removed', !bad.ok, bad.detail);
}

// ═════ 6 nothing covers his face ═════
// The worst case: every touch element pinned at full strength, centred ON his eyes, compared with no touches at all.
const faceRun = async (edits, label) => {
  const s = await open({ edits });
  const { page } = s;
  await freezeFitty(page);
  const bx = await boxOf(page);
  // his eyes in the idle frame: x 196-266, y 134-148 of 480 (FittyVideo EYES), so x 39-58 %, y 25-34 %
  const fr = await frameOf(page);
  const eyes = { x: Math.round(fr.x + fr.w * 0.39), y: Math.round(fr.y + fr.h * 0.25), width: Math.round(fr.w * 0.19), height: Math.round(fr.h * 0.09) };
  await page.addStyleTag({ content: '#ht-off [data-touch-layer="back"]{display:none!important}' });
  await page.evaluate(() => { document.querySelector('main').id = 'ht-off'; });
  await page.waitForTimeout(150);
  const without = await grab(page, eyes);
  const ex = eyes.x + eyes.width / 2 - bx.x + 14, ey = eyes.y + eyes.height / 2 - bx.y + 14; // in the back layer (bleed 14)
  await page.addStyleTag({ content: `
    [data-touch-layer="back"] [data-touch="ring"], [data-touch-layer="back"] [data-touch="dot"] { opacity: 1 !important; transform: translate(${ex - 44}px, ${ey - 44}px) scale(0.6) !important; }
    [data-touch-layer="back"] [data-touch="spark"] { opacity: 1 !important; transform: translate(${ex - 2}px, ${ey - 2}px) scale(3) !important; }
    [data-touch-layer="back"] .ff-touch-flash, [data-touch-layer="back"] .ff-touch-glow { opacity: 1 !important; animation: none !important; }
    [data-touch-layer="back"] .ff-mote { opacity: 1 !important; animation: none !important; left: ${((ex - 14) / bx.w) * 100}% !important; bottom: 70% !important; }` });
  await page.evaluate(() => { document.querySelector('main').id = ''; });
  await page.waitForTimeout(150);
  const withT = await grab(page, eyes);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `face-${label}.png`), clip: { x: bx.x - 24, y: bx.y - 24, width: bx.w + 48, height: bx.h + 48 } });
  await s.close();
  const d = diff(without, withT);
  return { ok: d.mean <= 1 && d.p99 <= 6, detail: `eye region ${eyes.width}x${eyes.height} CSS px: mean change ${r1(d.mean)}, p99 ${r1(d.p99)}, max ${r1(d.max)} (of 255)` };
};
console.log(`\n${C.b}6 nothing covers his face${C.x}`);
{
  const ok = await faceRun([], 'ok');
  check('every touch pinned on his eyes at full strength leaves his eyes unchanged (mean <= 1, p99 <= 6 of 255)', ok.ok, ok.detail);
  const bad = await faceRun(['front'], 'front');
  control('touch layer in front of him', !bad.ok, bad.detail);
}

// ═════ 7 Low Flow ═════
const lowRun = async (css) => {
  const s = await open({ query: 'tired=1' });
  const { page } = s;
  if (css) await page.addStyleTag({ content: css });
  await page.waitForTimeout(300);
  const samples = [];
  for (let i = 0; i < 8; i++) {
    samples.push(await page.evaluate(() => {
      const root = document.querySelector('[data-testid="fitty-touches"]');
      const glow = root.querySelector('.ff-touch-glow');
      const motes = [...root.querySelectorAll('.ff-mote')].filter((m) => getComputedStyle(m).display !== 'none' && m.getAnimations().some((a) => a.playState === 'running'));
      return { low: root.dataset.low, glow: glow ? Number(getComputedStyle(glow).opacity) : 0, motes: motes.length, layer: Number(getComputedStyle(root.querySelector('.ff-touch-motes') || root).opacity) };
    }));
    await sleep(400);
  }
  await s.close();
  const minGlow = Math.min(...samples.map((x) => x.glow)), maxGlow = Math.max(...samples.map((x) => x.glow));
  const motes = Math.min(...samples.map((x) => x.motes));
  return { ok: samples[0].low === '1' && minGlow >= 0.15 && maxGlow <= 0.55 && motes >= 2 && samples[0].layer > 0, detail: `data-low=${samples[0].low}; glow opacity ${r1(minGlow * 100) / 100}-${r1(maxGlow * 100) / 100} over 3.2 s (normal 0.6); motes moving ${motes}; mote layer opacity ${samples[0].layer}` };
};
console.log(`\n${C.b}7 Low Flow${C.x}`);
{
  const ok = await lowRun(null);
  check('Low Flow: dimmer than normal, still lit and moving (never dead)', ok.ok, ok.detail);
  const bad = await lowRun('[data-low="1"] .ff-touch-glow{opacity:0!important;animation:none!important} [data-low="1"] .ff-mote{display:none!important}');
  control('Low Flow glow and motes off', !bad.ok, bad.detail);
}

// ═════ 8 reduced motion ═════
const reducedRun = async (edits) => {
  const s = await open({ edits, reduced: true });
  const { page } = s;
  const tp = edgeTap(await frameOf(page));
  await page.mouse.click(tp.x, tp.y);
  await page.evaluate(() => window.__log());
  await page.waitForTimeout(200);
  const anims = await touchAnims(page);
  await s.close();
  return { ok: anims.length === 0, detail: `animations in the touches under reduced motion: ${anims.length}${anims.length ? ` (${[...new Set(anims.map((a) => a.target))].join(', ')})` : ''}` };
};
console.log(`\n${C.b}8 reduced motion${C.x}`);
{
  const ok = await reducedRun([]);
  check('reduced motion: after a tap and a log nothing in the touches moves', ok.ok, ok.detail);
  const bad = await reducedRun(['noreduced']);
  control('reduced-motion switch ignored', !bad.ok, bad.detail);
}

// ═════ 9 transform and opacity only, 10 frame pacing ═════
/** Taps every 250 ms around him, a log each second, for 4 s; collects rAF gaps (timestamps) and the animated properties. */
const paceRun = async (edits, { off = false } = {}) => {
  const s = await open({ edits });
  const { page } = s;
  if (off) await page.addStyleTag({ content: '[data-touch-layer="back"]{display:none!important}' });
  const bx = await frameOf(page);
  await page.evaluate(() => {
    window.__gaps = []; let last = 0; window.__pacing = true;
    const loop = (ts) => { if (last) window.__gaps.push(ts - last); last = ts; if (window.__pacing) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
  const props = new Set();
  const pts = [[0.15, 0.8], [0.85, 0.75], [0.5, 0.95], [0.1, 0.45], [0.9, 0.4], [0.3, 0.2], [0.7, 0.25], [0.5, 0.6]];
  const t0 = Date.now();
  let i = 0;
  while (Date.now() - t0 < 4000) {
    const [px, py] = pts[i % pts.length];
    await page.mouse.click(bx.x + bx.w * px, bx.y + bx.h * py);
    if (i % 4 === 0) await page.evaluate(() => window.__log());
    for (const a of await touchAnims(page)) a.props.forEach((p) => props.add(p));
    i++;
    await sleep(250);
  }
  const gaps = await page.evaluate(() => { window.__pacing = false; return window.__gaps; });
  await s.close();
  const g = gaps.slice(5).sort((x, y) => x - y);
  const q = (p) => g[Math.min(g.length - 1, Math.floor(p * g.length))];
  return { p50: q(0.5), p95: q(0.95), max: g[g.length - 1], frames: g.length, props: [...props].sort() };
};
console.log(`\n${C.b}9 transform and opacity only${C.x}`);
const ok9 = await paceRun([]);
{
  const okProps = ok9.props.length > 0 && ok9.props.every((p) => p === 'opacity' || p === 'transform');
  check('every touch animation moves only transform and opacity', okProps, `animated properties: ${ok9.props.join(', ') || 'none seen'}`);
  const bad = await paceRun(['layout']);
  control('a ripple animating left/top/width', !bad.props.every((p) => p === 'opacity' || p === 'transform'), `animated properties: ${bad.props.join(', ')}`);
}
console.log(`\n${C.b}10 frame pacing${C.x} ${C.d}(rAF timestamps, 4 s of taps every 250 ms and a log every second)${C.x}`);
{
  const base0 = await paceRun([], { off: true });
  console.log(`  ${C.d}baseline, touches hidden: p50 ${r1(base0.p50)} p95 ${r1(base0.p95)} max ${r1(base0.max)} ms, ${base0.frames} frames${C.x}`);
  check('frame p95 <= 16.7 ms while the touches run', ok9.p95 <= 16.7, `p50 ${r1(ok9.p50)} p95 ${r1(ok9.p95)} max ${r1(ok9.max)} ms, ${ok9.frames} frames`);
  const bad = await paceRun(['busy']);
  control('per-frame work during the ripple', !(bad.p95 <= 16.7), `p50 ${r1(bad.p50)} p95 ${r1(bad.p95)} max ${r1(bad.max)} ms, ${bad.frames} frames`);
}

await browser.close();
await vite.close();
console.log(`\n${C.b}${failCount ? C.r : C.g}${passCount}/${passCount + failCount} passed${C.x}`);
process.exit(failCount ? 1 : 0);
