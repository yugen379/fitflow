// Social proof: kudos and friend quests, used through the real app.
//
//   npm run proof:socialquest
//
// Auth + Firestore + Functions emulators, the real firestore.rules and the
// real functions build, the dev server on :3000, two browsers side by side:
// Alice and Bob, who share an active friend streak (the app's friend relation).
//
//   1. Alice gives Bob's workout kudos from Community; a double tap gives ONE;
//      Bob sees "Kudos from Alice"; undo removes it; giving again restores it.
//   2. Alice starts a friend quest (3 workouts together); both bars move;
//      forged progress shows a Claim button but the server pays nothing;
//      once the real workouts meet the goal each claims and is paid exactly once.
//
// CONTROLS (each must be able to FAIL): before any tap Bob's workout has 0
// kudos and Bob sees "No kudos yet"; a quest short of its goal shows no Claim;
// forged progress pays nothing; a stranger (Eve) sees no kudos button at all.

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { warmPage } from './vite-warm.mjs';
import admin from 'firebase-admin';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const check = (n, c, d = '') => {
  if (c) { pass++; console.log(`  ${C.g}PASS${C.x} ${n}${d ? ` ${C.d}(${d})${C.x}` : ''}`); }
  else { fail++; console.log(`  ${C.r}FAIL${C.x} ${n}${d ? ` ${C.d}- ${d}${C.x}` : ''}`); }
};
const section = (t) => console.log(`\n${C.b}${t}${C.x}`);
// emulators:exec does not always pass the script's stderr through: say why a run died on stdout.
const died = (e) => { console.log(`  ${C.r}ABORT${C.x} ${e?.stack || e}`); process.exit(1); };
process.on('unhandledRejection', died);
process.on('uncaughtException', died);

// ── 0. The client copy of the quest rules is the server's, byte for byte ─────
section('Shared quest rules (client copy == server copy)');
const body = (p) => { const s = readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n'); return s.slice(s.indexOf('*/') + 2); };
const srvCore = body('../functions/src/friendQuestCore.ts');
const cliCore = body('../src/lib/friendQuestUtils.ts');
check('src/lib/friendQuestUtils.ts matches functions/src/friendQuestCore.ts below the header', srvCore === cliCore);
check('CONTROL: the comparison sees a one-character drift', srvCore !== cliCore.replace('FRIEND_QUEST_XP = 50', 'FRIEND_QUEST_XP = 51'));

const cfg = JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
const BASE = 'http://127.0.0.1:3000';
const PASSWORD = 'social-password-123';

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
const finish = (code) => { shutdown(); process.exit(code); };

const signUp = async (tag) => {
  const email = `${tag}-${Date.now()}@social.test`;
  const r = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${cfg.apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  }).then((x) => x.json());
  if (!r.localId) { console.error('Could not create an emulator user:', JSON.stringify(r)); process.exit(1); }
  return { uid: r.localId, email };
};
const alice = await signUp('alice');
const bob = await signUp('bob');
const eve = await signUp('eve');

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
admin.initializeApp({ projectId: cfg.projectId });
const db = getFirestore(admin.app(), cfg.firestoreDatabaseId);
const now = Timestamp.now();
const seedUser = (u, name) => db.doc(`users/${u.uid}`).set({
  uid: u.uid, displayName: name, photoURL: '', subscriptionType: 'free', trialStartedAt: now,
  age: 30, weight: 70, height: 175, goal: 'fat_loss', healthConditions: ['None'], dietaryPreferences: ['None'],
  streak: 1, currentStreak: 1, badges: ['pioneer'], points: 120, level: 2, tzOffsetHours: 8,
  createdAt: now, notificationsEnabled: false, activeChallenges: [],
});
await seedUser(alice, 'Alice');
await seedUser(bob, 'Bob');
await seedUser(eve, 'Eve');
const PAIR = alice.uid < bob.uid ? `${alice.uid}_${bob.uid}` : `${bob.uid}_${alice.uid}`;
const MEMBERS = [alice.uid, bob.uid].sort();
const workout = (id, uid, minutes = 30, atMs = Date.now() - 120_000) =>
  db.doc(`workouts/${id}`).set({ userId: uid, type: 'Strength', duration: minutes, caloriesBurned: 150, timestamp: Timestamp.fromMillis(atMs) });
