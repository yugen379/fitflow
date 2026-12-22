// proof:notifclient — the app side of notifications (owner, 2026-12-17:
// "Notifications as good as Duolingo's").
//
//   1. Settings: the per-type switches write users/{uid}.notifPrefs and read
//      back after a reload.
//   2. A tapped push opens the right screen (streak/comeback -> Home with the
//      comeback quest, meals -> the Fuel meal log, social -> Community/Squads),
//      warm (app running, SW message) and cold (the URL the SW opens a new
//      window with, before and after sign-in), and only once per tap.
//   3. Priming: nothing asks for notification permission at launch; the Fitty
//      priming screen appears after the first finished mission, once the win
//      screen has gone; "Not now" keeps it away for 7 days.
//
// Every check has a CONTROL that puts the old behaviour back (a source patch
// served by this proof's own Vite server; the rules have theirs in
// scripts/rules-notifprefs-test.mjs) and must
// make that check FAIL. Native (Capacitor) taps call the same handlePushOpen
// and are not measured here: no device in this proof.
//
// Run: npm run proof:notifclient   (boots the auth + firestore emulators)

import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { warmPage } from './vite-warm.mjs';
import { createServer as createViteServer } from 'vite';
import admin from 'firebase-admin';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const failed = [];
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log(`  ${C.g}PASS${C.x} ${name}${detail ? ` ${C.d}(${detail})${C.x}` : ''}`); }
  else { fail++; failed.push(name); console.log(`  ${C.r}FAIL${C.x} ${name}${detail ? ` ${C.d}— ${detail}${C.x}` : ''}`); }
};
/** A control: the check run with the old behaviour back must fail. */
const control = (name, checkWouldPass, detail = '') =>
  check(`CONTROL ${name}: the check FAILS with the old behaviour back`, !checkWouldPass, detail);

const ROOT = process.cwd();
const cfg = JSON.parse(readFileSync(path.join(ROOT, 'firebase-applet-config.json'), 'utf8'));
const PROJECT = cfg.projectId;
const DB_ID = cfg.firestoreDatabaseId;
const PORT = 3000;
const BASE = `http://127.0.0.1:${PORT}`;
const EMAIL = 'notif-client@fitflow.test';
const PASSWORD = 'notif-client-123';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ── controls: source patches served by this proof's Vite ──
const CONTROLS = {
  // the old ProtectedRoute: asked for permission 1.5 s after sign-in
  oldAsk: [{ file: /src[\\/]App\.tsx$/, from: '  // Push permission is no longer requested 1.5 s after sign-in (owner,',
    to: '  React.useEffect(() => { if (!user || !profile) return; const id = setTimeout(() => { void Notification.requestPermission(); }, 1500); return () => clearTimeout(id); }, [user, profile]);\n  // Push permission is no longer requested 1.5 s after sign-in (owner,' }],
  noCooldown: [{ file: /src[\\/]components[\\/]PushPrimer\.tsx$/, from: 'last === null || now - last >= PRIMER_COOLDOWN_MS;', to: 'true || last === now;' }],
  noVictoryWait: [
    { file: /src[\\/]components[\\/]PushPrimer\.tsx$/, from: 'if (!due || !uid || victory || intro || open) return;', to: 'if (!due || !uid || open) return;' },
    { file: /src[\\/]components[\\/]PushPrimer\.tsx$/, from: 'if (!live || isVictoryOpen()) return;', to: 'if (!live) return;' },
    { file: /src[\\/]components[\\/]PushPrimer\.tsx$/, from: "s === 'prompt' && !isVictoryOpen()", to: "s === 'prompt'" },
    { file: /src[\\/]components[\\/]PushPrimer\.tsx$/, from: '}, 1200);', to: '}, 0);' },
  ],
  noRoute: [{ file: /src[\\/]components[\\/]PushRouteHandler\.tsx$/, from: 'navigate(r.route);', to: 'void r.route;' }],
  noDedupe: [{ file: /src[\\/]lib[\\/]pushRoute\.ts$/, from: 'if (wasHandled(key)) return null;', to: '' }],
  // the Settings switch with its write taken out
  noWrite: [{ file: /src[\\/]components[\\/]NotificationPrefsRows\.tsx$/, from: "await updateDoc(doc(db, 'users', uid), {", to: "await (async (..._a: unknown[]) => {})(doc(db, 'users', uid), {" }],
  // a write the rules refuse (an unknown key), to see the switch go back
  refusedWrite: [{ file: /src[\\/]components[\\/]NotificationPrefsRows\.tsx$/, from: '[`notifPrefs.${key}`]: next', to: '[`notifPrefs.${key}x`]: next' }],
  noComebackBypass: [{ file: /src[\\/]components[\\/]fitty[\\/]StreakReentry\.tsx$/, from: 'const fromPush = takePushAsk();', to: 'const fromPush = takePushAsk() && false;' }],
};
let controlOn = false;
const controlHits = new Set();
const plugin = {
  name: 'notif-client-proof',
  enforce: 'pre',
  transform(code, id) {
    if (!controlOn) return null;
    let src = null;
    for (const c of CONTROLS[controlOn]) {
      if (!c.file.test(id.split('?')[0])) continue;
      src ??= code.replace(/\r\n/g, '\n');
      if (!src.includes(c.from)) continue;
      controlHits.add(`${controlOn}:${c.from}`);
      src = src.replace(c.from, c.to);
    }
    return src;
  },
};

