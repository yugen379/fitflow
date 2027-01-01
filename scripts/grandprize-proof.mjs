#!/usr/bin/env node
// Grand Prize proof (owner, 2026-12-14): the Grand Finale that plays when all three daily missions are
// done (lockup -> Grand Chest open and claim -> 2x XP boost -> Weekly League surge -> the Perfect Day
// Home), measured beat by beat on the REAL components (src/components/fitty/celebrate/GrandFinale.tsx,
// GrandFinaleHost.tsx, GrandChest.tsx, LeagueSurge.tsx) through the owner's QA demo
// (zz-preview/qa/flow.html), in headless Chrome at 360 x 790 (and the layout checks at 390 x 844).
//
// The demo's own stand-ins are swapped for a SERVER LEDGER kept in Node (it survives a reload and counts
// every call), modelled line by line on functions/src/xp.ts (claimQuestChestFor, claimTrifectaFor: paid
// once per day as `trifecta_<day>`, a second call answers duplicate with chest 0 / bonus 0). The real
// client (src/services/xpService.ts) runs; only its `callable` is pointed at the ledger.
//
//  1. Reachability and integrity: the finale fires once after the 3rd mission; one ledger entry; every
//     beat once; GRAND_DONE once; the Perfect Day Home after it with the same streak; the numbers agree
//     (chest +N = ledger chest, league +N = ledger xp, the row's rise = +N, the meter's rise = chest, and
//     the meter lands on the account's Energy); a reload mid-finale; Android Back mid-finale; double and
//     rapid taps; mute = zero sounds in the finale.
//  2. Choreography: one total counting at a time; >= 150 ms of anticipation (rattle) before the lid; every
//     total in tabular-nums and landing on its exact value; no particle within 24 px of a total or label;
//     the button usable by 2000 ms on every beat and answering a tap within 250 ms; the finale's length
//     and its taps.
//  3. Motion: frame pacing per beat with the CPU throttled 4x (p95 <= 2 frames, no gap > 100 ms), in its
//     own run (no probe, no screenshots); the button never moves in layout once it is shown; no text
//     leaves the viewport; small text >= 4.5:1.
//  4. Fitty in the finale (it is in the lockup only): present, the rig, the streak's tier, its lenses
//     filter (eyes) mounted, moving (never still for > 1 s while it is up).
//  5. Sound and haptic: each Grand Finale cue within +-50 ms of its measured impact. This is
//     proof:sfxsync's own method: it is run as a child (SFX_ROWS) and its Grand Finale rows are judged
//     here, with its own controls (Grand Finale cues moved 120 ms late must fail).
//
// Every check has a CONTROL: a source change made in the Vite transform for one run (each proven
// applied) or the condition itself re-created, which must make the check FAIL.
//
//   npm run proof:grandprize        PROOF_PORT (default 5400), its own Vite cache; GP_DEBUG=1 progress
//   --only=main|integrity|taps|pace|sheets|wide|controls|sfx    --sfx-rows=<json> reuses a proof:sfxsync dump
//
// Writes tmp/grandprize/*.png (contact sheets, a frame every 100 ms of each beat) and
// tmp/grandprize/result.json. Needs zz-preview/ (the owner's phone demo, kept out of git).

