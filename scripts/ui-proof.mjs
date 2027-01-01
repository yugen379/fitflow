// UI proof harness — npm run proof:ui
//
// The gap this closes: all 22 routes sit behind ProtectedRoute, so every
// existing gate tested pure logic and NOTHING ever rendered a signed-in page.
// route-smoke walked the routes but only ever saw the sign-in screen — it was
// asserting that a login wall renders, 22 times. Ten real bugs shipped through
// that blind spot, including a privacy hole and duplicate offline writes.
//
// This signs in for real (email/password against the Auth emulator, so useAuth
// and ProtectedRoute run exactly as they do in production) and asserts that
// each page renders its OWN content, throws nothing, and does not silently
// redirect — the three ways a page fails that a human notices immediately and
// a logic test never sees.
//
// Run: npm run proof:ui   (boots the emulators and the dev server itself)

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import admin from 'firebase-admin';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const C = { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
const PASS = `${C.g}PASS${C.x}`, FAIL = `${C.r}FAIL${C.x}`;
let pass = 0, fail = 0;
const check = (n, c, d = '') => {
  if (c) { pass++; console.log(`  ${PASS} ${n}`); }
  else { fail++; console.log(`  ${FAIL} ${n}${d ? ` ${C.d}— ${d}${C.x}` : ''}`); }
};

const cfg = JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
const PROJECT = cfg.projectId;
const DB_ID = cfg.firestoreDatabaseId;
const BASE = 'http://127.0.0.1:3000';
const EMAIL = 'e2e@fitflow.test';
const PASSWORD = 'e2e-password-123';

let server;
const shutdown = () => {
  const pid = server?.pid;
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      // The spawn below uses `shell: true` on Windows, so `pid` is the npx.cmd
      // wrapper — NOT the node process actually listening on port 3000. A plain
      // .kill() reaps the wrapper and orphans the grandchild: the emulators stop,
      // this process exits 0, and the dev server keeps holding the port, so the
      // NEXT run of this gate cannot bind it and dies on startup. /T kills the
      // whole tree, which is the only thing that actually frees the port.
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      server.kill();
    }
  } catch { /* already gone */ }
};
process.on('exit', shutdown);

// ── 1. Seed the Auth emulator ────────────────────────────────────────────────
const authUrl = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${cfg.apiKey}`;
const signUp = await fetch(authUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }),
}).then((r) => r.json()).catch((e) => ({ error: String(e) }));
const UID = signUp.localId;
if (!UID) {
  console.error('Could not create the emulator test user:', JSON.stringify(signUp));
  process.exit(1);
}

// ── 2. Seed Firestore so the pages have something real to render ─────────────
// An empty account renders empty states everywhere, which would make this
// harness pass while proving almost nothing.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
admin.initializeApp({ projectId: PROJECT });
const db = getFirestore(admin.app(), DB_ID);
const now = Timestamp.now();
const daysAgo = (n) => Timestamp.fromMillis(Date.now() - n * 86400000);

await db.doc(`users/${UID}`).set({
  uid: UID, displayName: 'E2E Tester', photoURL: '', email: EMAIL,
  subscriptionType: 'free',
  trialStartedAt: now, // inside the trial -> Pro-gated pages render unlocked
  age: 30, weight: 70, height: 175, goal: 'fat_loss',
  healthConditions: ['None'], dietaryPreferences: ['None'],
  streak: 3, currentStreak: 3, badges: ['pioneer'], points: 420, level: 3,
  createdAt: daysAgo(10), notificationsEnabled: false, activeChallenges: [],
});
await db.doc(`public_profiles/${UID}`).set({
  displayName: 'E2E Tester', photoURL: '', points: 420, streak: 3, level: 3, goal: 'fat_loss',
});
for (let i = 0; i < 3; i++) {
  await db.collection('workouts').add({
    userId: UID, name: `Session ${i + 1}`, type: 'Strength',
    duration: 45, caloriesBurned: 300, timestamp: daysAgo(i + 1), exercises: [],
  });
  await db.collection('meals').add({
    userId: UID, name: `Meal ${i + 1}`, calories: 500, protein: 30, carbs: 50, fat: 15,
    mealType: 'lunch', timestamp: daysAgo(i),
  });
}
await db.collection('posts').add({
  userId: UID, userName: 'E2E Tester', userAvatar: '',
  content: 'First post from the harness.', likes: [], commentCount: 0, createdAt: now,
});

// ── 3. Boot the dev server with emulator wiring on ───────────────────────────
// A previous run's dev server still holding the port answers this fetch, and
// the run would then drive a server that is being torn down (or wait for ever
// on one that has stopped answering). Refuse to start instead.
if (await fetch(BASE, { signal: AbortSignal.timeout(2000) }).then(() => true).catch(() => false)) {
  console.error(`Something is already serving ${BASE}. A previous run's dev server is still alive: close it and run again.`);
  process.exit(1);
}
server = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsx', 'server.ts'], {
  env: { ...process.env, VITE_USE_EMULATORS: 'true' },
  stdio: 'ignore',
  shell: process.platform === 'win32',
});
const waitForServer = async () => {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE, { signal: AbortSignal.timeout(3000) }); if (r.ok) return true; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
};
if (!(await waitForServer())) {
  console.error('dev server never came up on', BASE);
  process.exit(1);
}

// ── 4. Sign in, then walk every route ────────────────────────────────────────
// [path, a string ONLY that page renders, isPublic]
//
// Markers are taken from what the page ACTUALLY renders, verified by dumping
// each body once. Note the uppercase: `.text-eyebrow` is CSS-uppercased, so the
// JSX reads "Nutrition" and the DOM reads "NUTRITION". Asserting the JSX
// spelling fails on every page — which is exactly what the first run did.
const ROUTES = [
  ['/', 'MISSION', false],
  ['/track', 'NUTRITION', false],
  ['/workout', 'TRAIN', false],
  ['/community', 'COMMUNITY', false],
  ['/profile', 'E2E', false],
  ['/wellness', 'RECOVERY', false],
  ['/explore', 'OUTDOOR', false],
  ['/library', 'LIBRARY', false],
  ['/analytics', 'ANALYTICS', false],
  ['/meal-plan', 'MEAL PLANS', false],
  ['/challenges', 'COMPETE', false],
  ['/settings', 'SETTINGS', false],
  ['/pro', 'Monthly', false],
  ['/coach', 'AI COACH', false],
  // "NUTRITION" would also match /track; MACRO SPLIT is unique to this page.
  ['/nutrition-goals', 'MACRO SPLIT', false],
  ['/lab', 'BIOMECHANICS LAB', false],
  ['/steps', 'STEP ANALYTICS', false],
  ['/achievements', 'ACHIEVEMENTS', false],
  ['/onboarding', 'ABOUT YOU', false],
  ['/privacy', 'Privacy Policy', true],
  ['/terms', 'Terms of Service', true],
  ['/delete-account', 'Delete your account', true],
];

