// Live rules test for Weekly leagues — run inside the emulator:
//   npm run test:rules:leagues
//
//   ATTACK  something a hostile client tries; must be refused
//   WORKS   something the app does; must succeed
//
// Needs the league block from docs/leagues-rules-snippet.md in firestore.rules.
// Control: CONTROL=open swaps in a naive "any signed-in user may read and
// write league data" version; every ATTACK must then get through, which shows
// each one depends on the league rules and not on something else.

import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection } from 'firebase/firestore';

const stripDrive = (p) => p.replace(/^\/([A-Za-z]:)/, '$1');
const ROOT = stripDrive(new URL('../', import.meta.url).pathname);
const CONTROL = process.env.CONTROL || '';
let rules = readFileSync(process.env.RULES_FILE || ROOT + 'firestore.rules', 'utf8').replace(/\r\n/g, '\n');
if (!rules.includes('match /league_groups/{groupId}')) {
  console.error('firestore.rules has no league block yet: apply docs/leagues-rules-snippet.md first');
  process.exit(2);
}
if (CONTROL === 'open') {
  const start = rules.indexOf('    // Weekly leagues');
  const end = rules.indexOf('// end weekly leagues');
  if (start < 0 || end < 0) { console.error('control patch did not apply'); process.exit(2); }
  rules = rules.slice(0, start) +
    '    match /league_groups/{g} { allow read, write: if isSignedIn(); match /members/{m} { allow read, write: if isSignedIn(); } }\n' +
    '    match /league_status/{u} { allow read, write: if isSignedIn(); }\n' +
    '    match /league_cursor/{c} { allow read, write: if isSignedIn(); }\n' +
    rules.slice(end + '// end weekly leagues'.length);
}

const ALICE = 'alice_lg_00000000000000001'; // in group G1
const BOB = 'bob_lg_000000000000000002';     // in group G1
const EVE = 'eve_lg_000000000000000003';     // in group G2 (another group)
const C = { g: '\x1b[32m', r: '\x1b[31m', b: '\x1b[1m', d: '\x1b[2m', x: '\x1b[0m' };

const results = [];
const run = async (kind, name, p) => {
  let ok = true, msg = '';
  try { await p; } catch (e) { ok = false; msg = String(e?.message || e).slice(0, 110); }
  results.push({ kind, name, ok });
  console.log(`  ${ok ? C.g + 'PASS' : C.r + 'FAIL'}${C.x} ${C.d}${kind.padEnd(6)}${C.x} ${name}${ok ? '' : `  ${C.d}— ${msg}${C.x}`}`);
};
const attack = (name, p) => run('ATTACK', name, assertFails(p));
const works = (name, p) => run('WORKS', name, assertSucceeds(p));
const section = (t) => console.log(`\n${C.b}${t}${C.x}`);

const testEnv = await initializeTestEnvironment({
  projectId: 'fitflow-rules-test',
  firestore: { rules, host: '127.0.0.1', port: 8080 },
});
await testEnv.clearFirestore();

const WK = '2026-12-14';
const G1 = `${WK}_gold_0`;
const G2 = `${WK}_gold_1`;
await testEnv.withSecurityRulesDisabled(async (ctx) => {
  const adb = ctx.firestore();
  await setDoc(doc(adb, 'league_groups', G1), { week: WK, division: 'gold', index: 0, size: 2, settled: false });
  await setDoc(doc(adb, 'league_groups', G2), { week: WK, division: 'gold', index: 1, size: 1, settled: false });
  for (const [g, u, p] of [[G1, ALICE, 120], [G1, BOB, 300], [G2, EVE, 50]]) {
    await setDoc(doc(adb, `league_groups/${g}/members`, u), { uid: u, name: u.slice(0, 5), photoURL: '', points: p, reachedAt: 1, joinedAt: 1 });
  }
  for (const [u, g] of [[ALICE, G1], [BOB, G1], [EVE, G2]]) {
    await setDoc(doc(adb, 'league_status', u), { division: 'gold', week: WK, groupId: g });
  }
  await setDoc(doc(adb, 'league_cursor', `${WK}_gold`), { index: 1, count: 1 });
});

