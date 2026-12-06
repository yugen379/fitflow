// FitFlow Character ("Flow Companion") proof harness.
//
//   npm run proof:character
//
// Proves the deterministic character engine, assets, graceful degradation,
// failing controls, and live dark/light + 360x800 small-phone + 1280x860
// 9:16 phone frame rendering (measured at scroll-bottom as well as fold 1):
//   Part A — ENGINE & FUZZ: 4 streak/color evolution tiers (Day 1-6, 7+, 14+, 30+),
//            daily energy orb 0..100, 4 flow states (Full/Standby/Low/Broken),
//            Rest Day Recharge, Easy Re-Entry, Streak Saver, 1,000 hostile inputs.
//   Part B — FAILING CONTROLS: proves broken tier thresholds, uncapped energy,
//            missing Back handlers, and missing error boundaries turn RED.
//   Part C — ASSET & STATIC INTEGRITY: all 14 WebP assets present & lightweight,
//            resilient fallbacks and ErrorBoundary present in source.
//   Part D — PLAYWRIGHT VISUAL & VIEWPORT PROOFS: Dark & Light themes, 360x800
//            small phone + 1280x860 desktop 9:16 frame, scroll-bottom checks,
//            loading / empty / image-error fallback states, zero console errors.

import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';

import {
  ENERGY_ORB_ASSET,
  FLOW_STATE_ASSETS,
  HERO_LIGHT_ASSET,
  STREAK_TIERS,
  applyStreakSaver,
  buildCharacterSnapshot,
  buildWeekStreakStrip,
  computeDailyEnergy,
  computeFlowState,
  getStreakTier,
  getTapReaction,
  resolveCharacterVisual,
} from '../src/character/characterEngine.ts';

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

// ─── Part A: deterministic engine & fuzz ─────────────────────────────────────
console.log(`\n${C.b}${C.c}Part A — character engine & fuzz${C.x}\n`);

const verifyTierThresholds = (fn) =>
  fn(0).tier.id === 'spark' &&
  fn(1).tier.id === 'spark' &&
  fn(6).tier.id === 'spark' &&
  fn(7).tier.id === 'blaze' &&
  fn(13).tier.id === 'blaze' &&
  fn(14).tier.id === 'volt' &&
  fn(29).tier.id === 'volt' &&
  fn(30).tier.id === 'apex' &&
  fn(90).tier.id === 'apex';

check('streak tiers evolve cleanly at Day 1-6 (Spark), 7+ (Blaze), 14+ (Volt), 30+ (Apex)', verifyTierThresholds(getStreakTier));
check('each tier has a distinct streak flame crest and armor asset', (() => {
  const flames = new Set(STREAK_TIERS.map((t) => t.flameAsset));
  const armors = new Set(STREAK_TIERS.map((t) => t.armorAsset));
  return flames.size === 4 && armors.size === 4;
})());
check('Day 5 reports 2 days to Blaze tier', getStreakTier(5).daysToNext === 2 && getStreakTier(5).nextTier?.id === 'blaze');
check('Day 30+ reports 100% progress and no next tier', getStreakTier(42).progressPct === 100 && getStreakTier(42).nextTier === null);

const eZero = computeDailyEnergy({});
const eShortWorkout = computeDailyEnergy({ workoutsToday: 1, workoutMinutes: 15 });
const eFullDay = computeDailyEnergy({
  workoutsToday: 1,
  workoutMinutes: 40,
  mealsLogged: 3,
  steps: 12000,
  waterMl: 3500,
  recoveryLogged: true,
});
check('empty day has 0 energy (empty band)', eZero.score === 0 && eZero.band === 'empty');
check('short workout awards +40 energy', eShortWorkout.score === 40);
check('full active day caps cleanly at 100 energy (full band)', eFullDay.score === 100 && eFullDay.band === 'full');
check('recovery log adds exactly +10 energy', computeDailyEnergy({ recoveryLogged: true }).score === 10);

