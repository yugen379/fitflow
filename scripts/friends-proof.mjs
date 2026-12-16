// Friends proof: npm run proof:friends
//
// Three real accounts on the Auth + Firestore emulators (the real
// firestore.rules), three browsers on the real app:
//   1. Ann opens Friends and gets a friend code.
//   2. Ben opens Ann's invite link (/friends?add=CODE) and follows her.
//   3. Ann follows Ben back from "Follows you": they are friends.
//   4. Each sees the other's streak (and Ben sees Ann's mission) on Friends.
//   5. Cal follows Ann one way: no streak for Cal, and the database refuses
//      Cal's direct read of Ann's status.
//   6. Ann turns "Show my streak to friends" off: Ben sees it hidden.
//   7. Ben unfollows Ann: she leaves his friends list and his read is refused.
// CONTROLS: every probe is shown able to flip. Cal's refused read becomes
// allowed the moment Ann follows him back (so "refused" is not a broken
// probe), and Ben's visible streak becomes hidden when Ann hides it.
//
// Run: npm run proof:friends   (boots the emulators and the dev server itself)

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import admin from 'firebase-admin';
import { getFirestore as adminFirestore, Timestamp } from 'firebase-admin/firestore';
import { initializeApp as clientApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, getDoc } from 'firebase/firestore';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const check = (n, c, d = '') => {
  if (c) { pass++; console.log(`  ${C.g}PASS${C.x} ${n}`); }
  else { fail++; console.log(`  ${C.r}FAIL${C.x} ${n}${d ? ` ${C.d}— ${d}${C.x}` : ''}`); }
};
const section = (t) => console.log(`\n${C.b}${t}${C.x}`);

const cfg = JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
const DB_ID = cfg.firestoreDatabaseId;
const BASE = 'http://127.0.0.1:3000';
const PASSWORD = 'friends-password-123';

let server;
const shutdown = () => {
  const pid = server?.pid;
  if (!pid) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else server.kill();
  } catch { /* already gone */ }
};
process.on('exit', shutdown);

// ── 1. Accounts ──────────────────────────────────────────────────────────────
const signUp = async (email) => {
  const r = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${cfg.apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  }).then((x) => x.json());
  if (!r.localId) { console.error('sign-up failed', email, JSON.stringify(r)); process.exit(1); }
  return r.localId;
};
const people = {
  ann: { email: 'ann@friends.test', name: 'Ann Friendly', streak: 12 },
  ben: { email: 'ben@friends.test', name: 'Ben Buddy', streak: 5 },
  cal: { email: 'cal@friends.test', name: 'Cal Stranger', streak: 9 },
};
for (const p of Object.values(people)) p.uid = await signUp(p.email);

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
admin.initializeApp({ projectId: cfg.projectId });
const adb = adminFirestore(admin.app(), DB_ID);
const daysAgo = (n) => Timestamp.fromMillis(Date.now() - n * 86400000);
for (const p of Object.values(people)) {
  await adb.doc(`users/${p.uid}`).set({
    uid: p.uid, displayName: p.name, photoURL: '', subscriptionType: 'free', trialStartedAt: Timestamp.now(),
    age: 30, weight: 70, height: 175, goal: 'fat_loss', healthConditions: ['None'], dietaryPreferences: ['None'],
    streak: p.streak, currentStreak: p.streak, badges: ['pioneer'], points: 300, level: 3,
    createdAt: daysAgo(40), notificationsEnabled: false, activeChallenges: [],
  });
  await adb.doc(`public_profiles/${p.uid}`).set({ displayName: p.name, photoURL: '', points: 300, streak: p.streak, level: 3, goal: 'fat_loss' });
}
// Home recomputes the streak from the activity markers (a seeded number alone
// is reset to 0), so give Ann 6 active days and Ben 3, ending today.
const localDay = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
for (const [p, days] of [[people.ann, 6], [people.ben, 3]]) {
  for (let i = 0; i < days; i++) {
    const day = localDay(i);
    await adb.doc(`activity_days/${p.uid}_${day}`).set({ userId: p.uid, day, acted: true, timestamp: Timestamp.now() });
  }
}
// Ann trained today, so her mission has real progress to show.
await adb.collection('workouts').add({
  userId: people.ann.uid, name: 'Session', type: 'Strength', duration: 40, caloriesBurned: 280, timestamp: Timestamp.now(), exercises: [],
});