const W_BOB = `spBob${Date.now()}`;
await workout(W_BOB, bob.uid, 32);
await workout(`spAlice${Date.now()}`, alice.uid, 25);
// The pair doc as the server leaves it after accepting the streak and checking Bob's workout
// (functions/src/friendWorkouts.ts; proven on the server side by test:friendquest).
await db.doc(`friendStreaks/${PAIR}`).set({
  members: MEMBERS, status: 'active', invitedBy: alice.uid, invitedAt: now, startedAt: now, updatedAt: now,
  cards: { [alice.uid]: { name: 'Alice', photoURL: '' }, [bob.uid]: { name: 'Bob', photoURL: '' } },
  count: 2, lastBothDay: null, todayDone: {}, recentDays: {},
  workouts: { [bob.uid]: [{ id: W_BOB, type: 'Strength', minutes: 32, at: Date.now() - 120_000 }] },
});

if (await fetch(BASE, { signal: AbortSignal.timeout(2000) }).then(() => true).catch(() => false)) {
  console.error(`Something is already serving ${BASE}. Close it and run again.`);
  process.exit(1);
}
server = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsx', 'server.ts'], {
  env: { ...process.env, VITE_USE_EMULATORS: 'true' }, stdio: 'ignore', shell: process.platform === 'win32',
});
let up = false;
for (let i = 0; i < 90 && !up; i++) {
  try { up = (await fetch(BASE, { signal: AbortSignal.timeout(3000) })).ok; } catch { /* not yet */ }
  if (!up) await new Promise((r) => setTimeout(r, 1000));
}
if (!up) { console.error('dev server never came up on', BASE); finish(1); }

const until = async (read, ms = 20000) => {
  const end = Date.now() + ms;
  let v;
  while (Date.now() < end) {
    v = await read();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 300));
  }
  return v;
};

const browser = await chromium.launch();
// the server answers with index.html long before the app's own files are ready (server.ts scans every .html first)
await warmPage(browser, BASE);
const errors = [];
const openAs = async (u, label) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
  await ctx.addInitScript(() => { try { localStorage.setItem('ff_stickers', 'off'); } catch { /* no storage */ } });
  await ctx.addInitScript(() => { try { const get = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).startsWith('ff_weekly_recap_') ? '1' : get.call(this, k); }; } catch { /* no storage */ } });
  await ctx.addInitScript(() => { new MutationObserver(() => { const b = document.querySelector('[data-testid="log-chest"] button.btn-slab, [data-testid="fitty-victory-cta"], [data-testid="grand-cta"]'); if (b && !b.dataset.ffAuto) { b.dataset.ffAuto = '1'; const go = () => { if (b.isConnected) { b.click(); setTimeout(go, 120); } }; go(); } }).observe(document, { childList: true, subtree: true }); });
  const page = await ctx.newPage();
  await page.addLocatorHandler(page.locator('[role="dialog"][aria-label^="Level"]'), async (d) => { await d.locator('button').first().click().catch(() => {}); });
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && /permission|insufficient/i.test(m.text())) errors.push(`${label} refused: ${m.text().slice(0, 300)}`); });
  await page.goto(BASE, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => typeof window.__e2eSignIn === 'function', { timeout: 45000 });
  const ok = await page.evaluate(async ([e, p]) => { try { await window.__e2eSignIn(e, p); return true; } catch (err) { return String(err); } }, [u.email, PASSWORD]);
  if (ok !== true) { console.error(`${label} could not sign in: ${ok}`); await browser.close(); finish(1); }
  await page.waitForTimeout(2500);
  await page.goto(BASE + '/community', { waitUntil: 'load', timeout: 60000 });
  return page;
};

console.log(`\n${C.b}-- Social proof: kudos + friend quests (two users, real rules, real functions) --${C.x}`);
const A = await openAs(alice, 'Alice');
const B = await openAs(bob, 'Bob');
const kudosDocs = async () => (await db.collection(`workouts/${W_BOB}/kudos`).get()).docs.map((d) => d.id);