const browser = await chromium.launch();
// Pinned: the expected numbers are metric, and the app picks units from the
// locale (an en-US laptop otherwise gets lb and mi and fails 6 checks).
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, locale: 'en-MY' });
await ctx.addInitScript(() => { try { localStorage.setItem('ff_stickers', 'off'); } catch { /* no storage */ } }); // mascot pop-ups would cover click targets
// The weekly recap opens by itself Sunday to Tuesday and would cover click targets on those days.
const skipRecap = () => { try { const get = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).startsWith('ff_weekly_recap_') ? '1' : get.call(this, k); }; } catch { /* no storage */ } };
await ctx.addInitScript(skipRecap);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(BASE, { waitUntil: 'load', timeout: 45000 });
await page.waitForFunction(() => typeof window.__e2eSignIn === 'function', { timeout: 30000 });
const signedIn = await page.evaluate(
  async ([e, p]) => {
    try { await window.__e2eSignIn(e, p); return true; } catch (err) { return String(err); }
  },
  [EMAIL, PASSWORD],
);

console.log(`\n${C.b}── UI proof (${ROUTES.length} routes, signed in) ──${C.x}\n`);
console.log(`${C.b}Authentication${C.x}`);
check('the harness signs in against the Auth emulator', signedIn === true, String(signedIn));
if (signedIn !== true) {
  // Everything below would be measuring the login wall again. Fail loudly.
  console.log(`\n${C.r}${C.b}Cannot proceed without a session.${C.x}\n`);
  await browser.close();
  process.exit(1);
}
await page.waitForTimeout(3500);
const landed = new URL(page.url()).pathname;
check('a signed-in user lands on the app, not the sign-in wall', landed === '/', `landed on ${landed}`);

console.log(`\n${C.b}Every route renders its own content${C.x}`);
for (const [route, marker, isPublic] of ROUTES) {
  errors.length = 0;
  let body = '', url = route;
  try {
    await page.goto(BASE + route, { waitUntil: 'load', timeout: 45000 });
    // Wait for the CONTENT, not a fixed delay. Home does several Firestore
    // reads and builds the mission before it renders anything identifying, and
    // a flat 2.2s caught it mid-flight — a slow page and a broken page are not
    // the same failure, and a timeout cannot tell them apart. Pages that render
    // fast no longer pay for the slowest one either.
    await page
      .waitForFunction((m) => document.body.innerText.includes(m), marker, { timeout: 15000 })
      .catch(() => { /* fall through: the assertion below reports what is missing */ });
    body = (await page.locator('body').innerText().catch(() => '')) || '';
    url = new URL(page.url()).pathname;
  } catch (e) {
    errors.push('NAV: ' + e.message);
  }
  const broke = /Something broke/i.test(body);
  // A route that redirects is a route that was not tested — '/mealplan' passed
  // for months on exactly that blindness.
  const redirected = url !== route;
  const hasMarker = body.includes(marker);
  const ok = !broke && !redirected && hasMarker && errors.length === 0;
  const why = errors.length ? 'threw: ' + errors[0].slice(0, 90)
    : broke ? 'ErrorBoundary shown'
    : redirected ? `redirected to ${url}`
    : !hasMarker ? `no "${marker}" in ${body.length} chars`
    : '';
  check(`${route.padEnd(18)}${isPublic ? ' (public)' : ''}`, ok, why);
}

console.log(`\n${C.b}Lab: Gym or Home${C.x}`);
{
  const tabs = async () => (await page.locator('[role="tablist"] [role="tab"]').allInnerTexts().catch(() => [])).join(' | ');
  await page.goto(BASE + '/lab', { waitUntil: 'load', timeout: 45000 });
  await page.waitForSelector('[data-testid="place-picker"]', { timeout: 20000 }).catch(() => {});
  const gymTabs = await tabs();
  check('Lab opens on the gym set (barbell lifts)', /Deadlift/i.test(gymTabs) && !/Push-Ups/i.test(gymTabs), gymTabs);
  await page.locator('[data-testid="place-picker"] [role="radio"]').nth(1).click().catch(() => {});
  await page.waitForFunction(() => document.body.innerText.includes('Push-Ups'), null, { timeout: 10000 }).catch(() => {});
  const homeTabs = await tabs();
  check('tapping Home shows the 5 home moves', ['Push-Ups', 'Squats', 'Lunges', 'Goblet Squat', 'Dumbbell Row'].every((n) => homeTabs.includes(n)) && !/Deadlift/i.test(homeTabs), homeTabs);
  check('Home is marked selected and in the URL', (await page.locator('[data-testid="place-picker"] [role="radio"]').nth(1).getAttribute('aria-checked')) === 'true' && new URL(page.url()).searchParams.get('place') === 'home');
  await page.screenshot({ path: (process.env.TEMP || '.') + '/lab-home.png' });
  await page.goto(BASE + '/lab', { waitUntil: 'load', timeout: 45000 });
  await page.waitForFunction(() => document.body.innerText.includes('Push-Ups'), null, { timeout: 10000 }).catch(() => {});
  check('Home is remembered after leaving and coming back', (await tabs()).includes('Push-Ups'), await tabs());
}

console.log(`\n${C.b}Coach: mic in, Listen out${C.x}`);
{
  const listenButtons = () => page.locator('button', { hasText: /^\s*Listen\s*$/ }).count();
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 });
  await page.waitForFunction(() => document.body.innerText.includes('MISSION'), null, { timeout: 15000 }).catch(() => {});
  check('Home has no Listen button', (await listenButtons()) === 0 && (await page.locator('[aria-label="Read briefing aloud"]').count()) === 0);
  await page.goto(BASE + '/coach', { waitUntil: 'load', timeout: 45000 });
  await page.waitForSelector('textarea', { timeout: 15000 }).catch(() => {});
  const browserHasVoice = await page.evaluate(() => !!(window.SpeechRecognition || window.webkitSpeechRecognition));
  const mic = await page.locator('[data-testid="coach-mic"]').count();
  check('Coach mic shown exactly when this browser can do voice', mic === (browserHasVoice ? 1 : 0), `voice=${browserHasVoice} mic=${mic}`);
  check('Coach has no Listen button', (await listenButtons()) === 0);
}

