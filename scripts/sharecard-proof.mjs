#!/usr/bin/env node
// proof:sharecard - a win is shared as a 1080 x 1920 PNG drawn on the device (src/components/fitty/shareCard.ts).
//
//   1. the cards: workout / meal / steps / streak in the four streak tiers, written to tmp/sharecard/*.png
//   2. the time: tap to PNG, cold (fresh page: decode, fonts, tint, encode), under a 4x CPU throttle, <= 1 s
//   3. the tier look: the card's per-pixel Fitty matches the app's own SVG lens filter (FittyRigStill) on screen;
//      CONTROL: the untinted still does not
//   4. the share flow, on the REAL FittyVictoryStage button: navigator.share gets one PNG File (signature, IHDR 1080 x 1920);
//      CONTROL: the old text-only share fails the same check; no file sharing -> a .png download; a card that cannot be
//      drawn -> the text share
//
//   node scripts/sharecard-proof.mjs     (PROOF_PORT, default 5455; SC_HEADED=1 to watch)

import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let pass = 0;
let fail = 0;
const fails = [];
const check = (name, cond, detail = '') => {
  if (cond) pass += 1; else { fail += 1; fails.push(name); }
  console.log(`  ${cond ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`);
};
const section = (s) => console.log(`\n${C.b}${s}${C.x}`);
const PORT = Number(process.env.PROOF_PORT) || 5455;
const OUT = 'tmp/sharecard';
mkdirSync(OUT, { recursive: true });

const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { drawWinCard, renderWinCard, applyRigLook, shareWinCard } from '/src/components/fitty/shareCard.ts';
import { FittyRigStill } from '/src/components/fitty/FittyRigLook.tsx';
import { FittyVictoryStage } from '/src/components/fitty/FittyVictoryStage.tsx';
import { setWinStats } from '/src/components/fitty/winStats.ts';
const h = React.createElement;
const b64 = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.readAsDataURL(blob); });
window.__card = async (spec) => { const t0 = performance.now(); const blob = await renderWinCard(spec); return { ms: performance.now() - t0, type: blob.type, size: blob.size, b64: await b64(blob) }; };
window.__shareWinCard = shareWinCard;
// the same still the card draws, at the card's height, through the app's own SVG filter
window.__stillDom = (tier) => {
  window.__domRoot ??= createRoot(document.getElementById('dom'));
  window.__domRoot.render(h('div', { style: { position: 'relative', width: 760, height: 1372, background: '#000' } }, h(FittyRigStill, { tier })));
};
window.__stillCanvas = async (tier, tinted) => {
  const c = await drawWinCard({ kind: 'workout', streak: { spark: 1, blaze: 9, frost: 20, legend: 40 }[tier], energy: 0 });
  return c.toDataURL('image/png');
};
window.__stage = (kind, streak) => {
  if (kind !== 'streak') setWinStats(kind, { kcal: 310, steps: 9200, protein: 38, completion: 100, xp: Promise.resolve({ awarded: 60 }) });
  createRoot(document.getElementById('stage')).render(h(FittyVictoryStage, { kind, streak, onClose: () => { window.__closed = true; } }));
};
window.__ready = true;
`;
const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" /><link rel="icon" href="data:," />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&family=Inter:wght@400;500;600;700;800&display=swap" /></head>
<body style="background:#000;margin:0"><div id="dom"></div><div id="stage"></div><script type="module" src="/@id/virtual:sc-harness"></script></body></html>`;