// The same database, from Cal's side, through the client SDK and the rules.
const calApp = clientApp({ apiKey: cfg.apiKey, projectId: cfg.projectId, authDomain: cfg.authDomain, appId: cfg.appId }, 'cal');
const calAuth = getAuth(calApp);
connectAuthEmulator(calAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
const calDb = getFirestore(calApp, DB_ID);
connectFirestoreEmulator(calDb, '127.0.0.1', 8080);
await signInWithEmailAndPassword(calAuth, people.cal.email, PASSWORD);
const benApp = clientApp({ apiKey: cfg.apiKey, projectId: cfg.projectId, authDomain: cfg.authDomain, appId: cfg.appId }, 'ben');
const benAuth = getAuth(benApp);
connectAuthEmulator(benAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
const benDb = getFirestore(benApp, DB_ID);
connectFirestoreEmulator(benDb, '127.0.0.1', 8080);
await signInWithEmailAndPassword(benAuth, people.ben.email, PASSWORD);
/** 'allowed' | 'denied': a direct read of someone's friend status. */
const readStatus = (db, uid) => getDoc(doc(db, `users/${uid}/friend_status`, 'current')).then(() => 'allowed', (e) => (/permission/i.test(String(e?.code || e)) ? 'denied' : `error ${e?.code}`));

// ── 2. App ───────────────────────────────────────────────────────────────────
if (await fetch(BASE, { signal: AbortSignal.timeout(2000) }).then(() => true).catch(() => false)) {
  console.error(`Something is already serving ${BASE}. Close it and run again.`);
  process.exit(1);
}
server = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsx', 'server.ts'], {
  env: { ...process.env, VITE_USE_EMULATORS: 'true' }, stdio: 'ignore', shell: process.platform === 'win32',
});
let up = false;
for (let i = 0; i < 90 && !up; i++) {
  up = await fetch(BASE, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok).catch(() => false);
  if (!up) await new Promise((r) => setTimeout(r, 1000));
}
if (!up) { console.error('dev server never came up on', BASE); process.exit(1); }

const browser = await chromium.launch();
const errors = [];
const open = async (who) => {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, locale: 'en-MY' });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('ff_stickers', 'off'); } catch { /* no storage */ }
    try { const get = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).startsWith('ff_weekly_recap_') ? '1' : get.call(this, k); }; } catch { /* no storage */ }
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => typeof window.__e2eSignIn === 'function', null, { timeout: 30000 });
  const ok = await page.evaluate(async ([e, p]) => { try { await window.__e2eSignIn(e, p); return true; } catch (err) { return String(err); } }, [people[who].email, PASSWORD]);
  if (ok !== true) { console.error('sign-in failed for', who, ok); process.exit(1); }
  await page.waitForTimeout(2500);
  return page;
};
const waitFor = async (fn, ms = 20000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 400)); }
  return false;
};
const statusDoc = async (uid) => (await adb.doc(`users/${uid}/friend_status/current`).get()).data();
const goFriends = async (page, q = '') => {
  await page.goto(BASE + '/friends' + q, { waitUntil: 'load', timeout: 45000 });
  await page.waitForSelector('[data-testid="friends-page"]', { timeout: 20000 });
};
const rowText = (page, uid) => page.locator(`[data-testid="friend-row-${uid}"]`).innerText().catch(() => null);
const streakOf = async (page, uid) => {
  const s = await page.locator(`[data-testid="friend-row-${uid}"] [data-testid="friend-streak"]`).innerText().catch(() => null);
  return s === null ? null : s.trim();
};

console.log(`\n${C.b}── Friends proof (3 accounts, real rules) ──${C.x}`);
const { ann, ben, cal } = people;
const annPage = await open('ann');
const benPage = await open('ben');
const calPage = await open('cal');

