// users/{uid}.notifPrefs: the per-type push opt-outs written by Settings.
// Run inside the emulator:  npm run test:rules:notifprefs
//
// The owner may write the four known keys as booleans (dot-path, as the app
// does, and as a whole map); anything else, and anyone else, is refused.
// CONTROLS re-run the key cases against the rules with the change taken out:
//   A. 'notifPrefs' removed from the update allowlist  -> the owner's toggle must be DENIED
//   B. the shape check removed                          -> a non-bool value must be ALLOWED
// so each check is shown able to fail.

import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';

const stripDrive = (p) => p.replace(/^\/([A-Za-z]:)/, '$1');
const ROOT = stripDrive(new URL('../', import.meta.url).pathname);
const RULES = readFileSync(ROOT + 'firestore.rules', 'utf8');

const UID = 'notifOwner01';
const OTHER = 'notifOther02';
const C = { g: '\x1b[32m', r: '\x1b[31m', b: '\x1b[1m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log(`  ${C.g}PASS${C.x} ${name}`); }
  else { fail++; console.log(`  ${C.r}FAIL${C.x} ${name} ${detail}`); }
};

const env = async (projectId, rules) => {
  const e = await initializeTestEnvironment({
    projectId,
    firestore: { rules, host: '127.0.0.1', port: 8080 },
  });
  await e.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users', UID), {
      uid: UID, displayName: 'Owner', photoURL: '', subscriptionType: 'free',
      notificationsEnabled: true, streak: 0,
    });
  });
  return e;
};
const attempt = async (fn) => { try { await fn(); return 'ALLOWED'; } catch (e) { return `DENIED (${e.code || e.message})`; } };
const ownerToggle = (db) => updateDoc(doc(db, 'users', UID), { 'notifPrefs.streak': false, updatedAt: serverTimestamp() });
const ownerBadValue = (db) => updateDoc(doc(db, 'users', UID), { 'notifPrefs.meals': 'no' });

console.log(`\n${C.b}── notifPrefs rules (real firestore.rules) ──${C.x}`);
const real = await env('notifprefs-real', RULES);
const own = real.authenticatedContext(UID).firestore();
const other = real.authenticatedContext(OTHER).firestore();

let r = await attempt(() => ownerToggle(own));
check(`owner turns one type off (dot-path, like Settings): ${r}`, r === 'ALLOWED');
r = await attempt(() => updateDoc(doc(own, 'users', UID), { notifPrefs: { streak: true, meals: false, comeback: true, social: false } }));
check(`owner writes the whole map of four booleans: ${r}`, r === 'ALLOWED');
r = await attempt(() => ownerBadValue(own));
check(`owner writes a non-boolean value: ${r}`, r.startsWith('DENIED'));
r = await attempt(() => updateDoc(doc(own, 'users', UID), { 'notifPrefs.marketing': true }));
check(`owner adds an unknown type: ${r}`, r.startsWith('DENIED'));
r = await attempt(() => updateDoc(doc(own, 'users', UID), { notifPrefs: 'off' }));
check(`owner writes notifPrefs as a string: ${r}`, r.startsWith('DENIED'));
r = await attempt(() => updateDoc(doc(other, 'users', UID), { 'notifPrefs.social': false }));
check(`another user writes the owner's notifPrefs: ${r}`, r.startsWith('DENIED'));
await real.cleanup();

console.log(`\n${C.b}── CONTROL A: 'notifPrefs' taken out of the update allowlist ──${C.x}`);
const noAllow = RULES.replace("          'notifPrefs',\n", '').replace("          'notifPrefs',\r\n", '');
check('control rules really differ from the real ones', noAllow !== RULES);
const envA = await env('notifprefs-ctrl-a', noAllow);
r = await attempt(() => ownerToggle(envA.authenticatedContext(UID).firestore()));
check(`without the allowlist entry the owner's toggle is refused: ${r}`, r.startsWith('DENIED'));
await envA.cleanup();

console.log(`\n${C.b}── CONTROL B: shape check removed ──${C.x}`);
const noShape = RULES.replace('isValidNotifPrefs(incoming().notifPrefs)', 'true');
check('control rules really differ from the real ones', noShape !== RULES);
const envB = await env('notifprefs-ctrl-b', noShape);
r = await attempt(() => ownerBadValue(envB.authenticatedContext(UID).firestore()));
check(`without the shape check a non-boolean gets through: ${r}`, r === 'ALLOWED');
await envB.cleanup();

console.log(`\n${fail ? C.r : C.g}${C.b}${pass}/${pass + fail} passed${C.x}\n`);
process.exit(fail ? 1 : 0);
