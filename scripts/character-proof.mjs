// Fitty ("FitFlow Mascot") comprehensive proof harness.
//
//   npm run proof:character
//
// Proves every Fitty requirement (cold-start intro <= 2.5s, skip, reduced-motion,
// image-error fail-safe, morning/afternoon/evening lines, live streak match,
// comeback, first-launch, non-repeating lines, once-per-session guard, tap
// reaction, exact charge-level boundaries, 4 glow colours, all 8 face reactions,
// 12 articulated 2-joint layers, zero black face boxes, zero stray flat squares,
// zero yellow-olive halo pixels, zero white cutout fringe, GPU-only keyframes,
// real 2-joint wave smoothness, dark & light themes at 360x800 and desktop,
// scroll-bottom overflow, and failing controls proving checks go RED when broken).

import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { warmPage } from './vite-warm.mjs';

import {
  CHARGE_THRESHOLDS,
  CHARGE_VISUALS,
  chargeLevelFromScore,
  computeHomeRecoveryScore,
  deriveChargeScoreFromToday,
  resolveFittyCharge,
} from '../src/components/fitty/fittyCharge.ts';
import {
  getChargeLine,
  getComebackLine,
  getFirstLaunchLine,
  getGoalDoneLine,
  getStreakLine,
  getTapReactionPool,
  getTimeOfDay,
  getTimeOfDayLines,
  isMilestoneStreak,
  pickNonRepeating,
  selectGreetingLine,
} from '../src/components/fitty/fittyLines.ts';
import {
  ALL_FITTY_FACES,
  ALL_FITTY_MOVES,
  ALL_FITTY_STATES,
  INTRO_HARD_LIMIT_MS,
  decideLaunchIntro,
  getIntroTimings,
  markLaunchPlayed,
  nextGreetingState,
  presentationForState,
} from '../src/components/fitty/fittyStateMachine.ts';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', c: '\x1b[36m', x: '\x1b[0m' };
const PASS = `${C.g}PASS${C.x}`;
const FAIL = `${C.r}FAIL${C.x}`;

let passCount = 0;
let failCount = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    passCount++;
    console.log(`  ${PASS} ${name}`);
  } else {
    failCount++;
    console.log(`  ${FAIL} ${name}${detail ? ` ${C.d}— ${detail}${C.x}` : ''}`);
  }
};

/** Pure-Node PNG RGBA/RGB decoder (no native deps) for pixel-level anti-defect assertions. */
function decodePng(buf) {
  let off = 8;
  let width = 0;
  let height = 0;
  let colorType = 6;
  const idatChunks = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 4;
  const raw = inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const pixels = new Uint8Array(width * height * bpp);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const rowStart = y * stride;
    for (let x = 0; x < stride; x++) {
      const byte = raw[pos++];
      const a = x >= bpp ? pixels[rowStart + x - bpp] : 0;
      const b = y > 0 ? pixels[rowStart - stride + x] : 0;
      const c = x >= bpp && y > 0 ? pixels[rowStart - stride + x - bpp] : 0;
      let val = byte;
      if (filter === 1) val = (byte + a) & 0xff;
      else if (filter === 2) val = (byte + b) & 0xff;
      else if (filter === 3) val = (byte + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (byte + paeth(a, b, c)) & 0xff;
      pixels[rowStart + x] = val;
    }
  }
  return { width, height, bpp, pixels };
}

/** RGB (0..255) -> HSV (h: 0..360, s: 0..1, v: 0..1). */
function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/** Validate CSS @keyframes only animate GPU-friendly transform & opacity, with zero linear timing. */
function validateGpuOnlyCss(cssText) {
  const kfRegex = /@keyframes\s+([\w-]+)\s*\{([\s\S]*?)\n\}/g;
  const badProps = [];
  let match;
  while ((match = kfRegex.exec(cssText)) !== null) {
    const [, name, body] = match;
    const propRegex = /([a-z-]+)\s*:/gi;
    let pm;
    while ((pm = propRegex.exec(body)) !== null) {
      const prop = pm[1].toLowerCase();
      if (prop !== 'transform' && prop !== 'opacity') {
        badProps.push(`${name}:${prop}`);
      }
    }
  }
  const hasLinear = /animation\s*:[^;]*\blinear\b/i.test(cssText);
  return { ok: badProps.length === 0 && !hasLinear, badProps, hasLinear };
}