section('Home publishes what friends may see');
// Home may recompute the streak from the activity record, so the number a
// friend must see is whatever Home published (and the profile now holds).
for (const [who, page] of [['ann', annPage], ['ben', benPage]]) {
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 });
  const ok = await waitFor(async () => typeof (await statusDoc(people[who].uid))?.missionTotal === 'number', 30000);
  await page.waitForTimeout(2500); // let a streak recompute settle and republish
  const s = await statusDoc(people[who].uid);
  const profileStreak = (await adb.doc(`users/${people[who].uid}`).get()).data()?.streak;
  people[who].streak = s?.streak;
  check(`${who}'s Home wrote friend_status (streak ${s?.streak}, mission ${s?.missionDone}/${s?.missionTotal})`,
    ok && s?.share === true && typeof s?.streak === 'number' && s.streak === profileStreak, `${JSON.stringify(s)} profile streak ${profileStreak}`);
}
const annStatus = await statusDoc(ann.uid);
// A 0 streak would make "Ben sees Ann's streak" pass against a blank row.
check('the streaks under test are real, non-zero and different (Ann vs Ben)',
  ann.streak > 0 && ben.streak > 0 && ann.streak !== ben.streak, `ann ${ann.streak} ben ${ben.streak}`);

section('Ann gets a friend code; Ben adds her from the invite link');
await goFriends(annPage);
await annPage.waitForSelector('[data-testid="friend-code"]', { timeout: 20000 }).catch(() => {});
const code = ((await annPage.locator('[data-testid="friend-code"]').innerText().catch(() => '')) || '').trim();
check('Ann sees an 8-character friend code', /^[A-HJ-NP-Z2-9]{8}$/.test(code), code);
const codeDoc = (await adb.doc(`friend_codes/${code}`).get()).data();
check('the code points at Ann in friend_codes', codeDoc?.uid === ann.uid, JSON.stringify(codeDoc));

await goFriends(benPage, `?add=${code}`);
await benPage.waitForSelector('[data-testid="friend-add-result"]', { timeout: 20000 }).catch(() => {});
const found = (await benPage.locator('[data-testid="friend-add-result"]').innerText().catch(() => '')) || '';
check('the invite link finds Ann by name', found.includes(ann.name), found);
check('nothing is followed until Ben taps Follow', !(await adb.doc(`users/${ben.uid}/following/${ann.uid}`).get()).exists);
await benPage.click('[data-testid="friend-add-follow"]');
check('Ben now follows Ann (both edges)', await waitFor(async () =>
  (await adb.doc(`users/${ben.uid}/following/${ann.uid}`).get()).exists && (await adb.doc(`users/${ann.uid}/followers/${ben.uid}`).get()).exists));
check('one-way: Ann is under Ben\'s "Following", not a friend yet', await waitFor(async () =>
  (await benPage.locator(`[data-testid="following-row-${ann.uid}"]`).count()) === 1 && (await benPage.locator(`[data-testid="friend-row-${ann.uid}"]`).count()) === 0));
check('one-way: Ben\'s direct read of Ann\'s status is refused', (await readStatus(benDb, ann.uid)) === 'denied');

section('Ann follows Ben back: friends, and each sees the other\'s streak');
await goFriends(annPage);
await annPage.waitForSelector(`[data-testid="follow-back-${ben.uid}"]`, { timeout: 20000 }).catch(() => {});
check('Ben shows under Ann\'s "Follows you"', (await annPage.locator(`[data-testid="follow-back-${ben.uid}"]`).count()) === 1);
await annPage.click(`[data-testid="follow-back-${ben.uid}"]`);
check(`Ann sees Ben's streak (${ben.streak}) in her friends list`, await waitFor(async () => (await streakOf(annPage, ben.uid)) === String(ben.streak)), String(await streakOf(annPage, ben.uid)));
check('Ann\'s friend count is 1', ((await annPage.locator('[data-testid="friend-count"]').innerText().catch(() => '')) || '').trim() === '1');
await goFriends(benPage);
check(`Ben sees Ann's streak (${ann.streak})`, await waitFor(async () => (await streakOf(benPage, ann.uid)) === String(ann.streak)), String(await streakOf(benPage, ann.uid)));
const expectMission = annStatus.missionDone >= annStatus.missionTotal ? 'Mission done today' : `${annStatus.missionDone}/${annStatus.missionTotal} today`;
check(`Ben sees Ann's mission ("${expectMission}")`, ((await rowText(benPage, ann.uid)) || '').includes(expectMission), String(await rowText(benPage, ann.uid)));
check('the database lets Ben read it now', (await readStatus(benDb, ann.uid)) === 'allowed');