// The session's primary slot (and Skip rest) ignores taps for 400 ms after the
// primary action changes (sessionFlow PRIMARY_SETTLE_MS), so a double tap cannot
// carry into the next state. A real thumb is slower than that; the proof waits too.
const settle = () => page.waitForTimeout(450);

console.log(`\n${C.b}Workout session runs without voice${C.x}`);
{
  // The spoken cues were cut out of the session code (PRs, "session complete").
  // A one-exercise quick start shows "Finish session" (no rest step); finishing
  // runs exactly that code, so a broken callback shows up here.
  errors.length = 0;
  await page.goto(BASE + '/workout', { waitUntil: 'load', timeout: 45000 });
  await page.getByText('Lift heavy', { exact: true }).first().click({ timeout: 15000 }).catch((e) => errors.push('start: ' + e.message));
  const finish = page.getByRole('button', { name: /Finish session/ }).first();
  const started = await finish.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false);
  check('a Strength session starts', started);
  check('no voice toggle in the session', (await page.locator('[aria-label="Toggle voice"]').count()) === 0);
  await settle();
  await finish.click({ timeout: 10000 }).catch((e) => errors.push('finish: ' + e.message));
  const summary = await page.waitForFunction(() => document.body.innerText.includes('Saved to your training log.'), null, { timeout: 20000 }).then(() => true, () => false);
  check('finishing saves the session and shows the summary', summary);
  const crashed = /Something broke/i.test(await page.locator('body').innerText().catch(() => ''));
  check('no errors during the session', errors.length === 0 && !crashed, errors[0]?.slice(0, 100) || (crashed ? 'ErrorBoundary shown' : ''));
}

console.log(`\n${C.b}Session: one primary action per state (Hick's law)${C.x}`);
{
  // The redesigned session (lib/sessionFlow.ts) offers exactly ONE primary
  // button in every state. Counted on the rendered screen, visible ones only.
  errors.length = 0;
  const primaries = () => page.locator('[data-testid="session"] [data-primary-cta]').evaluateAll((els) => els
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
    .map((e) => (e.textContent || '').trim()));
  const before = (await db.collection('workouts').where('userId', '==', UID).get()).size;
  await page.goto(BASE + '/workout', { waitUntil: 'load', timeout: 45000 });
  await page.getByText('Lift heavy', { exact: true }).first().click({ timeout: 15000 }).catch((e) => errors.push('start: ' + e.message));
  const doneSet = page.locator('[data-testid="cta-done-set"]');
  check('a session opens on "Done set"', await doneSet.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false));
  let p = await primaries();
  check('set state: exactly one primary action', p.length === 1 && /Done set/.test(p[0]), p.join(' | '));
  check('the whole workout is shown as a progress track', await page.locator('[data-testid="session-track"]').isVisible());
  // A double tap: "Done set", then the second tap lands on "Skip rest" the
  // moment it appears under the same thumb. That second tap must be ignored.
  const secondTapMs = await doneSet.evaluate((el) => new Promise((resolve) => {
    el.click();
    const t0 = performance.now();
    const poll = () => {
      const b = [...document.querySelectorAll('[data-testid="rest-state"] button')].find((x) => /Skip rest/.test(x.textContent || ''));
      if (b) { b.click(); resolve(Math.round(performance.now() - t0)); }
      else if (performance.now() - t0 > 3000) resolve(-1);
      else requestAnimationFrame(poll);
    };
    poll();
  })).catch((e) => { errors.push('done set: ' + e.message); return -1; });
  const skip = page.getByRole('button', { name: /Skip rest/ });
  check('"Done set" starts the rest', await skip.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false));
  await page.waitForTimeout(150);
  check('a double tap on "Done set" does not also skip the rest', secondTapMs >= 0 && await skip.isVisible().catch(() => false), `second tap ${secondTapMs} ms after the first`);
  p = await primaries();
  check('rest state: exactly one primary action', p.length === 1 && /Skip rest/.test(p[0]), p.join(' | '));
  await settle();
  await skip.click().catch(() => {});
  check('"Done set" ticked set 1 in the set table', (await page.getByLabel('Set 1 done. Tap to undo.').getAttribute('aria-pressed').catch(() => null)) === 'true');
  // Read the label, not the digits: the number counts up over 500 ms.
  const xpLabel = await page.waitForFunction(() => /^40 XP/.test(document.querySelector('[data-testid="session-xp"]')?.getAttribute('aria-label') || ''), null, { timeout: 4000 })
    .then(() => true, async () => page.locator('[data-testid="session-xp"]').getAttribute('aria-label').catch(() => null));
  check('the session XP counter previews the workout XP', xpLabel === true, String(xpLabel));
  const advance = page.locator('[data-testid="cta-advance"]');
  // However many sets the plan prescribes: "Done set" until the exercise is done.
  for (let i = 0; i < 10 && !(await advance.isVisible().catch(() => false)); i++) {
    if (await skip.isVisible().catch(() => false)) await skip.click().catch(() => {});
    else await doneSet.click({ timeout: 3000 }).catch(() => {});
    await settle();
  }
  if (await skip.isVisible().catch(() => false)) await skip.click().catch(() => {});
  check('with every set done the one action is "Finish session"', await advance.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false));
  p = await primaries();
  check('exercise-done state: exactly one primary action', p.length === 1 && /Finish session/.test(p[0]), p.join(' | '));
  await page.locator('[data-testid="session-menu-button"]').click().catch((e) => errors.push('menu: ' + e.message));
  const menu = page.locator('[data-testid="session-menu"]');
  check('secondary actions live behind one menu', await menu.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false) &&
    /I don't want to workout/.test(await menu.innerText()));
  await menu.getByRole('button', { name: 'Close' }).click().catch(() => {});
  await menu.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  // Two clicks in the same tick: the second reaches finishSession before React re-renders.
  await settle();
  await advance.evaluate((el) => { el.click(); el.click(); }).catch((e) => errors.push('finish: ' + e.message));
  const summary = await page.waitForFunction(() => document.body.innerText.includes('Saved to your training log.'), null, { timeout: 20000 }).then(() => true, () => false);
  check('finishing shows the summary', summary);
  p = await primaries();
  check('summary: exactly one primary action', p.length === 1 && /Done/.test(p[0]), p.join(' | '));
  await page.waitForTimeout(1500);
  const after = (await db.collection('workouts').where('userId', '==', UID).get()).size;
  check('a double tap on finish saves exactly one workout', after === before + 1, `${before} -> ${after}`);
  const crashed = /Something broke/i.test(await page.locator('body').innerText().catch(() => ''));
  check('no errors in the session flow', errors.length === 0 && !crashed, errors[0]?.slice(0, 100) || (crashed ? 'ErrorBoundary shown' : ''));
}

