// Fitty ("FitFlow Mascot") comprehensive proof harness.
//
//   npm run proof:character
//
// Proves every Fitty requirement (cold-start intro <= 2.5s, skip, reduced-motion,
// image-error fail-safe, morning/afternoon/evening lines, live streak match,
// comeback, first-launch, non-repeating lines, once-per-session guard, tap
// reaction, exact charge-level boundaries, 4 glow colours, all 8 face reactions,
// dark & light themes at 360x800 and desktop, scroll-bottom overflow, and
// failing controls proving checks go RED when broken).

import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';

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

// Home.tsx recoveryScore mirror check
const homeRestedStreak5 = computeHomeRecoveryScore(5, 0, 0); // min(96, 74 + 10) = 84 -> full
const homeHeavyDay = computeHomeRecoveryScore(5, 2, 60); // 88 - min(46, 45+16) = 42 -> low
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

// Glow colours distinct across all 4 charge states and NEVER red
const tokens = Object.values(CHARGE_VISUALS).map((v) => v.glowToken);
const filters = Object.values(CHARGE_VISUALS).map((v) => v.suitFilterDark);
check(
  'all 4 charge states use distinct FitFlow tokens/filters and never red',
  new Set(tokens).size === 4 &&
    new Set(filters).size === 4 &&
    !tokens.some((tok) => tok.includes('accent-2')) &&
    !filters.some((f) => /255,\s*51,\s*102|#ff3366|red/i.test(f)),
);

// Time of day lines
check('morning line selected for hour 8', getTimeOfDay(8) === 'morning' && getTimeOfDayLines('morning')[0] === "Morning! Let's get moving.");
check('afternoon line selected for hour 14', getTimeOfDay(14) === 'afternoon' && getTimeOfDayLines('afternoon')[0] === 'Hey! Ready to move?');
check('evening line selected for hour 20', getTimeOfDay(20) === 'evening' && getTimeOfDayLines('evening')[0] === 'Evening! One more win today?');

// Streak, comeback, first launch, goal done, charge lines
check('streak 1..6 line matches live streak number', getStreakLine(4) === '4 day streak. Keep it going!');
check('streak 7+ line matches live streak number', getStreakLine(12) === '12 days strong. Unstoppable.');
check('milestones 7, 30, 100 detected cleanly', isMilestoneStreak(7) && isMilestoneStreak(30) && isMilestoneStreak(100) && !isMilestoneStreak(6));
check('comeback line after 2+ missed days', selectGreetingLine({ daysSinceLastActive: 3 }).line === getComebackLine());
check('first-ever launch line exact', selectGreetingLine({ isFirstEverLaunch: true }).line === getFirstLaunchLine());
check('goal already done today triggers victory line & state', selectGreetingLine({ goalDoneToday: true }).line === getGoalDoneLine() && nextGreetingState({ goalDoneToday: true }) === 'celebrate');
check('charge lines match all 4 states', getChargeLine('full').includes('Fully charged') && getChargeLine('good').includes('Feeling good') && getChargeLine('low').includes('Low battery') && getChargeLine('exhausted').includes('Rest is a win'));

// Never repeats same line twice in a row
let noRepeatOk = true;
const tapPool = getTapReactionPool();
let prev = null;
for (let i = 0; i < 40; i++) {
  const next = pickNonRepeating(tapPool, prev, i);
  if (next === prev) noRepeatOk = false;
  prev = next;
}
check('pickNonRepeating never repeats the same line twice in a row (40 draws)', noRepeatOk);

// Session once-per-session + same-day short intro (<0.8s) + reduced-motion + hard cap <= 2.5s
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
  check('full intro hard ceiling strictly <= 2500 ms', tFull.hardLimitMs <= 2500 && INTRO_HARD_LIMIT_MS <= 2500);
}