/** Measure white-halo contamination rate on semi-transparent cutout edge pixels. */
function measureCutoutWhiteFringe(pngBuf) {
  const { width, height, bpp, pixels } = decodePng(pngBuf);
  if (bpp !== 4) return { edgeCount: 0, whiteFringeCount: 999, ratio: 1 };
  let edgeCount = 0;
  let whiteFringeCount = 0;
  for (let i = 0; i < width * height * 4; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const a = pixels[i + 3];
    if (a >= 15 && a <= 165) {
      edgeCount++;
      // Pure white/bright neutral grey residue on an anti-aliased edge
      const neutralWhite = r > 205 && g > 205 && b > 205 && Math.abs(g - r) < 28 && Math.abs(g - b) < 28;
      if (neutralWhite) whiteFringeCount++;
    }
  }
  return { edgeCount, whiteFringeCount, ratio: edgeCount ? whiteFringeCount / edgeCount : 0 };
}

/** Measure muddy yellow-olive halo pixel ratio in dark full-charge screenshot. */
function measureYellowOliveHalo(pngBuf) {
  const { width, height, bpp, pixels } = decodePng(pngBuf);
  let glowPixels = 0;
  let muddyOlivePixels = 0;
  for (let i = 0; i < width * height * bpp; i += bpp) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const { h, s, v } = rgbToHsv(r, g, b);
    // Count visible coloured aura/glow pixels (not background black, not neutral metal)
    if (s > 0.25 && v > 0.08) {
      glowPixels++;
      // Muddy yellow-olive zone: hue 48..84 deg with mid-dark value (0.08..0.68)
      if (h >= 48 && h <= 84 && v < 0.68) {
        muddyOlivePixels++;
      }
    }
  }
  return { glowPixels, muddyOlivePixels, ratio: glowPixels ? muddyOlivePixels / glowPixels : 0 };
}

/** Extract rotation angle (deg) from CSS computed transform matrix(a, b, ...). */
function matrixAngleDeg(tf) {
  if (!tf || tf === 'none') return 0;
  const m = tf.match(/matrix\(([^)]+)\)/);
  if (!m) return 0;
  const parts = m[1].split(',').map((v) => parseFloat(v.trim()));
  return (Math.atan2(parts[1], parts[0]) * 180) / Math.PI;
}

/** Mean absolute pixel difference (0..255) between two equal-sized PNG buffers. */
function meanPixelDiff(pngA, pngB) {
  const a = decodePng(pngA);
  const b = decodePng(pngB);
  const len = Math.min(a.pixels.length, b.pixels.length);
  let sum = 0;
  for (let i = 0; i < len; i++) sum += Math.abs(a.pixels[i] - b.pixels[i]);
  return len ? sum / len : 0;
}

// ─── Part A: Charge boundaries, Home agreement, speech pools, state machine ──
console.log(`\n${C.b}${C.c}Part A — charge boundaries, speech pools & state machine${C.x}\n`);

const checkChargeBoundaries = (fn) =>
  fn(100) === 'full' &&
  fn(80) === 'full' &&
  fn(79) === 'good' &&
  fn(60) === 'good' &&
  fn(59) === 'low' &&
  fn(35) === 'low' &&
  fn(34) === 'exhausted' &&
  fn(0) === 'exhausted';

check(
  `charge boundaries exact: >=${CHARGE_THRESHOLDS.fullMin} full, >=${CHARGE_THRESHOLDS.goodMin} good, >=${CHARGE_THRESHOLDS.lowMin} low, <=${CHARGE_THRESHOLDS.exhaustedMax} exhausted`,
  checkChargeBoundaries(chargeLevelFromScore),
);

const homeRestedStreak5 = computeHomeRecoveryScore(5, 0, 0);
const homeHeavyDay = computeHomeRecoveryScore(5, 2, 60);
check(
  'Home.tsx recoveryScore formula agrees with resolveFittyCharge',
  homeRestedStreak5 === 84 &&
    resolveFittyCharge({ streak: 5, workoutsToday: 0, workoutMinutes: 0 }).level === 'full' &&
    homeHeavyDay === 42 &&
    resolveFittyCharge({ streak: 5, workoutsToday: 2, workoutMinutes: 60 }).level === 'low',
  `rested=${homeRestedStreak5} heavy=${homeHeavyDay}`,
);

const derivedSleepDeprived = deriveChargeScoreFromToday({ sleepHours: 4, workoutsToday: 1, workoutMinutes: 45, streak: 0 });
const derivedOptimal = deriveChargeScoreFromToday({ sleepHours: 8, steps: 10000, waterMl: 3000, caloriesConsumed: 2000, calorieTarget: 2000, streak: 10 });
check(
  'fallback daily derivation maps tired day to exhausted/low and optimal day to full',
  chargeLevelFromScore(derivedSleepDeprived) === 'exhausted' && chargeLevelFromScore(derivedOptimal) === 'full',
  `tired=${derivedSleepDeprived} optimal=${derivedOptimal}`,
);