// ── 1. seed ──
const signUp = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${cfg.apiKey}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }),
}).then((r) => r.json()).catch((e) => ({ error: String(e) }));
const UID = signUp.localId;
if (!UID) { console.error('Could not create the emulator test user:', JSON.stringify(signUp)); process.exit(1); }

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
admin.initializeApp({ projectId: PROJECT });
const db = getFirestore(admin.app(), DB_ID);
const daysAgo = (n) => Timestamp.fromMillis(Date.now() - n * 86400000);
await db.doc(`users/${UID}`).set({
  uid: UID, displayName: 'Notif Tester', photoURL: '', email: EMAIL, subscriptionType: 'free',
  trialStartedAt: Timestamp.now(), age: 30, weight: 70, height: 175, goal: 'fat_loss',
  healthConditions: ['None'], dietaryPreferences: ['None'],
  streak: 3, currentStreak: 3, badges: ['pioneer'], points: 420, level: 3,
  createdAt: daysAgo(10), notificationsEnabled: false, activeChallenges: [],
});
await db.doc(`public_profiles/${UID}`).set({ displayName: 'Notif Tester', photoURL: '', points: 420, streak: 3, level: 3, goal: 'fat_loss' });
// A paused streak (acted 3-5 days ago, nothing since): the comeback quest has something to show.
for (const n of [3, 4, 5]) {
  const d = new Date(Date.now() - n * 86400000);
  await db.collection('activity_days').doc(`${UID}_${localDay(d)}`).set({ userId: UID, day: localDay(d), acted: true, timestamp: Timestamp.fromDate(d) });
}
const prefsNow = async () => (await db.doc(`users/${UID}`).get()).data()?.notifPrefs ?? {};
// (The rules side of notifPrefs, with its own controls, is scripts/rules-notifprefs-test.mjs.)

// ── 2. server + browser ──
process.env.VITE_USE_EMULATORS = 'true';
const vite = await createViteServer({
  cacheDir: path.join(os.tmpdir(), 'vite-notifclient-proof'),
  server: { port: PORT, host: '127.0.0.1', strictPort: true, hmr: false },
  optimizeDeps: { entries: ['index.html'] },
  logLevel: 'silent', plugins: [plugin],
});
await vite.listen();
const setControl = (name) => { controlOn = name; vite.moduleGraph.invalidateAll(); };

const browser = await chromium.launch();
await warmPage(browser, BASE);
const TODAY = localDay(new Date());
const INIT = ([uid, today]) => {
  try {
    localStorage.setItem('ff_stickers', 'off');
    localStorage.setItem(`ff_perms_prompted_${uid}`, '1');
    localStorage.setItem(`ff_reentry_${uid}`, today); // the quest was already seen today
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (k) { return String(k).startsWith('ff_weekly_recap_') ? '1' : get.call(this, k); };
  } catch { /* no storage */ }
  // Notification permission: still askable, and every request is counted.
  window.__reqCount = 0;
  try {
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'default' });
    Notification.requestPermission = async () => { window.__reqCount++; return localStorage.getItem('proof_notif_answer') || 'denied'; };
  } catch { /* no Notification */ }
};
const newCtx = async () => {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, locale: 'en-MY' });
  await ctx.addInitScript(INIT, [UID, TODAY]);
  return ctx;
};
const errors = [];
const watch = (page) => page.on('pageerror', (e) => errors.push(e.message));
const pathOf = (page) => new URL(page.url()).pathname;
const shown = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getBoundingClientRect().width > 0), sel);
const textShown = (page, text) => page.evaluate((t) => [...document.querySelectorAll('p,h1,h2,h3,span,button')]
  .some((e) => e.textContent?.trim() === t && e.getBoundingClientRect().width > 0), text);