console.log(`\n${C.b}Per-set logging, warm-ups, RPE, plate calculator${C.x}`);
{
  // Every control is pressed and its EFFECT is checked (a button that renders
  // but does nothing fails here), then the saved document is read back.
  errors.length = 0;
  const before = (await db.collection('workouts').where('userId', '==', UID).get()).size;
  await page.goto(BASE + '/workout', { waitUntil: 'load', timeout: 45000 });
  await page.getByText('Lift heavy', { exact: true }).first().click({ timeout: 15000 }).catch((e) => errors.push('start: ' + e.message));
  const table = page.locator('[data-testid="set-table"]');
  check('the session shows a set table', await table.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false));
  const rowCount = () => page.locator('[data-testid^="set-row-"]').count();
  const n0 = await rowCount();
  await page.getByRole('button', { name: 'Add set' }).click();
  check('"Add set" adds a row', (await rowCount()) === n0 + 1, `${n0} -> ${await rowCount()}`);
  await page.getByRole('button', { name: 'Remove last set' }).click();
  check('"Remove last set" removes it', (await rowCount()) === n0);

  // Set 1 -> warm-up at 20 kg x 5; set 2 -> 60 kg x 8 at RPE 7.
  await page.locator('[data-testid="set-row-0"] button').first().click();
  check('tapping the set number marks a warm-up ("W")', (await page.locator('[data-testid="set-row-0"] button').first().innerText()).trim() === 'W');
  await page.getByLabel('Set 1 weight').fill('20');
  await page.getByLabel('Set 1 reps').fill('5');
  await page.getByLabel('Set 2 weight').fill('60');
  await page.getByLabel('Set 2 reps').fill('8');
  await page.getByLabel(/^Set 2 effort \(RPE\)/).click();
  await page.getByLabel(/^Set 2 effort \(RPE\)/).click();
  check('the RPE button cycles (6 -> 7)', (await page.getByLabel(/^Set 2 effort \(RPE\)/).innerText()).trim() === '7');
  await page.getByLabel('Set 3 weight').fill('100');
  const plates = await page.locator('[data-testid="plate-calc"]').innerText().catch(() => '');
  check('plate calculator shows the next working set (60 kg = 20 per side)', /Plates per side: 20 on a 20 kg bar/.test(plates), plates);

  // Tick set 1: the rest timer must appear, and Skip rest must close it.
  await page.getByLabel('Mark set 1 done').click();
  const rest = page.getByRole('button', { name: /Skip rest/ });
  check('ticking a set starts the rest timer', await rest.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false));
  await settle();
  await rest.click().catch((e) => errors.push('skip: ' + e.message));
  check('"Skip rest" closes it', await rest.waitFor({ state: 'hidden', timeout: 5000 }).then(() => true, () => false));
  check('the ticked set shows as done', (await page.getByLabel('Set 1 done. Tap to undo.').getAttribute('aria-pressed')) === 'true');
  await page.getByLabel('Mark set 2 done').click();
  await rest.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  await settle();
  await rest.click({ timeout: 5000 }).catch(() => {});
  await page.getByLabel('Mark set 3 done').click();
  await settle();
  await page.getByRole('button', { name: /Skip rest/ }).click({ timeout: 3000 }).catch(() => {});

  await settle();
  await page.getByRole('button', { name: /Finish session/ }).first().click({ timeout: 10000 }).catch((e) => errors.push('finish: ' + e.message));
  const saved = await page.waitForFunction(() => document.body.innerText.includes('Saved to your training log.'), null, { timeout: 20000 }).then(() => true, () => false);
  check('finishing saves the session', saved);

  const docs = (await db.collection('workouts').where('userId', '==', UID).get()).docs.map((d) => d.data());
  const latest = docs.sort((a, b) => (b.timestamp?.toMillis?.() ?? 0) - (a.timestamp?.toMillis?.() ?? 0))[0];
  const log = latest?.exerciseLogs?.[0] || {};
  const sl = log.setLog || [];
  check('a new workout document was written', docs.length === before + 1, `${before} -> ${docs.length}`);
  check('every set is stored with its own weight and reps', sl.length === 3 && sl[1].weight === 60 && sl[1].reps === 8 && sl[2].weight === 100, JSON.stringify(sl));
  check('the warm-up is stored as a warm-up', sl[0]?.warmup === true && sl[0].weight === 20 && sl[0].reps === 5);
  check('RPE is stored on its set', sl[1]?.rpe === 7, String(sl[1]?.rpe));
  check('the summary counts working sets and the top set (2 x, 100 kg)', log.sets === 2 && log.weight === 100, `${log.sets} sets @ ${log.weight}`);
  const crashed = /Something broke/i.test(await page.locator('body').innerText().catch(() => ''));
  check('no errors during per-set logging', errors.length === 0 && !crashed, errors[0]?.slice(0, 100) || (crashed ? 'ErrorBoundary shown' : ''));
}