// ── 1. Kudos ─────────────────────────────────────────────────────────────────
section('Kudos on a friend\'s workout');
const kBtn = A.locator(`[data-testid="kudos-${W_BOB}"]:visible`);
await kBtn.waitFor({ timeout: 30000 }).catch(() => {});
check('Alice sees Bob\'s workout with a kudos button', await kBtn.isVisible().catch(() => false));
await A.waitForFunction((id) => { const b = [...document.querySelectorAll(`[data-testid="kudos-${id}"]`)].find((x) => x.offsetWidth); return b && !b.disabled; }, W_BOB, { timeout: 20000 }).catch(() => {});
const bobLine = B.locator(`[data-testid="my-kudos-from-${W_BOB}"]:visible`);
await bobLine.waitFor({ timeout: 30000 }).catch(() => {});
check('CONTROL: before any tap, no kudos exist and Bob sees "No kudos yet"',
  (await kudosDocs()).length === 0 && (await bobLine.innerText().catch(() => '')) === 'No kudos yet',
  `docs ${(await kudosDocs()).length}, Bob sees "${await bobLine.innerText().catch(() => '?')}"`);

await kBtn.dblclick();
await until(async () => (await kudosDocs()).length > 0);
await A.waitForTimeout(2500); // let any second write land if there was one
const afterDouble = await kudosDocs();
check('a double tap gives exactly one kudos, written under Alice\'s id', afterDouble.length === 1 && afterDouble[0] === alice.uid, JSON.stringify(afterDouble));
const cnt = A.locator(`[data-testid="kudos-count-${W_BOB}"]:visible`);
check('Alice\'s button shows the count 1 and the given state', (await cnt.innerText()) === '1' && (await kBtn.getAttribute('data-given')) === '1', `count "${await cnt.innerText()}"`);
const seen = await until(async () => ((await bobLine.innerText().catch(() => '')) === 'Kudos from Alice') || null, 15000);
check('Bob (the owner) sees who gave it: "Kudos from Alice"', !!seen, `Bob sees "${await bobLine.innerText().catch(() => '?')}"`);

await kBtn.click();
const undone = await until(async () => (await kudosDocs()).length === 0 || null);
check('tapping again undoes it (no kudos doc left)', !!undone, JSON.stringify(await kudosDocs()));
const bobBack = await until(async () => ((await bobLine.innerText().catch(() => '')) === 'No kudos yet') || null, 15000);
check('...and Bob\'s line goes back to "No kudos yet"', !!bobBack);
await A.waitForFunction((id) => { const b = [...document.querySelectorAll(`[data-testid="kudos-${id}"]`)].find((x) => x.offsetWidth); return b && !b.disabled; }, W_BOB, { timeout: 10000 }).catch(() => {});
await kBtn.click();
const regiven = await until(async () => (await kudosDocs()).length === 1 || null);
check('giving it again works (one kudos)', !!regiven);

const E = await openAs(eve, 'Eve');
await E.waitForTimeout(4000);
check('CONTROL: Eve (no friend streak with Bob) gets no kudos button and no friend section',
  (await E.locator(`[data-testid="kudos-${W_BOB}"]:visible`).count()) === 0 && (await E.locator('[data-testid="friend-social"]:visible').count()) === 0);
await E.context().close();