const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(250); } return false; };

const signIn = async (page) => {
  await page.waitForFunction(() => typeof window.__e2eSignIn === 'function', null, { timeout: 60000 });
  return page.evaluate(async ([e, p]) => { try { await window.__e2eSignIn(e, p); return true; } catch (err) { return String(err); } }, [EMAIL, PASSWORD]);
};
const openApp = async (page, url = '/') => {
  await page.goto(BASE + url, { waitUntil: 'load', timeout: 90000 });
  await waitFor(() => shown(page, 'nav'), 30000);
  await sleep(1200);
};
const swTap = (page, data) => page.evaluate((d) => {
  navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'fitflow-push-open', ...d } }));
}, data);
// A finished mission: the same signal the mission screens send (celebrateTask -> FittyVictoryWatcher).
const finishMission = (page) => page.evaluate(() => window.dispatchEvent(new CustomEvent('fitty:victory', { detail: 'steps' })));
/** Taps through the win screens; true once they are gone. Notes whether the primer ever showed meanwhile. */
const clickThroughWin = async (page) => {
  let primerDuringWin = false;
  const up = await waitFor(() => shown(page, '[data-testid="fitty-victory"]'), 20000);
  if (!up) return { up, gone: false, primerDuringWin };
  const end = Date.now() + 90000;
  while (Date.now() < end) {
    if (!(await shown(page, '[data-testid="fitty-victory"]'))) return { up, gone: true, primerDuringWin };
    if (await shown(page, '[data-testid="push-primer"]')) primerDuringWin = true;
    await page.evaluate(() => { const b = document.querySelector('[data-testid="fitty-victory-cta"]'); if (b && b.getBoundingClientRect().width > 0) b.click(); });
    await sleep(400);
  }
  return { up, gone: false, primerDuringWin };
};
const setDeclined = (page, msAgo) => page.evaluate(([u, ms]) => localStorage.setItem(`ff_push_primer_${u}`, JSON.stringify({ declinedAt: Date.now() - ms })), [UID, msAgo]);
const declinedAt = (page) => page.evaluate((u) => { try { return JSON.parse(localStorage.getItem(`ff_push_primer_${u}`) || 'null')?.declinedAt ?? null; } catch { return null; } }, UID);
const DAY = 86400000;

// ── sign in ──
const ctx = await newCtx();
let page = await ctx.newPage(); watch(page);
await page.goto(BASE, { waitUntil: 'load', timeout: 120000 });
const signed = await signIn(page);
console.log(`\n${C.b}── notif client proof ──${C.x}`);
check('signs in against the Auth emulator', signed === true, String(signed));
if (signed !== true) { await browser.close(); await vite.close(); process.exit(1); }
await waitFor(() => shown(page, 'nav'), 30000);

// ════════ 3. Priming ════════
console.log(`\n${C.b}Priming: not at launch, after the first mission, 7-day "Not now"${C.x}`);
const launchQuiet = async (p) => {
  await sleep(6000);
  return { primer: await shown(p, '[data-testid="push-primer"]'), asks: await p.evaluate(() => window.__reqCount) };
};
let q = await launchQuiet(page);
check('first launch after sign-in: no permission request and no primer', q.asks === 0 && !q.primer, `requests ${q.asks}, primer ${q.primer}`);
await openApp(page);
q = await launchQuiet(page);
check('a second launch: still no request and no primer', q.asks === 0 && !q.primer, `requests ${q.asks}, primer ${q.primer}`);

