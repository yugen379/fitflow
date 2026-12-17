// Live rules test for KUDOS and FRIEND QUESTS. Run inside the emulator:
//   npm run test:rules:social
//
//   ATTACK  something a hostile client tries; must be refused
//   WORKS   something the app does; must succeed
//
// Controls (each must make this script FAIL, proving the checks bite on a
// specific rule line and not on the default deny):
//   CONTROL=open      kudos + quests opened to everyone          -> every ATTACK goes through
//   CONTROL=friend    "is an active friend" weakened to signed-in -> stranger kudos/quest attacks go through
//   CONTROL=pending   the status == 'active' check dropped        -> a pending (not yet accepted) pair can act
//   CONTROL=progress  "only your own progress key" dropped        -> a member rewrites the friend's progress

import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection, query, where, serverTimestamp, Timestamp,
} from 'firebase/firestore';

const stripDrive = (p) => p.replace(/^\/([A-Za-z]:)/, '$1');
const ROOT = stripDrive(new URL('../', import.meta.url).pathname);
const CONTROL = process.env.CONTROL || '';
let rules = readFileSync(ROOT + 'firestore.rules', 'utf8').replace(/\r\n/g, '\n');
const patch = (from, to) => {
  if (!rules.includes(from)) { console.error(`control patch did not apply: ${from.slice(0, 80)}`); process.exit(2); }
  rules = rules.replace(from, to);
};
if (CONTROL === 'open') {
  const a = rules.indexOf('    match /workouts/{workoutId}/kudos/{giverUid} {');
  const b = rules.indexOf('    // ── end friend social');
  if (a < 0 || b < 0) { console.error('control patch did not apply'); process.exit(2); }
  rules = rules.slice(0, a) +
    '    match /workouts/{workoutId}/kudos/{giverUid} { allow read, write: if true; }\n' +
    '    match /friendQuests/{questId} { allow read, write: if true; }\n' + rules.slice(b);
} else if (CONTROL === 'friend') {
  patch("exists(pairPath) && get(pairPath).data.status == 'active';", 'true;');
} else if (CONTROL === 'pending') {
  patch("exists(pairPath) && get(pairPath).data.status == 'active';", 'exists(pairPath);');
} else if (CONTROL === 'progress') {
  patch('incoming().progress.diff(existing().progress).affectedKeys().hasOnly([request.auth.uid]) &&\n', '');
}
if (CONTROL) console.log(`CONTROL=${CONTROL}: this run is expected to FAIL`);

const A = 'alice_so_00000000000000001';
const B = 'bob_so_000000000000000002';
const C2 = 'carol_so_0000000000000003'; // pending pair with Alice
const E = 'eve_so_000000000000000004';  // stranger
const sortedPair = (x, y) => (x < y ? `${x}_${y}` : `${y}_${x}`);
const PAIR_AB = sortedPair(A, B);
const PAIR_AC = sortedPair(A, C2);
const MEMBERS_AB = [A, B].sort();

const Cc = { g: '\x1b[32m', r: '\x1b[31m', b: '\x1b[1m', d: '\x1b[2m', x: '\x1b[0m' };
const results = [];
const run = async (kind, name, p) => {
  let ok = true, msg = '';
  try { await p; } catch (e) { ok = false; msg = String(e?.message || e).slice(0, 110); }
  results.push({ kind, name, ok });
  console.log(`  ${ok ? Cc.g + 'PASS' : Cc.r + 'FAIL'}${Cc.x} ${Cc.d}${kind.padEnd(6)}${Cc.x} ${name}${ok ? '' : `  ${Cc.d}- ${msg}${Cc.x}`}`);
};
const attack = (name, p) => run('ATTACK', name, assertFails(p));
const works = (name, p) => run('WORKS', name, assertSucceeds(p));
const section = (t) => console.log(`\n${Cc.b}${t}${Cc.x}`);

const mondayOf = (d) => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
};
const WK = mondayOf(new Date());
const OLD_WK = mondayOf(new Date(Date.now() - 14 * 86400000));
const NEXT_WK = mondayOf(new Date(Date.now() + 7 * 86400000));
const NOT_MONDAY = (() => { const [y, m, d] = WK.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + 2)).toISOString().slice(0, 10); })();

const testEnv = await initializeTestEnvironment({
  projectId: 'fitflow-rules-test',
  firestore: { rules, host: '127.0.0.1', port: 8080 },
});
await testEnv.clearFirestore();