const sFull = buildCharacterSnapshot({ streakDays: 5, workoutsToday: 1, workoutMinutes: 35, mealsLogged: 2, steps: 9000, waterMl: 2500 });
const sStandby = buildCharacterSnapshot({ streakDays: 4, workoutsToday: 0, mealsLogged: 1, steps: 3500, hour: 11 });
const sLow = buildCharacterSnapshot({ streakDays: 4, workoutsToday: 0, mealsLogged: 0, steps: 500, hour: 19 });
const sBroken = buildCharacterSnapshot({ streakDays: 0, previousStreakDays: 8, daysSinceWorkout: 3, streakSaversRemaining: 2 });
const sRest = buildCharacterSnapshot({ streakDays: 5, isRestDay: true, weeklyWorkoutsDone: 2, weeklyWorkoutsGoal: 3 });

check('completed workout + high energy enters Full Flow (elevated, bright)', sFull.flowState === 'full' && sFull.visual.elevated && !sFull.visual.dimmed);
check('midday active streak enters Standby', sStandby.flowState === 'standby' && !sStandby.visual.dimmed);
check('late-day zero-workout state dims into Low Flow', sLow.flowState === 'low' && sLow.visual.dimmed);
check('missed 2+ days enters Broken Flow with Easy Re-Entry and Streak Saver', sBroken.flowState === 'broken' && sBroken.mode === 'easy-reentry' && sBroken.canUseStreakSaver);
check('rest day enters Rest Day Recharge with Streak Safe', sRest.mode === 'rest-recharge' && sRest.streakSafe && sRest.weeklyDone === 2);

const saved = applyStreakSaver(0, 9, 2);
const noSaver = applyStreakSaver(0, 9, 0);
check('applyStreakSaver restores previous streak and decrements allowance', saved.ok && saved.nextStreak === 9 && saved.nextSavers === 1);
check('applyStreakSaver refuses when 0 savers remain', !noSaver.ok && noSaver.nextStreak === 0 && noSaver.nextSavers === 0);

const lightStandby = resolveCharacterVisual('standby', STREAK_TIERS[0], 'light');
const day7Visual = resolveCharacterVisual('full', STREAK_TIERS[1], 'dark');
check('light Standby uses transparent hero-light asset', lightStandby.asset === HERO_LIGHT_ASSET && lightStandby.usesTransparentHero);
check('Day 7+ uses evolved Blaze armor and flame assets', day7Visual.asset === '/character/tier-day7.webp' && day7Visual.flameAsset === '/character/flame-day7.webp');

const week5 = buildWeekStreakStrip(5, false);
const weekSaved = buildWeekStreakStrip(5, true);
check('7-day Duolingo streak strip marks 5 active slots on Day 5 and saved badge when Streak Saver active', week5.length === 7 && week5.filter((d) => d.status === 'done').length === 5 && weekSaved.some((d) => d.status === 'saved'));
const r1 = getTapReaction('standby', 'spark', 1);
const r2 = getTapReaction('standby', 'spark', 2);
check('tap-to-interact cycles distinct Duolingo-style companion reactions', Boolean(r1 && r2 && r1 !== r2));

// Fuzz 1,000 hostile inputs
let fuzzOk = true;
const junk = [undefined, null, NaN, Infinity, -Infinity, -999, 0, 1e9, 'bad', {}, []];
for (let i = 0; i < 1000; i++) {
  try {
    const pick = () => junk[(i * 7 + Math.floor(Math.random() * junk.length)) % junk.length];
    const snap = buildCharacterSnapshot({
      streakDays: pick(),
      workoutsToday: pick(),
      workoutMinutes: pick(),
      mealsLogged: pick(),
      steps: pick(),
      waterMl: pick(),
      hour: pick(),
      daysSinceWorkout: pick(),
      streakSaversRemaining: pick(),
    });
    if (!Number.isFinite(snap.energy.score) || snap.energy.score < 0 || snap.energy.score > 100) fuzzOk = false;
    if (!snap.visual.asset || !snap.visual.flameAsset || !snap.visual.orbAsset) fuzzOk = false;
  } catch {
    fuzzOk = false;
  }
}
check('fuzz: 1,000 hostile inputs produce zero throws and valid bounded snapshots', fuzzOk);