await finishMission(page);
let win = await clickThroughWin(page);
check('the mission win screen plays', win.up && win.gone, `up ${win.up}, gone ${win.gone}`);
check('the primer never shows on top of the win screen', !win.primerDuringWin);
const primerUp = await waitFor(() => shown(page, '[data-testid="push-primer"]'), 8000);
check('after the first finished mission, Fitty\'s priming screen appears', primerUp);
check('it speaks in Fitty\'s voice', await textShown(page, 'Fitty here'));
check('the screen itself asks nothing of the OS yet', (await page.evaluate(() => window.__reqCount)) === 0);

await page.click('[data-testid="push-primer-later"]');
await sleep(600);
const d0 = await declinedAt(page);
check('"Not now" closes it and remembers when', !(await shown(page, '[data-testid="push-primer"]')) && typeof d0 === 'number' && Date.now() - d0 < 60000, `declinedAt ${d0}`);

const missionShowsPrimer = async (p) => {
  await finishMission(p);
  const w = await clickThroughWin(p);
  return { w, primer: await waitFor(() => shown(p, '[data-testid="push-primer"]'), 5000) };
};
await openApp(page);
let r = await missionShowsPrimer(page);
check('a mission right after "Not now": no primer', !r.primer && r.w.gone);
await setDeclined(page, 6 * DAY);
r = await missionShowsPrimer(page);
check('a mission 6 days after "Not now": still no primer', !r.primer && r.w.gone);
await setDeclined(page, 8 * DAY);
r = await missionShowsPrimer(page);
check('a mission 8 days after "Not now": the primer is back', r.primer);
if (r.primer) {
  await page.click('[data-testid="push-primer-on"]');
  await sleep(1200);
  const asks = await page.evaluate(() => window.__reqCount);
  const d1 = await declinedAt(page);
  check('"Turn on reminders" asks the OS once; a refusal there counts as "Not now"',
    asks === 1 && !(await shown(page, '[data-testid="push-primer"]')) && typeof d1 === 'number' && Date.now() - d1 < 60000, `requests ${asks}`);
}

// controls for priming
setControl('oldAsk');
{
  const p = await ctx.newPage(); watch(p);
  await openApp(p);
  const cq = await launchQuiet(p);
  control('no request at launch (old 1.5 s ask put back)', cq.asks === 0, `requests ${cq.asks}`);
  await p.close();
}
setControl('noCooldown');
{
  const p = await ctx.newPage(); watch(p);
  await openApp(p);
  await setDeclined(p, 1 * DAY);
  const cr = await missionShowsPrimer(p);
  control('no primer within 7 days of "Not now" (cooldown removed)', !cr.primer);
  if (cr.primer) await p.click('[data-testid="push-primer-later"]');
  await p.close();
}
setControl('noVictoryWait');
{
  const p = await ctx.newPage(); watch(p);
  await openApp(p);
  await setDeclined(p, 8 * DAY);
  await finishMission(p);
  const cw = await clickThroughWin(p);
  control('the primer never shows on top of the win screen (wait removed)', !cw.primerDuringWin);
  if (await shown(p, '[data-testid="push-primer"]')) await p.click('[data-testid="push-primer-later"]');
  await p.close();
}
setControl(false);

// ════════ 1. Settings switches ════════
console.log(`\n${C.b}Settings: per-type switches write notifPrefs and survive a reload${C.x}`);
const sw = (key) => `[data-testid="notif-pref-${key}"]`;
const openSettings = async (p) => {
  await openApp(p, '/settings');
  await waitFor(() => shown(p, sw('meals')), 20000);
  await p.locator(sw('meals')).scrollIntoViewIfNeeded();
};
const checked = (p, key) => p.getAttribute(sw(key), 'aria-checked');
await openSettings(page);
check('four switches are shown, each on by default (missing = on)',
  (await Promise.all(['streak', 'meals', 'comeback', 'social'].map((k) => checked(page, k)))).every((v) => v === 'true'));
