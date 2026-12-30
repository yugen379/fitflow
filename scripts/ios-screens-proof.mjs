/**
 * proof:iosscreens — every page as the iPhone app shows it (platform forced to
 * iOS), signed in, with an account whose trial ended long ago. Fails when a page
 * names Android or its stores, breaks, shows a price, offers notifications, or
 * sends anything to the AI without a yes. CONTROL: the same walk as Android must
 * find those words, that price-free check aside, and must reach the AI.
 *
 * Known limit: with two 3D canvases on a page the Windows build of WebKit shows the wrong one,
 * so the figure in /lab is blank in the pictures. Look at the Lab on a real iPhone.
 *
 * Needs a build made with the settings of .github/workflows/ios.yml, mode e2e
 * (IOS_DIST, default dist-e2e), and the auth + firestore emulators.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, webkit } from 'playwright';
import admin from 'firebase-admin';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const DIST = path.resolve(process.env.IOS_DIST || 'dist-e2e'), SHOTS = process.env.IOS_SHOTS;
const cfg = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${!c && d ? `\n      ${String(d).slice(0, 700)}` : ''}`); };

const EMAIL = 'ios@fitflow.test', PASSWORD = 'e2e-password-123';
const su = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${cfg.apiKey}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }) }).then((r) => r.json());
const UID = su.localId;
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
admin.initializeApp({ projectId: cfg.projectId });
const db = getFirestore(admin.app(), cfg.firestoreDatabaseId);
const ago = (n) => Timestamp.fromMillis(Date.now() - n * 86400000);
await db.doc(`users/${UID}`).set({ uid: UID, displayName: 'Alex', photoURL: '', email: EMAIL, subscriptionType: 'free', trialStartedAt: ago(40),
  age: 30, weight: 70, height: 175, goal: 'fat_loss', healthConditions: ['None'], dietaryPreferences: ['None'], streak: 3, currentStreak: 3, badges: ['pioneer'],
  points: 420, level: 3, createdAt: ago(40), notificationsEnabled: false, activeChallenges: [] });
await db.doc(`public_profiles/${UID}`).set({ displayName: 'Alex', photoURL: '', points: 420, streak: 3, level: 3, goal: 'fat_loss' });
for (let i = 0; i < 3; i++) {
  await db.collection('workouts').add({ userId: UID, name: `Session ${i + 1}`, type: 'Strength', duration: 45, caloriesBurned: 300, timestamp: ago(i + 1), exercises: [] });
  await db.collection('meals').add({ userId: UID, name: 'Nasi lemak', calories: 500, protein: 30, carbs: 50, fats: 15, fat: 15, mealType: 'lunch', timestamp: ago(i) });
}
await db.collection('posts').add({ userId: 'someone', username: 'Sam', userPhoto: '', content: 'Morning run done, that hill is shit.', likesCount: 0, commentsCount: 0, createdAt: Timestamp.now() });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg' };
const server = http.createServer((q, r) => {
  let f = path.join(DIST, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  r.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const ROUTES = [['/', 'MISSION'], ['/track', 'NUTRITION'], ['/workout', 'TRAIN'], ['/community', 'that hill'], ['/profile', 'Alex'], ['/wellness', 'RECOVERY'], ['/explore', 'OUTDOOR'],
  ['/library', 'LIBRARY'], ['/analytics', 'ANALYTICS'], ['/meal-plan', 'MEAL PLANS'], ['/challenges', 'COMPETE'], ['/settings', 'SETTINGS'], ['/pro', 'Pro'], ['/coach', 'AI COACH'],
  ['/nutrition-goals', 'MACRO SPLIT'], ['/lab', 'BIOMECHANICS LAB'], ['/steps', 'STEP ANALYTICS'], ['/achievements', 'ACHIEVEMENTS'], ['/onboarding', 'ABOUT YOU'], ['/friends', 'Your friend code'],
  ['/league', 'LEAGUE'], ['/squads', 'Create squad'], ['/privacy', 'Privacy Policy'], ['/terms', 'Terms of Service'], ['/delete-account', 'Delete your account']];
const WORDS = /Android|Google Play|Play Store|Health Connect|\bAPK\b|Stripe/gi;

// iPhones run WebKit, so the iPhone walk uses that engine (IOS_ENGINE=chromium for the other one).
const browser = await chromium.launch();
const phone = process.env.IOS_ENGINE === 'chromium' ? browser : await webkit.launch();
// Two separate "phones" per platform, each with its own storage and one page, as in the app.
const walkHalf = async (platform, half) => {
  const ctx = await (platform === 'ios' ? phone : browser).newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'en-MY' });
  await ctx.addInitScript((p) => {
    if (p === 'ios') { const w = { messageHandlers: { bridge: { postMessage() {} } } }; try { Object.defineProperty(window, 'webkit', { value: w, configurable: true, writable: true }); } catch { window.webkit = w; } } else window.androidBridge = { postMessage() {} };
    try { localStorage.setItem('ff_stickers', 'off'); const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).startsWith('ff_weekly_recap_') ? '1' : g.call(this, k); }; } catch { /* */ }
  }, platform);
  const out = { ai: [], live: [], words: {}, broken: [], text: {} };
  // Nothing in this test may reach the live server.
  await ctx.route(/cloudfunctions\.net|\.run\.app/, (r) => { const u = r.request().url(); (/geminiProxy/.test(u) ? out.ai : out.live).push(r.request().postData() || u); return r.abort(); });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.__e2eSignIn === 'function', null, { timeout: 30000 });
  await page.waitForSelector('input[type=email]', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1500);
  out.login = await page.locator('body').innerText();
  if (SHOTS && platform === 'ios') await page.screenshot({ path: `${SHOTS}/login.png` });
  await page.evaluate(([e, p]) => window.__e2eSignIn(e, p), [EMAIL, PASSWORD]);
  await page.waitForTimeout(3000);
  const visit = async (page, routes) => {
  const errs = []; // WebKit reports every download that was cut off by leaving a page as an "access control" error.
  // Ignored for this computer only (the app's own files and the emulators); anything else still fails.
  // The pretend Android here has no native half, so its Back button plugin cannot answer: that one message is expected.
  page.on('pageerror', (e) => { if (e.message !== '"App" plugin is not implemented on android' && !/^\/?\/?127\.0\.0\.1:\d+\/.* due to access control checks\.$/.test(e.message)) errs.push(e.message); });
  for (const [route, marker] of routes) {
    errs.length = 0;
    await page.goto(BASE + route, { waitUntil: 'load' }).catch((e) => errs.push(e.message));
    const seen = await page.waitForFunction((m) => document.body.innerText.includes(m), marker, { timeout: 30000 }).then(() => true, () => false);
    // The loading cover lies over a page whose words are already there: wait for it to go.
    const open = await page.waitForFunction(() => !document.getElementById('ff-splash'), null, { timeout: 12000 }).then(() => true, () => false);
    if (!open) errs.push('loading page never left');
    await page.waitForTimeout(1200);
    // Also what a tap would open: aria-labels and hidden text are part of the app too.
    const body = await page.evaluate(() => document.body.textContent + ' ' + [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')).join(' '));
    out.text[route] = await page.locator('body').innerText();
    if (!seen || /Something broke/i.test(body) || errs.length || new URL(page.url()).pathname !== route) out.broken.push(`${route} ${seen ? '' : 'no "' + marker + '" '}${errs[0] || ''} ${new URL(page.url()).pathname}`);
    const hits = [...new Set((body.match(WORDS) || []))]; if (hits.length) out.words[route] = hits;
    if (SHOTS && platform === 'ios') await page.screenshot({ path: `${SHOTS}/${route.slice(1) || 'home'}.png` });
  }
  };
  await visit(page, ROUTES.filter((_, i) => i % 2 === half));
  if (half) { await ctx.close(); return out; }
  await page.goto(BASE + '/coach', { waitUntil: 'load' });
  const box = page.locator('textarea').first();
  out.canChat = await box.waitFor({ state: 'visible', timeout: 12000 }).then(() => true, () => false);
  if (out.canChat) {
    await box.fill('How much protein do I need?'); await box.press('Enter');
    await page.waitForTimeout(500);
    const send = page.getByRole('button', { name: /send/i }).first();
    if (await box.inputValue().catch(() => '')) await send.click({ timeout: 3000 }).catch(() => {});
    out.reply = await page.waitForFunction(() => /protein/i.test(document.body.innerText.replace('How much protein do I need?', '')), null, { timeout: 30000 }).then(() => true, () => false);
  }
  await ctx.close();
  return out;
};
const walk = async (platform) => {
  const [a, b] = await Promise.all([walkHalf(platform, 0), walkHalf(platform, 1)]);
  return { ...a, ai: [...a.ai, ...b.ai], words: { ...a.words, ...b.words }, text: { ...a.text, ...b.text }, broken: [...a.broken, ...b.broken] };
};
const [ios, droid] = await Promise.all([walk('ios'), walk('android')]);

ok('every page opens in the iPhone app', ios.broken.length === 0, ios.broken.join('\n      '));
ok('every page still opens in the Android app', droid.broken.length === 0, droid.broken.join('\n      '));
ok('CONTROL: as Android, the same walk finds the forbidden words', Object.keys(droid.words).length >= 3, JSON.stringify(droid.words));
ok('no page of the iPhone app names Android, its stores or Stripe', Object.keys(ios.words).filter((r) => r !== '/terms').length === 0, JSON.stringify(ios.words));
ok('Terms does not name Android or its stores', !(ios.words['/terms'] || []).some((w) => !/stripe/i.test(w)), JSON.stringify(ios.words['/terms']));
ok('sign-in offers email, and no Google, Facebook or Apple button', /password/i.test(ios.login) && !/google|facebook|continue with/i.test(ios.login), ios.login);
ok('the Pro page shows no price and no subscribe button', !/\$\s?\d|subscribe/i.test(ios.text['/pro']), ios.text['/pro']);
ok('the Pro page makes no "unlimited AI" or "launch" promise (CONTROL: Android does)', !/Unlimited AI|during launch|in launch/i.test(ios.text['/pro']) && /Unlimited AI/i.test(droid.text['/pro']));
ok('an account whose trial ended is not locked out of the coach', ios.canChat === true);
ok('no notification switch in Settings (CONTROL: Android has it)', !/push notifications/i.test(ios.text['/settings']) && /push notifications/i.test(droid.text['/settings']));
ok('Home does not push for permissions (CONTROL: Android does)', !/Allow everything|Maybe later/.test(ios.text['/']) && /Allow everything/.test(droid.text['/']));
ok('sign-up has no permission step (CONTROL: Android has 8 steps)', /1 \/ 7/.test(ios.text['/onboarding']) && /1 \/ 8/.test(droid.text['/onboarding']));
ok('no "nervous system" claim or AI label on the sleep page (CONTROL: Android has it)', !/nervous system|cortisol|AI insight/i.test(ios.text['/wellness']) && /AI insight/i.test(droid.text['/wellness']));
ok('no health-device card on the profile (CONTROL: Android has it)', !/Apple Health|Connected devices/i.test(ios.text['/profile']) && /Connected devices/i.test(droid.text['/profile']));
ok('doctor note next to calorie targets, steps, sleep and BMI (CONTROL: not on Android)', ['/nutrition-goals', '/steps', '/wellness', '/profile'].every((r) => /Check with a doctor/.test(ios.text[r]) && !/Check with a doctor/.test(droid.text[r])));
ok('a rude word in an old post is starred', /that hill is \*\*\*\*/.test(ios.text['/community']), ios.text['/community'].slice(0, 400));
ok('nothing was sent to the AI without a yes', ios.ai.length === 0, ios.ai[0]);
ok('CONTROL: as Android the same steps do reach for the AI', droid.ai.length > 0);
ok('the coach still answers without the AI', ios.reply === true);
console.log(`\n${pass}/${pass + fail} passed`);
await browser.close(); await phone.close(); server.close(); process.exit(fail ? 1 : 0);