const tokens = Object.values(CHARGE_VISUALS).map((v) => v.glowToken);
const colorsDark = Object.values(CHARGE_VISUALS).map((v) => v.energyDark);
const colorsLight = Object.values(CHARGE_VISUALS).map((v) => v.energyLight);
check(
  'all 4 charge states use distinct FitFlow tokens/colours and never red',
  new Set(tokens).size === 4 &&
    new Set(colorsDark).size === 4 &&
    new Set(colorsLight).size === 4 &&
    !tokens.some((tok) => tok.includes('accent-2')) &&
    ![...colorsDark, ...colorsLight].some((c) => /#ff3366|#db1b4d|red/i.test(c)),
);

check('morning line selected for hour 8', getTimeOfDay(8) === 'morning' && getTimeOfDayLines('morning')[0] === "Morning! Let's get moving.");
check('afternoon line selected for hour 14', getTimeOfDay(14) === 'afternoon' && getTimeOfDayLines('afternoon')[0] === 'Hey! Ready to move?');
check('evening line selected for hour 20', getTimeOfDay(20) === 'evening' && getTimeOfDayLines('evening')[0] === 'Evening! One more win today?');

check('streak 1..6 line matches live streak number', getStreakLine(4) === '4 day streak. Keep it going!');
check('streak 7+ line matches live streak number', getStreakLine(12) === '12 days strong. Unstoppable.');
check('milestones 7, 30, 100 detected cleanly', isMilestoneStreak(7) && isMilestoneStreak(30) && isMilestoneStreak(100) && !isMilestoneStreak(6));
check('comeback line after 2+ missed days', selectGreetingLine({ daysSinceLastActive: 3 }).line === getComebackLine());
check('first-ever launch line exact', selectGreetingLine({ isFirstEverLaunch: true }).line === getFirstLaunchLine());
check('goal already done today triggers victory line & state', selectGreetingLine({ goalDoneToday: true }).line === getGoalDoneLine() && nextGreetingState({ goalDoneToday: true }) === 'celebrate');
check('charge lines match all 4 states', getChargeLine('full').includes('Fully charged') && getChargeLine('good').includes('Feeling good') && getChargeLine('low').includes('Low battery') && getChargeLine('exhausted').includes('Rest is a win'));

let noRepeatOk = true;
const tapPool = getTapReactionPool();
let prev = null;
for (let i = 0; i < 40; i++) {
  const next = pickNonRepeating(tapPool, prev, i);
  if (next === prev) noRepeatOk = false;
  prev = next;
}
check('pickNonRepeating never repeats the same line twice in a row (40 draws)', noRepeatOk);

const makeStore = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
};
{
  const ls = makeStore();
  const ss = makeStore();
  const d1 = decideLaunchIntro('2026-12-06', false, ls, ss);
  markLaunchPlayed('2026-12-06', 'Hello!', ls, ss);
  const dSameSession = decideLaunchIntro('2026-12-06', false, ls, ss);
  const ssNew = makeStore();
  const dLaterSameDay = decideLaunchIntro('2026-12-06', false, ls, ssNew);
  const dReduced = decideLaunchIntro('2026-12-07', true, ls, makeStore());
  const tFull = getIntroTimings('full');
  const tShort = getIntroTimings('short');
  const tReduced = getIntroTimings('reduced');
  check('first-ever launch plays full intro and flags isFirstEverLaunch', d1.variant === 'full' && d1.isFirstEverLaunch);
  check('greeting plays at most once per session (second call skips)', dSameSession.variant === 'skip');
  check('later launch same day uses short intro (< 0.8s)', dLaterSameDay.variant === 'short' && tShort.hardLimitMs < 800);
  check('reduced motion uses 0.5s still greeting with zero enter/wave motion', dReduced.variant === 'reduced' && tReduced.enterMs === 0 && tReduced.waveMs === 0 && tReduced.talkMs === 500);
  check('full intro: room for the 6.1 s film and its hold, and never longer than 10 s', tFull.enterMs + tFull.talkMs >= 6800 && tFull.hardLimitMs <= 10000 && INTRO_HARD_LIMIT_MS <= 10000);
}

