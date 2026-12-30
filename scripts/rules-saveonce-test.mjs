// Sent twice, saved once: the shape src/services/dataService.ts writes, against the real rules in the emulator.
//   npm run test:rules:saveonce
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { addDoc, collection, deleteDoc, deleteField, doc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

const stripDrive = (p) => p.replace(/^\/([A-Za-z]:)/, '$1');
const ROOT = stripDrive(new URL('../', import.meta.url).pathname);
const A = 'alice'; const B = 'bob';
let pass = 0, fail = 0;
const check = async (name, p) => {
  try { const v = await p; if (v === false) throw new Error('not so'); pass++; console.log(`  PASS ${name}`); }
  catch (e) { fail++; console.log(`  FAIL ${name} - ${String(e.message).slice(0, 140)}`); }
};
const env = await initializeTestEnvironment({ projectId: 'fitflow-rules-test', firestore: { rules: readFileSync(ROOT + 'firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
await env.clearFirestore();
const a = env.authenticatedContext(A).firestore(); const b = env.authenticatedContext(B).firestore();
const at = new Date(Date.now() - 3_600_000);
const meal = { name: 'rice', calories: 260, protein: 5, carbs: 56, fats: 1, mealType: 'snack', userId: A, timestamp: at };
const workout = { type: 'Push', duration: 30, caloriesBurned: 200, exerciseLogs: [], notes: '', userId: A, timestamp: at };
const count = async (kind) => (await getDocs(query(collection(a, kind), where('userId', '==', A)))).size;

await check('a meal is saved', assertSucceeds(setDoc(doc(a, 'meals', 'm1'), meal)));
await check('sent again with the same id and date: allowed', assertSucceeds(setDoc(doc(a, 'meals', 'm1'), meal)));
await check('...and there is one meal', (await count('meals')) === 1);
await check('a workout sent twice: allowed, one workout', (async () => { await setDoc(doc(a, 'workouts', 'w1'), workout); await setDoc(doc(a, 'workouts', 'w1'), workout); return (await count('workouts')) === 1; })());
await check('edited, then sent again with the edit: allowed', (async () => { await updateDoc(doc(a, 'meals', 'm1'), { calories: 300 }); await setDoc(doc(a, 'meals', 'm1'), { ...meal, calories: 300 }); return true; })());
await check("CONTROL: a resend dated 'now' is refused", assertFails(setDoc(doc(a, 'meals', 'm1'), { ...meal, timestamp: serverTimestamp() })));
await check('CONTROL: the old way (no id of its own), sent twice, is two meals', (async () => { await deleteDoc(doc(a, 'meals', 'm1')); await addDoc(collection(a, 'meals'), meal); await addDoc(collection(a, 'meals'), meal); return (await count('meals')) === 2; })());
await check("CONTROL: another account cannot send Alice's meal", assertFails(setDoc(doc(b, 'meals', 'm9'), meal)));
await check('CONTROL: a 101-letter name is refused (why the app cuts it)', assertFails(setDoc(doc(a, 'meals', 'm8'), { ...meal, name: 'x'.repeat(101) })));
await check('mood and sleep in one write: allowed', (async () => {
  const w = writeBatch(a);
  w.set(doc(collection(a, 'wellness_logs')), { userId: A, mood: 'Good', stressLevel: 3, timestamp: serverTimestamp() });
  w.set(doc(collection(a, 'sleep_logs')), { userId: A, hours: 8, quality: 4, timestamp: serverTimestamp() });
  await w.commit(); return true;
})());
await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'users', A), { displayName: 'Alice', photoURL: '', subscriptionType: 'free', fcmToken: 'tok', email: 'a@example.test' }));
await check('signing out may remove the push token', assertSucceeds(updateDoc(doc(a, 'users', A), { fcmToken: deleteField() })));
await check('body fat and muscle mass may be stored on the profile', assertSucceeds(updateDoc(doc(a, 'users', A), { latestBodyFat: 18.5, latestMuscleMass: 35 })));
await check("CONTROL: not on someone else's", assertFails(updateDoc(doc(b, 'users', A), { latestBodyFat: 18.5 })));
await env.cleanup();
console.log(`Result: ${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
