// Server test for the friend quest reward (claimFriendQuest) and the friend
// workout note that kudos hang on (awardXp -> friendStreaks.workouts).
//
//   npm run test:friendquest
//
// Auth + Firestore + Functions emulators, the real functions/lib build, a demo
// project id. Users sign in through the Auth emulator and call the callable
// through the client SDK, as the app does; seed data goes in with the Admin SDK.
//
// What must hold:
//   - the reward is paid only when the pair's REAL workouts this week meet the
//     goal (the progress numbers clients write are never trusted);
//   - each member is paid once, however often (or however concurrently) they claim;
//   - only the quest's two members can claim.
// Control: run against a functions/lib/friendQuests.js with the ledger check or
// the recount removed (see the report) and the matching checks must FAIL.

import { createRequire } from 'node:module';
import { initializeApp as initClient } from 'firebase/app';
import {
  getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
} from 'firebase/auth';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';

const require = createRequire(new URL('../functions/package.json', import.meta.url));
const admin = require('firebase-admin');
const { getFirestore: getAdminDb } = require('firebase-admin/firestore');

const PROJECT = process.env.GCLOUD_PROJECT || 'demo-fitflow';
const DBID = 'ai-studio-0bcd2aaf-b5da-4706-b41f-bfc7daa1974e';
const C = { g: '\x1b[32m', r: '\x1b[31m', b: '\x1b[1m', d: '\x1b[2m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log(`  ${C.g}PASS${C.x} ${name}${detail ? `  ${C.d}${detail}${C.x}` : ''}`); }
  else { fail++; console.log(`  ${C.r}FAIL${C.x} ${name}${detail ? `  ${C.d}${detail}${C.x}` : ''}`); }
};
const section = (t) => console.log(`\n${C.b}${t}${C.x}`);

const adminApp = admin.initializeApp({ projectId: PROJECT });
const adb = getAdminDb(adminApp, DBID);
const ts = admin.firestore.Timestamp;

const clientApp = initClient({ apiKey: 'demo-key', projectId: PROJECT, authDomain: `${PROJECT}.firebaseapp.com` });
const auth = getAuth(clientApp);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
const fns = getFunctions(clientApp);
connectFunctionsEmulator(fns, '127.0.0.1', 5001);
const call = (name, data) => httpsCallable(fns, name)(data).then((r) => r.data);
const callErr = async (name, data) => {
  try { await call(name, data); return 'ok'; } catch (e) { return String(e?.code || e?.message || e); }
};