await page.click(sw('meals'));
await waitFor(async () => (await prefsNow()).meals === false, 6000);
check('Meal reminders off writes notifPrefs.meals = false', (await prefsNow()).meals === false, JSON.stringify(await prefsNow()));
await openSettings(page);
check('after a reload the switch still reads off', (await checked(page, 'meals')) === 'false');
await page.click(sw('streak'));
await waitFor(async () => (await prefsNow()).streak === false, 6000);
const s1 = (await prefsNow()).streak;
await page.click(sw('streak'));
await waitFor(async () => (await prefsNow()).streak === true, 6000);
check('Streak reminders off then on writes false then true', s1 === false && (await prefsNow()).streak === true, JSON.stringify(await prefsNow()));
// the switch shows what the server holds, not only what was tapped
await db.doc(`users/${UID}`).update({ 'notifPrefs.meals': true });
await openSettings(page);
check('a server-side change shows after reload (reads the account, not the device)', (await checked(page, 'meals')) === 'true');

// CONTROL: the switch with its write taken out (the account never hears of it).
// The reload check must then fail: the switch reads on again.
setControl('noWrite');
{
  const p = await ctx.newPage(); watch(p);
  await openSettings(p);
  await p.click(sw('social'));
  await sleep(2500);
  await openSettings(p);
  const after = await checked(p, 'social');
  control('Friends and squads off survives a reload (write removed)', after === 'false' && (await prefsNow()).social === false, `switch ${after}, notifPrefs ${JSON.stringify(await prefsNow())}`);
  await p.close();
}
// A refused write (an unknown key the rules reject): the switch goes back, nothing is stored.
setControl('refusedWrite');
{
  const p = await ctx.newPage(); watch(p);
  await openSettings(p);
  await p.click(sw('comeback'));
  await sleep(3000);
  const back = await checked(p, 'comeback');
  const stored = await prefsNow();
  check('a write the rules refuse puts the switch back on and stores nothing', back === 'true' && !('comebackx' in stored), `switch ${back}, notifPrefs ${JSON.stringify(stored)}`);
  await p.close();
}
setControl(false);

// ════════ 2. Push taps ════════
console.log(`\n${C.b}Push taps open the right screen, warm and cold, once${C.x}`);
const CASES = [
  ['streak_risk', '/'], ['streak', '/'],
  ['winback', '/'], ['comeback', '/'],
  ['meal_nudge', '/track'], ['meals', '/track'],
  ['social', '/community'], ['friend_activity', '/community'], ['squad', '/squads'],
];
const closeOverlays = async (p) => {
  await p.evaluate(() => {
    const later = [...document.querySelectorAll('[data-testid="streak-reentry"] button')].find((b) => b.textContent?.trim() === 'Later');
    later?.click();
    const close = [...document.querySelectorAll('button[aria-label="Close"]')].find((b) => b.getBoundingClientRect().width > 0);
    close?.click();
  });
  await sleep(500);
};
let n = 0;
for (const [type, want] of CASES) {
  await openApp(page, '/settings');
  const tap = `warm-${type}-${++n}`;
  await swTap(page, { pushType: type, tapId: tap });
  const landed = await waitFor(() => pathOf(page) === want, 6000);
  let extra = '';
  let extraOk = true;
  if (type === 'meal_nudge' || type === 'meals') {
    extraOk = await waitFor(() => textShown(page, 'Describe what you ate'), 6000); extra = ', meal log open';
  }
  if (type === 'winback' || type === 'comeback') {
    extraOk = await waitFor(() => shown(page, '[data-testid="streak-reentry"]'), 8000); extra = ', comeback quest open (already seen today)';
  }
  check(`warm ${type} -> ${want}${extra}`, landed && extraOk, `at ${pathOf(page)}`);
  await closeOverlays(page);
  // the same tap delivered again (a replayed action / second SW message)
  await openApp(page, '/settings');
  await swTap(page, { pushType: type, tapId: tap });
  await sleep(2500);
  check(`  the same ${type} tap again: opens nothing`, pathOf(page) === '/settings', `at ${pathOf(page)}`);
}
// streak (not comeback) must not reopen a quest already seen today
await openApp(page, '/settings');
await swTap(page, { pushType: 'streak_risk', tapId: 'streak-noquest' });
await waitFor(() => pathOf(page) === '/', 6000);
await sleep(2500);
check('streak_risk lands on Home without forcing the comeback quest', !(await shown(page, '[data-testid="streak-reentry"]')));
await openApp(page, '/settings');
await swTap(page, { pushType: 'weekly_digest_unknown', tapId: 'unknown-1' });
await sleep(2500);
check('an unknown type opens the app where it was', pathOf(page) === '/settings');