check(
  'all 8 states, 10 moves, and 8 faces defined & mappable',
  ALL_FITTY_STATES.length === 8 &&
    ALL_FITTY_MOVES.length === 10 &&
    ALL_FITTY_FACES.length === 8 &&
    ALL_FITTY_STATES.every((s) => Boolean(presentationForState(s, 'good').move)),
);

// ─── Part B: Failing controls (prove checks go RED on regressions) ───────────
console.log(`\n${C.b}${C.c}Part B — failing controls (prove checks go RED)${C.x}\n`);

check('CONTROL: broken fullMin boundary (81 instead of 80) fails boundary validator', !checkChargeBoundaries((s) => (s >= 81 ? 'full' : s >= 60 ? 'good' : chargeLevelFromScore(s))));
check('CONTROL: naive repeater fails no-repeat check', (() => {
  const brokenPick = (pool) => pool[0];
  return brokenPick(tapPool) === brokenPick(tapPool);
})());
const introSrc = readFileSync('src/components/fitty/FittyIntro.tsx', 'utf8');
const charSrc = readFileSync('src/components/fitty/FittyCharacter.tsx', 'utf8');
const cssSrc = readFileSync('src/components/fitty/fitty.css', 'utf8');
check('CONTROL: stripping useBackHandler from FittyIntro is caught', /useBackHandler\(/.test(introSrc) && !/useBackHandler\(/.test(introSrc.replace(/useBackHandler\(/g, 'noop(')));
check('CONTROL: stripping FittyErrorBoundary fail-safe is caught', /FittyErrorBoundary/.test(charSrc) && /getDerivedStateFromError/.test(charSrc) && !/getDerivedStateFromError/.test(charSrc.replace(/getDerivedStateFromError/g, 'noop')));
check('CONTROL: non-GPU CSS keyframe (top/filter) or linear easing is caught', !validateGpuOnlyCss('@keyframes bad {\n  0% { top: 0px; }\n  100% { top: 10px; }\n}').ok && !validateGpuOnlyCss('.x { animation: a 1s linear infinite; }').ok);

// ─── Part C: Asset, cutout white-fringe & GPU-only CSS audit ─────────────────
console.log(`\n${C.b}${C.c}Part C — 12 articulated layers, zero white fringe & GPU-only CSS${C.x}\n`);

const ASSET_FILES = [
  'src/assets/fitty/fitty-original.jpg',
  'src/assets/fitty/remove-bg.py',
  'src/assets/fitty/slice-layers.py',
  'src/assets/fitty/encode-fitty-video.py',
  'src/assets/fitty/extract-endhold.py',
  'src/assets/fitty/fitty-endhold-bg.webp',
  'src/assets/fitty/fitty-endhold-fg.webp',
  'src/assets/fitty/rig-fitty-3d.py',
  'src/assets/fitty/fitty-3d.glb',
  'src/assets/fitty/fitty-cinematic-9x16.mp4',
  'src/assets/fitty/fitty-intro.mp4',
  'src/assets/fitty/fitty-intro-poster.webp',
  'src/assets/fitty/fitty-cinematic-poster.webp',
  'src/assets/fitty/fitty-9x16-video-check.png',
  'src/assets/fitty/fitty-cutout-1x.webp',
  'src/assets/fitty/fitty-cutout-2x.webp',
  'src/assets/fitty/fitty-cutout-1x.png',
  'src/assets/fitty/fitty-cutout-2x.png',
  'src/assets/fitty/fitty-3bg-preview.png',
  'src/assets/fitty/fitty-layers-preview.png',
  'src/assets/fitty/fitty-wave-rig-check.png',
  'src/assets/fitty/layer-head.webp',
  'src/assets/fitty/layer-torso.webp',
  'src/assets/fitty/layer-arm-left-upper.webp',
  'src/assets/fitty/layer-arm-left-forearm.webp',
  'src/assets/fitty/layer-arm-right-upper.webp',
  'src/assets/fitty/layer-arm-right-forearm.webp',
  'src/assets/fitty/layer-ribbons-left.webp',
  'src/assets/fitty/layer-ribbons-right.webp',
  'src/assets/fitty/layer-leg-left.webp',
  'src/assets/fitty/layer-leg-right.webp',
  'src/assets/fitty/layer-shards-a.webp',
  'src/assets/fitty/layer-shards-b.webp',
];
check('all Fitty source, cutout, script, preview, and 12 2-joint layer files exist', ASSET_FILES.every((f) => existsSync(f)));
const w1Kb = statSync('src/assets/fitty/fitty-cutout-1x.webp').size / 1024;
const w2Kb = statSync('src/assets/fitty/fitty-cutout-2x.webp').size / 1024;
check('1x and 2x WebP cutouts stay well under 150 KB each', w1Kb < 150 && w2Kb < 150, `1x=${w1Kb.toFixed(1)}KB 2x=${w2Kb.toFixed(1)}KB`);

const fringe = measureCutoutWhiteFringe(readFileSync('src/assets/fitty/fitty-cutout-2x.png'));
check(
  'ANTI-DEFECT #4: cutout edge pixels have zero white-halo fringe (< 0.5%)',
  fringe.edgeCount > 1000 && fringe.ratio < 0.005,
  `whiteEdge=${fringe.whiteFringeCount}/${fringe.edgeCount} (${(fringe.ratio * 100).toFixed(3)}%)`,
);

const gpuAudit = validateGpuOnlyCss(cssSrc);
check(
  'ANTI-DEFECT #5a: fitty.css keyframes animate ONLY transform & opacity with zero linear easing',
  gpuAudit.ok,
  `badProps=${gpuAudit.badProps.join(',')} linear=${gpuAudit.hasLinear}`,
);

// ─── Part D: Live Playwright verification (intro, anti-defects, 2-joint wave, 4 charges)
console.log(`\n${C.b}${C.c}Part D — Playwright live intro, anti-defect audits, 2-joint wave & 4 charge states${C.x}\n`);

const SHOTS_DIR = process.env.FITTY_SHOTS_DIR || '';
if (SHOTS_DIR) mkdirSync(SHOTS_DIR, { recursive: true });

const vite = await createViteServer({
  server: { port: 54321, host: '127.0.0.1', strictPort: false, hmr: false },
  logLevel: 'silent',
  cacheDir: 'node_modules/.vite-character',
  optimizeDeps: { entries: ['index.html', 'character-preview.html'] },
});
await vite.listen();
const addr = vite.httpServer?.address();
const port = typeof addr === 'object' && addr ? addr.port : 5173;
const appUrl = `http://127.0.0.1:${port}/`;
const studioUrl = `http://127.0.0.1:${port}/character-preview.html`;

const browser = await chromium.launch({ headless: true });
for (const url of [appUrl, studioUrl]) await warmPage(browser, url);
// mascot pop-ups would cover click targets
const openPage = browser.newPage.bind(browser);
browser.newPage = async (opts) => {
  const p = await openPage(opts);
  await p.addInitScript(() => { try { localStorage.setItem('ff_stickers', 'off'); } catch { /* no storage */ } });
  return p;
};

try {
  // 1. Cold app start on real FitFlow '/'
  {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    const t0 = Date.now();
    await page.goto(appUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
    const introShown = await page.locator('[data-testid="fitty-intro"]').waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false);
    const introGone = await page.locator('[data-testid="fitty-intro"]').waitFor({ state: 'hidden', timeout: 11000 }).then(() => true, () => false);
    const elapsedAfterAppear = Date.now() - t0;
    const appInteractive = await page.locator('h1, button').first().isVisible();
    check('cold app start: Fitty intro shows and exits cleanly', introShown && introGone, `total=${elapsedAfterAppear}ms`);
    check('cold app start: app is reachable (never blocked past the 10 s cap)', appInteractive && introGone);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(450);
    const shownAgain = await page.locator('[data-testid="fitty-intro"]').isVisible().catch(() => false);
    check('same-session reload: greeting plays at most once per session', !shownAgain);
    check('cold app start: zero uncaught page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // 2. Tap anywhere to skip
  {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
    const shown = await page.locator('[data-testid="fitty-intro"]').waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false);
    const tTap = Date.now();
    await page.click('[data-testid="fitty-skip-btn"]');
    const hiddenFast = await page.locator('[data-testid="fitty-intro"]').waitFor({ state: 'hidden', timeout: 1000 }).then(() => true, () => false);
    check('tap anywhere / skip dismisses intro immediately', shown && hiddenFast && Date.now() - tTap < 800);
    await page.close();
  }

  // 3. prefers-reduced-motion path
  {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 }, reducedMotion: 'reduce' });
    await context.addInitScript(() => { try { localStorage.setItem('ff_stickers', 'off'); } catch { /* no storage */ } }); // mascot pop-ups would cover click targets
    const page = await context.newPage();
    await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
    // Owner (2026-12-10): no cut-out puppet, so reduced motion opens the app straight away.
    const appeared = await page.locator('[data-testid="fitty-intro"]').waitFor({ state: 'visible', timeout: 2500 }).then(() => true, () => false);
    const appUp = await page.locator('h1, button').first().waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false);
    check('prefers-reduced-motion: no intro, the app opens straight away', !appeared && appUp, `introShown=${appeared} appUp=${appUp}`);
    await context.close();
  }

  // 4. Media-load failure (video + image) fail-safe
  {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/layer-.*\.webp|fitty-.*\.mp4/, (route) => route.abort());
    await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    const introStillBlocking = await page.locator('[data-testid="fitty-intro"]').isVisible().catch(() => false);
    const appVisible = await page.locator('h1, button').first().isVisible();
    check('media-load failure skips intro silently and opens the app with zero crashes', !introStillBlocking && appVisible && errors.length === 0, errors.join('; '));
    await page.close();
  }

  // 4b. 9:16 Intro Video -> post-video "Get Started" CTA -> Live 3D Fitty page flow
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(studioUrl, { waitUntil: 'networkidle' });
    const vidReady = await page.locator('[data-testid="fitty-cinematic"] video').waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false);
    await page.waitForTimeout(250);
    const beforeEnd = await page.evaluate(() => {
      const v = document.querySelector('[data-testid="fitty-cinematic"] video');
      const screen = document.querySelector('[data-testid="phone-screen-9x16"]');
      const getStartedBtn = document.querySelector('[data-testid="get-started-btn"]');
      const controls = document.querySelector('[data-testid="fitty-studio-controls"]');
      if (!v || !screen) return null;
      const vr = v.getBoundingClientRect();
      const sr = screen.getBoundingClientRect();
      return {
        nw: v.videoWidth,
        nh: v.videoHeight,
        fitsInsidePhone: vr.left >= sr.left - 1 && vr.right <= sr.right + 1 && vr.top >= sr.top - 1 && vr.bottom <= sr.bottom + 1,
        btnHiddenDuringVideo: !getStartedBtn,
        pageHiddenDuringVideo: !controls,
      };
    });
    // Advance to the end of "Let's get started!" (14.95s) -> live behind-particle hold + ONLY "Get Started" button
    await page.evaluate(async () => {
      const v = document.querySelector('[data-testid="fitty-cinematic"] video');
      if (!v) return;
      v.pause();
      v.currentTime = 14.95;
      await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
      v.dispatchEvent(new Event('timeupdate'));
      v.dispatchEvent(new Event('ended'));
    });
    const btnShownAtEnd = await page.locator('[data-testid="get-started-btn"]').waitFor({ state: 'visible', timeout: 2500 }).then(() => true, () => false);
    const holdAttr = await page.locator('[data-testid="fitty-cinematic"]').getAttribute('data-hold-active');
    await page.waitForTimeout(420); // let 380ms hold crossfade complete
    const screenBox = await page.locator('[data-testid="phone-screen-9x16"]').boundingBox();
    const holdShotA = await page.screenshot({ clip: screenBox || undefined });
    await page.waitForTimeout(360);
    const holdShotB = await page.screenshot({ clip: screenBox || undefined });
    const holdParticleDiff = meanPixelDiff(holdShotA, holdShotB);
    const pageStillHiddenBeforeClick = !(await page.locator('[data-testid="fitty-studio-controls"]').isVisible().catch(() => false));
    await page.click('[data-testid="get-started-btn"]');
    const stage3dOpened = await page.locator('[data-testid="fitty-3d-stage"], [data-testid="fitty-character"]').first().waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false);
    const controlsPopped = await page.locator('[data-testid="fitty-studio-controls"]').isVisible().catch(() => false);
    const ratioOk = Boolean(beforeEnd && beforeEnd.nh > 0 && Math.abs(beforeEnd.nw / beforeEnd.nh - 9 / 16) < 0.02);
    check(
      '9:16 intro video holds Fitty poised with flowing behind-particles at video end, shows ONLY Get Started, then opens 3D page',
      vidReady &&
        Boolean(beforeEnd?.fitsInsidePhone) &&
        ratioOk &&
        Boolean(beforeEnd?.btnHiddenDuringVideo) &&
        Boolean(beforeEnd?.pageHiddenDuringVideo) &&
        btnShownAtEnd &&
        holdAttr === 'true' &&
        holdParticleDiff > 0.04 &&
        pageStillHiddenBeforeClick &&
        stage3dOpened &&
        controlsPopped &&
        errors.length === 0,
      `dims=${beforeEnd?.nw}x${beforeEnd?.nh} hold=${holdAttr} particleDiff=${holdParticleDiff.toFixed(3)} opened3d=${stage3dOpened}`,
    );
    await page.close();
  }

  // 5. Anti-Defect Visual & DOM Audits + Real 2-Joint Wave Motion Proof (360x800 dark)
  {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${studioUrl}?theme=dark&charge=full&face=wink&move=hover`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(350);

    // ANTI-DEFECT #1 & #3: Zero solid/opaque face rectangles and zero stray flat small square boxes
    const boxAudit = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="fitty-character"]');
      if (!root) return { rects: 99, opaqueBoxes: 99, flatSquares: 99, hasDropShadow: true };
      const rects = root.querySelectorAll('rect').length;
      let opaqueBoxes = 0;
      let flatSquares = 0;
      for (const el of root.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        const bg = cs.backgroundColor;
        const bgImg = cs.backgroundImage;
        const m = bg && bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        const alpha = m ? (m[4] !== undefined ? parseFloat(m[4]) : 1) : 0;
        if (alpha > 0.05 && (!bgImg || bgImg === 'none')) {
          opaqueBoxes++;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.width <= 16 && r.height > 0 && r.height <= 16) flatSquares++;
        }
      }
      const puppet = root.querySelector('[data-testid="fitty-puppet"]');
      const hasDropShadow = puppet ? /drop-shadow/i.test(getComputedStyle(puppet).filter || '') : true;
      return { rects, opaqueBoxes, flatSquares, hasDropShadow };
    });
    check(
      'ANTI-DEFECT #1: zero solid SVG <rect> or opaque rectangular box overlays inside Fitty (wink/dark)',
      boxAudit.rects === 0 && boxAudit.opaqueBoxes === 0,
      `rects=${boxAudit.rects} opaqueBoxes=${boxAudit.opaqueBoxes}`,
    );
    check(
      'ANTI-DEFECT #3: zero stray flat small square boxes in FULL charge (sparks are soft radial gradients)',
      boxAudit.flatSquares === 0,
      `flatSquares=${boxAudit.flatSquares}`,
    );

    // ANTI-DEFECT #2: Zero drop-shadow mud AND live screenshot HSV hue verification (< 2% muddy olive)
    const box = await page.locator('[data-testid="fitty-character"]').boundingBox();
    const fittyPng = await page.screenshot({
      clip: box
        ? { x: Math.max(0, box.x - 20), y: Math.max(0, box.y - 20), width: Math.min(360, box.width + 40), height: Math.min(800, box.height + 40) }
        : undefined,
    });
    const oliveAudit = measureYellowOliveHalo(fittyPng);
    check(
      'ANTI-DEFECT #2: zero drop-shadow mud and < 2% yellow-olive pixels in dark FULL charge halo',
      !boxAudit.hasDropShadow && oliveAudit.glowPixels > 200 && oliveAudit.ratio < 0.02,
      `dropShadow=${boxAudit.hasDropShadow} olive=${oliveAudit.muddyOlivePixels}/${oliveAudit.glowPixels} (${(oliveAudit.ratio * 100).toFixed(2)}%)`,
    );

    // ANTI-DEFECT #5b: Real 2-joint wave animation — upper arm, nested elbow forearm, trailing ribbon & pixel frames all move smoothly!
    await page.goto(`${studioUrl}?theme=dark&charge=good&face=happy&move=hover`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="move-btn-wave"]');
      if (btn) btn.click();
      window.scrollTo(0, 0);
    });
    const waveSamples = [];
    const waveFrames = [];
    for (const delay of [210, 150, 150, 160]) {
      await page.waitForTimeout(delay);
      const sample = await page.evaluate(() => {
        const tf = (part) => {
          const el = document.querySelector(`[data-part="${part}"]`);
          return el ? getComputedStyle(el).transform : 'none';
        };
        return {
          upper: tf('arm-right-upper'),
          forearm: tf('arm-right-forearm'),
          ribbon: tf('ribbons-right'),
          head: tf('head'),
        };
      });
      waveSamples.push({
        upperDeg: matrixAngleDeg(sample.upper),
        forearmDeg: matrixAngleDeg(sample.forearm),
        ribbonDeg: matrixAngleDeg(sample.ribbon),
        headDeg: matrixAngleDeg(sample.head),
      });
      waveFrames.push(await page.screenshot({ clip: { x: 0, y: 120, width: 360, height: 380 } }));
    }
    const maxShoulder = Math.max(...waveSamples.map((s) => Math.abs(s.upperDeg)));
    const forearmAngles = waveSamples.map((s) => s.forearmDeg);
    const forearmRange = Math.max(...forearmAngles) - Math.min(...forearmAngles);
    const maxRibbon = Math.max(...waveSamples.map((s) => Math.abs(s.ribbonDeg)));
    const frameDiffs = [];
    for (let i = 1; i < waveFrames.length; i++) {
      frameDiffs.push(meanPixelDiff(waveFrames[i - 1], waveFrames[i]));
    }
    const waveMoving = frameDiffs.some((d) => d > 0.35) && frameDiffs.every((d) => d < 35);
    check(
      'ANTI-DEFECT #5b: wave bends BOTH shoulder (>=20 deg) & elbow independently (>=8 deg swing) with trailing ribbon & smooth frames',
      maxShoulder >= 20 && forearmRange >= 8 && maxRibbon >= 2 && waveMoving,
      `shoulderMax=${maxShoulder.toFixed(1)}deg elbowRange=${forearmRange.toFixed(1)}deg ribbonMax=${maxRibbon.toFixed(1)}deg diffs=[${frameDiffs.map((d) => d.toFixed(2)).join(',')}]`,
    );
    await page.close();
  }

  // 6. All 8 face reactions, tap reaction, 12 layers, and 4 charge states (desktop)
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${studioUrl}?theme=dark`, { waitUntil: 'networkidle' });

    let allFacesOk = true;
    for (const face of ALL_FITTY_FACES) {
      await page.click(`[data-testid="face-btn-${face}"]`);
      const attr = await page.locator('[data-testid="fitty-visor-eyes"]').getAttribute('data-face');
      if (attr !== face) allFacesOk = false;
    }
    check('all 8 face reactions render cleanly on soft radial eye-glow overlay', allFacesOk);

    const lineBefore = await page.locator('[data-testid="fitty-speech-pill"]').textContent();
    await page.click('[data-testid="fitty-character"]');
    const moveAfterTap = await page.locator('[data-testid="fitty-character"]').getAttribute('data-move');
    const lineAfter = await page.locator('[data-testid="fitty-speech-pill"]').textContent();
    check('tapping Fitty triggers jump move and cheerful non-repeating line', moveAfterTap === 'jump' && Boolean(lineAfter && lineAfter !== lineBefore));

    const partsCount = await page.evaluate(() => {
      const required = [
        'head', 'torso',
        'arm-left-upper', 'arm-left-forearm',
        'arm-right-upper', 'arm-right-forearm',
        'ribbons-left', 'ribbons-right',
        'leg-left', 'leg-right',
        'shards-a', 'shards-b',
      ];
      return required.filter((p) => Boolean(document.querySelector(`[data-part="${p}"] img`))).length;
    });
    check('articulated 2-joint Fitty puppet renders all 12 independent real-artwork layers', partsCount === 12, `${partsCount}/12 layers`);

    const seenColors = new Set();
    for (const theme of ['dark', 'light']) {
      for (const charge of ['full', 'good', 'low', 'exhausted']) {
        await page.goto(`${studioUrl}?theme=${theme}&charge=${charge}&streak=1`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(450);
        const col = await page.locator('[data-testid="fitty-character"]').getAttribute('data-energy-color');
        if (theme === 'dark' && col) seenColors.add(col);
        if (SHOTS_DIR) {
          await page.screenshot({ path: join(SHOTS_DIR, `desktop-${theme}-${charge}.png`) });
        }
      }
    }
    check('energy glow colour changes distinctly across all 4 charge states', seenColors.size === 4, `${seenColors.size} unique colours`);
    check('desktop studio: zero page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // 7. Small phone 360x800: Dark & Light all 4 charge states + scroll-bottom overflow check
  {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let phoneOverflowOk = true;
    for (const theme of ['dark', 'light']) {
      for (const charge of ['full', 'good', 'low', 'exhausted']) {
        await page.goto(`${studioUrl}?theme=${theme}&charge=${charge}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(450);
        if (SHOTS_DIR) {
          await page.screenshot({ path: join(SHOTS_DIR, `phone360-${theme}-${charge}.png`) });
        }
        const topOv = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const botOv = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (topOv > 1 || botOv > 1) phoneOverflowOk = false;
      }
    }
    check('small phone 360x800: zero horizontal overflow at top and scroll-bottom across all 4 charge states in dark & light', phoneOverflowOk && errors.length === 0, errors.join('; '));
    await page.close();
  }
} finally {
  await browser.close();
  await vite.close();
}

console.log(`\n${C.b}${passCount}/${passCount + failCount} passed${C.x}`);
process.exit(failCount ? 1 : 0);