// stand-ins for what touches the network (the same shape as proof:reward's)
const STUBS = {
  auth: "const profile = { uid: 'proof', points: 485, streak: 14, goal: 'fat_loss', weight: 72, displayName: 'Proof', stepGoal: 8000 }; export const useAuth = () => ({ profile, user: { uid: 'proof' }, loading: false }); export default useAuth;",
  xp: `export * from '/src/services/xpService.ts';
export const comboToday = () => 1;
export const claimFullDay = async () => null;
export const claimQuestChest = async () => ({ awarded: 15, points: 500 });
export const claimTrifecta = async () => null;
export const boostActiveUntil = () => 0;
export const awardXp = async () => null;`,
  cat: `export * from '/src/components/fitty/celebrate/categoryStreaks.ts';
const week = () => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return { key: d.toISOString().slice(0, 10), date: d, state: 'done' }; });
export const loadCatStreak = async (_p, kind) => ({ kind, count: 3, prev: 2, week: week(), firstToday: true, everBadge: true });
export const warmCatStreaks = () => {};
export const loadAllCatStreaks = async () => ({});`,
  win: `export * from '/src/components/fitty/winData.ts';
const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return { key: d.toISOString().slice(0, 10), date: d, state: i === 1 ? 'missed' : 'done' }; });
export const loadWinData = async () => ({ week, meals: 1, mission: null });`,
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
// CONTROL: the stage's share goes back to the old text-only share
let control = false;
let controlHit = false;
let android = false;
let androidHit = false;
let slowControl = false;
let slowHit = false;
const plugin = {
  name: 'sharecard-proof',
  enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0];
    // section 5: the app's Android branch of shareWinCard, its two plugins recorded in place of the bridge
    if ((android || slowControl) && /components[\\/]fitty[\\/]shareCard\.ts$/.test(file)) {
      let src = code.replace(/\r\n/g, '\n');
      if (android) {
        const before = src;
        src = src.replace(/Capacitor\.isNativePlatform\(\)/g, 'true')
          .replace(/import\('@capacitor\/filesystem'\)/g, 'Promise.resolve(window.__capFs)')
          .replace(/import\('@capacitor\/share'\)/g, 'Promise.resolve(window.__capShare)');
        if (src !== before) androidHit = true;
      }
      if (slowControl) {
        // CONTROL: the card is ready but the sheet is asked for 1100 ms later (a slow share path put back)
        const from = 'let blob: Blob;\n  try { blob = await renderWinCard(spec); } catch { return shareText(text); }';
        if (src.includes(from)) { src = src.replace(from, `${from}\n  await new Promise((r) => setTimeout(r, 1100));`); slowHit = true; }
      }
      return src;
    }
    if (!control || !/components[\\/]fitty[\\/]FittyVictoryStage\.tsx$/.test(file)) return null;
    const src = code.replace(/\r\n/g, '\n');
    const from = 'void shareWinCard({';
    if (!src.includes(from)) return null;
    controlHit = true;
    return src.replace(from, 'void navigator.share({ text: shareText }); void Promise.resolve({');
  },
  resolveId(source, importer) {
    if (source === 'virtual:sc-harness') return '\0sc-harness';
    if (importer && importer.startsWith('\0sc-')) return null;
    for (const [re, name] of STUB_OF) if (re.test(source)) return `\0sc-${name}`;
    return null;
  },
  load(id) {
    if (id === '\0sc-harness') return HARNESS;
    if (id.startsWith('\0sc-')) return STUBS[id.slice(4)] ?? null;
    return null;
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/sc-harness.html')) return next();
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, HTML));
    });
  },
};

/** A real PNG of the card's size: the signature, then IHDR's width and height. */
const pngSize = (buf) => {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!buf || buf.length < 24 || !sig.every((v, i) => buf[i] === v) || buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
};
const isCardPng = (buf) => { const s = pngSize(buf); return !!s && s.w === 1080 && s.h === 1920; };
/** What a share call must carry: exactly one PNG File of the card. */
const sharedACard = (call) => !!call && Array.isArray(call.files) && call.files.length === 1 && call.files[0].type === 'image/png'
  && /\.png$/.test(call.files[0].name) && isCardPng(Buffer.from(call.files[0].b64 ?? '', 'base64'));