// cold, signed in: a fresh tab opened on the URL the SW uses
{
  const p = await ctx.newPage(); watch(p);
  await p.goto(`${BASE}/?pushType=meal_nudge&pushTap=cold-meal-1`, { waitUntil: 'load', timeout: 90000 });
  const landed = await waitFor(() => pathOf(p) === '/track', 20000);
  const sheet = await waitFor(() => textShown(p, 'Describe what you ate'), 8000);
  check('cold meal_nudge (signed in) -> /track with the meal log open', landed && sheet, `at ${pathOf(p)}`);
  check('  the push parameters are cleared from the address', !p.url().includes('pushType') && !p.url().includes('pushTap'), p.url());
  await p.goto(`${BASE}/?pushType=meal_nudge&pushTap=cold-meal-1`, { waitUntil: 'load', timeout: 90000 });
  await waitFor(() => shown(p, 'nav'), 20000);
  await sleep(3000);
  check('  the same cold tap opened again in that tab: stays on Home', pathOf(p) === '/', `at ${pathOf(p)}`);
  await p.close();
}
// cold, before sign-in: waits through the login wall
{
  const c2 = await newCtx();
  const p = await c2.newPage(); watch(p);
  await p.goto(`${BASE}/?pushType=social&pushTap=cold-social-1`, { waitUntil: 'load', timeout: 90000 });
  await sleep(2500);
  const beforeSignIn = pathOf(p);
  const ok = await signIn(p);
  const landed = await waitFor(() => pathOf(p) === '/community', 20000);
  check('cold social before sign-in -> login first, then /community', ok === true && landed, `before ${beforeSignIn}, after ${pathOf(p)}`);
  await c2.close();
}
// controls for routing
{
  await openApp(page, '/settings');
  await swTap(page, { logId: 'oldShapeLog1' }); // the old SW message: a logId, no type
  await sleep(2500);
  control('a tap lands on its screen (the old SW message with no type)', pathOf(page) === '/track', `at ${pathOf(page)}`);
}
setControl('noRoute');
{
  const p = await ctx.newPage(); watch(p);
  await openApp(p, '/settings');
  await swTap(p, { pushType: 'meal_nudge', tapId: 'ctl-route-1' });
  await sleep(3000);
  control('warm meal_nudge -> /track (navigation removed)', pathOf(p) === '/track', `at ${pathOf(p)}`);
  await p.close();
}
setControl('noDedupe');
{
  const p = await ctx.newPage(); watch(p);
  await openApp(p, '/settings');
  await swTap(p, { pushType: 'social', tapId: 'ctl-once-1' });
  await waitFor(() => pathOf(p) === '/community', 6000);
  await openApp(p, '/settings');
  await swTap(p, { pushType: 'social', tapId: 'ctl-once-1' });
  await sleep(2500);
  control('the same tap opens nothing the second time (dedupe removed)', pathOf(p) === '/settings', `at ${pathOf(p)}`);
  await p.close();
}
setControl('noComebackBypass');
{
  const p = await ctx.newPage(); watch(p);
  await openApp(p, '/settings');
  await swTap(p, { pushType: 'winback', tapId: 'ctl-comeback-1' });
  await waitFor(() => pathOf(p) === '/', 6000);
  const quest = await waitFor(() => shown(p, '[data-testid="streak-reentry"]'), 6000);
  control('winback opens the comeback quest though seen today (bypass removed)', quest);
  await p.close();
}
setControl(false);

// every control patch really applied
const wanted = Object.entries(CONTROLS).flatMap(([k, list]) => list.map((c) => `${k}:${c.from}`));
const missing = wanted.filter((w) => !controlHits.has(w));
check('every control patch was applied to the served code', missing.length === 0, missing.join(' | '));
const appErrors = errors.filter((e) => !/Failed to fetch dynamically imported module|ResizeObserver/.test(e));
check('no uncaught page errors', appErrors.length === 0, appErrors.slice(0, 3).join(' | '));

await browser.close();
await vite.close();
console.log(`\n${fail ? C.r : C.g}${C.b}${pass}/${pass + fail} passed${C.x}${fail ? `\n  failed: ${failed.join('; ')}` : ''}\n`);
process.exit(fail ? 1 : 0);