import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { warmPage } from './vite-warm.mjs';
import sharp from 'sharp';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACE_INSTRUMENT, runFlow, MISSIONS, gapStats, screenTable } from './celebrate-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PROOF_PORT || 5400);
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const ONLY = arg('only', 'all').split(',');
const on = (k) => ONLY.includes('all') || ONLY.includes(k);
const OUT = path.join(ROOT, 'tmp/grandprize');
mkdirSync(OUT, { recursive: true });
const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
const dbg = (...a) => { if (process.env.GP_DEBUG) console.log(C.d, ...a, C.x); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FRAME = 1000 / 60;
let pass = 0; let fail = 0; const fails = []; const table = [];
const check = (area, name, ok, detail = '') => {
  if (ok) pass += 1; else { fail += 1; fails.push(name); }
  table.push({ area, name, ok, detail: String(detail).slice(0, 400) });
  console.log(`  ${ok ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${String(detail).slice(0, 400)})${C.x}` : ''}`);
};
const section = (s) => console.log(`\n${C.b}${s}${C.x}`);

if (!existsSync(path.join(ROOT, 'zz-preview/qa/flow.html')) || !existsSync(path.join(ROOT, 'zz-preview/vite.qa.mjs'))) {
  console.error('zz-preview/qa/flow.html is missing: the QA demo lives in the owner checkout (not in git). Copy zz-preview/ here first.');
  process.exit(2);
}

// ── the server ledger (Node), after functions/src/xp.ts ──
const QUEST_XP = { workout: 15, meal: 20, steps: 25 };
const TRIFECTA_CHEST_XP = 100; const TRIFECTA_BONUS_XP = 100; const BOOST_MS = 30 * 60_000;
const newServer = () => ({ points: 485, ledger: {}, calls: [], boostUntil: 0 });
let server = newServer();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const serve = async (name, data) => {
  server.calls.push({ name, data, at: Date.now() });
  await sleep(name === 'claimTrifecta' ? 600 : 250);
  const day = today();
  if (name === 'claimQuestChest') {
    const id = `quest_${data.kind}_${day}`;
    if (server.ledger[id]) return { awarded: 0, points: server.points, level: 1 };
    const xp = QUEST_XP[data.kind] || 0;
    server.ledger[id] = { xp };
    server.points += xp;
    return { awarded: xp, points: server.points, level: 1 };
  }
  if (name === 'claimTrifecta') {
    const id = `trifecta_${day}`;
    if (server.ledger[id]) return { chest: 0, bonus: 0, points: server.points, level: 1, duplicate: true, boostUntil: server.boostUntil };
    const xp = TRIFECTA_CHEST_XP + TRIFECTA_BONUS_XP;
    server.boostUntil = Date.now() + BOOST_MS;
    server.ledger[id] = { xp, chest: TRIFECTA_CHEST_XP, bonus: TRIFECTA_BONUS_XP };
    server.points += xp;
    return { chest: TRIFECTA_CHEST_XP, bonus: TRIFECTA_BONUS_XP, points: server.points, level: 1, boostUntil: server.boostUntil };
  }
  return null;
};
const trifectaPaid = () => Object.keys(server.ledger).filter((k) => k.startsWith('trifecta_')).length;

// ── source changes, in the Vite transform ──
// always on: the demo's stand-ins replaced by the ledger above, and a demo that keeps its day across a reload
const BASE = [
  { file: /zz-preview[\\/]qa[\\/]mockXp\.ts$/, whole: "export * from '/src/services/xpService.ts';\n" },
  { file: /services[\\/]xpService\.ts$/, from: "  const { getFunctions, httpsCallable } = await import('firebase/functions');\n  return (await httpsCallable<I, O>(getFunctions(app), name)(data)).data;", to: '  return (window as unknown as { __gpServer: (n: string, d: unknown) => Promise<O> }).__gpServer(name, data);' },
  { file: /zz-preview[\\/]qa[\\/]flow\.tsx$/, from: '    w.__done[k] = true;\n', to: "    w.__done[k] = true; sessionStorage.setItem('gp_done', JSON.stringify(w.__done));\n" },
  { file: /zz-preview[\\/]qa[\\/]flow\.tsx$/, from: 'reset();\ncreateRoot', to: "if (!sessionStorage.getItem('gp_boot')) reset(); sessionStorage.setItem('gp_boot', '1'); w.__done = JSON.parse(sessionStorage.getItem('gp_done') || 'null') || w.__done;\ncreateRoot" },
];
const CONTROLS = {
  tabular: [{ file: /celebrate[\\/]Odometer\.tsx$/, from: 'style={{ ...style, originX: 0.5, originY: 0.6 }}', to: "style={{ ...style, fontVariantNumeric: 'proportional-nums', originX: 0.5, originY: 0.6 }}" }],
  final: [{ file: /celebrate[\\/]GrandChest\.tsx$/, from: '<Odometer value={chest} prefix="+"', to: '<Odometer value={chest - 1} prefix="+"' }],
  // the league row starts counting with its gain (2026-12-17: REPLACES 'GAIN_AT + COUNT_MS + COUNT_HOLD_MS' -> 450, text that no
  // longer exists since LeagueSurge got its own LEAGUE_COUNT_MS / LEAGUE_HOLD_MS, so the control was never applied)
  league: [{ file: /celebrate[\\/]LeagueSurge\.tsx$/, from: 'const COUNT_AT = GAIN_AT + LEAGUE_COUNT_MS + LEAGUE_HOLD_MS;', to: 'const COUNT_AT = GAIN_AT;' }],
  clear: [{ file: /celebrate[\\/]stage[\\/]engine\.ts$/, from: 'let room = this.room(p.x, p.y, p.size);', to: 'let room = 1;' },
    { file: /celebrate[\\/]stage[\\/]engine\.ts$/, from: 'room = Math.min(room, this.room(p.x - ux / 2, p.y - uy / 2, p.size), this.room(p.x - ux, p.y - uy, p.size));', to: 'room = 1;' }],
  anticipation: [{ file: /celebrate[\\/]GrandChest\.tsx$/, from: 'const popAt = rive ? RIVE_POP_MS : POP_MS;', to: 'const popAt = 0;' }],
  cta: [{ file: /celebrate[\\/]motionKit\.ts$/, from: 'export const CTA_AT_MS = 1600;', to: 'export const CTA_AT_MS = 2600;' }],
  slowtap: [{ file: /celebrate[\\/]GrandFinale\.tsx$/, from: '  const press = () => {\n', to: '  const press = () => {\n    { const t0 = performance.now(); while (performance.now() - t0 < 400) { /* control: a slow answer */ } }\n' }],
  // the frame fixes of 2026-12-17 taken back out: the lockup re-rendered by every finale update, CONTINUE on a landed beat
  // remounting it settled before it leaves
  oldCost: [{ file: /celebrate[\\/]GrandFinale\.tsx$/, from: 'const Lockup = React.memo(LockupBeat);', to: 'const Lockup = LockupBeat;' },
    { file: /celebrate[\\/]GrandFinale\.tsx$/, from: 'if (skipped || pref || Date.now() - movedAt.current >= (AUTO_LANDED[step] ?? Infinity)) { next(); return; }', to: 'if (skipped || pref) { next(); return; }' }],
  busy: [{ file: /celebrate[\\/]GrandFinale\.tsx$/, from: 'stage.at(SNAP_MS, () => { setSnapped(true);', to: 'stage.at(SNAP_MS, () => { { const t0 = performance.now(); while (performance.now() - t0 < 150) { /* control */ } } setSnapped(true);' }],
  // the button padded until the league lands, the padding let go over 1.2 s (2026-12-17: REPLACES the instant padding change:
  // the league now lands (LEAGUE_LANDED_MS 1.7 s) before its button is usable, so an instant change was never seen by the check)
  shift: [{ file: /celebrate[\\/]GrandFinale\.tsx$/, from: 'style={{ minHeight: 52 }}>', to: "style={{ minHeight: 52, paddingBottom: step === 'league' && !leagueLanded ? 30 : 0, transition: 'padding-bottom 1200ms linear' }}>" }],
  viewport: [{ file: /celebrate[\\/]GrandFinale\.tsx$/, from: 'className="mt-4 font-display text-[34px]', to: 'className="mt-4 whitespace-nowrap font-display text-[34px]' }],
  contrast: [{ file: /celebrate[\\/]GrandChest\.tsx$/, from: "const MUTED = 'rgba(255,255,255,0.6)';", to: "const MUTED = 'rgba(255,255,255,0.3)';" }],
  fittyStill: [{ file: /celebrate[\\/]GrandFinale\.tsx$/, from: "import { FittyRigFigure } from '../FittyRigLook';", to: "import { FittyRigFigure, FittyRigStill } from '../FittyRigLook';" },
    { file: /celebrate[\\/]GrandFinale\.tsx$/, from: '<FittyRigFigure tier={tierForStreak(master)} testId="grand-lockup-fitty" />', to: '<div data-testid="grand-lockup-fitty" data-tier={tierForStreak(master)} data-art="still" className="absolute inset-0"><FittyRigStill tier={tierForStreak(master)} /></div>' }],
  // the crown taken out of the lockup: the eyes check must PASS without it (so its FAIL on the real lockup is the crown, not the measure)
  // the crown put back where it was before the owner's fix (2026-12-14): 170 px, on his face
  crownFace: [{ file: /celebrate[\\/]GrandFinale\.tsx$/, from: 'const CROWN_PX = 110;', to: 'const CROWN_PX = 170;' }, { file: /celebrate[\\/]GrandFinale\.tsx$/, from: 'const CROWN_AT_Y = -4;', to: 'const CROWN_AT_Y = 140;' }],
  fittyTier: [{ file: /celebrate[\\/]GrandFinale\.tsx$/, from: '<FittyRigFigure tier={tierForStreak(master)} testId="grand-lockup-fitty" />', to: '<FittyRigFigure tier={tierForStreak(1)} testId="grand-lockup-fitty" />' }],
  double: [{ file: /celebrate[\\/]GrandFinale\.tsx$/, from: '  const leave = useCallback(() => {\n    if (leaving) return;\n', to: '  const leave = useCallback(() => {\n' }],
  // the fix (below) taken back out: a reload replays the chest with what the server answers now
  nocache: [{ file: /services[\\/]xpService\.ts$/, from: 'const paid = r.duplicate ? trifectaPaidToday(uid) : null;', to: 'const paid = null as null | { chest: number; bonus: number };' }],
  meter: [{ file: /celebrate[\\/]GrandChest\.tsx$/, from: 'const before = reward ? Math.max(0, reward.points - reward.chest) : 0;', to: 'const before = reward ? Math.max(0, reward.points - reward.chest - reward.bonus) : 0;' }],
};
let active = [];
const hits = new Set();
const plugin = {
  name: 'grandprize-proof',
  enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0];
    let src = null;
    const apply = (key, c) => {
      if (!c.file.test(file)) return;
      if (c.whole !== undefined) { hits.add(key); src = c.whole; return; }
      src ??= code.replace(/\r\n/g, '\n');
      if (!src.includes(c.from)) return;
      hits.add(key);
      src = src.split(c.from).join(c.to);
    };
    BASE.forEach((c, i) => apply(`base:${i}`, c));
    for (const name of active) CONTROLS[name].forEach((c, i) => apply(`${name}:${i}`, c));
    return src;
  },
};
const applied = (name) => CONTROLS[name].every((_, i) => hits.has(`${name}:${i}`));

// ── the in-page instrument (every frame while the finale is up) ──
const INSTRUMENT = () => {
  const G = (window.__gp = { sounds: [], haptics: [], done: 0, opened: 0, phases: [], win: {}, maxNow: {}, over: [], vals: {}, tab: {}, intr: {}, closest: {}, cta: {}, off: {}, lowc: {}, fitty: [], frames: 0 });
  const cur = () => (window.__cur ? window.__cur() : '?');
  const inFinale = () => !!document.querySelector('[data-testid="grand-finale"]');
  // every sound the page starts (buffers, oscillators, media), and every haptic (the web path is navigator.vibrate)
  const wrap = (proto, kind) => { if (!proto || !proto.start) return; const s = proto.start; proto.start = function (...a) { G.sounds.push([Math.round(performance.now()), cur(), kind]); return s.apply(this, a); }; };
  wrap(window.AudioBufferSourceNode && AudioBufferSourceNode.prototype, 'buffer');
  wrap(window.OscillatorNode && OscillatorNode.prototype, 'osc');
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...a) { if (!(this instanceof HTMLVideoElement) || !this.muted) G.sounds.push([Math.round(performance.now()), cur(), 'media']); return play.apply(this, a); };
  if (navigator.vibrate) { const v = navigator.vibrate.bind(navigator); navigator.vibrate = (p) => { G.haptics.push([Math.round(performance.now()), cur(), p]); return v(p); }; }
  addEventListener('fitty:grand-done', () => { G.done += 1; });
  addEventListener('fitty:grand-finale', () => { G.opened += 1; });
  const opacityOf = (el) => { let op = 1; for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); op *= Number(cs.opacity); if (cs.visibility === 'hidden' || cs.display === 'none') return 0; } return op; };
  const words = (el) => { const rg = document.createRange(); rg.selectNodeContents(el); const r = rg.getBoundingClientRect(); return r.width && r.height ? r : null; };
  // the 24 px clear zone (as proof:totals): every particle the stage, the flight and the cannon draw
  let zf = -1; let zones = [];
  const zonesNow = () => {
    if (zf === G.frames) return zones;
    zf = G.frames; zones = [];
    if (!inFinale()) return zones;
    document.querySelectorAll('[data-total], [data-total-label]').forEach((el) => {
      if (opacityOf(el) < 0.2) return;
      const isLabel = !el.hasAttribute('data-total');
      const r = isLabel ? words(el) : el.getBoundingClientRect();
      if (!r || !r.width || r.bottom < 0 || r.top > innerHeight) return;
      zones.push({ name: isLabel ? `${el.getAttribute('data-total-label')} (label)` : el.getAttribute('data-total'), l: r.left, t: r.top, r: r.right, b: r.bottom });
    });
    return zones;
  };
  window.__fxProbe = (p) => {
    if (!(p.a > 0.05) || !Number.isFinite(p.x) || !inFinale()) return;
    const s = cur();
    for (const z of zonesNow()) {
      const dx = Math.max(z.l - p.x, 0, p.x - z.r); const dy = Math.max(z.t - p.y, 0, p.y - z.b);
      const gap = Math.round((Math.hypot(dx, dy) - p.r) * 10) / 10;
      const k = `${s}|${z.name}`;
      if (!G.closest[k] || gap < G.closest[k].gap) G.closest[k] = { gap, src: p.src };
      if (gap < 24) { const rec = (G.intr[k] ||= { n: 0, worst: Infinity, src: p.src }); rec.n += 1; if (gap < rec.worst) { rec.worst = gap; rec.src = p.src; } }
    }
  };
  // contrast: WCAG relative luminance of the text colour (with every opacity on the way) over the first opaque background
  const rgba = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [r, g, b, a]; };
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c && c[3] > 0.9) return c; } return [0, 0, 0, 1]; };
  let lastSample = 0;
  const sample = (now) => {
    const root = document.querySelector('[data-testid="grand-finale"]');
    const s = cur();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const W = innerWidth; const H = innerHeight;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const txt = n.textContent.trim();
      if (!txt) continue;
      const el = n.parentElement;
      if (el.closest('.sr-only, [aria-hidden="true"].invisible, .invisible')) continue;
      const op = opacityOf(el);
      if (op < 0.2) continue;
      const rg = document.createRange(); rg.selectNodeContents(n); const r = rg.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const key = `${s}|${txt.slice(0, 40)}`;
      // judged at rest only (the same box on two samples running): an entrance sliding in from off screen is not text leaving it
      const box = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`;
      const resting = G._box?.[key] === box; (G._box ||= {})[key] = box;
      if (resting && (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1)) {
        const rec = (G.off[key] ||= { n: 0, worst: 0 }); rec.n += 1; rec.worst = Math.max(rec.worst, Math.round(Math.max(-r.left, r.right - W, -r.top, r.bottom - H)));
      }
      // small text only, settled (opacity > 0.95: an entrance fade is not the resting contrast)
      const cs = getComputedStyle(el);
      const size = parseFloat(cs.fontSize); const bold = Number(cs.fontWeight) >= 700;
      // (a gleam paints its text through background-clip: text; its glyph colour is transparent by design and is skipped here)
      const clipped = [cs.webkitBackgroundClip, cs.backgroundClip].includes('text') || rgba(cs.color)?.[3] === 0;
      if (op > 0.95 && !clipped && (size < 18.66 || (!bold && size < 24))) {
        const fg = rgba(cs.color); if (!fg) continue;
        const bg = bgOf(el); const a = fg[3] * op;
        const mix = [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a));
        const L1 = lum(mix); const L2 = lum(bg);
        const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
        const k2 = `${s}|${txt.slice(0, 40)}`;
        if (!G.lowc[k2] || ratio < G.lowc[k2].ratio) G.lowc[k2] = { ratio: Math.round(ratio * 100) / 100, size, color: cs.color };
      }
    }
    // Fitty: present on the lockup, its tier, its lenses filter, and whether its pixels change
    const f = document.querySelector('[data-testid="grand-lockup-fitty"]');
    if (f) {
      const cv = f.querySelector('[data-rive-name] canvas'); let hash = null; // the rig's own canvas: the first canvas in here is his sparkle aura (FittyAura), which has no lenses and moves by itself
      if (cv && cv.width) {
        try {
          const o = (G._fc ||= document.createElement('canvas')); o.width = 48; o.height = 78;
          const g = o.getContext('2d', { willReadFrequently: true }); g.clearRect(0, 0, 48, 78); g.drawImage(cv, 0, 0, 48, 78);
          const d = g.getImageData(0, 0, 48, 78).data; let h = 0; let ink = 0;
          for (let i = 0; i < d.length; i += 4) { h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) % 1e9; if (d[i + 3] > 20) ink += 1; }
          hash = `${h}:${ink}`;
        } catch { hash = 'tainted'; }
      }
      // The eyes ON SCREEN: the lenses are drawn in the rig's key colour (pure blue, RIG_LENS_KEY; the CSS tier filter
      // recolours them later, drawImage reads them before it), so the eye region is found in the canvas's own pixels and
      // mapped to the screen (opened on a colour's first day he is drawn in his finished colours from the start, 1.6.45: then the
      // lenses are the near-white pixels of his head, the top quarter of his figure); then every element painted over Fitty (the crown, the three badges) that is visible
      // (opacity > 0.1) is intersected with it. covered = the largest share of the eye region under one of them.
      if (cv && cv.width) {
        try {
          const cr = cv.getBoundingClientRect();
          const w = Math.max(1, Math.round(cr.width)); const h = Math.max(1, Math.round(cr.height));
          const o2 = (G._ec ||= document.createElement('canvas')); o2.width = w; o2.height = h;
          const g2 = o2.getContext('2d', { willReadFrequently: true }); g2.clearRect(0, 0, w, h); g2.drawImage(cv, 0, 0, w, h);
          const d2 = g2.getImageData(0, 0, w, h).data;
          let x0 = Infinity; let y0 = Infinity; let x1 = -1; let y1 = -1; let n = 0;
          for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const i = (y * w + x) * 4; if (d2[i + 3] > 100 && d2[i + 2] > 170 && d2[i] < 90 && d2[i + 1] < 90) { n += 1; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
          if (n < 6) { // no key colour: the finished lenses
            let top = -1; let low = -1;
            for (let y = 0; y < h; y += 1) { let ink = 0; for (let x = 0; x < w; x += 1) if (d2[(y * w + x) * 4 + 3] > 100) ink += 1; if (ink > 2) { if (top < 0) top = y; low = y; } }
            n = 0; x0 = Infinity; y0 = Infinity; x1 = -1; y1 = -1;
            for (let y = Math.max(0, top); y < top + (low - top) * 0.25; y += 1) for (let x = 0; x < w; x += 1) { const i = (y * w + x) * 4; if (d2[i + 3] > 100 && d2[i] > 175 && d2[i + 1] > 175 && d2[i + 2] > 175) { n += 1; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
          }
          let eye = null; let cover = 0; let by = '';
          if (n >= 6) {
            eye = { l: cr.left + x0, t: cr.top + y0, r: cr.left + x1 + 1, b: cr.top + y1 + 1 };
            const area = (eye.r - eye.l) * (eye.b - eye.t);
            document.querySelectorAll('[data-testid="grand-crown"], [data-testid="grand-lockup-workout"], [data-testid="grand-lockup-steps"], [data-testid="grand-lockup-meal"]').forEach((el) => {
              if (opacityOf(el) <= 0.1) return;
              const q = el.getBoundingClientRect();
              const ix = Math.max(0, Math.min(eye.r, q.right) - Math.max(eye.l, q.left)); const iy = Math.max(0, Math.min(eye.b, q.bottom) - Math.max(eye.t, q.top));
              const c = (ix * iy) / area;
              if (c > cover) { cover = c; by = el.getAttribute('data-testid'); }
            });
          }
          (G.eyes ||= []).push({ t: Math.round(now), n, eye: eye && Object.fromEntries(Object.entries(eye).map(([k, v]) => [k, Math.round(v)])), cover: Math.round(cover * 100) / 100, by, op: Math.round(opacityOf(f) * 100) / 100, crown: (() => { const c = document.querySelector('[data-testid="grand-crown"]'); if (!c) return null; const q = c.getBoundingClientRect(); return [Math.round(q.left), Math.round(q.top), Math.round(q.right), Math.round(q.bottom)]; })() });
        } catch { (G.eyes ||= []).push({ t: Math.round(now), n: -1 }); }
      }
      const img = f.querySelector('img');
      const r = f.getBoundingClientRect();
      G.fitty.push({ t: Math.round(now), s, art: f.getAttribute('data-art'), tier: f.getAttribute('data-tier'), lens: !!f.querySelector('[data-testid="fitty-lens-filter"]') || !!document.querySelector(`[data-testid="fitty-lens-filter"][data-tier="${f.getAttribute('data-tier')}"]`), hash, img: !!img, canvas: !!cv, w: Math.round(r.width), h: Math.round(r.height), op: Math.round(opacityOf(f) * 100) / 100 });
    }
  };
  const tick = (now) => {
    G.frames += 1;
    if (inFinale()) {
      const s = cur();
      const g = document.querySelector('[data-testid="grand-finale"]');
      const ph = g.querySelector('[data-phase]');
      const phase = `${s}|${ph ? ph.getAttribute('data-phase') : ''}`;
      const last = G.phases[G.phases.length - 1];
      if (!last || last[1] !== phase) G.phases.push([Math.round(now), phase]);
      // the totals: which are counting, their values, tabular digits
      const counting = [];
      document.querySelectorAll('[data-total]').forEach((el) => {
        const name = el.getAttribute('data-total');
        const k = `${s}|${name}`;
        const live = !!el.querySelector('[data-counting="1"]') && opacityOf(el) > 0.05;
        const w = (G.win[k] ||= []); const lw = w[w.length - 1];
        if (live) { counting.push(name); if (!lw || lw[1] !== null) w.push([Math.round(now), null]); } else if (lw && lw[1] === null) lw[1] = Math.round(now);
        const txt = (el.lastElementChild && el.lastElementChild.textContent) || '';
        const v = (G.vals[k] ||= { first: txt, last: txt, at: Math.round(now) });
        if (v.last !== txt) { v.last = txt; v.at = Math.round(now); }
        G.tab[k] = (G.tab[k] ?? true) && /tabular-nums/.test(getComputedStyle(el).fontVariantNumeric);
      });
      if (counting.length > (G.maxNow[s] || 0)) G.maxNow[s] = counting.length;
      if (counting.length > 1) { const key = counting.slice().sort().join(' + '); const rec = G.over.find((o) => o.step === s && o.key === key); if (rec) rec.frames += 1; else G.over.push({ step: s, key, frames: 1 }); }
      // the button: its LAYOUT box (offsets ignore the entrance's transform), once it can be pressed
      const b = window.__cta && window.__cta();
      const btn = g.querySelector('[data-testid="grand-cta"]');
      if (b && b.usable && btn) {
        let top = 0; let left = 0; for (let e = btn; e; e = e.offsetParent) { top += e.offsetTop; left += e.offsetLeft; }
        const c = (G.cta[s] ||= { min: top, max: top, lmin: left, lmax: left, n: 0 });
        c.min = Math.min(c.min, top); c.max = Math.max(c.max, top); c.lmin = Math.min(c.lmin, left); c.lmax = Math.max(c.lmax, left); c.n += 1;
      }
      if (now - lastSample > 95) { lastSample = now; sample(now); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

// ── the server and the browser ──
const vite = await createViteServer({
  configFile: path.join(ROOT, 'zz-preview/vite.qa.mjs'),
  root: ROOT,
  cacheDir: path.join(ROOT, `node_modules/.vite-grandprize-${PORT}`),
  server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false },
  optimizeDeps: { entries: ['zz-preview/qa/flow.html'] },
  logLevel: 'error',
  plugins: [plugin],
});
await vite.listen();
const URL_ = `http://127.0.0.1:${PORT}/zz-preview/qa/flow.html`;
const { tierForStreak } = await vite.ssrLoadModule('/src/components/fitty/fittyTier.ts');
const STREAK = 14;
const TIER = tierForStreak(STREAK);
const browser = await chromium.launch();
await warmPage(browser, URL_);

const STEPS = ['G:lockup', 'G:chest', 'G:boost', 'G:league'];
const curOf = (page) => page.evaluate(() => (window.__cur ? window.__cur() : 'menu')).catch(() => 'nav');

/** Taps a main button that is 'ready' (the screen waits for the user) after `linger` ms; resolves on the Perfect Day home. */
const driveFinale = async (page, { linger = 1500, timeoutMs = 60000, onPoll } = {}) => {
  const t0 = Date.now(); let readyKey = ''; let since = 0;
  for (;;) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`finale did not reach the home (on ${await curOf(page)})`);
    const s = await page.evaluate(() => ({ c: window.__cur(), b: window.__cta(), ph: document.querySelector('[data-testid="grand-chest"]')?.getAttribute('data-phase') ?? '' })).catch(() => null);
    if (!s) { await sleep(100); continue; }
    if (s.c === 'perfect-home') return;
    if (onPoll && (await onPoll(s)) === 'stop') return;
    if (s.c !== 'menu' && s.b && s.b.usable && s.b.kind === 'ready') {
      const key = `${s.c}|${s.b.text}`;
      if (key !== readyKey) { readyKey = key; since = Date.now(); }
      if (Date.now() - since >= linger) { await page.mouse.click(s.b.x, s.b.y); readyKey = ''; await sleep(400); continue; }
    } else readyKey = '';
    await sleep(100);
  }
};

const open = async ({ w = 360, h = 790, controls = [], cpu = 0, instrument = true, mute = false } = {}) => {
  active = controls; hits.clear(); vite.moduleGraph.invalidateAll();
  server = newServer();
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US' });
  await ctx.exposeBinding('__gpServer', (_src, name, data) => serve(name, data));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));
  await page.addInitScript(PACE_INSTRUMENT);
  if (instrument) await page.addInitScript(INSTRUMENT);
  await page.goto(URL_, { waitUntil: 'load', timeout: 120000 });
  await page.waitForSelector('[data-testid="demo-menu"]', { timeout: 120000 });
  await sleep(4000);
  if (mute) await page.evaluate(() => localStorage.setItem('ff_victory_sound', 'off'));
  const cdp = await ctx.newCDPSession(page);
  if (cpu) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await page.evaluate(() => { window.__pace.track = true; });
  const api = { eval: (src) => page.evaluate(src), tap: (x, y) => page.mouse.click(x, y), log: dbg };
  return { ctx, page, cdp, errors, api };
};
const collect = async (page) => page.evaluate(() => ({ gp: window.__gp, pace: window.__pace }));
const close = async (o) => { await o.cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {}); await o.ctx.close(); active = []; vite.moduleGraph.invalidateAll(); };
/** The whole day: three missions, the finale (tapped by the reader in runFlow), the Perfect Day home. */
const fullRun = async (opts = {}) => {
  const o = await open(opts);
  let err = null; let taps = [];
  try { taps = await runFlow(o.api, { missions: MISSIONS, onScreen: opts.onScreen ? (c, b) => opts.onScreen(o, c, b) : undefined }); } catch (e) { err = e; }
  const home = await o.page.evaluate(() => { const h = document.querySelector('[data-testid="demo-perfect-home"]'); return h ? { text: h.innerText.replace(/\s+/g, ' ').slice(0, 600) } : null; }).catch(() => null);
  const data = await collect(o.page);
  const ok = (opts.controls || []).every(applied);
  const srv = JSON.parse(JSON.stringify(server));
  await close(o);
  if (err) console.log(`  ${C.r}run error: ${err.message}${C.x}`);
  return { ...data, taps, home, errors: o.errors, applied: ok, srv, err };
};
const gSteps = (pace) => pace.steps.filter((s) => s.step.startsWith('G:')).map((s) => s.step);
const res = { sizes: {} };