console.log(`\n${C.b}Supersets${C.x}`);
{
  // A saved plan with Bench + Row linked as a superset, then a Squat on its own.
  errors.length = 0;
  const ex = (id, name, extra = {}) => ({ id, name, sets: 2, reps: 8, weight: 40, difficulty: 'Moderate', duration: 5, caloriesPerMinute: 5, ...extra });
  await db.collection('workout_plans').add({
    userId: UID, name: 'Superset proof', duration: 15, calories: 75, createdAt: Timestamp.now(),
    exercises: [ex('bench_press', 'Bench Press', { superset: 's1' }), ex('barbell_row', 'Barbell Row', { superset: 's1' }), ex('squat', 'Squat')],
  });
  await page.goto(BASE + '/library', { waitUntil: 'load', timeout: 45000 });
  await page.getByRole('button', { name: 'Start Superset proof' }).click({ timeout: 20000 }).catch((e) => errors.push('start plan: ' + e.message));
  const badge = page.locator('[data-testid="superset-badge"]');
  check('the first exercise carries an A1 badge', await badge.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false) && (await badge.innerText()).trim() === 'A1');
  const member = page.locator('[data-testid="superset-member"]');
  check('its partner (A2, Barbell Row) is shown on the same screen', (await member.count()) === 1 && /A2/.test(await member.innerText()) && /Barbell Row/.test(await member.innerText()));
  check('two set tables are on screen', (await page.locator('[data-testid="set-table"]').count()) === 2);

  const rest = page.getByRole('button', { name: /Skip rest/ });
  await page.getByLabel('Mark set 1 done').first().click();
  await page.waitForTimeout(700);
  check('ticking A1 does NOT start a rest (go straight to the partner)', (await rest.count()) === 0);
  // A1's tick turns its label into "Set 1 done. Tap to undo.", so A2's is now the only "Mark set 1 done".
  await page.getByLabel('Mark set 1 done').first().click();
  check('ticking A2 completes the round and starts the rest', await rest.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false));
  await settle();
  await rest.click().catch(() => {});

  // Next exercise leaves the whole group at once, to the Squat.
  await settle();
  await page.getByRole('button', { name: /Next exercise/ }).click({ timeout: 8000 }).catch((e) => errors.push('next: ' + e.message));
  await rest.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
  await settle();
  await page.getByRole('button', { name: /Skip rest/ }).click({ timeout: 3000 }).catch(() => {});
  check('after the group the Squat is next, with no superset badge', await page.getByRole('heading', { name: /Squat/ }).waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false) && (await badge.count()) === 0);
  await settle();
  await page.getByRole('button', { name: /Finish session/ }).first().click({ timeout: 10000 }).catch((e) => errors.push('finish: ' + e.message));
  const savedSs = await page.waitForFunction(() => document.body.innerText.includes('Saved to your training log.'), null, { timeout: 20000 }).then(() => true, () => false);
  check('finishing saves the session', savedSs);
  const docsSs = (await db.collection('workouts').where('userId', '==', UID).get()).docs.map((d) => d.data());
  const latestSs = docsSs.sort((a, b) => (b.timestamp?.toMillis?.() ?? 0) - (a.timestamp?.toMillis?.() ?? 0))[0];
  const logsSs = latestSs?.exerciseLogs || [];
  check('all three exercises are stored, the pair labelled A1 / A2 and the squat unlabelled',
    logsSs.length === 3 && logsSs[0].superset === 'A1' && logsSs[1].superset === 'A2' && !('superset' in logsSs[2]),
    JSON.stringify(logsSs.map((l) => [l.name, l.superset ?? null])));
  // Clean up: this session logs a Bench Press, which the progress-chart test below would count.
  for (const d of (await db.collection('workouts').where('userId', '==', UID).get()).docs) {
    if ((d.data().exerciseLogs || []).some((l) => l.superset === 'A1')) await d.ref.delete();
  }
  const crashedSs = /Something broke/i.test(await page.locator('body').innerText().catch(() => ''));
  check('no errors in the superset flow', errors.length === 0 && !crashedSs, errors[0]?.slice(0, 100) || (crashedSs ? 'ErrorBoundary shown' : ''));
}

console.log(`\n${C.b}Progress chart per exercise (Library)${C.x}`);
{
  errors.length = 0;
  // Two past bench sessions: an old single-entry log (60 x 8) and a per-set
  // one whose heavy warm-up (120 x 1) must NOT become the best set (90 x 5).
  const at = (daysAgo) => Timestamp.fromMillis(Date.now() - daysAgo * 86400000);
  await db.collection('workouts').add({ userId: UID, type: 'Strength', duration: 40, caloriesBurned: 200, timestamp: at(14),
    exerciseLogs: [{ exerciseId: 'bench_press', name: 'Bench Press', sets: 3, reps: 8, weight: 60, difficulty: 3 }] });
  await db.collection('workouts').add({ userId: UID, type: 'Strength', duration: 45, caloriesBurned: 220, timestamp: at(3),
    exerciseLogs: [{ exerciseId: 'bench_press', name: 'Bench Press', sets: 2, reps: 5, weight: 90, difficulty: 4,
      setLog: [{ weight: 120, reps: 1, warmup: true }, { weight: 80, reps: 6 }, { weight: 90, reps: 5 }] }] });
  await page.goto(BASE + '/library', { waitUntil: 'load', timeout: 45000 });
  await page.getByPlaceholder('Search exercises…').fill('Bench Press').catch((e) => errors.push('search: ' + e.message));
  const card = page.getByRole('button', { name: 'Bench Press', exact: true }).first();
  check('the exercise card is a labelled button', await card.waitFor({ state: 'attached', timeout: 15000 }).then(() => true, () => false));
  // the splash stays until the first screen has drawn itself (lib/firstScreen.tsx): a forced click before that lands on the splash
  await page.locator('#ff-splash').waitFor({ state: 'detached', timeout: 15000 }).catch((e) => errors.push('splash: ' + e.message));
  await card.click({ force: true }).catch((e) => errors.push('open: ' + e.message));
  const prog = page.locator('[data-testid="exercise-progress"]');
  const shown = await page.locator('[data-testid="progress-best"]').waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false);
  check('opening the exercise shows "Your progress" with a best set', shown);
  const best = await page.locator('[data-testid="progress-best"]').innerText().catch(() => '');
  check('best = top WORKING set (90 kg × 5), never the warm-up', /90 kg × 5/.test(best), best);
  const txt = await prog.innerText().catch(() => '');
  check('both sessions are counted (old and per-set logs)', /2 sessions/.test(txt), txt.replace(/\s+/g, ' ').slice(0, 80));
  check('the chart draws one point per session', (await prog.locator('svg circle').count()) === 2);
  const crashed = /Something broke/i.test(await page.locator('body').innerText().catch(() => ''));
  check('no errors in the progress chart', errors.length === 0 && !crashed, errors[0]?.slice(0, 100) || (crashed ? 'ErrorBoundary shown' : ''));
}

console.log(`\n${C.b}Analytics is reachable from You${C.x}`);
{
  // The page existed but nothing linked to it (found in the phone test).
  errors.length = 0;
  await page.goto(BASE + '/profile', { waitUntil: 'load', timeout: 45000 });
  const link = page.getByRole('button', { name: 'Analytics', exact: true }).first();
  await link.scrollIntoViewIfNeeded({ timeout: 15000 }).catch(() => {});
  check('the You menu has an Analytics entry', await link.isVisible().catch(() => false));
  await link.click({ timeout: 10000 }).catch((e) => errors.push('open: ' + e.message));
  const opened = await page.waitForFunction(() => location.pathname === '/analytics' && /Total lifting volume/.test(document.body.innerText), null, { timeout: 15000 }).then(() => true, () => false);
  check('tapping it opens Analytics with its charts', opened);
  const crashed = /Something broke/i.test(await page.locator('body').innerText().catch(() => ''));
  check('no errors opening Analytics', errors.length === 0 && !crashed, errors[0]?.slice(0, 100) || (crashed ? 'ErrorBoundary shown' : ''));
}