const now = Timestamp.now();
await testEnv.withSecurityRulesDisabled(async (ctx) => {
  const adb = ctx.firestore();
  const card = (name) => ({ name, photoURL: '' });
  await setDoc(doc(adb, 'friendStreaks', PAIR_AB), {
    members: MEMBERS_AB, status: 'active', invitedBy: A, cards: { [A]: card('Alice'), [B]: card('Bob') },
    count: 3, lastBothDay: null, todayDone: {}, recentDays: {},
  });
  await setDoc(doc(adb, 'friendStreaks', PAIR_AC), {
    members: [A, C2].sort(), status: 'pending', invitedBy: C2, cards: {}, count: 0, lastBothDay: null, todayDone: {}, recentDays: {},
  });
  const w = (userId) => ({ userId, type: 'Strength', duration: 30, caloriesBurned: 200, timestamp: now });
  await setDoc(doc(adb, 'workouts', 'wA'), w(A));
  await setDoc(doc(adb, 'workouts', 'wB'), w(B));
  await setDoc(doc(adb, 'workouts', 'wE'), w(E));
  // A quest from two weeks ago: its week is over, nobody may move it now.
  await setDoc(doc(adb, 'friendQuests', `${OLD_WK}_${PAIR_AB}`), {
    members: MEMBERS_AB, pairId: PAIR_AB, weekKey: OLD_WK, metric: 'workouts', goal: 3,
    createdBy: A, createdAt: now, progress: { [A]: 1 },
  });
});

const as = (uid) => testEnv.authenticatedContext(uid).firestore();
const anon = testEnv.unauthenticatedContext().firestore();
const kudosRef = (db, w, giver) => doc(db, 'workouts', w, 'kudos', giver);
const kudos = (giver) => ({ uid: giver, at: serverTimestamp() });

console.log(`\n${Cc.b}-- Kudos + friend quest rules (live emulator) --${Cc.x}`);

section('Kudos');
await works('a friend gives kudos on a friend\'s workout', setDoc(kudosRef(as(A), 'wB', A), kudos(A)));
await attack('a second kudos by the same friend on the same workout (one per user)', setDoc(kudosRef(as(A), 'wB', A), kudos(A)));
await attack('kudos written under someone else\'s id', setDoc(kudosRef(as(A), 'wB', E), kudos(E)));
await attack('the owner gives their own workout kudos', setDoc(kudosRef(as(B), 'wB', B), kudos(B)));
await attack('a stranger (no friend streak) gives kudos', setDoc(kudosRef(as(E), 'wB', E), kudos(E)));
await attack('a pending (not accepted) friend gives kudos', setDoc(kudosRef(as(C2), 'wA', C2), kudos(C2)));
await attack('kudos carrying an extra field', setDoc(kudosRef(as(B), 'wA', B), { ...kudos(B), count: 99 }));
await attack('kudos with a forged time', setDoc(kudosRef(as(B), 'wA', B), { uid: B, at: Timestamp.fromMillis(Date.now() - 86400000) }));
await attack('kudos on a workout that does not exist', setDoc(kudosRef(as(A), 'noSuchWorkout', A), kudos(A)));
await attack('signed out kudos', setDoc(kudosRef(anon, 'wB', A), kudos(A)));
await works('the workout\'s owner sees who gave kudos', getDocs(collection(as(B), 'workouts', 'wB', 'kudos')));
await works('a friend of the owner reads the kudos count', getDocs(collection(as(A), 'workouts', 'wB', 'kudos')));
await attack('a stranger reads the kudos', getDocs(collection(as(E), 'workouts', 'wB', 'kudos')));
await attack('a pending friend reads the kudos', getDocs(collection(as(C2), 'workouts', 'wA', 'kudos')));
await attack('the owner deletes a friend\'s kudos', deleteDoc(kudosRef(as(B), 'wB', A)));
await attack('a stranger deletes a friend\'s kudos', deleteDoc(kudosRef(as(E), 'wB', A)));
await works('the giver undoes their kudos', deleteDoc(kudosRef(as(A), 'wB', A)));
await works('and can give it again', setDoc(kudosRef(as(A), 'wB', A), kudos(A)));
await attack('a client writes the server-owned friend workouts on the pair doc', updateDoc(doc(as(A), 'friendStreaks', PAIR_AB), { [`workouts.${A}`]: [] }));