// ── helpers that judge one run ──
const judgeTotals = (gp) => {
  const over = gp.over.filter((o) => o.step.startsWith('G:'));
  return { over, ok: over.length === 0, txt: over.map((o) => `${o.step}: ${o.key} for ${o.frames} frames`).join(' ; ') || 'never' };
};
const intrG = (gp) => Object.entries(gp.intr).filter(([k]) => k.startsWith('G:'));
const anticip = (gp) => {
  const p = gp.phases;
  const r = p.find((x) => x[1] === 'G:chest|rattle'); const o = p.find((x) => x[1] === 'G:chest|open');
  return r && o ? o[0] - r[0] : null;
};
const lastVal = (gp, k) => gp.vals[k]?.last ?? null;
const num = (s) => (s == null ? null : Number(String(s).replace(/[^\d-]/g, '')));
const ctaRows = (pace) => screenTable(pace).filter((r) => r.step.startsWith('G:'));
const tapSettle = (pace) => pace.taps.filter((t) => String(t.step).startsWith('G:'));

let code = 0;
try {
  // ══ 1 + 2: the main run at 360 x 790 ══
  if (on('main')) {
    section('MAIN RUN, 360 x 790: three missions, the Grand Finale played as a reader plays it, the Perfect Day home');
    const r = await fullRun({});
    res.main = { gp: { ...r.gp, fitty: r.gp.fitty.slice(0, 80), eyes: r.gp.eyes }, steps: gSteps(r.pace), srv: r.srv, taps: r.taps, home: r.home, cta: ctaRows(r.pace), settle: tapSettle(r.pace) };
    const steps = gSteps(r.pace);
    section('1) Reachability and integrity');
    check('1 integrity', 'the day ran with no page error', r.errors.length === 0 && !r.err, r.errors[0] || r.err?.message || '');
    check('1 integrity', 'the finale fires exactly once, after the 3rd mission (its lockup is the first G: screen and follows the steps mission)', steps.filter((s) => s === 'G:lockup').length === 1 && r.pace.steps.findIndex((s) => s.step === 'G:lockup') > r.pace.steps.findIndex((s) => s.step.startsWith('steps:')), `G screens: ${steps.join(' > ')}`);
    check('1 integrity', 'every beat plays exactly once, in order: lockup > chest > boost > league', JSON.stringify(steps) === JSON.stringify(STEPS), steps.join(' > '));
    const tri = r.srv.calls.filter((c) => c.name === 'claimTrifecta');
    check('1 integrity', 'the server pays the Trifecta exactly once (one ledger entry, one call)', trifectaPaid() === 1 && Object.keys(r.srv.ledger).filter((k) => k.startsWith('trifecta_')).length === 1 && tri.length === 1, `${tri.length} call(s); ledger ${JSON.stringify(r.srv.ledger)}`);
    check('1 integrity', 'the claim is reported once: GRAND_DONE fires once and the chest\'s claim flight runs once', r.gp.done === 1 && r.gp.phases.filter((p) => p[1] === 'G:chest|flying').length === 1, `done ${r.gp.done}; flying ${r.gp.phases.filter((p) => p[1] === 'G:chest|flying').length}x`);
    const paid = r.srv.ledger[`trifecta_${today()}`] || {};
    const amount = num(lastVal(r.gp, 'G:chest|grand:amount'));
    const gain = num(lastVal(r.gp, 'G:league|league:gain'));
    const m0 = num(r.gp.vals['G:chest|grand:meter']?.first); const m1 = num(lastVal(r.gp, 'G:chest|grand:meter'));
    const me0 = num(r.gp.vals['G:league|league:me']?.first); const me1 = num(lastVal(r.gp, 'G:league|league:me'));
    check('1 integrity', 'the chest shows what the server paid: +chest Energy = the ledger\'s chest', amount === paid.chest, `chest shows +${amount}, ledger chest ${paid.chest}`);
    check('1 integrity', 'the league\'s "+N Energy" = the ledger\'s Trifecta xp (chest + bonus), and the row rises by exactly that', gain === paid.xp && me1 - me0 === paid.xp, `+${gain} shown, row ${me0} -> ${me1}, ledger xp ${paid.xp}`);
    check('1 integrity', 'single source of truth: the finale\'s Energy meter rises by the chest and lands on the account\'s Energy (the server\'s points)', m1 - m0 === paid.chest && m1 === r.srv.points, `meter ${m0} -> ${m1}; server points ${r.srv.points}`);
    const homeStreak = r.home && /\b14\b/.test(r.home.text);
    const flame = num(lastVal(r.gp, 'G:lockup|lockup:streak'));
    check('1 integrity', 'the Perfect Day home follows, and its streak is the finale\'s Super Streak', !!r.home && flame === STREAK && homeStreak && /perfect|3\s*\/\s*3|all/i.test(r.home.text), `streak ${flame}; home: ${r.home ? r.home.text.slice(0, 160) : 'none'}`);
    section('2) Choreography');
    const tt = judgeTotals(r.gp);
    check('2 choreography', 'one focal point: on no frame of the finale are two totals counting', tt.ok, `${tt.txt}; most at once: ${Object.entries(r.gp.maxNow).map(([s, n]) => `${s} ${n}`).join(', ')}`);
    const a = anticip(r.gp);
    check('2 choreography', 'anticipation: the chest rattles >= 150 ms before its lid bursts', a !== null && a >= 150, `${a} ms rattle -> open`);
    const totals = Object.keys(r.gp.tab).filter((k) => k.startsWith('G:'));
    check('2 choreography', 'every total in the finale is in tabular-nums', totals.length >= 4 && totals.every((k) => r.gp.tab[k]), totals.map((k) => `${k} ${r.gp.tab[k] ? 'tab' : 'PROPORTIONAL'}`).join(', '));
    check('2 choreography', 'every total lands on its exact final value (chest = ledger chest, gain = ledger xp, row = before + xp, streak = 14)', amount === paid.chest && gain === paid.xp && me1 === me0 + paid.xp && flame === STREAK, `+${amount} / +${gain} / ${me0}->${me1} / ${flame}`);
    const ig = intrG(r.gp);
    check('2 choreography', 'no particle within 24 px of a number or its label, on any frame of the finale', ig.length === 0, ig.map(([k, v]) => `${k} ${v.worst}px by ${v.src}`).join(' ; ') || `closest: ${Object.entries(r.gp.closest).filter(([k]) => k.startsWith('G:')).sort((x, y) => x[1].gap - y[1].gap).slice(0, 3).map(([k, v]) => `${k} ${v.gap}px`).join(', ')}`);
    const cr = ctaRows(r.pace);
    check('2 choreography', 'the button is usable within 1900 ms on every beat', cr.length === 4 && cr.every((x) => x.ctaMs !== null && x.ctaMs <= 1900), cr.map((x) => `${x.step} ${x.ctaMs} ms`).join(', '));
    const st = tapSettle(r.pace);
    check('2 choreography', 'every tap on the button is answered within 250 ms', st.length >= 2 && st.every((x) => x.settleMs !== null && x.settleMs >= 0 && x.settleMs <= 250), st.map((x) => `${x.step} "${x.text}" ${x.settleMs} ms`).join(', '));
    const g0 = r.pace.steps.find((s) => s.step === 'G:lockup'); const hm = r.pace.steps.find((s) => s.step === 'perfect-home' && g0 && s.start > g0.start);
    res.main.length = g0 && hm ? Math.round(hm.start - g0.start) : null;
    res.main.gtaps = r.taps.filter((x) => x.step.startsWith('G:')).length;
    console.log(`  ${C.d}finale length to the home: ${res.main.length} ms with ${res.main.gtaps} taps (${r.taps.filter((x) => x.step.startsWith('G:')).map((x) => `${x.step} ${x.text}`).join(', ')}); beats: ${cr.map((x) => `${x.step} ${x.lengthMs} ms`).join(', ')}${C.x}`);
    // owner 2026-12-16 ("after each one ... a button ... like Duolingo"): REPLACES "two taps": one press per screen
check('2 choreography', 'the finale reaches the home in five presses (lockup CONTINUE, the tap that opens the chest [owner 2027-01-01], CLAIM REWARDS, boost CONTINUE, league CONTINUE) and under 20 s for a reader', res.main.gtaps === 5 && res.main.length !== null && res.main.length < 20000, `${res.main.length} ms, ${res.main.gtaps} taps`);
    section('3) Layout (360 x 790)');
    const shifts = Object.entries(r.gp.cta).filter(([s]) => s.startsWith('G:'));
    check('3 motion', 'the button never moves in layout once it is shown (per beat, layout box)', shifts.length >= 3 && shifts.every(([, c]) => c.max - c.min <= 1 && c.lmax - c.lmin <= 1), shifts.map(([s, c]) => `${s} ${c.max - c.min}px`).join(', '));
    const off = Object.entries(r.gp.off);
    check('3 motion', 'no visible text leaves the viewport on any beat', off.length === 0, off.map(([k, v]) => `${k} by ${v.worst}px`).join(' ; ') || 'none');
    const low = Object.entries(r.gp.lowc).filter(([, v]) => v.ratio < 4.5);
    check('3 motion', 'small text is >= 4.5:1 against its background', Object.keys(r.gp.lowc).length > 3 && low.length === 0, low.map(([k, v]) => `${k} ${v.ratio}:1`).join(' ; ') || `lowest ${Object.entries(r.gp.lowc).sort((x, y) => x[1].ratio - y[1].ratio).slice(0, 2).map(([k, v]) => `${k} ${v.ratio}:1`).join(', ')}`);
    section('4) Fitty in the finale');
    const fs = r.gp.fitty;
    const fStep = [...new Set(fs.map((f) => f.s))];
    check('4 fitty', 'Fitty is present in the finale (on the lockup), visible and sized', fs.length > 5 && fs.some((f) => f.op > 0.5 && f.w > 100), `${fs.length} samples on ${fStep.join(', ')}; ${fs[0] ? `${fs[0].w}x${fs[0].h}, opacity ${fs[0].op}` : ''}`);
    const fUp = fs.filter((f) => f.t - fs[0].t >= 400);
    const fFirst = fs.find((f) => f.art === 'rive' && f.op > 0.5);
    res.main.fittyUpMs = fFirst ? fFirst.t - fs[0].t : null;
    check('4 fitty', 'it is the one rig (fitty_rig, its live Rive canvas) from 400 ms in (as the finale fades in), never a still', fUp.length > 5 && fUp.every((f) => f.canvas && f.art === 'rive'), `rig up ${res.main.fittyUpMs} ms after the lockup starts; ${[...new Set(fUp.map((f) => `${f.art}/${f.canvas ? 'canvas' : f.img ? 'img' : '?'}`))].join(', ')}`);
    check('4 fitty', `its tier colour matches the ${STREAK}-day streak (${TIER}), and its lenses filter (the eyes) is mounted for it`, fs.length > 0 && fs.every((f) => f.tier === TIER) && fs.every((f) => f.lens), [...new Set(fs.map((f) => `${f.tier} lens ${f.lens}`))].join(', '));
    const ec = eyesClear(r.gp);
    res.main.eyes = ec;
    check('4 fitty', 'his eyes are on screen for the whole beat: the lens region is found in his own pixels on every sample, and the crown and badges never cover any of it', ec.ok, ec.txt);
    const still = maxStill(fs);
    check('4 fitty', 'it moves: never still for more than 1 s while it is up (its canvas pixels, every 100 ms)', still.measured && still.max <= 1000, still.txt);
    section('1) mute');
    {
      const gs = r.gp.sounds.filter((x) => x[1].startsWith('G:'));
      res.main.sounds = gs.length;
      console.log(`  ${C.d}with sound on, the finale started ${gs.length} sounds and ${r.gp.haptics.filter((x) => x[1].startsWith('G:')).length} haptics${C.x}`);
    }
  }

  // ══ 1: mute, reload ══
  if (on('integrity')) {
    section('1) MUTE: the sound switched off before the day starts');
    {
      const r = await fullRun({ mute: true });
      const gs = r.gp.sounds.filter((x) => x[1].startsWith('G:'));
      check('1 integrity', 'muted: the finale starts zero sounds (buffers, oscillators, media)', gs.length === 0 && gSteps(r.pace).length === 4, `${gs.length} sounds; ${r.gp.haptics.filter((x) => x[1].startsWith('G:')).length} haptics still play`);
      if (res.main?.sounds === undefined) { const on1 = await fullRun({}); res.main = { ...(res.main || {}), sounds: on1.gp.sounds.filter((x) => x[1].startsWith('G:')).length }; }
      check('1 integrity', 'CONTROL: the same counter hears the finale with the sound on', (res.main?.sounds ?? 0) > 5, `${res.main?.sounds} sounds with the sound on`);
    }
    section('1) RELOAD mid-finale (on the open chest, before CLAIM REWARDS; and on the league)');
    const reloadRun = async (at, controls = []) => {
      const o = await open({ controls });
      let err = null; let reloaded = false; let after = null;
      try {
        await runFlow(o.api, { missions: MISSIONS.slice(0, 2) });
        const b = await o.page.evaluate(() => { const e = [...document.querySelectorAll('[data-testid="demo-menu"] button')].find((x) => x.textContent.trim().startsWith('3.')); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        await o.page.mouse.click(b.x, b.y);
        await driveFinale(o.page, { timeoutMs: 90000, onPoll: async (s) => {
          if (reloaded) return undefined;
          if ((at === 'chest' && s.c === 'G:chest' && s.ph === 'hover') || (at === 'league' && s.c === 'G:league')) {
            reloaded = true; await sleep(at === 'league' ? 600 : 200);
            await o.page.reload({ waitUntil: 'load' });
            await o.page.evaluate(() => { window.__pace.track = true; });
            // the app reopens: the Grand Chest still waiting today comes back on its own (GrandFinaleHost's retry)
            const back = await o.page.waitForSelector('[data-testid="grand-finale"]', { timeout: 15000 }).then(() => true, () => false);
            after = { back };
          }
          return undefined;
        } });
      } catch (e) { err = e; }
      const d = await collect(o.page).catch(() => null);
      const srv = JSON.parse(JSON.stringify(server));
      const ok = controls.every(applied);
      await close(o);
      return { err, reloaded, after, d, srv, applied: ok };
    };
    const judgeReload = (x, label) => {
      const paid = x.srv.ledger[`trifecta_${today()}`] || {};
      const amount = num(x.d && lastVal(x.d.gp, 'G:chest|grand:amount'));
      const gain = num(x.d && lastVal(x.d.gp, 'G:league|league:gain'));
      const m1 = num(x.d && lastVal(x.d.gp, 'G:chest|grand:meter'));
      return { paid, amount, gain, m1, once: Object.keys(x.srv.ledger).filter((k) => k.startsWith('trifecta_')).length === 1 && x.srv.points === 485 + 60 + 200,
        shown: amount === paid.chest && gain === paid.xp, home: !!x.d && x.d.gp.done === 1, txt: `${label}: reopened ${x.after?.back}; ledger ${Object.keys(x.srv.ledger).filter((k) => k.startsWith('trifecta_')).length} trifecta, points ${x.srv.points}; after the reload the chest shows +${amount}, the league +${gain}, the meter lands on ${m1} (ledger chest ${paid.chest}, xp ${paid.xp}, points ${x.srv.points}); GRAND_DONE ${x.d?.gp.done}${x.err ? `; ${x.err.message}` : ''}` };
    };
    for (const at of ['chest', 'league']) {
      const x = await reloadRun(at);
      const j = judgeReload(x, at);
      res[`reload_${at}`] = j;
      check('1 integrity', `reload on the ${at}: the finale comes back, never double-awards (one ledger entry, points + 260 exactly)`, x.reloaded && !!x.after?.back && j.once, j.txt);
      check('1 integrity', `reload on the ${at}: the prize is not lost: the replayed chest and league show what was paid, and it ends on the home once`, j.shown && j.home && !x.err, j.txt);
    }
    {
      const x = await reloadRun('chest', ['nocache']);
      const j = judgeReload(x, 'CONTROL');
      check('1 integrity', 'CONTROL: with the fix taken out (the replay shows what the server answers a second time) the prize check FAILS', x.applied && !j.shown, `${x.applied ? 'applied' : 'NOT APPLIED'}; ${j.txt}`);
    }
  }

  // ══ 1: Back, double taps (its own --only part: with the reloads it runs over 10 minutes on a slow laptop) ══
  if (on('taps')) {
    section('1) Android BACK mid-finale, and double / rapid taps');
    {
      const o = await open({});
      let err = null; let backed = null;
      try {
        await runFlow(o.api, { missions: MISSIONS.slice(0, 2) });
        const b = await o.page.evaluate(() => { const e = [...document.querySelectorAll('[data-testid="demo-menu"] button')].find((x) => x.textContent.trim().startsWith('3.')); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        await o.page.mouse.click(b.x, b.y);
        await driveFinale(o.page, { onPoll: async (s) => {
          if (backed === null && s.c === 'G:chest' && s.ph === 'hover') { backed = await o.page.evaluate(() => window.__back.length); await o.page.goBack().catch(() => {}); await sleep(1200); return undefined; }
          return undefined;
        } });
        await sleep(5000);
      } catch (e) { err = e; }
      const d = await collect(o.page);
      const srv = JSON.parse(JSON.stringify(server));
      const backs = await o.page.evaluate(() => window.__back);
      await close(o);
      check('1 integrity', 'Back on the open chest: Back is taken by the finale, it closes onto the home once, paid once, and it does not reopen', backs.includes('handler') && d.gp.done === 1 && Object.keys(srv.ledger).filter((k) => k.startsWith('trifecta_')).length === 1 && srv.calls.filter((c) => c.name === 'claimTrifecta').length === 1 && !err, `back -> ${backs.join(',')}; GRAND_DONE ${d.gp.done}; claims ${srv.calls.filter((c) => c.name === 'claimTrifecta').length}${err ? `; ${err.message}` : ''}`);
    }
    const doubleRun = async (controls = []) => {
      const o = await open({ controls });
      let err = null; const did = []; const lastTap = {};
      try {
        await runFlow(o.api, { missions: MISSIONS.slice(0, 2) });
        const b = await o.page.evaluate(() => { const e = [...document.querySelectorAll('[data-testid="demo-menu"] button')].find((x) => x.textContent.trim().startsWith('3.')); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        await o.page.mouse.click(b.x, b.y);
        // every button pressed as a double tap (two clicks 40 ms apart), the self-playing beats hammered with rapid taps
        const t0 = Date.now();
        for (;;) {
          if (Date.now() - t0 > 60000) throw new Error('stuck');
          const s = await o.page.evaluate(() => ({ c: window.__cur(), b: window.__cta() }));
          if (s.c === 'perfect-home') break;
          if (s.c !== 'menu' && s.b && s.b.usable && s.b.kind === 'ready' && Date.now() - (lastTap[s.c] || 0) > 1200) {
            did.push(s.c); lastTap[s.c] = Date.now();
            await o.page.mouse.click(s.b.x, s.b.y); await sleep(40); await o.page.mouse.click(s.b.x, s.b.y);
            await sleep(300);
            continue;
          }
          if (s.c === 'G:boost') { for (let i = 0; i < 4; i += 1) { await o.page.mouse.click(180, 300); await sleep(70); } did.push('boost-taps'); }
          await sleep(100);
        }
        await sleep(2500);
      } catch (e) { err = e; }
      const d = await collect(o.page);
      const srv = JSON.parse(JSON.stringify(server));
      const ok = controls.every(applied);
      await close(o);
      const steps = gSteps(d.pace);
      const boost = d.pace.steps.find((x) => x.step === 'G:boost');
      const nextS = boost ? d.pace.steps[d.pace.steps.indexOf(boost) + 1] : null;
      const boostMs = boost && nextS ? Math.round(nextS.start - boost.start) : null;
      const flights = d.gp.phases.filter((p) => p[1] === 'G:chest|flying').length;
      const good = JSON.stringify(steps) === JSON.stringify(STEPS) && d.gp.done === 1 && flights === 1 && Object.keys(srv.ledger).filter((k) => k.startsWith('trifecta_')).length === 1 && boostMs !== null && boostMs >= 300 && !err;
      return { good, applied: ok, txt: `beats ${steps.join(' > ')}; boost up ${boostMs} ms; claim flight ${flights}x; GRAND_DONE ${d.gp.done}; ledger ${Object.keys(srv.ledger).filter((k) => k.startsWith('trifecta_')).length}${err ? `; ${err.message}` : ''}` };
    };
    {
      const x = await doubleRun();
      check('1 integrity', 'double taps on CLAIM REWARDS and CONTINUE, rapid taps on the boost: nothing is claimed twice and no beat is skipped (each once, the boost seen >= 300 ms)', x.good, x.txt);
      const c = await doubleRun(['double']);
      check('1 integrity', 'CONTROL: GrandFinale\'s leave() guard taken out: the double tap check FAILS', c.applied && !c.good, `${c.applied ? 'applied' : 'NOT APPLIED'}; ${c.txt}`);
    }
  }

  // ══ 3: frame pacing, CPU 4x, no probe and no screenshots ══
  if (on('pace')) {
    section('3) FRAME PACING: CPU throttled 4x, the rAF logger only (no probe, no screenshots)');
    const judge = (pace) => {
      const st = gapStats(pace.gaps.filter(([, s]) => s.startsWith('G:')));
      return { st, ok: STEPS.every((s) => st[s] && st[s].p95 <= 2 * FRAME + 0.5 && st[s].max <= 100) };
    };
    const r = await fullRun({ cpu: 4, instrument: false });
    const j = judge(r.pace);
    res.pace = j.st;
    check('3 motion', 'every beat: p95 frame <= 2 frames (33.8 ms) and no gap > 100 ms, CPU 4x', j.ok, STEPS.map((s) => (j.st[s] ? `${s} p50 ${j.st[s].p50} p95 ${j.st[s].p95} max ${j.st[s].max}` : `${s} none`)).join('; '));
    const c = await fullRun({ cpu: 4, instrument: false, controls: ['busy'] });
    const jc = judge(c.pace);
    check('3 motion', 'CONTROL: a 150 ms busy loop on the lockup\'s snap FAILS the pacing check', c.applied && !jc.ok, `${c.applied ? 'applied' : 'NOT APPLIED'}; lockup max ${jc.st['G:lockup']?.max} ms`);
    const o = await fullRun({ cpu: 4, instrument: false, controls: ['oldCost'] });
    const jo = judge(o.pace);
    res.paceOld = jo.st;
    check('3 motion', 'CONTROL: the 2026-12-17 frame fixes taken back out (lockup not memoised, settled remount on CONTINUE) FAILS the pacing check', o.applied && !jo.ok, `${o.applied ? 'applied' : 'NOT APPLIED'}; ${STEPS.map((s) => (jo.st[s] ? `${s} p95 ${jo.st[s].p95} max ${jo.st[s].max}` : `${s} none`)).join('; ')}`);
  }

  // ══ contact sheets: a frame every 100 ms of each beat; Fitty's stills ══
  if (on('sheets')) {
    section('CONTACT SHEETS: a frame every 100 ms of each beat (tmp/grandprize/*.png)');
    const o = await open({});
    const shots = []; let shooting = false;
    const shooter = async () => {
      while (shooting) {
        const t = Date.now();
        const c = await curOf(o.page);
        if (String(c).startsWith('G:')) { try { const r = await o.cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 70 }); shots.push({ t, c, data: r.data }); } catch { /* */ } }
        const left = 100 - (Date.now() - t); if (left > 0) await sleep(left);
      }
    };
    shooting = true; const sp = shooter();
    try { await runFlow(o.api, { missions: MISSIONS }); } catch (e) { console.log(e.message); }
    shooting = false; await sp;
    await close(o);
    res.sheets = {};
    for (const s of STEPS) {
      const mine = shots.filter((x) => x.c === s);
      if (!mine.length) continue;
      const tw = 120; const th = 263; const cols = 10; const rows = Math.ceil(mine.length / cols);
      const t0 = mine[0].t;
      const tiles = await Promise.all(mine.map(async (m, i) => ({ input: await sharp(Buffer.from(m.data, 'base64')).resize(tw, th).composite([{ input: Buffer.from(`<svg width="${tw}" height="18"><rect width="${tw}" height="18" fill="#000" opacity="0.7"/><text x="4" y="13" font-family="sans-serif" font-size="12" fill="#fff">${m.t - t0} ms</text></svg>`), top: 0, left: 0 }]).png().toBuffer(), left: (i % cols) * (tw + 4), top: Math.floor(i / cols) * (th + 4) })));
      const file = path.join(OUT, `${s.slice(2)}.png`);
      await sharp({ create: { width: cols * (tw + 4), height: rows * (th + 4), channels: 3, background: '#222' } }).composite(tiles).png().toFile(file);
      res.sheets[s] = { file: path.relative(ROOT, file).replace(/\\/g, '/'), frames: mine.length, spanMs: mine[mine.length - 1].t - t0 };
      console.log(`  ${C.d}${s}: ${mine.length} frames over ${res.sheets[s].spanMs} ms -> ${res.sheets[s].file}${C.x}`);
    }
    check('sheets', 'a contact sheet was written for every beat', STEPS.every((s) => res.sheets[s]), Object.values(res.sheets).map((x) => x.file).join(', '));
  }

  // ══ the layout checks at 390 x 844 ══
  if (on('wide')) {
    section('390 x 844: the layout checks (viewport, contrast, button position, clear zones, totals)');
    const r = await fullRun({ w: 390, h: 844 });
    const off = Object.entries(r.gp.off);
    const low = Object.entries(r.gp.lowc).filter(([, v]) => v.ratio < 4.5);
    const shifts = Object.entries(r.gp.cta).filter(([s]) => s.startsWith('G:'));
    const tt = judgeTotals(r.gp); const ig = intrG(r.gp); const cr = ctaRows(r.pace);
    check('3 motion', '390 x 844: every beat once, no text off screen, small text >= 4.5:1, the button still in layout', JSON.stringify(gSteps(r.pace)) === JSON.stringify(STEPS) && off.length === 0 && low.length === 0 && shifts.every(([, c]) => c.max - c.min <= 1), `${gSteps(r.pace).join('>')}; off ${off.length}; low ${low.map(([k, v]) => `${k} ${v.ratio}`).join(',')}; shift ${shifts.map(([s, c]) => `${s} ${c.max - c.min}`).join(',')}`);
    check('2 choreography', '390 x 844: one total at a time, 24 px clear, button by 1900 ms', tt.ok && ig.length === 0 && cr.every((x) => x.ctaMs !== null && x.ctaMs <= 1900), `${tt.txt}; ${ig.length} intrusions; ${cr.map((x) => `${x.step} ${x.ctaMs}`).join(', ')}`);
  }

  // ══ the controls of checks 2, 3 and 4 ══
  if (on('controls')) {
    section('CONTROLS: each re-injects the failure in the real source, and its check must FAIL');
    {
      const r = await fullRun({ controls: ['tabular', 'final', 'league', 'clear', 'anticipation', 'contrast', 'fittyStill'] });
      const tt = judgeTotals(r.gp); const a = anticip(r.gp);
      const ok = r.applied;
      check('controls', 'CONTROLS applied (Odometer proportional digits, chest Odometer value - 1, league COUNT_AT = GAIN_AT, engine room = 1, popAt = 0, MUTED 0.3, a still Fitty)', ok);
      check('controls', 'CONTROL: proportional digits FAIL the tabular-nums check', Object.entries(r.gp.tab).some(([k, v]) => k.startsWith('G:') && !v));
      const paid = r.srv.ledger[`trifecta_${today()}`] || {};
      check('controls', 'CONTROL: the chest counting to chest - 1 FAILS the exact-final-value check', num(lastVal(r.gp, 'G:chest|grand:amount')) !== paid.chest, `+${num(lastVal(r.gp, 'G:chest|grand:amount'))} vs ${paid.chest}`);
      check('controls', 'CONTROL: the league row counting with its gain FAILS the one-total check', !tt.ok, tt.txt);
      check('controls', 'CONTROL: particles drawn with no clear zones FAIL the 24 px check', intrG(r.gp).length > 0, intrG(r.gp).slice(0, 3).map(([k, v]) => `${k} ${v.worst}px`).join(' ; '));
      check('controls', 'CONTROL: the lid bursting with no rattle FAILS the 150 ms anticipation check', a === null || a < 150, `${a} ms`);
      check('controls', 'CONTROL: the muted text at 0.3 alpha FAILS the 4.5:1 check', Object.values(r.gp.lowc).some((v) => v.ratio < 4.5), Object.entries(r.gp.lowc).filter(([, v]) => v.ratio < 4.5).slice(0, 2).map(([k, v]) => `${k} ${v.ratio}`).join(', '));
      const st = maxStill(r.gp.fitty);
      check('controls', 'CONTROL: a still Fitty FAILS the rig check and the moving check', !(r.gp.fitty.filter((f) => f.t - r.gp.fitty[0].t >= 400).every((f) => f.canvas && f.art === 'rive')) && !(st.measured && st.max <= 1000), `${[...new Set(r.gp.fitty.map((f) => f.art))].join(',')}; ${st.txt}`);
    }
    {
      const r = await fullRun({ controls: ['cta', 'slowtap', 'shift', 'viewport', 'fittyTier'] });
      check('controls', 'CONTROLS applied (CTA_AT_MS 2600, a 400 ms busy press, the button padded until the league lands and let go over 1.2 s, the headline on one line, Fitty on the day-1 tier)', r.applied);
      const cr = ctaRows(r.pace);
      check('controls', 'CONTROL: the button clock at 2.6 s FAILS the 2000 ms check', cr.some((x) => x.ctaMs === null || x.ctaMs > 2000), cr.map((x) => `${x.step} ${x.ctaMs}`).join(', '));
      const st = tapSettle(r.pace);
      check('controls', 'CONTROL: a 400 ms press FAILS the 250 ms answer check', st.some((x) => x.settleMs === null || x.settleMs < 0 || x.settleMs > 250), st.map((x) => `${x.step} ${x.settleMs}`).join(', '));
      const shifts = Object.entries(r.gp.cta).filter(([s]) => s.startsWith('G:'));
      check('controls', 'CONTROL: the button padded until the league lands FAILS the layout-shift check', shifts.some(([, c]) => c.max - c.min > 1), shifts.map(([s, c]) => `${s} ${c.max - c.min}px`).join(', '));
      check('controls', 'CONTROL: the headline on one line FAILS the viewport check', Object.keys(r.gp.off).length > 0, Object.entries(r.gp.off).slice(0, 2).map(([k, v]) => `${k} ${v.worst}px`).join(' ; '));
      check('controls', 'CONTROL: Fitty on the day-1 tier FAILS the tier check', r.gp.fitty.some((f) => f.tier !== TIER), [...new Set(r.gp.fitty.map((f) => f.tier))].join(','));
    }
    {
      const r = await fullRun({ controls: ['meter', 'crownFace'] });
      const ecFace = eyesClear(r.gp);
      check('controls', 'CONTROL: the 170 px crown put back over his face FAILS the eyes-unobscured check', r.applied && !ecFace.ok, `${r.applied ? 'applied' : 'NOT APPLIED'}; ${ecFace.txt}`);
      const m1 = num(lastVal(r.gp, 'G:chest|grand:meter'));
      check('controls', 'CONTROL: the meter counted from points - chest - bonus (as before the fix) FAILS the single-source check', r.applied && m1 !== r.srv.points, `${r.applied ? 'applied' : 'NOT APPLIED'}; meter lands on ${m1}, server points ${r.srv.points}`);
    }
  }

  // ══ 5: sound and haptic, proof:sfxsync's own measure ══
  if (on('sfx')) {
    section('5) SOUND AND HAPTIC: every Grand Finale cue within +-50 ms of its measured impact (proof:sfxsync\'s method, its rows judged here)');
    let rowsFile = arg('sfx-rows', '');
    if (!rowsFile) {
      rowsFile = path.join(OUT, 'sfx-rows.json');
      console.log(`  ${C.d}running proof:sfxsync as a child on port ${PORT + 3} (several minutes)...${C.x}`);
      const began = Date.now();
      await new Promise((done) => { const p = spawn(process.execPath, ['scripts/sfx-sync-proof.mjs'], { cwd: ROOT, env: { ...process.env, PROOF_PORT: String(PORT + 3), SFX_ROWS: rowsFile }, stdio: process.env.GP_DEBUG ? 'inherit' : 'ignore' }); p.on('exit', done); });
      // A child that dies leaves the rows of an earlier run behind: those are not this run's (2026-12-23, rows from 12-17 were judged).
      if (!existsSync(rowsFile) || statSync(rowsFile).mtimeMs < began) throw new Error('proof:sfxsync wrote no rows in this run: sound NOT judged');
    }
    const dump = JSON.parse(readFileSync(rowsFile, 'utf8'));
    const g = dump.rows.filter((r) => r.step.startsWith('G:'));
    const beats = new Map();
    for (const r of g) { if (!beats.has(r.beat)) beats.set(r.beat, []); beats.get(r.beat).push(r); }
    res.sfx = [];
    for (const [beat, rs] of beats) {
      const ds = rs.flatMap((r) => [...r.cueRows.map((c) => ({ cue: `${c.file}.mp3`, d: c.delta })), ...(r.haptic ? [{ cue: `haptic ${r.haptic}`, d: r.hap?.delta ?? null }] : [])]);
      const okB = !rs.some((r) => r.missing) && ds.every((x) => x.d !== null && Math.abs(x.d) <= 50);
      res.sfx.push({ beat, step: rs[0].step, cues: ds });
      check('5 sound', `${rs[0].step} ${beat}: every cue within +-50 ms`, okB, rs.some((r) => r.missing) ? 'impact not measured' : [...new Set(ds.map((x) => `${x.cue} ${x.d > 0 ? '+' : ''}${x.d} ms`))].join(', '));
    }
    check('5 sound', 'the finale\'s impacts were measured (lockup, chest, boost, league)', ['G:lockup', 'G:chest', 'G:boost', 'G:league'].every((s) => g.some((r) => r.step === s)), [...new Set(g.map((r) => r.step))].join(', '));
    const ctl = (dump.controls || []).filter((c) => ['firework', 'lockupTap', 'success', 'energy', 'tick'].includes(c.cls));
    check('5 sound', 'CONTROL (proof:sfxsync): the Grand Finale cues moved 120 ms late in the real source FAIL the 50 ms check', ctl.length >= 3 && ctl.every((c) => c.off > 0), ctl.map((c) => `${c.cls} ${c.off}/${c.of} off`).join(', '));
    check('5 sound', 'proof:sfxsync itself passed (its muted day: zero sounds; its mix and tails)', dump.fail === 0, `${dump.pass} passed, ${dump.fail} failed${dump.fails?.length ? `: ${dump.fails.slice(0, 3).join(' | ')}` : ''}`);
  }
} catch (e) {
  console.error(e);
  code = 1;
}

/** The eyes on screen, from 400 ms in (the finale has faded in): found on (nearly) every sample, never covered. A sample
 *  with no lens pixels is a blink (the rig closes its lids for ~150 ms): at most 15% of samples, never two in a row. */
function eyesClear(gp) {
  const e = (gp.eyes || []).filter((x) => x.t - (gp.eyes[0]?.t ?? 0) >= 400 && x.op > 0.5);
  if (e.length < 5) return { ok: false, txt: `not measured: ${e.length} samples` };
  const found = e.filter((x) => x.n >= 6);
  let run = 0; let worstRun = 0; for (const x of e) { run = x.n >= 6 ? 0 : run + 1; worstRun = Math.max(worstRun, run); }
  const covered = found.filter((x) => x.cover > 0);
  const worst = covered.reduce((m, x) => (x.cover > m.cover ? x : m), { cover: 0 });
  const t0 = gp.eyes[0].t;
  const ok = found.length >= e.length * 0.85 && worstRun <= 1 && covered.length === 0;
  const ex = found[Math.floor(found.length / 2)];
  return { ok, covered: covered.length, samples: e.length, found: found.length, worst: worst.cover, txt: `${found.length}/${e.length} samples found the lenses (longest gap ${worstRun}); ${covered.length} covered${covered.length ? `, worst ${Math.round(worst.cover * 100)}% by ${worst.by} at ${worst.t - t0} ms, first at ${covered[0].t - t0} ms` : ''}; eye box e.g. ${ex ? JSON.stringify(ex.eye) : '-'}` };
}

function maxStill(fs) {
  const live = fs.filter((f) => f.canvas && f.hash && f.hash !== 'tainted');
  if (live.length < 5) return { measured: false, max: null, txt: `not measured: ${fs.length} samples, ${live.length} readable canvas frames (${[...new Set(fs.map((f) => f.hash === 'tainted' ? 'tainted' : f.canvas ? 'canvas' : 'no canvas'))].join(',')})` };
  const blank = live.every((f) => f.hash.endsWith(':0'));
  if (blank) return { measured: false, max: null, txt: 'not measured: the canvas reads back blank' };
  let max = 0; let since = live[0].t;
  for (let i = 1; i < live.length; i += 1) { if (live[i].hash !== live[i - 1].hash) since = live[i].t; max = Math.max(max, live[i].t - since); }
  return { measured: true, max, txt: `${live.length} frames over ${live[live.length - 1].t - live[0].t} ms, ${new Set(live.map((f) => f.hash)).size} distinct; longest still ${max} ms` };
}

writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ table, res, pass, fail }, null, 1));
await browser.close();
await vite.close();
console.log(`\n${C.b}Results${C.x}`);
for (const r of table) console.log(`  ${r.ok ? 'PASS' : 'FAIL'} | ${r.area.padEnd(15)} | ${r.name}`);
console.log(`\n${fail ? C.r : C.g}${pass}/${pass + fail} passed${C.x}${fails.length ? `\n${C.d}failing: ${fails.join(' | ')}${C.x}` : ''}`);
process.exit(code || (fail ? 1 : 0));