console.log(`\n${C.b}Runs: route record, saved route map in history${C.x}`);
{
  // LAST section: it replaces the browser's geolocation for this page.
  // A ~2 km loop; an earlier run on it took 700 s, the simulated one ~480 s.
  errors.length = 0;
  const HOME = { lat: 3.15, lng: 101.70 };
  const loop = [];
  for (let i = 0; i <= 20; i++) loop.push({ lat: HOME.lat + 0.0045 * i / 20, lng: HOME.lng });
  for (let i = 1; i <= 20; i++) loop.push({ lat: HOME.lat + 0.0045, lng: HOME.lng + 0.0045 * i / 20 });
  for (let i = 19; i >= 0; i--) loop.push({ lat: HOME.lat + 0.0045 * i / 20, lng: HOME.lng + 0.0045 });
  for (let i = 19; i >= 0; i--) loop.push({ lat: HOME.lat, lng: HOME.lng + 0.0045 * i / 20 });
  await db.collection('workouts').add({ userId: UID, type: 'Running', title: 'Run · 2.0 km', duration: 12, caloriesBurned: 150,
    timestamp: Timestamp.fromMillis(Date.now() - 5 * 86400000), distanceKm: 2.0, movingSeconds: 700, elevationGainM: 4, route: loop, notes: '' });
  await db.collection('workouts').add({ userId: UID, type: 'Strength', title: 'Count check', duration: 30, caloriesBurned: 100,
    timestamp: Timestamp.fromMillis(Date.now() - 4 * 86400000),
    exerciseLogs: [{ name: 'A', sets: 3, reps: 5, weight: 50 }, { name: 'B', sets: 4, reps: 8, weight: 20 }] });

  await page.addInitScript((pts) => {
    const t0 = Date.now() - pts.length * 6000;
    const fake = {
      getCurrentPosition: (ok) => ok({ coords: { latitude: pts[0].lat, longitude: pts[0].lng, accuracy: 5 }, timestamp: t0 }),
      watchPosition: (ok) => {
        let i = 0;
        const id = setInterval(() => {
          if (i >= pts.length) { clearInterval(id); return; }
          const p = pts[i];
          ok({ coords: { latitude: p.lat, longitude: p.lng, accuracy: 5, altitude: null, speed: null }, timestamp: t0 + i * 6000 });
          i++;
        }, 15);
        return id;
      },
      clearWatch: (id) => clearInterval(id),
    };
    Object.defineProperty(navigator, 'geolocation', { value: fake, configurable: true });
  }, loop);
  await page.goto(BASE + '/track-activity', { waitUntil: 'load', timeout: 45000 });
  await page.getByRole('button', { name: 'Start', exact: true }).click({ timeout: 15000 }).catch((e) => errors.push('start: ' + e.message));
  await page.waitForTimeout(3000); // 82 positions at 15 ms each
  await page.getByRole('button', { name: 'Finish', exact: true }).click({ timeout: 10000 }).catch((e) => errors.push('finish: ' + e.message));
  const card = page.locator('[data-testid="route-record"]');
  const shown = await card.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false);
  check('a run on a known route shows the route-record card', shown);
  const cardText = shown ? await card.innerText() : '';
  check('it is a NEW route record (faster than 700 s)', /New route record!/.test(cardText), cardText.replace(/\s+/g, ' ').slice(0, 90));
  check('it names how many earlier sessions and the best time (11:40)', /Same route as 1 earlier session\. Best: 11:40/.test(cardText));
  await page.getByRole('button', { name: 'Save', exact: true }).click({ timeout: 10000 }).catch((e) => errors.push('save: ' + e.message));
  // The card itself says "New route record!", so wait for the SAVE message.
  const toast = await page.waitForFunction(() => /Saved — new route record/.test(document.body.innerText), null, { timeout: 15000 }).then(() => true, () => false);
  check('saving says it was a route record', toast);
  const runs = (await db.collection('workouts').where('userId', '==', UID).where('type', '==', 'Running').get()).docs.map((d) => d.data());
  const savedRun = runs.find((r) => r.movingSeconds < 700);
  check('the run is saved with its route', !!savedRun && Array.isArray(savedRun.route) && savedRun.route.length > 10, `${runs.length} runs`);

  // History: the run opens to its map; the strength entry counts SETS (3 + 4).
  await page.goto(BASE + '/profile', { waitUntil: 'load', timeout: 45000 });
  const countRow = page.getByText('7 sets', { exact: true }).first();
  await page.mouse.wheel(0, 4000);
  check('history counts real sets (3 + 4 = "7 sets", not "2 sets")', await countRow.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false));
  const runRow = page.getByRole('button', { name: /Run · 2\.0 km/ }).first();
  await runRow.scrollIntoViewIfNeeded().catch(() => {});
  await runRow.click({ timeout: 10000 }).catch((e) => errors.push('open run: ' + e.message));
  const map = page.locator('[data-testid="history-route"]').first();
  check('a run in history opens to its route map', await map.waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false));
  check('the map draws the route line', (await map.locator('polyline').count()) === 1);
  check('distance and moving time are shown (2.00 km, 11:40)', /2\.00 km[\s\S]*11:40/.test(await map.innerText().catch(() => '')), (await map.innerText().catch(() => '')).replace(/\s+/g, ' '));
  const crashed = /Something broke/i.test(await page.locator('body').innerText().catch(() => ''));
  check('no errors in the run flow', errors.length === 0 && !crashed, errors[0]?.slice(0, 100) || (crashed ? 'ErrorBoundary shown' : ''));

  // A recording forgotten for days (126 h on a real phone): the page offers to
  // discard it instead of showing 6,000 kcal and a Save button. The clock is
  // moved forward 25 h after a normal start, so the same session crosses the line.
  errors.length = 0;
  const runsBefore = (await db.collection('workouts').where('userId', '==', UID).where('type', '==', 'Running').get()).size;
  await page.goto(BASE + '/track-activity', { waitUntil: 'load', timeout: 45000 });
  await page.getByRole('button', { name: 'Start', exact: true }).click({ timeout: 15000 }).catch((e) => errors.push('start2: ' + e.message));
  await page.waitForTimeout(1500);
  const stale = page.locator('[data-testid="stale-recording"]');
  check('CONTROL: a fresh recording shows no stale banner', (await stale.count()) === 0);
  await page.evaluate(() => { const real = Date.now; Date.now = () => real.call(Date) + 25 * 3600 * 1000; });
  check('a recording past 24 hours shows the stale banner', await stale.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false));
  page.once('dialog', (d) => { void d.accept(); });
  await page.getByRole('button', { name: 'Discard it', exact: true }).click({ timeout: 8000 }).catch((e) => errors.push('discard: ' + e.message));
  check('discarding it returns to Ready with the banner gone', await page.getByRole('button', { name: 'Start', exact: true }).waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false) && (await stale.count()) === 0);
  const runsAfter = (await db.collection('workouts').where('userId', '==', UID).where('type', '==', 'Running').get()).size;
  check('nothing was saved by discarding', runsAfter === runsBefore, `${runsBefore} -> ${runsAfter}`);
  check('no errors in the stale-recording flow', errors.length === 0, errors[0]?.slice(0, 100) || '');

  // Home: the whole Community card opens the feed, not only the "Open feed" link.
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 });
  // The run saved above now plays the full workout celebration (owner spec 2026-12-13),
  // which waits for taps: close it (and a Grand Finale or log chest) like a user would.
  for (let i = 0; i < 8; i++) {
    const open = await page.locator('[data-testid="fitty-victory"], [data-testid="grand-finale"], [data-testid="grand-chest"], [data-testid="log-chest"]').count();
    if (!open) break;
    await page.keyboard.press('Escape').catch(() => {});
    await page.goBack().catch(() => {});
    await page.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(800);
  }
  // The first-run permissions popup opens on its own clock and, on a slow machine, after the closing loop below
  // had given up: it then swallowed the tap on the card. Marked as seen, as in the steps card check further down.
  await page.evaluate((u) => localStorage.setItem('ff_perms_prompted_' + u, '1'), UID);
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 });
  // Any other pop-up waits for Fitty's moments, so it can open once the celebration closes.
  await page.waitForTimeout(1500);
  // ...and so does the weekly recap: close each queued pop-up in turn.
  for (let i = 0; i < 4; i++) {
    const shut = page.locator('button[aria-label="Close"]:visible, button:has-text("Maybe later"):visible').first();
    if (!(await shut.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false))) break;
    await shut.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(700);
  }
  await page.waitForTimeout(500);
  const commCard = page.locator('[data-testid="community-card"]');
  await commCard.waitFor({ state: 'attached', timeout: 15000 }).catch((e) => errors.push('card: ' + e.message));
  await commCard.scrollIntoViewIfNeeded().catch(() => {});
  await commCard.click({ position: { x: 20, y: 20 }, timeout: 8000 }).catch((e) => errors.push('card click: ' + e.message));
  check('tapping the Community card opens the feed', await page.waitForURL(/\/community$/, { timeout: 8000 }).then(() => true, () => false), await page.evaluate(() => { const c = document.querySelector('[data-testid="community-card"]'); if (!c) return 'no card'; const r = c.getBoundingClientRect(); const e = document.elementFromPoint(r.left + 20, r.top + 20); return 'url ' + location.pathname + ' card ' + Math.round(r.top) + 'x' + Math.round(r.width) + ' hit ' + (e ? e.tagName + '|' + (e.getAttribute('data-testid') || '') + '|' + String(e.className).slice(0, 60) + '|' + (e.textContent || '').slice(0, 50) : 'none') + ' dialogs ' + [...document.querySelectorAll('[role=dialog]')].map((d) => d.getAttribute('data-testid') || d.getAttribute('aria-label')).join(','); }).catch((e) => 'eval ' + e.message));
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 });
  await page.getByRole('button', { name: 'Open feed', exact: true }).first().click({ timeout: 8000 }).catch((e) => errors.push('open feed: ' + e.message));
  check('the "Open feed" link still opens the feed', await page.waitForURL(/\/community$/, { timeout: 8000 }).then(() => true, () => false));
}