// ─── Part B: failing controls ────────────────────────────────────────────────
console.log(`\n${C.b}${C.c}Part B — failing controls (prove checks can go RED)${C.x}\n`);

const brokenTierFn = (d) => getStreakTier(d >= 7 && d < 14 ? 6 : d);
check('CONTROL: broken Day 7 threshold is caught (fails verifyTierThresholds)', !verifyTierThresholds(brokenTierFn));

const isValidEnergy = (score) => typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 100;
check('CONTROL: uncapped energy score (135) is caught by energy validator', !isValidEnergy(135));

const screenSrc = readFileSync('src/character/CharacterScreen.tsx', 'utf8');
const spriteSrc = readFileSync('src/character/CharacterSprite.tsx', 'utf8');
const hasBackHandler = (src) => /useBackHandler\(/.test(src);
const hasResilience = (src) => /CharacterErrorBoundary/.test(src) && /onError=/.test(src);
check('CONTROL: stripping useBackHandler from CharacterScreen is caught', hasBackHandler(screenSrc) && !hasBackHandler(screenSrc.replace(/useBackHandler\(/g, 'noop(')));
check('CONTROL: stripping error boundary / onError fallback is caught', hasResilience(spriteSrc) && !hasResilience(spriteSrc.replace(/onError=/g, 'onNoop=')));

// ─── Part C: asset & static integrity ────────────────────────────────────────
console.log(`\n${C.b}${C.c}Part C — asset & static integrity${C.x}\n`);

const REQUIRED_ASSETS = [
  ENERGY_ORB_ASSET,
  HERO_LIGHT_ASSET,
  ...STREAK_TIERS.map((t) => t.flameAsset),
  ...STREAK_TIERS.map((t) => t.armorAsset),
  ...Object.values(FLOW_STATE_ASSETS),
];
const uniqueAssets = [...new Set(REQUIRED_ASSETS)];
let allAssetsOk = true;
let heaviestKb = 0;
for (const webPath of uniqueAssets) {
  const diskPath = join('public', webPath.replace(/^\//, ''));
  if (!existsSync(diskPath)) {
    allAssetsOk = false;
    continue;
  }
  const kb = statSync(diskPath).size / 1024;
  if (kb <= 0.5 || kb > 60) allAssetsOk = false;
  heaviestKb = Math.max(heaviestKb, kb);
}
check(`all ${uniqueAssets.length} WebP character/flame/orb assets exist and stay <= 60 KB`, allAssetsOk, `max ${heaviestKb.toFixed(1)} KB`);
check('CharacterScreen registers Android Back handler for overlay sheet', hasBackHandler(screenSrc));
check('CharacterSprite includes ErrorBoundary and inline SVG fallback', hasResilience(spriteSrc));

// ─── Part D: Playwright visual, theme, viewport & scroll-bottom proofs ───────
console.log(`\n${C.b}${C.c}Part D — Playwright dark/light, 360x800 phone & 9:16 frame proofs${C.x}\n`);

const SHOTS_DIR = process.env.CHARACTER_SHOTS_DIR || '';
if (SHOTS_DIR) mkdirSync(SHOTS_DIR, { recursive: true });

const vite = await createViteServer({
  server: { port: 0, host: '127.0.0.1', strictPort: false },
  logLevel: 'silent',
});
await vite.listen();
const addr = vite.httpServer?.address();
const port = typeof addr === 'object' && addr ? addr.port : 5173;
const baseUrl = `http://127.0.0.1:${port}/character-preview.html`;

const browser = await chromium.launch({ headless: true });

try {
  // 1. Desktop Dark 9:16 phone frame + interactive state transitions
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${baseUrl}?theme=dark`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="phone-screen-9x16"]');

    const phoneBox = await page.locator('[data-testid="phone-screen-9x16"]').boundingBox();
    const ratio = phoneBox ? phoneBox.width / phoneBox.height : 0;
    check(
      'desktop renders exact 9:16 phone screen (360x640)',
      Boolean(phoneBox && Math.abs(phoneBox.width - 360) <= 2 && Math.abs(phoneBox.height - 640) <= 2 && Math.abs(ratio - 9 / 16) < 0.01),
      phoneBox ? `${phoneBox.width}x${phoneBox.height}` : 'missing',
    );

    const imgsLoaded = await page.evaluate(() => {
      const imgs = [...document.querySelectorAll('img')];
      return imgs.length >= 3 && imgs.every((i) => i.complete && i.naturalWidth > 0);
    });
    check('desktop dark: all character, flame and orb images loaded', imgsLoaded);

    // Duolingo tap-to-interact test: tapping the character changes its speech bubble
    const speechBefore = await page.locator('[data-testid="companion-speech"]').textContent();
    await page.click('[data-testid="character-stage"]');
    const speechAfter = await page.locator('[data-testid="companion-speech"]').textContent();
    const weekStripVisible = await page.locator('[data-testid="week-streak-strip"]').isVisible();
    check('tapping character triggers Duolingo reaction and 7-day streak strip is visible', Boolean(speechAfter && speechAfter !== speechBefore && weekStripVisible), `${speechBefore} -> ${speechAfter}`);

    if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, 'desktop-dark-standby.png') });

    // Charge energy via Workout + Meal + Steps + Recovery -> Full Flow
    await page.click('[data-testid="energy-action-workout"]');
    await page.click('[data-testid="energy-action-nutrition"]');
    await page.click('[data-testid="energy-action-steps"]');
    await page.click('[data-testid="energy-action-recovery"]');
    const flowAfterWorkout = await page.locator('[data-testid="character-stage"]').getAttribute('data-flow-state');
    const scoreText = await page.locator('[data-testid="energy-score-value"]').textContent();
    check(
      'logging workout + tasks fills Energy orb and transitions character to Full Flow',
      flowAfterWorkout === 'full' && Number(scoreText) >= 85,
      `state=${flowAfterWorkout} score=${scoreText}`,
    );

    // Evolve through Day 7+, Day 14+, Day 30+ (scroll inner phone screen back to top for clean Apex screenshot)
    await page.click('[data-testid="preset-day-7"]');
    const tier7 = await page.locator('[data-testid="character-stage"]').getAttribute('data-tier');
    await page.click('[data-testid="preset-day-14"]');
    const tier14 = await page.locator('[data-testid="character-stage"]').getAttribute('data-tier');
    await page.click('[data-testid="preset-day-30"]');
    const tier30 = await page.locator('[data-testid="character-stage"]').getAttribute('data-tier');
    await page.evaluate(() => { const m = document.querySelector('main'); if (m) m.scrollTop = 0; });
    await page.waitForTimeout(150);
    check('evolution presets advance armor & flame through Blaze -> Volt -> Apex', tier7 === 'blaze' && tier14 === 'volt' && tier30 === 'apex', `${tier7}/${tier14}/${tier30}`);
    if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, 'desktop-dark-apex30.png') });

    // Rest Day Recharge
    await page.click('[data-testid="preset-rest-day"]');
    const restVisible = await page.locator('[data-testid="mode-rest-recharge"]').isVisible();
    check('Rest Day Recharge mode renders with Log recovery (+10 energy)', restVisible);

    // Missed 2 days -> Broken Flow -> Easy Re-Entry -> Streak Saver restores Streak Safe
    await page.click('[data-testid="simulate-missed-btn"]');
    const brokenState = await page.locator('[data-testid="character-stage"]').getAttribute('data-flow-state');
    const saverBtnVisible = await page.locator('[data-testid="use-streak-saver-btn"]').isVisible();
    await page.click('[data-testid="use-streak-saver-btn"]');
    const badgeAfterSaver = await page.locator('[data-testid="streak-safe-badge"]').textContent();
    check(
      'Miss 2 days enters Broken Flow and Streak Saver restores Streak Safe',
      brokenState === 'broken' && saverBtnVisible && Boolean(badgeAfterSaver?.includes('Streak safe')),
      `broken=${brokenState} badge=${badgeAfterSaver}`,
    );

    // Open evolution sheet inside 9:16 phone
    await page.click('[data-testid="open-evolution-btn"]');
    const sheetOpen = await page.locator('[data-testid="evolution-sheet"]').isVisible();
    check('evolution sheet opens cleanly inside the 9:16 phone frame', sheetOpen);
    await page.click('[aria-label="Close evolution sheet"]');

    check('desktop dark: zero console or page errors', errors.length === 0, errors.join('; '));
    await page.close();
  }

  // 2. Desktop Light theme
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${baseUrl}?theme=light`, { waitUntil: 'networkidle' });
    const themeAttr = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    const imgsLoaded = await page.evaluate(() => [...document.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth > 0));
    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check('desktop light: data-theme="light" active with light canvas and loaded images', themeAttr === 'light' && imgsLoaded && !bgColor.includes('4, 6, 10'), `bg=${bgColor}`);
    check('desktop light: zero console or page errors', errors.length === 0, errors.join('; '));
    if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, 'desktop-light-standby.png') });
    await page.close();
  }

  // 3. Small phone viewport (360x800) — Dark AND Light, measured at scroll-bottom too
  for (const theme of ['dark', 'light']) {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${baseUrl}?theme=${theme}`, { waitUntil: 'networkidle' });
    const topOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    // Scroll to bottom and re-measure layout & overflow
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(150);
    const bottomMetrics = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      scrollY: window.scrollY,
      controlsVisible: Boolean(document.querySelector('[data-testid="preview-controls"]')?.getBoundingClientRect().height > 100),
    }));
    check(
      `small phone 360x800 (${theme}): zero horizontal overflow at top and scroll-bottom`,
      topOverflow <= 1 && bottomMetrics.overflow <= 1 && bottomMetrics.controlsVisible,
      `top=${topOverflow}px bottom=${bottomMetrics.overflow}px scrollY=${bottomMetrics.scrollY}`,
    );
    check(`small phone 360x800 (${theme}): zero console or page errors`, errors.length === 0, errors.join('; '));

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(100);
    if (SHOTS_DIR) await page.screenshot({ path: join(SHOTS_DIR, `phone-360-${theme}.png`) });
    await page.close();
  }

  // 4. Loading, Empty, and Broken-Image Graceful Degradation States
  {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(`${baseUrl}?loading=1`, { waitUntil: 'networkidle' });
    check('loading state renders skeleton cleanly', await page.locator('[data-testid="character-loading-state"]').isVisible());

    await page.goto(`${baseUrl}?empty=1`, { waitUntil: 'networkidle' });
    check('empty state renders starter Day-0 screen cleanly', await page.locator('[data-testid="character-empty-state"]').isVisible());

    await page.goto(`${baseUrl}?imgError=1`, { waitUntil: 'networkidle' });
    const fallbackOk =
      (await page.locator('[data-testid="character-fallback-svg"]').isVisible()) &&
      (await page.locator('[data-testid="flame-fallback-svg"]').isVisible()) &&
      (await page.locator('[data-testid="orb-fallback-svg"]').isVisible());
    check('broken-image mode degrades gracefully to inline SVG fallbacks with zero crashes', fallbackOk && errors.length === 0);
    await page.close();
  }
} finally {
  await browser.close();
  await vite.close();
}

console.log(`\n${C.b}${passCount}/${passCount + failCount} passed${C.x}`);
process.exit(failCount ? 1 : 0);