// ── 2. Friend quest ─────────────────────────────────────────────────────────
section('Friend quest: one shared weekly goal');
const newQ = A.locator(`[data-testid="quest-new-${bob.uid}"]:visible`);
await newQ.waitFor({ timeout: 20000 }).catch(() => {});
check('Alice can start a quest with Bob ("Start quest")', await newQ.isVisible().catch(() => false));
await newQ.click();
await A.locator('[data-testid="quest-goal-3"]:visible').click();
await A.locator('[data-testid="quest-start"]:visible').click();
const quests = async () => (await db.collection('friendQuests').where('pairId', '==', PAIR).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const q = await until(async () => (await quests())[0] || null);
check('the quest is written: workouts, goal 3, this week, Alice\'s own progress 1',
  !!q && q.metric === 'workouts' && q.goal === 3 && q.progress?.[alice.uid] === 1 && q.id === `${q.weekKey}_${PAIR}`,
  q ? JSON.stringify({ id: q.id, metric: q.metric, goal: q.goal, progress: q.progress }) : 'none');
const QID = q?.id;
const bobProg = await until(async () => ((await db.doc(`friendQuests/${QID}`).get()).data()?.progress?.[bob.uid] === 1) || null);
check('Bob\'s app reports his own progress (1) on its own', !!bobProg);
const lineA = A.locator(`[data-testid="quest-line-${bob.uid}"]:visible`);
const lineB = B.locator(`[data-testid="quest-line-${alice.uid}"]:visible`);
await until(async () => (await lineA.innerText().catch(() => '')).startsWith('2/3') || null, 15000);
check('both see the shared bar at 2/3', (await lineA.innerText().catch(() => '')).startsWith('2/3') && (await lineB.innerText().catch(() => '')).startsWith('2/3'),
  `Alice "${await lineA.innerText().catch(() => '?')}", Bob "${await lineB.innerText().catch(() => '?')}"`);
check('CONTROL: short of the goal, neither sees a Claim button',
  (await A.locator(`[data-testid="quest-claim-${bob.uid}"]:visible`).count()) === 0 && (await B.locator(`[data-testid="quest-claim-${alice.uid}"]:visible`).count()) === 0);

const pts = async (u) => Number((await db.doc(`users/${u.uid}`).get()).data()?.points) || 0;
const ledger = async (u) => (await db.doc(`users/${u.uid}/xp_awards/friendquest_${QID}`).get()).exists;
const a0 = await pts(alice), b0 = await pts(bob);

// A hostile Bob may write any number up to the rules' bound for himself. The button may believe it; the server must not.
await db.doc(`friendQuests/${QID}`).update({ [`progress.${bob.uid}`]: 40 });
const claimA = A.locator(`[data-testid="quest-claim-${bob.uid}"]:visible`);
await claimA.waitFor({ timeout: 15000 }).catch(() => {});
const tapErr = (what) => (e) => console.log(`    ${what}: ${String(e.message).split('\n').slice(0, 12).join(' | ')}`);
await claimA.click({ timeout: 15000 }).catch(tapErr('forged claim tap'));
// The server must have been ASKED and said no: its 'not there yet' answer is on screen. The first call of the run also boots the functions worker (over 10 s on 2026-12-23).
const refused = await A.getByText(/Not there yet: 2\/3 counted/).first().waitFor({ timeout: 60000 }).then(() => true).catch(() => false);
check('CONTROL: forged progress (Bob 40) shows Claim; the server recounts (2/3) and pays nothing', refused && (await pts(alice)) === a0 && !(await ledger(alice)), `server answer on screen ${refused}, points ${a0} -> ${await pts(alice)}`);
await A.waitForTimeout(4500); // the toast leaves
await db.doc(`friendQuests/${QID}`).update({ [`progress.${bob.uid}`]: 1 });

// Bob really trains: a second workout this week. His app reports it when he comes back to it.
await workout(`spBob2${Date.now()}`, bob.uid, 40, Date.now() - 30_000);
await B.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const at3 = await until(async () => ((await db.doc(`friendQuests/${QID}`).get()).data()?.progress?.[bob.uid] === 2) || null);
check('after his real workout Bob\'s progress is 2 (3/3 together)', !!at3);

await claimA.waitFor({ timeout: 15000 }).catch(() => {});
await claimA.click({ timeout: 15000 }).catch(tapErr('claim tap'));
const paidA = await until(async () => (await ledger(alice)) || null);
check('Alice claims: paid once (+50, one ledger entry)', !!paidA && (await pts(alice)) === a0 + 50, `points ${a0} -> ${await pts(alice)}`);
const claimedA = await until(async () => (await A.locator(`[data-testid="quest-claimed-${bob.uid}"]:visible`).count()) > 0 || null, 15000);
check('Alice\'s row now reads "+50 claimed" (no second Claim button)', !!claimedA && (await A.locator(`[data-testid="quest-claim-${bob.uid}"]:visible`).count()) === 0);

const claimB = B.locator(`[data-testid="quest-claim-${alice.uid}"]:visible`);
await claimB.waitFor({ timeout: 15000 }).catch(() => {});
await claimB.dblclick({ timeout: 15000 }).catch(tapErr('claim double tap'));
await until(async () => (await ledger(bob)) || null);
await B.waitForTimeout(3000);
check('Bob double-taps Claim: paid exactly once (+50)', (await pts(bob)) === b0 + 50, `points ${b0} -> ${await pts(bob)}`);
check('Alice was not paid a second time by Bob\'s claim', (await pts(alice)) === a0 + 50);
const finalQ = (await db.doc(`friendQuests/${QID}`).get()).data();
check('the quest records both claims (server-written)', finalQ.claimed?.[alice.uid] === true && finalQ.claimed?.[bob.uid] === true, JSON.stringify(finalQ.claimed));

section('Page health');
check('no page errors and no refused reads/writes in either browser', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
console.log(`\n${pass}/${pass + fail} passed`);
finish(fail ? 1 : 0);