// ── Pro screen: an account that holds a subscription must READ as subscribed ──
// The owner's account is the creator account (every feature free), and that rule hid its real
// yearly subscription: the page kept saying "Unlock FitFlow Pro" and Settings said "free during
// launch". These states are checked in a real browser, with controls that can fail.
{
  console.log(`\n${C.b}Pro screen states${C.x}`);
  const CREATOR = 'yugentiran2011@gmail.com';
  const future = Timestamp.fromMillis(Date.now() + 20 * 86400000);
  const baseDoc = (await db.doc(`users/${UID}`).get()).data();
  const proText = async () => {
    const t0 = Date.now();
    await page.goto(BASE + '/pro', { waitUntil: 'load', timeout: 45000 });
    await page.waitForTimeout(3000);
    // A busy laptop can still show the loading bar here: then there is nothing to judge yet.
    await page.waitForFunction(() => !/Loading your training data/i.test(document.body.innerText), null, { timeout: 30000 });
    await page.waitForTimeout(500);
    console.log(`  (/pro ready after ${Date.now() - t0} ms, longest allowed 33 s)`);
    return page.locator('body').innerText();
  };
  const setUser = (extra) => db.doc(`users/${UID}`).set({ ...baseDoc, ...extra });

  await setUser({ email: CREATOR, subscriptionType: 'premium', subscriptionStatus: 'active', plan: 'yearly', currentPeriodEnd: future });
  let txt = await proText();
  check('creator account that PAID: says "You\'re on FitFlow Pro"', /you.re on\s+fitflow pro/i.test(txt), txt.slice(0, 80).replace(/\s+/g, ' '));
  check('creator account that PAID: shows the Subscribed badge and the yearly plan', /subscribed/i.test(txt) && /yearly plan/i.test(txt));
  check('creator account that PAID: no sales pitch (plan cards gone)', !/billed .* monthly/i.test(txt) && !/monthly\s*\n/i.test(txt));

  await setUser({ email: CREATOR, subscriptionType: 'free' });
  txt = await proText();
  check('creator account that never paid: says "You have FitFlow Pro" and subscribing is optional', /you have/i.test(txt) && /subscribing is optional/i.test(txt));
  check('CONTROL: creator who never paid is NOT shown as subscribed', !/yearly plan|monthly plan/i.test(txt));

  await setUser({ subscriptionType: 'premium', subscriptionStatus: 'active', plan: 'monthly', currentPeriodEnd: future });
  txt = await proText();
  check('ordinary paying user: says "You\'re on FitFlow Pro" with the monthly plan', /you.re on\s+fitflow pro/i.test(txt) && /monthly plan/i.test(txt));

  await setUser({ subscriptionType: 'premium', subscriptionStatus: 'expired' });
  txt = await proText();
  check('CONTROL: an expired subscription is NOT shown as subscribed', !/you.re on\s+fitflow pro/i.test(txt) && !/yearly plan|monthly plan/i.test(txt));

  await setUser({ subscriptionType: 'free' });
  await proText();
  await page.evaluate((u) => localStorage.setItem(`ff_pro_pending_${u}`, String(Date.now())), UID);
  txt = await proText();
  check('right after a purchase (profile not updated yet): says activating, not the sales pitch', /activating your subscription/i.test(txt) && /you.re on\s+fitflow pro/i.test(txt));
  await page.evaluate((u) => localStorage.removeItem(`ff_pro_pending_${u}`), UID);
  txt = await proText();
  check('CONTROL: without the purchase flag there is no "activating" message', !/activating your subscription/i.test(txt));
  await page.evaluate((u) => localStorage.setItem(`ff_pro_pending_${u}`, String(Date.now() - 31 * 60 * 1000)), UID);
  txt = await proText();
  check('CONTROL: a purchase flag older than 30 minutes is ignored', !/activating your subscription/i.test(txt));
  await page.evaluate((u) => localStorage.removeItem(`ff_pro_pending_${u}`), UID);
  await db.doc(`users/${UID}`).set(baseDoc);
  errors.length = 0;
}

