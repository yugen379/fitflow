// A workout or meal done offline counts for the streak of the day it was done, not the day it was sent.
// The real dataService.ts and analyticsService.ts on a small in-memory Firestore.   npm run proof:offline
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
let pass = 0, fail = 0;
const check = (name, ok, detail) => { ok ? pass++ : fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` (${JSON.stringify(detail)})`}`); };
const DB = globalThis.__DB = new Map();
const FIRE = `const D = globalThis.__DB; let n = 0;
export const collection = (_d, c) => c; export const doc = (a, c, id) => (c === undefined ? { path: a + '/new' + (++n), id: 'new' + n } : { path: c + '/' + id, id });
export const setDoc = async (r, v, o) => { D.set(r.path, { ...(o?.merge ? D.get(r.path) : {}), ...v }); }; export const updateDoc = async (r, v) => { D.set(r.path, { ...D.get(r.path), ...v }); };
export const getDocs = async (q) => ({ docs: [...D].filter(([k]) => k.startsWith(q.c + '/')).map(([, v]) => ({ data: () => v })) });
export const query = (c) => ({ c }); export const where = () => 0; export const serverTimestamp = () => 'server';
const f = () => ({}); export { f as orderBy, f as limit, f as increment, f as writeBatch, f as addDoc, f as deleteDoc, f as getDoc, f as onSnapshot, f as startAfter, f as arrayUnion, f as arrayRemove }; export const Timestamp = {};`;
const ANY = `const a = async () => {}; export const db = {}; export const auth = {}; export const getLanguage = () => 'en'; export const maskBadWords = (s) => s; export const getFreezeDays = async () => [];
export const handleFirestoreError = (e) => { throw e; }; export const reportSwallowed = (w, e) => { throw new Error(w + ' ' + e); };
export { a as saveToCatalog, a as addToOfflineQueue, a as dropQueued, a as patchQueued, a as awardXp, a as setWinStats, a as maybeAskForReview, a as checkMacroBadge, a as checkWeeklyWorkoutBadge, a as checkSocialBadge, a as checkAndAwardBadge, a as checkStreakBadge, a as checkChallengeBadge, a as checkSleepBadge, a as checkWellnessBadge };`;
const REAL = /\/(loggedAt|retentionUtils|analyticsService)$/;
const load = async (cut) => {
  let hit = 0;
  const out = await build({
    entryPoints: ['src/services/dataService.ts'], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 's', setup(b) {
      b.onLoad({ filter: /services[\\/]dataService\.ts$/ }, (a) => { let t = readFileSync(a.path, 'utf8').replace(/\r\n/g, '\n'); if (cut) { hit = t.split(cut[0]).length - 1; t = t.replaceAll(...cut); } return { contents: t, loader: 'ts' }; });
      b.onResolve({ filter: /.*/ }, (a) => (a.kind === 'entry-point' || REAL.test(a.path) ? undefined : { path: a.path, namespace: 'stand-in' }));
      b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({ contents: a.path === 'firebase/firestore' ? FIRE : ANY, loader: 'js' }));
    } }],
  });
  if (cut && !hit) throw new Error('the control no longer matches the source');
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text + `\n//${Math.random()}`).toString('base64')}`);
};
const at = (back) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - back); return d; };
const key = (back) => { const d = at(back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const acted = () => [...DB].filter(([k, v]) => k.startsWith('activity_days/') && v.acted).map(([, v]) => v.day).sort();
const days = (...back) => { DB.clear(); DB.set('users/u', { streak: 0 }); for (const b of back) DB.set(`activity_days/u_${key(b)}`, { userId: 'u', day: key(b), acted: true }); };
const send = { queueOnFailure: false };
const W = { name: 'Legs', exercises: [] }, M = { name: 'roti', calories: 200, protein: 5, carbs: 30, fats: 5 };

const app = await load();
days(3, 2); await app.logWorkout('u', W, { ...send, at: +at(1), id: 'w1' });
check("yesterday's workout sent today marks yesterday, not today", acted().join() === [key(3), key(2), key(1)].join(), acted());
check('the streak is 3', DB.get('users/u').streak === 3 && DB.get('users/u').currentStreak === 3, DB.get('users/u'));
await app.logMeal('u', M, { ...send, at: +at(1), id: 'm1' });
check("yesterday's meal too: still no mark for today", !acted().includes(key(0)) && DB.get('users/u').streak === 3, acted());
await app.logWorkout('u', W, { ...send, id: 'w2' });
check('a workout done now marks today afterwards: streak 4', acted().includes(key(0)) && DB.get('users/u').streak === 4, [acted(), DB.get('users/u')]);
const again = await load(); // a new start of the app: nothing remembered as marked
days(2); await again.logMeal('u', M, { ...send, at: Date.now() + 3_600_000, id: 'm2' });
check('a phone clock in the future is not believed: today is marked', acted().includes(key(0)), acted());

const old = await load(['checkAndUpdateStreak(userId, at)', 'checkAndUpdateStreak(userId)']);
days(3, 2); await old.logWorkout('u', W, { ...send, at: +at(1), id: 'w1' });
check('CONTROL: the old code marks today and leaves yesterday empty', acted().includes(key(0)) && !acted().includes(key(1)), acted());
console.log(`\nResult: ${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