const vite = await createViteServer({ cacheDir: `node_modules/.vite-sharecard-${PORT}`, server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin] });
await vite.listen();
const base = `http://127.0.0.1:${PORT}/sc-harness.html`;
const browser = await chromium.launch({ headless: !process.env.SC_HEADED });
await warmPage(browser, base);
const consoleErrors = [];
const open = async (opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, acceptDownloads: true, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_|net::|Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
  return { ctx, page };
};
const ready = async (page) => {
  await page.goto(base, { waitUntil: 'commit', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 300000 });
  // the app has Bricolage on screen already (every win title is set in it): the card's fonts are there before a tap
  await page.evaluate(() => Promise.race([document.fonts.load('800 96px "Bricolage Grotesque"'), new Promise((r) => setTimeout(r, 20000))]));
};

/** The win opens on a clip (its own Continue, no Share): press Continue, as a person does, until the Share button shows. */
const toShare = async (page) => {
  const btn = page.locator('[data-testid="fitty-victory-share"]');
  const cta = page.locator('[data-testid="fitty-victory-cta"]');
  for (let i = 0; i < 60 && !(await btn.isVisible()); i += 1) {
    if (await cta.isVisible()) await cta.click({ timeout: 2000 }).catch(() => {});
    await btn.waitFor({ state: 'visible', timeout: 1000 }).catch(() => {});
  }
  await btn.waitFor({ state: 'visible', timeout: 5000 });
  return btn;
};