// ── Midnight: Fuel must rebuild "today" when the day turns over ──────────────
// Tabs stay mounted, so a screen opened at 23:59 kept asking for "since the start of
// (yesterday)" and showed yesterday's meals as today's until the app was killed.
{
  console.log(`\n${C.b}Fuel rolls over at midnight${C.x}`);
  const ctx2 = await browser.newContext({ viewport: { width: 412, height: 915 }, timezoneId: 'UTC' });
  await ctx2.addInitScript(() => { try { localStorage.setItem('ff_stickers', 'off'); } catch { /* no storage */ } }); // mascot pop-ups would cover click targets
  await ctx2.addInitScript(skipRecap);
  const p2 = await ctx2.newPage();
  const fake = new Date(); fake.setUTCHours(23, 59, 20, 0);
  await p2.clock.install({ time: fake });
  await db.collection('meals').add({
    userId: UID, name: 'Midnight canary', calories: 123, protein: 1, carbs: 1, fat: 1,
    mealType: 'snack', timestamp: Timestamp.fromMillis(fake.getTime() - 60000),
  });
  await p2.goto(BASE, { waitUntil: 'load', timeout: 45000 });
  await p2.waitForFunction(() => typeof window.__e2eSignIn === 'function', { timeout: 30000 });
  await p2.evaluate(([e, p]) => window.__e2eSignIn(e, p), [EMAIL, PASSWORD]);
  await p2.waitForTimeout(3000);
  await p2.goto(BASE + '/track', { waitUntil: 'load', timeout: 45000 });
  await p2.waitForTimeout(4000);
  const countOf = async () => {
    const t = await p2.locator('body').innerText();
    const m = /(\d+)\s+items?/i.exec(t);
    return m ? Number(m[1]) : -1;
  };
  const before = await countOf();
  check('before midnight, today\'s meals are listed (including the canary)', before >= 2, `count ${before}`);
  await p2.waitForTimeout(3000);
  check('CONTROL: still the same a few seconds later, before midnight', (await countOf()) === before);
  await p2.clock.fastForward('02:00'); // 23:59:20 -> 00:01:20 next day
  await p2.waitForTimeout(4000);
  const after = await countOf();
  check('after midnight, yesterday\'s meals are no longer shown as today\'s', after === 0, `count ${after}`);
  await ctx2.close();
}

// ── Home: scrolling with a finger that starts on the Steps card must not open Steps ──────────
// The card used to navigate on pointerdown, so a scroll that began on it threw the user into /steps.
{
  console.log(`\n${C.b}Home: steps card opens on a tap, not on a scroll${C.x}`);
  // The first-run permissions popup would sit on top of the card and swallow the tap.
  await page.evaluate((u) => localStorage.setItem('ff_perms_prompted_' + u, '1'), UID);
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 });
  const card = page.locator('[role="button"][aria-label^="Steps today"]').first();
  await card.waitFor({ state: 'attached', timeout: 20000 }).catch((e) => errors.push('steps card: ' + e.message));
  await card.scrollIntoViewIfNeeded().catch(() => {});
  const box = await card.boundingBox();
  if (box) {
    const x = box.x + box.width / 2, y = Math.min(Math.max(box.y + 40, 120), 780);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, Math.max(5, y - 140), { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(1200);
    check('a drag that starts on the Steps card does not open Steps', new URL(page.url()).pathname === '/', new URL(page.url()).pathname);
    await card.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.waitForTimeout(900);
    const b2 = await card.boundingBox();
    let hit = 'no box';
    if (b2) {
      const cx = b2.x + b2.width / 2, cy = b2.y + Math.min(60, b2.height / 2);
      hit = JSON.stringify(b2) + ' sy=' + await page.evaluate(([px, py]) => { const e = document.elementFromPoint(px, py); return window.scrollY + ' ' + (e ? e.tagName + '|' + (e.textContent || '').slice(0, 40) + '|' + e.parentElement?.className?.toString().slice(0, 40) : 'none'); }, [cx, cy]);
      await page.mouse.click(cx, cy);
    }
    check('CONTROL: a plain tap on the Steps card opens Steps', await page.waitForURL(/\/steps$/, { timeout: 8000 }).then(() => true, () => false), `hit ${hit} url ${new URL(page.url()).pathname}`);
  } else {
    check('the Steps card is on Home', false, 'not found');
  }
  errors.length = 0;
}

await browser.close();

const total = pass + fail;
console.log(`\n${C.b}Result: ${fail === 0 ? C.g : C.r}${pass}/${total}${C.x}${C.b} checks passed${C.x}`);
if (fail === 0) console.log(`${C.g}${C.b}100% success, zero errors${C.x}\n`);
else console.log(`${C.r}${C.b}${fail} FAILED${C.x}\n`);

// Exit EXPLICITLY, on BOTH paths. The dev server spawned above is a live child
// process, so the event loop never drains on its own — falling off the end of
// the module does not end the run, it hangs it. `shutdown` is bound to
// process.on('exit'), which cannot rescue that: 'exit' only fires once the
// process is already terminating, and the child is the very thing preventing it
// from terminating. The handler waits for an event that is waiting for it.
//
// The previous code exited explicitly on the FAILURE branch only, so the gate
// hung exactly when it PASSED: a green run left the dev server and both
// emulators alive and never returned control to `emulators:exec`. Run by hand
// it looked like a 20-minute stall after printing "100% success"; in CI it
// would burn the whole job timeout and report a green suite as a red build.
shutdown();
process.exit(fail === 0 ? 0 : 1);