const alice = testEnv.authenticatedContext(ALICE).firestore();
const eve = testEnv.authenticatedContext(EVE).firestore();
const anon = testEnv.unauthenticatedContext().firestore();

console.log(`\n${C.b}── Rules: weekly leagues ${CONTROL ? `(CONTROL: ${CONTROL})` : ''} ──${C.x}`);

section('Reading');
await works('a member reads her own group', getDoc(doc(alice, 'league_groups', G1)));
await works('a member lists her group\'s standings', getDocs(collection(alice, `league_groups/${G1}/members`)));
await works('a member reads her own league status', getDoc(doc(alice, 'league_status', ALICE)));
await attack('cannot read another group\'s standings', getDocs(collection(alice, `league_groups/${G2}/members`)));
await attack('cannot read another group\'s doc', getDoc(doc(alice, 'league_groups', G2)));
await attack('cannot read someone else\'s league status', getDoc(doc(alice, 'league_status', EVE)));
await attack('cannot list every group', getDocs(collection(alice, 'league_groups')));
await attack('cannot list every status', getDocs(collection(alice, 'league_status')));
await attack('cannot read the seat cursor', getDoc(doc(alice, 'league_cursor', `${WK}_gold`)));
await attack('signed out: cannot read a group', getDocs(collection(anon, `league_groups/${G1}/members`)));

section('Writing (server only)');
await attack('cannot raise her own points', updateDoc(doc(alice, `league_groups/${G1}/members`, ALICE), { points: 999999 }));
await attack('cannot lower a rival\'s points', updateDoc(doc(alice, `league_groups/${G1}/members`, BOB), { points: 0 }));
await attack('cannot delete a rival from the group', deleteDoc(doc(alice, `league_groups/${G1}/members`, BOB)));
await attack('cannot add herself to another group', setDoc(doc(eve, `league_groups/${G1}/members`, EVE), { uid: EVE, name: 'eve', photoURL: '', points: 1, reachedAt: 1, joinedAt: 1 }));
await attack('cannot mark a group settled', updateDoc(doc(alice, 'league_groups', G1), { settled: true }));
await attack('cannot create a group', setDoc(doc(alice, 'league_groups', `${WK}_apex_0`), { week: WK, division: 'apex', index: 0, size: 1, settled: false }));
await attack('cannot promote herself to Apex', updateDoc(doc(alice, 'league_status', ALICE), { division: 'apex' }));
await attack('cannot plant a "promoted" result', setDoc(doc(alice, 'league_status', ALICE), { division: 'apex', lastResult: { outcome: 'promoted' } }, { merge: true }));
await attack('cannot delete her status (to reset to a fresh group)', deleteDoc(doc(alice, 'league_status', ALICE)));
await attack('cannot move the seat cursor', setDoc(doc(alice, 'league_cursor', `${WK}_gold`), { index: 0, count: 0 }));

await testEnv.cleanup();

const attacks = results.filter((r) => r.kind === 'ATTACK');
console.log('');
if (CONTROL) {
  const blind = attacks.filter((r) => r.ok);
  console.log(`${C.b}Control: ${attacks.length - blind.length}/${attacks.length} attacks get through on the weakened rules${C.x}`);
  for (const r of blind) console.log(`  ${C.d}•${C.x} ${r.name}`);
  // The signed-out read stays refused in the control too (isSignedIn()).
  const leagueBlind = blind.filter((r) => !/signed out/.test(r.name));
  if (leagueBlind.length) { console.log(`${C.r}${C.b}${leagueBlind.length} league checks prove nothing${C.x}`); process.exit(1); }
  console.log(`${C.g}${C.b}Every league check detects the weakened rules${C.x}\n`);
  process.exit(0);
}
const total = results.length, ok = results.filter((r) => r.ok).length;
console.log(`${C.b}Result: ${ok === total ? C.g : C.r}${ok}/${total}${C.x}${C.b} checks passed${C.x}  ${C.d}(attacks refused ${attacks.filter((r) => r.ok).length}/${attacks.length})${C.x}`);
if (ok === total) console.log(`${C.g}${C.b}100% success, zero errors${C.x}\n`);
else { console.log(`${C.r}${C.b}${total - ok} FAILED${C.x}\n`); process.exit(1); }