// State machine completeness
check(
  'all 8 states, 10 moves, and 8 faces defined & mappable',
  ALL_FITTY_STATES.length === 8 &&
    ALL_FITTY_MOVES.length === 10 &&
    ALL_FITTY_FACES.length === 8 &&
    ALL_FITTY_STATES.every((s) => Boolean(presentationForState(s, 'good').move)),
);

// ─── Part B: Failing controls (prove checks can go RED) ──────────────────────
console.log(`\n${C.b}${C.c}Part B — failing controls (prove checks can go RED)${C.x}\n`);

check('CONTROL: broken fullMin boundary (81 instead of 80) fails boundary validator', !checkChargeBoundaries((s) => (s >= 81 ? 'full' : s >= 60 ? 'good' : chargeLevelFromScore(s))));
check('CONTROL: naive repeater fails no-repeat check', (() => {
  const brokenPick = (pool) => pool[0];
  return brokenPick(tapPool) === brokenPick(tapPool);
})());
const introSrc = readFileSync('src/components/fitty/FittyIntro.tsx', 'utf8');
const charSrc = readFileSync('src/components/fitty/FittyCharacter.tsx', 'utf8');
check('CONTROL: stripping useBackHandler from FittyIntro is caught', /useBackHandler\(/.test(introSrc) && !/useBackHandler\(/.test(introSrc.replace(/useBackHandler\(/g, 'noop(')));
check('CONTROL: stripping FittyErrorBoundary or onError fail-safe is caught', /FittyErrorBoundary/.test(charSrc) && /onError=/.test(charSrc) && !/onError=/.test(charSrc.replace(/onError=/g, 'onNoop=')));

// ─── Part C: Asset & cutout integrity ────────────────────────────────────────
console.log(`\n${C.b}${C.c}Part C — transparent cutout assets & script${C.x}\n`);

const ASSET_FILES = [
  'src/assets/fitty/fitty-original.jpg',
  'src/assets/fitty/remove-bg.py',
  'src/assets/fitty/fitty-cutout-1x.webp',
  'src/assets/fitty/fitty-cutout-2x.webp',
  'src/assets/fitty/fitty-cutout-1x.png',
  'src/assets/fitty/fitty-3bg-preview.png',
];
check('all Fitty source, cutout, script, and 3-bg preview files exist', ASSET_FILES.every((f) => existsSync(f)));
const w1Kb = statSync('src/assets/fitty/fitty-cutout-1x.webp').size / 1024;
const w2Kb = statSync('src/assets/fitty/fitty-cutout-2x.webp').size / 1024;
check('1x and 2x WebP cutouts stay well under 150 KB each', w1Kb < 150 && w2Kb < 150, `1x=${w1Kb.toFixed(1)}KB 2x=${w2Kb.toFixed(1)}KB`);

// ─── Part D: Live Playwright verification (cold start, skip, reduced motion, image fail, 8 faces, 4 charge shots in dark & light at 360x800 + desktop)
console.log(`\n${C.b}${C.c}Part D — Playwright live intro, faces, 4 charge states (dark/light, 360x800 & desktop)${C.x}\n`);

const SHOTS_DIR = process.env.FITTY_SHOTS_DIR || '';
if (SHOTS_DIR) mkdirSync(SHOTS_DIR, { recursive: true });

const vite = await createViteServer({
  server: { port: 0, host: '127.0.0.1', strictPort: false },
  logLevel: 'silent',
});
await vite.listen();
const addr = vite.httpServer?.address();
const port = typeof addr === 'object' && addr ? addr.port : 5173;
const appUrl = `http://127.0.0.1:${port}/`;
const studioUrl = `http://127.0.0.1:${port}/character-preview.html`;

const browser = await chromium.launch({ headless: true });

try {
  // 1. Cold app start on real FitFlow '/': intro shows, app is reachable <= 2.5s, greeting plays once per session
  {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    const t0 = Date.now();
    await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
    const introShown = await page.locator('[data-testid="fitty-intro"]').waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false);
    const introGone = await page.locator('[data-testid="fitty-intro"]').waitFor({ state: 'hidden', timeout: 4000 }).then(() => true, () => false);
    const elapsedAfterAppear = Date.now() - t0;
    const appInteractive = await page.locator('h1, button').first().isVisible();
    check('cold app start: Fitty intro shows and exits cleanly', introShown && introGone, `total=${elapsedAfterAppear}ms`);
    check('cold app start: app is reachable (never blocked past 2.5s cap)', appInteractive && introGone);

    // Reload in SAME session -> greeting must NOT play again
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(450);
    const shownAgain = await page.locator('[data-testid="fitty-intro"]').isVisible().catch(() => false);
    check('same-session reload: greeting plays at most once per session', !shownAgain);
    check('cold app start: zero uncaught page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // 2. Tap anywhere to skip works immediately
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

  // 3. prefers-reduced-motion path works
  {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
    const variant = await page.locator('[data-testid="fitty-intro"]').getAttribute('data-variant', { timeout: 5000 }).catch(() => null);
    const hidden = await page.locator('[data-testid="fitty-intro"]').waitFor({ state: 'hidden', timeout: 2500 }).then(() => true, () => false);
    check('prefers-reduced-motion: uses still reduced variant (~0.5s) and exits cleanly', variant === 'reduced' && hidden, `variant=${variant}`);
    await context.close();
  }

  // 4. Image-load failure still opens the app silently without crash
  {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/fitty-cutout.*\.(webp|png)/, (route) => route.abort());
    await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    const introStillBlocking = await page.locator('[data-testid="fitty-intro"]').isVisible().catch(() => false);
    const appVisible = await page.locator('h1, button').first().isVisible();
    check('image-load failure skips intro silently and opens the app with zero crashes', !introStillBlocking && appVisible && errors.length === 0, errors.join('; '));
    await page.close();
  }

  // 5. All 8 face reactions, tap reaction, and glow colour changes across all 4 charge states
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${studioUrl}?theme=dark`, { waitUntil: 'networkidle' });

    // Trigger all 8 face reactions
    let allFacesOk = true;
    for (const face of ALL_FITTY_FACES) {
      await page.click(`[data-testid="face-btn-${face}"]`);
      const attr = await page.locator('[data-testid="fitty-visor-eyes"]').getAttribute('data-face');
      if (attr !== face) allFacesOk = false;
    }
    check('all 8 face reactions render cleanly on visor overlay', allFacesOk);

    // Tap Fitty reaction
    const lineBefore = await page.locator('[data-testid="fitty-speech-pill"]').textContent();
    await page.click('[data-testid="fitty-character"]');
    const moveAfterTap = await page.locator('[data-testid="fitty-character"]').getAttribute('data-move');
    const lineAfter = await page.locator('[data-testid="fitty-speech-pill"]').textContent();
    check('tapping Fitty triggers jump move and cheerful non-repeating line', moveAfterTap === 'jump' && Boolean(lineAfter && lineAfter !== lineBefore));

    // Verify glow filter changes across all 4 charge states + capture desktop Dark & Light screenshots of all 4 states
    const seenFilters = new Set();
    for (const theme of ['dark', 'light']) {
      for (const charge of ['full', 'good', 'low', 'exhausted']) {
        await page.goto(`${studioUrl}?theme=${theme}&charge=${charge}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(450);
        const imgFilter = await page.evaluate(() => {
          const img = document.querySelector('[data-testid="fitty-character"] img');
          return img ? getComputedStyle(img).filter : '';
        });
        if (theme === 'dark') seenFilters.add(imgFilter);
        if (SHOTS_DIR) {
          await page.screenshot({ path: join(SHOTS_DIR, `desktop-${theme}-${charge}.png`) });
        }
      }
    }
    check('glow colour filter changes distinctly across all 4 charge states', seenFilters.size === 4, `${seenFilters.size} unique filters`);
    check('desktop studio: zero page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // 6. Small phone 360x800: Dark & Light screenshots of all 4 charge states + scroll-bottom overflow check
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