const PASSWORD = 'proof-pass-123';
const emails = {};
const newUser = async (tag) => {
  const email = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@proof.test`;
  const cred = await createUserWithEmailAndPassword(auth, email, PASSWORD);
  emails[cred.user.uid] = email;
  await adb.doc(`users/${cred.user.uid}`).set({
    uid: cred.user.uid, displayName: tag, photoURL: '', subscriptionType: 'free',
    streak: 0, points: 0, level: 1, badges: [], tzOffsetHours: 8, createdAt: ts.now(),
  });
  return cred.user.uid;
};
const signInAs = async (uid) => { await signOut(auth); await signInWithEmailAndPassword(auth, emails[uid], PASSWORD); };
const points = async (uid) => Number((await adb.doc(`users/${uid}`).get()).data()?.points) || 0;
const ledger = async (uid, qid) => (await adb.doc(`users/${uid}/xp_awards/friendquest_${qid}`).get()).exists;

const DAY = 86_400_000;
const mondayOf = (ms) => {
  const d = new Date(ms);
  const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
};
const WK = mondayOf(Date.now());
const WK_START = Date.parse(`${WK}T00:00:00Z`);

const A = await newUser('alice');
const B = await newUser('bob');
const E = await newUser('eve');
const PAIR = A < B ? `${A}_${B}` : `${B}_${A}`;
const MEMBERS = [A, B].sort();
await adb.doc(`friendStreaks/${PAIR}`).set({
  members: MEMBERS, status: 'active', invitedBy: A, cards: { [A]: { name: 'alice', photoURL: '' }, [B]: { name: 'bob', photoURL: '' } },
  count: 1, lastBothDay: null, todayDone: {}, recentDays: {},
});
const workout = (id, userId, atMs, duration = 30) =>
  adb.doc(`workouts/${id}`).set({ userId, type: 'Strength', duration, caloriesBurned: 100, timestamp: ts.fromMillis(atMs) });
const quest = (qid, over = {}) => adb.doc(`friendQuests/${qid}`).set({
  members: MEMBERS, pairId: PAIR, weekKey: WK, metric: 'workouts', goal: 3,
  createdBy: A, createdAt: ts.now(), progress: {}, ...over,
});

console.log(`\n${C.b}-- Friend quest reward (claimFriendQuest, live emulator) --${C.x}`);

section('1 - Paid only when the goal is really met');
const QID = `${WK}_${PAIR}`;
await quest(QID);
await workout('fqA1', A, Date.now() - 60_000);
await workout('fqB1', B, Date.now() - 60_000);
// Last week's workout must not count toward this week's quest.
await workout('fqBold', B, WK_START - 3_600_000);
await signInAs(A);
const r0 = await call('claimFriendQuest', { questId: QID });
check('CONTROL: 2 of 3 workouts this week -> nothing paid', r0.awarded === 0 && r0.notDone === true && r0.total === 2, JSON.stringify(r0));
// A client can write any progress it likes on the quest doc; the reward must not believe it.
await adb.doc(`friendQuests/${QID}`).update({ [`progress.${A}`]: 50, [`progress.${B}`]: 50 });
const rForged = await call('claimFriendQuest', { questId: QID });
check('forged progress (50 + 50 on the doc) still pays nothing: the server recounts', rForged.awarded === 0 && rForged.notDone === true && rForged.total === 2, JSON.stringify(rForged));
check('nothing was written to the ledger yet', !(await ledger(A, QID)));

section('2 - Each member paid once');
await workout('fqB2', B, Date.now() - 30_000);
const pA0 = await points(A);
const r1 = await call('claimFriendQuest', { questId: QID });
check('3 of 3 workouts together -> Alice is paid +50', r1.awarded === 50 && r1.total === 3, JSON.stringify(r1));
check('Alice\'s points rose by exactly 50', (await points(A)) === pA0 + 50, `${pA0} -> ${await points(A)}`);
check('one ledger entry friendquest_<questId> for Alice', await ledger(A, QID));
const r2 = await call('claimFriendQuest', { questId: QID });
check('Alice claims again -> duplicate, nothing paid', r2.awarded === 0 && r2.duplicate === true, JSON.stringify(r2));
check('Alice\'s points did not move on the second claim', (await points(A)) === pA0 + 50);
const qd = (await adb.doc(`friendQuests/${QID}`).get()).data();
check('the quest doc shows Alice claimed and Bob not yet', qd.claimed?.[A] === true && !qd.claimed?.[B], JSON.stringify(qd.claimed));

await signInAs(B);
const pB0 = await points(B);
const burst = await Promise.all([1, 2, 3, 4].map(() => call('claimFriendQuest', { questId: QID }).catch((e) => ({ err: String(e?.code) }))));
const paid = burst.reduce((s, r) => s + (Number(r.awarded) || 0), 0);
check('Bob claims 4 times at once -> paid exactly once (+50 in total)', paid === 50, JSON.stringify(burst));
check('Bob\'s points rose by exactly 50', (await points(B)) === pB0 + 50, `${pB0} -> ${await points(B)}`);

section('3 - Only the two members');
await signInAs(E);
const pE0 = await points(E);
check('a stranger cannot claim the pair\'s quest', (await callErr('claimFriendQuest', { questId: QID })) === 'functions/permission-denied');
check('the stranger got nothing', (await points(E)) === pE0 && !(await ledger(E, QID)));
check('a malformed quest id is refused', (await callErr('claimFriendQuest', { questId: '../users/x' })) === 'functions/invalid-argument');
check('a quest that does not exist is refused', (await callErr('claimFriendQuest', { questId: `${WK}_nobody_none` })) === 'functions/not-found');
await signOut(auth);
check('a signed-out caller cannot claim', (await callErr('claimFriendQuest', { questId: QID })) === 'functions/unauthenticated');

section('4 - Minutes quests and expiry');
// A minutes quest lives on another pair (one quest per pair per week).
const C2 = await newUser('carol');
await signInAs(A);
const PAIR2 = A < C2 ? `${A}_${C2}` : `${C2}_${A}`;
await adb.doc(`friendStreaks/${PAIR2}`).set({ members: [A, C2].sort(), status: 'active', invitedBy: A, cards: {}, count: 0, lastBothDay: null, todayDone: {}, recentDays: {} });
const Q2 = `${WK}_${PAIR2}`;
await adb.doc(`friendQuests/${Q2}`).set({ members: [A, C2].sort(), pairId: PAIR2, weekKey: WK, metric: 'minutes', goal: 120, createdBy: A, createdAt: ts.now(), progress: {} });
await workout('fqC1', C2, Date.now() - 20_000, 45);
// Alice's earlier 30-minute workout counts too: 30 + 45 = 75 < 120.
const m0 = await call('claimFriendQuest', { questId: Q2 });
check('CONTROL: 75 of 120 minutes -> nothing paid', m0.awarded === 0 && m0.notDone === true && m0.total === 75, JSON.stringify(m0));
await workout('fqC2', C2, Date.now() - 10_000, 50);
const m1 = await call('claimFriendQuest', { questId: Q2 });
check('125 of 120 minutes -> paid +50', m1.awarded === 50 && m1.total === 125, JSON.stringify(m1));
const OLD = mondayOf(Date.now() - 21 * DAY);
const Q3 = `${OLD}_${PAIR}`;
await quest(Q3, { weekKey: OLD, goal: 2 });
await workout('fqOld1', A, Date.parse(`${OLD}T10:00:00Z`));
await workout('fqOld2', B, Date.parse(`${OLD}T11:00:00Z`));
check('a quest whose week ended more than 2 days ago cannot be claimed', (await callErr('claimFriendQuest', { questId: Q3 })) === 'functions/failed-precondition');

section('5 - Friend workouts: what kudos hang on');
await signInAs(B);
await workout('fqB3', B, Date.now() - 5_000, 42);
const aw = await call('awardXp', { reason: 'workout', refId: 'fqB3' });
check('awardXp still pays the workout as before', aw.awarded > 0, JSON.stringify({ awarded: aw.awarded }));
const pairDoc = (await adb.doc(`friendStreaks/${PAIR}`).get()).data();
const listed = pairDoc.workouts?.[B] || [];
check('the checked workout now shows on the pair doc for Alice', listed[0]?.id === 'fqB3' && listed[0]?.minutes === 42, JSON.stringify(listed));
await workout('fqForged', A, Date.now() - 4_000);
check('CONTROL: awardXp on someone else\'s workout is refused', (await callErr('awardXp', { reason: 'workout', refId: 'fqForged' })) === 'functions/permission-denied');
const after = (await adb.doc(`friendStreaks/${PAIR}`).get()).data().workouts || {};
check('...and puts nothing on the pair doc', !JSON.stringify(after).includes('fqForged'));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