section('Cal (one-way follower) cannot see Ann\'s streak');
await goFriends(calPage, `?add=${code}`);
await calPage.waitForSelector('[data-testid="friend-add-follow"]', { timeout: 20000 }).catch(() => {});
await calPage.click('[data-testid="friend-add-follow"]').catch(() => {});
check('Cal follows Ann', await waitFor(async () => (await adb.doc(`users/${cal.uid}/following/${ann.uid}`).get()).exists));
await goFriends(calPage);
await calPage.waitForSelector(`[data-testid="following-row-${ann.uid}"]`, { timeout: 15000 }).catch(() => {});
check('Ann is NOT in Cal\'s friends list', (await calPage.locator(`[data-testid="friend-row-${ann.uid}"]`).count()) === 0);
check('Cal\'s Friends screen shows no streak at all (no friend rows)', (await calPage.locator('[data-testid="friend-streak"]').count()) === 0);
check('the database refuses Cal\'s direct read of Ann\'s status', (await readStatus(calDb, ann.uid)) === 'denied');
check('Cal cannot read Ann\'s follow lists either', await getDoc(doc(calDb, `users/${ann.uid}/following/${ben.uid}`)).then(() => false, () => true));

section('CONTROL: the "refused" probe can say "allowed"');
await adb.doc(`users/${ann.uid}/following/${cal.uid}`).set({ userId: cal.uid });
const ctrl = await readStatus(calDb, ann.uid);
check('control: once Ann follows Cal back, the same probe reads "allowed"', ctrl === 'allowed', ctrl);
await adb.doc(`users/${ann.uid}/following/${cal.uid}`).delete();
check('control undone: refused again', (await readStatus(calDb, ann.uid)) === 'denied');

section('Ann hides her streak');
await goFriends(annPage);
await annPage.click('[data-testid="share-streak-toggle"]');
check('the switch saves shareStreak=false on Ann\'s profile', await waitFor(async () => (await adb.doc(`users/${ann.uid}`).get()).data()?.shareStreak === false));
const hidden = await statusDoc(ann.uid);
check('her status holds no numbers any more', hidden?.share === false && !('streak' in hidden) && !('missionDone' in hidden), JSON.stringify(hidden));
check('CONTROL flip: Ben\'s row now shows the streak hidden', await waitFor(async () => (await streakOf(benPage, ann.uid)) === '–' || ((await rowText(benPage, ann.uid)) || '').includes('Keeps their streak private')), String(await rowText(benPage, ann.uid)));
check('and the database refuses Ben\'s read while it is hidden', (await readStatus(benDb, ann.uid)) === 'denied');
await annPage.click('[data-testid="share-streak-toggle"]');
check(`turned back on, Ben sees ${ann.streak} again`, await waitFor(async () => {
  await goFriends(benPage);
  return (await streakOf(benPage, ann.uid)) === String(ann.streak);
}, 30000), String(await streakOf(benPage, ann.uid)));

section('Ben unfollows Ann');
await benPage.click(`[data-testid="friend-row-${ann.uid}"]`);
await benPage.waitForSelector('[data-testid="friend-unfollow"]', { timeout: 10000 });
await benPage.click('[data-testid="friend-unfollow"]');
check('both edges are gone', await waitFor(async () =>
  !(await adb.doc(`users/${ben.uid}/following/${ann.uid}`).get()).exists && !(await adb.doc(`users/${ann.uid}/followers/${ben.uid}`).get()).exists));
check('Ann leaves Ben\'s friends list', await waitFor(async () => (await benPage.locator(`[data-testid="friend-row-${ann.uid}"]`).count()) === 0));
check('and Ben\'s read of her status is refused again', (await readStatus(benDb, ann.uid)) === 'denied');
await goFriends(annPage);
check('Ben is no longer Ann\'s friend either (count 0)', await waitFor(async () => ((await annPage.locator('[data-testid="friend-count"]').innerText().catch(() => '')) || '').trim() === '0'));

section('Page health');
check('no page threw', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
const total = pass + fail;
console.log(`\n${C.b}Result: ${fail ? C.r : C.g}${pass}/${total}${C.x}${C.b} checks passed${C.x}`);
if (!fail) console.log(`${C.g}${C.b}100% success, zero errors${C.x}\n`);
shutdown();
process.exit(fail ? 1 : 0);