try {
  // ── 1. the cards ──
  section('1. the cards, every kind in every tier');
  const TIERS = { spark: 3, blaze: 9, frost: 20, legend: 40 };
  const KINDS = {
    workout: { kind: 'workout', energy: 60, kcal: 310, completion: 100 },
    meal: { kind: 'meal', energy: 30, kcal: 520, protein: 38 },
    steps: { kind: 'steps', energy: 25, steps: 9240, kcal: 380 },
    streak: { kind: 'streak' },
  };
  {
    const { ctx, page } = await open();
    await ready(page);
    for (const [kname, k] of Object.entries(KINDS)) {
      for (const [tier, streak] of Object.entries(TIERS)) {
        const r = await page.evaluate((spec) => window.__card(spec), { ...k, streak });
        const buf = Buffer.from(r.b64, 'base64');
        const file = `${OUT}/${kname}-${tier}.png`;
        writeFileSync(file, buf);
        check(`${kname} / ${tier}: a 1080 x 1920 PNG`, r.type === 'image/png' && isCardPng(buf), `${file}, ${(r.size / 1024).toFixed(0)} KB, ${r.ms.toFixed(0)} ms warm`);
      }
    }
    // the canvas really holds Bricolage Grotesque (not a fallback face)
    const face = await page.evaluate(() => document.fonts.check('800 96px "Bricolage Grotesque"'));
    check('Bricolage Grotesque is loaded for the canvas text', face);
    await ctx.close();
  }

  // ── 2. the time ──
  section('2. tap to PNG, cold, 4x CPU throttle');
  for (const [kname, tier] of [['workout', 'blaze'], ['meal', 'frost'], ['steps', 'legend'], ['streak', 'blaze'], ['workout', 'spark']]) {
    const { ctx, page } = await open();
    await ready(page);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const r = await page.evaluate((spec) => window.__card(spec), { ...KINDS[kname], streak: TIERS[tier] });
    const again = await page.evaluate((spec) => window.__card(spec), { ...KINDS[kname], streak: TIERS[tier] });
    check(`${kname} / ${tier}: cold card <= 1000 ms at 4x throttle`, r.ms <= 1000, `cold ${r.ms.toFixed(0)} ms, warm ${again.ms.toFixed(0)} ms`);
    await ctx.close();
  }

  // ── 3. the tier look ──
  section('3. the card\'s Fitty matches the app\'s SVG lens filter');
  {
    const { ctx, page } = await open({ viewport: { width: 1080, height: 1400 } });
    await ready(page);
    for (const tier of ['blaze', 'frost', 'legend']) {
      await page.evaluate((t) => window.__stillDom(t), tier);
      await page.waitForFunction(() => { const i = document.querySelector('[data-testid="fitty-rig-still"]'); return !!i && i.complete && i.naturalWidth > 0; });
      await page.waitForTimeout(150);
      const img = page.locator('[data-testid="fitty-rig-still"]');
      const domPng = await img.screenshot();
      const dataUrl = await page.evaluate((t) => window.__stillCanvas(t), tier);
      const cardPng = Buffer.from(dataUrl.split(',')[1], 'base64');
      // the card draws him 940 px tall with his soles at y 1200: crop that box, compare at a common small size
      const dom = sharp(domPng);
      const dm = await dom.metadata();
      const w = Math.round((dm.width / dm.height) * 940);
      const cardCrop = await sharp(cardPng).extract({ left: Math.round((1080 - w) / 2), top: 1200 - 940, width: w, height: 940 }).resize(96, 128, { fit: 'fill' }).removeAlpha().raw().toBuffer();
      const domSmall = await sharp(domPng).flatten({ background: '#000' }).resize(96, 128, { fit: 'fill' }).removeAlpha().raw().toBuffer();
      const plainPng = await page.evaluate(async () => {
        const i = document.querySelector('[data-testid="fitty-rig-still"]');
        const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
        const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0); return c.toDataURL('image/png');
      });
      const plainSmall = await sharp(Buffer.from(plainPng.split(',')[1], 'base64')).resize(96, 128, { fit: 'fill' }).removeAlpha().raw().toBuffer();
      const mad = (a, b) => { let s = 0; for (let i = 0; i < a.length; i += 1) s += Math.abs(a[i] - b[i]); return s / a.length; };
      const d = mad(cardCrop, domSmall);
      const dc = mad(plainSmall, domSmall);
      writeFileSync(`${OUT}/tint-${tier}-dom.png`, domPng);
      check(`${tier}: card Fitty vs on-screen Fitty, mean abs diff <= 6 / 255`, d <= 6, `diff ${d.toFixed(2)}`);
      check(`CONTROL ${tier}: the untinted still is far off the on-screen Fitty`, dc > d * 3 && dc > 2.5, `diff ${dc.toFixed(2)}`);
    }
    await ctx.close();
  }

  // ── 4. the share flow on the real button ──
  section('4. the share flow, on the real FittyVictoryStage button');
  const MOCK = ({ files }) => {
    window.__shares = [];
    const b64 = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.readAsDataURL(blob); });
    navigator.share = async (data) => {
      const rec = { text: data?.text ?? null, files: null };
      if (data?.files) rec.files = await Promise.all([...data.files].map(async (f) => ({ name: f.name, type: f.type, size: f.size, b64: await b64(f) })));
      window.__shares.push(rec);
    };
    navigator.canShare = (data) => files && !!data;
  };
  const shareRun = async (kind, streak, { files = true, breakCanvas = false } = {}) => {
    const { ctx, page } = await open();
    await page.addInitScript(MOCK, { files });
    if (breakCanvas) await page.addInitScript(() => { HTMLCanvasElement.prototype.toBlob = function (cb) { cb(null); }; HTMLCanvasElement.prototype.toDataURL = () => 'data:,'; });
    await ready(page);
    await page.evaluate(([k, s]) => window.__stage(k, s), [kind, streak]);
    const btn = await toShare(page);
    const dl = files ? null : page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
    const t0 = Date.now();
    await btn.click();
    let call = null;
    if (files || breakCanvas) {
      await page.waitForFunction(() => (window.__shares?.length ?? 0) > 0, null, { timeout: 15000 }).catch(() => {});
      call = await page.evaluate(() => window.__shares?.[0] ?? null);
    }
    const download = dl ? await dl : null;
    let dlBuf = null;
    if (download) { const p = await download.path(); dlBuf = p ? (await import('node:fs')).readFileSync(p) : null; }
    const ms = Date.now() - t0;
    const shares = await page.evaluate(() => window.__shares?.length ?? 0);
    await ctx.close();
    return { call, download, dlBuf, ms, shares };
  };
  {
    const r = await shareRun('workout', 14);
    check('workout summary: Share hands navigator.share one PNG File of the card', sharedACard(r.call), r.call ? `${r.call.files?.length ?? 0} file(s), ${r.call.files?.[0]?.name}, ${r.call.files?.[0]?.size} B, ${r.ms} ms` : 'no share call');
    check('the share keeps the text alongside the picture', !!r.call?.text && /FitFlow/.test(r.call.text), r.call?.text ?? '');
    if (r.call?.files?.[0]) writeFileSync(`${OUT}/shared-workout-frost.png`, Buffer.from(r.call.files[0].b64, 'base64'));
  }
  {
    const r = await shareRun('streak', 9);
    check('streak beat: Share hands navigator.share the streak card PNG', sharedACard(r.call) && /streak/.test(r.call.files[0].name), r.call?.files?.[0]?.name ?? 'no call');
  }
  {
    const r = await shareRun('meal', 3, { files: false });
    check('a browser that cannot share files downloads the card (.png, 1080 x 1920)', !!r.download && /\.png$/.test(r.download.suggestedFilename()) && isCardPng(r.dlBuf), r.download ? r.download.suggestedFilename() : 'no download');
    check('... and does not call navigator.share', r.shares === 0);
  }
  {
    const r = await shareRun('steps', 20, { breakCanvas: true });
    check('a card that cannot be drawn falls back to the text share', !!r.call && !r.call.files && /FitFlow/.test(r.call.text ?? ''), r.call ? `text "${r.call.text}"` : 'no call');
  }
  // CONTROL: the old text-only share must fail the picture check
  control = true;
  controlHit = false;
  vite.moduleGraph.invalidateAll();
  {
    const r = await shareRun('workout', 14);
    check('CONTROL: the old text-only share is caught (no PNG file)', controlHit && !!r.call && !sharedACard(r.call), controlHit ? `text "${r.call?.text}"` : 'control did not apply');
  }
  control = false;
  vite.moduleGraph.invalidateAll();

  // ── 5. share COMPLETION time: the user's tap on the real Share button -> the share sheet is asked for, carrying
  // the 1080 x 1920 card. Cold page, 4x CPU throttle, tapped the moment the button shows (the worst case: the warm-up
  // started on mount has had the least time). t0 = the pointerdown's event time, t1 = entry of navigator.share
  // (web) or Share.share (the app's Android branch, Filesystem.writeFile + Share.share recorded in place of the bridge).
  section('5. share completion: tap -> share sheet with the card, cold, 4x CPU throttle, <= 1000 ms');
  const SHEET_MS = 1000;
  const TIMING = () => {
    window.__tap = null;
    window.addEventListener('pointerdown', (e) => { if (window.__tap == null) window.__tap = e.timeStamp; }, true);
    const b64 = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.readAsDataURL(blob); });
    window.__sheet = null;
    navigator.canShare = () => true;
    navigator.share = async (data) => {
      const at = performance.now();
      const f = data?.files?.[0];
      window.__sheet = { path: 'web', at, file: f ? { name: f.name, type: f.type, b64: await b64(f) } : null };
    };
    window.__capWrites = [];
    window.__capFs = {
      Directory: { Cache: 'CACHE' },
      Filesystem: { writeFile: async ({ path, data, directory }) => { window.__capWrites.push({ path, data, directory }); return { uri: `file:///data/user/0/app/cache/${path}` }; } },
    };
    window.__capShare = {
      Share: { share: async (opts) => {
        const at = performance.now();
        const w = window.__capWrites.find((x) => opts?.files?.[0]?.endsWith(x.path));
        window.__sheet = { path: 'android', at, uri: opts?.files?.[0] ?? null, file: w ? { name: w.path, type: 'image/png', b64: w.data } : null };
      } },
    };
  };
  const timedShare = async (kind, streak) => {
    const { ctx, page } = await open();
    await page.addInitScript(TIMING);
    await ready(page);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.evaluate(([k, s]) => window.__stage(k, s), [kind, streak]);
    const btn = await toShare(page);
    await page.evaluate(() => { window.__tap = null; }); // the taps on Continue are not the share's tap
    await btn.click();
    await page.waitForFunction(() => window.__sheet != null, null, { timeout: 20000 }).catch(() => {});
    const r = await page.evaluate(() => ({ tap: window.__tap, sheet: window.__sheet }));
    await ctx.close();
    const ms = r.sheet && r.tap != null ? r.sheet.at - r.tap : null;
    const card = !!r.sheet?.file && r.sheet.file.type === 'image/png' && isCardPng(Buffer.from(r.sheet.file.b64 ?? '', 'base64'));
    return { ms, card, path: r.sheet?.path ?? 'none', name: r.sheet?.file?.name ?? null };
  };
  const shareTimes = [];
  for (const [kind, streak] of [['workout', 3], ['streak', 8], ['meal', 15], ['steps', 31]]) {
    const r = await timedShare(kind, streak);
    shareTimes.push(r.ms);
    check(`web, ${kind} day ${streak}: tap -> navigator.share with the 1080 x 1920 card <= ${SHEET_MS} ms`, r.path === 'web' && r.card && r.ms != null && r.ms <= SHEET_MS, `${r.ms == null ? 'no sheet' : `${r.ms.toFixed(0)} ms`}, ${r.name}`);
  }
  android = true; androidHit = false; vite.moduleGraph.invalidateAll();
  for (const [kind, streak] of [['workout', 3], ['streak', 31]]) {
    const r = await timedShare(kind, streak);
    shareTimes.push(r.ms);
    check(`Android branch, ${kind} day ${streak}: tap -> Share.share({ files: [cache PNG] }) with the 1080 x 1920 card <= ${SHEET_MS} ms`, androidHit && r.path === 'android' && r.card && r.ms != null && r.ms <= SHEET_MS, androidHit ? `${r.ms == null ? 'no sheet' : `${r.ms.toFixed(0)} ms`}, ${r.name}` : 'android branch not applied');
  }
  android = false; vite.moduleGraph.invalidateAll();
  const okTimes = shareTimes.filter((v) => v != null);
  console.log(`  ${C.d}tap -> sheet: ${okTimes.map((v) => v.toFixed(0)).join(', ')} ms (worst ${okTimes.length ? Math.max(...okTimes).toFixed(0) : '-'} ms)${C.x}`);
  // CONTROL: a share path 1100 ms slower put back must FAIL the same gate
  slowControl = true; slowHit = false; vite.moduleGraph.invalidateAll();
  {
    const r = await timedShare('workout', 3);
    check(`CONTROL: a share asked for 1100 ms after the card is caught (> ${SHEET_MS} ms)`, slowHit && r.ms != null && r.ms > SHEET_MS, slowHit ? `${r.ms == null ? 'no sheet' : `${r.ms.toFixed(0)} ms`}` : 'control did not apply');
  }
  slowControl = false; vite.moduleGraph.invalidateAll();

  check('no page errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
} catch (e) {
  check('the proof ran to the end', false, String(e?.stack ?? e).slice(0, 400));
} finally {
  await browser.close().catch(() => {});
  await vite.close().catch(() => {});
}
console.log(`\n${fail ? C.r : C.g}${pass}/${pass + fail} passed${C.x}`);
if (fails.length) console.log(`${C.d}failing: ${fails.join(' | ')}${C.x}`);
process.exit(fail ? 1 : 0);