section('Friend quests');
const QID = `${WK}_${PAIR_AB}`;
const quest = (by, over = {}) => ({
  members: MEMBERS_AB, pairId: PAIR_AB, weekKey: WK, metric: 'workouts', goal: 5,
  createdBy: by, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), progress: { [by]: 1 }, ...over,
});
await attack('a stranger starts a quest for the pair', setDoc(doc(as(E), 'friendQuests', QID), quest(E)));
await attack('a quest under the wrong id', setDoc(doc(as(A), 'friendQuests', `${WK}_${PAIR_AB}x`), quest(A)));
await attack('a quest for a week that is over', setDoc(doc(as(A), 'friendQuests', `${mondayOf(new Date(Date.now() - 7 * 86400000))}_${PAIR_AB}`), quest(A, { weekKey: mondayOf(new Date(Date.now() - 7 * 86400000)) })));
await attack('a quest for next week', setDoc(doc(as(A), 'friendQuests', `${NEXT_WK}_${PAIR_AB}`), quest(A, { weekKey: NEXT_WK })));
await attack('a quest on a day that is not a Monday', setDoc(doc(as(A), 'friendQuests', `${NOT_MONDAY}_${PAIR_AB}`), quest(A, { weekKey: NOT_MONDAY })));
await attack('a goal below the floor (1 workout)', setDoc(doc(as(A), 'friendQuests', QID), quest(A, { goal: 1 })));
await attack('a goal above the cap (31 workouts)', setDoc(doc(as(A), 'friendQuests', QID), quest(A, { goal: 31 })));
await attack('an unknown metric', setDoc(doc(as(A), 'friendQuests', QID), quest(A, { metric: 'steps', goal: 5 })));
await attack('the starter fills in the friend\'s progress', setDoc(doc(as(A), 'friendQuests', QID), quest(A, { progress: { [A]: 1, [B]: 9 } })));
await attack('createdBy names the friend', setDoc(doc(as(A), 'friendQuests', QID), quest(A, { createdBy: B })));
await attack('a quest that arrives already claimed', setDoc(doc(as(A), 'friendQuests', QID), quest(A, { claimed: { [A]: true } })));
await attack('members out of order (a second id for the same pair)', setDoc(doc(as(A), 'friendQuests', QID), quest(A, { members: [...MEMBERS_AB].reverse() })));
await attack('a quest with a pending friend', setDoc(doc(as(A), 'friendQuests', `${WK}_${PAIR_AC}`), quest(A, { members: [A, C2].sort(), pairId: PAIR_AC })));
await works('a friend starts this week\'s quest', setDoc(doc(as(A), 'friendQuests', QID), quest(A)));
await attack('the other friend starts a second quest over it (one per pair per week)', setDoc(doc(as(B), 'friendQuests', QID), quest(B, { goal: 3 })));
await works('the friend reports their own progress', updateDoc(doc(as(B), 'friendQuests', QID), { [`progress.${B}`]: 2, updatedAt: serverTimestamp() }));
await attack('a member rewrites the friend\'s progress', updateDoc(doc(as(B), 'friendQuests', QID), { [`progress.${A}`]: 30, updatedAt: serverTimestamp() }));
await attack('a member changes the goal', updateDoc(doc(as(B), 'friendQuests', QID), { goal: 2, updatedAt: serverTimestamp() }));
await attack('a member marks the quest claimed', updateDoc(doc(as(B), 'friendQuests', QID), { [`claimed.${B}`]: true, updatedAt: serverTimestamp() }));
await attack('progress above the bound', updateDoc(doc(as(B), 'friendQuests', QID), { [`progress.${B}`]: 51, updatedAt: serverTimestamp() }));
await attack('negative progress', updateDoc(doc(as(B), 'friendQuests', QID), { [`progress.${B}`]: -1, updatedAt: serverTimestamp() }));
await attack('fractional progress', updateDoc(doc(as(B), 'friendQuests', QID), { [`progress.${B}`]: 2.5, updatedAt: serverTimestamp() }));
await attack('a stranger adds their own progress', updateDoc(doc(as(E), 'friendQuests', QID), { [`progress.${E}`]: 5, updatedAt: serverTimestamp() }));
await attack('progress on a quest whose week is over', updateDoc(doc(as(B), 'friendQuests', `${OLD_WK}_${PAIR_AB}`), { [`progress.${B}`]: 5, updatedAt: serverTimestamp() }));
await works('a member reads the quest', getDoc(doc(as(B), 'friendQuests', QID)));
await works('a member lists their quests', getDocs(query(collection(as(A), 'friendQuests'), where('members', 'array-contains', A))));
await attack('a stranger reads the quest', getDoc(doc(as(E), 'friendQuests', QID)));
await attack('a stranger lists every quest', getDocs(collection(as(E), 'friendQuests')));
await attack('a member deletes the quest', deleteDoc(doc(as(A), 'friendQuests', QID)));

await testEnv.cleanup();
const failed = results.filter((r) => !r.ok);
const attacks = results.filter((r) => r.kind === 'ATTACK');
console.log(`\n${results.length - failed.length}/${results.length} passed (${attacks.length} attacks, ${results.length - attacks.length} allowed paths)`);
process.exit(failed.length ? 1 : 0);
