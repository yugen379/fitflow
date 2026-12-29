#!/usr/bin/env node
// proof:mealsave - the real services/dataService.ts on a stand-in server that takes 150 ms per trip:
//   1. a plate of three foods hands the screen back after the saves and the streak, nothing else
//   2. every food is saved once, the day is marked once, and before any XP is asked for (XP depends on the streak)
//   3. the win card gets the plate's calories, not the last row's
//   4. Wi-Fi without internet: the screen is let go after 6 s, nothing is queued twice
//   5. the replay of the offline queue still hears about a failure
// CONTROLS: the fixes taken out of the real source; each check must fail.   node scripts/mealsave-proof.mjs
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

const TRIP = 150;
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass += 1; else fail += 1; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); };
const G = `const S = globalThis.__M; const trip = (n) => new Promise((ok, no) => { S.log.push(n); if (S.hang) return; setTimeout(() => (S.broken ? no(new Error('refused')) : ok({ id: 'id' + S.log.length })), ${TRIP}); });`;
const STUB = {
  store: `${G} const no = () => ({}); export { no as collection, no as doc, no as query, no as where, no as orderBy, no as limit, no as increment, no as writeBatch }; export const addDoc = (_c, d) => { S.saved.push(d.name); return trip('save'); }; export const updateDoc = () => trip('update'); export const setDoc = () => trip('set'); export const deleteDoc = () => trip('delete'); export const getDoc = () => trip('get'); export const getDocs = () => trip('list'); export const serverTimestamp = () => 0; export const Timestamp = {}; export const onSnapshot = () => () => {}; export const startAfter = no; export const arrayUnion = no; export const arrayRemove = no;`,
  analyticsService: `${G} let day = false; export const recordActiveDay = async () => { S.streaks += 1; if (S.marked) return; await trip('streak'); await trip('streak'); S.marked = true; S.log.push('streak done'); };`,
  xpService: `${G} export const awardXp = async () => { S.log.push('xp'); await trip('xp call'); };`,
  offlineService: `${G} export const addToOfflineQueue = async () => { S.queued += 1; };`,
  badgeService: `${G} const b = () => trip('badge'); export { b as checkMacroBadge, b as checkWeeklyWorkoutBadge, b as checkSocialBadge, b as checkAndAwardBadge, b as checkChallengeBadge, b as checkSleepBadge, b as checkWellnessBadge };`,
  winStats: `${G} export const setWinStats = (_k, s) => { S.win = s; };`,
};
const any = 'export default {}; const f = () => {}; export { f as handleFirestoreError, f as reportSwallowed, f as saveToCatalog }; export const db = {}; export const auth = {};';
const load = async (cuts) => {
  let hit = 0;
  const out = await build({
    entryPoints: ['src/services/dataService.ts'], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stand-ins', setup(b) {
      b.onLoad({ filter: /services[\\/]dataService\.ts$/ }, (a) => {
        let t = readFileSync(a.path, 'utf8').split('\r\n').join('\n');
        for (const [x, y] of cuts) if (t.includes(x)) { t = t.replace(x, y); hit += 1; }
        return { contents: t, loader: 'ts' };
      });
      b.onResolve({ filter: /.*/ }, (a) => (a.kind === 'entry-point' || a.path.endsWith('/loggedAt') ? undefined : { path: a.path, namespace: 'stand-in' }));
      b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({ contents: a.path === 'firebase/firestore' ? STUB.store : STUB[a.path.split('/').pop()] ?? any, loader: 'js' }));
    } }],
  });
  if (hit !== cuts.length) throw new Error(`a control no longer matches the source (${hit} of ${cuts.length})`);
  globalThis.__M = { log: [], saved: [], streaks: 0, queued: 0, win: null, marked: false, hang: false, broken: false };
  return { api: await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text + `\n// ${Math.random()}`).toString('base64')}`), S: globalThis.__M };
};
const PLATE = [{ name: 'rice', calories: 260, protein: 5 }, { name: 'chicken', calories: 330, protein: 40 }, { name: 'oil', calories: 90, protein: 0 }];
const plate = async (cuts) => {
  const { api, S } = await load(cuts); const t0 = performance.now();
  await api.logMeals('u', PLATE); const ms = Math.round(performance.now() - t0);
  const firstXp = S.log.indexOf('xp'); await new Promise((r) => setTimeout(r, 1200));
  return { ms, S, streakFirst: S.log.indexOf('streak done') >= 0 && S.log.indexOf('streak done') < firstXp };
};
const hang = async (cuts) => { const { api, S } = await load(cuts); S.hang = true; const t0 = performance.now(); const a = await Promise.race([api.logMeal('u', PLATE[0]), new Promise((r) => setTimeout(() => r('still waiting'), 8000))]); return { a, ms: Math.round(performance.now() - t0), S }; };
// first save + two streak trips + the other two together = 4 trips
const LIMIT = 4 * TRIP + 120;

const a = await plate([]);
check('a plate of three is done after four trips', a.ms <= LIMIT, `${a.ms} ms, limit ${LIMIT}`);
check('each food saved once', a.S.saved.join() === 'rice,chicken,oil', a.S.saved.join());
check('the day is marked once, before any XP', a.S.streaks === 1 && a.streakFirst, `marked ${a.S.streaks}x`);
check('the win card has the plate: 680 kcal, 45 g', a.S.win?.kcal === 680 && a.S.win?.protein === 45, JSON.stringify(a.S.win));
const h = await hang([]);
check('Wi-Fi without internet: let go after 6 s, nothing queued', h.a === 'queued' && h.ms >= 5900 && h.ms < 6600 && h.S.queued === 0 && h.S.saved.length === 1, `${h.a} at ${h.ms} ms, queued ${h.S.queued}`);
const r = await load([]); r.S.broken = true;
check('the offline replay hears about a failure', await r.api.logMeal('u', PLATE[0], { queueOnFailure: false }).then(() => false, () => true) && r.S.queued === 0);

console.log('controls (each must be caught)');
const TOGETHER = ["await Promise.all(meals.slice(1).map((m) => saveMeal(userId, m, {}, plate, false)));", 'for (const m of meals.slice(1)) await saveMeal(userId, m, {}, plate, false);'];
const NUDGE = ["    if (marksDay && (!eaten || eaten.toDateString() === new Date().toDateString())) void updateDoc(doc(db, 'users', userId), { lastMealAt: serverTimestamp() }).catch(() => { /* best-effort */ });", "    try { await updateDoc(doc(db, 'users', userId), { lastMealAt: serverTimestamp() }); } catch { /* old */ }"];
const c1 = await plate([TOGETHER, NUDGE]); check('one food after the other, bookkeeping waited for', c1.ms > LIMIT, `${c1.ms} ms`);
const c2 = await plate([["    setWinStats('meal', win);", "    setWinStats('meal', { kcal: Number(meal.calories), protein: Number(meal.protein) });"]]); check('the last row on the win card', c2.S.saved.length === 3 && c2.S.win?.kcal === 90, JSON.stringify(c2.S.win));
const c3 = await plate([['    if (marksDay) { try { await checkAndUpdateStreak(userId); }', '    if (marksDay) { try { void checkAndUpdateStreak(userId); }']]); check('XP asked for before the streak', c3.S.log.includes('xp') && !c3.streakFirst);
const c4 = await hang([['SAVE_WAIT_MS = 6000', 'SAVE_WAIT_MS = 600000']]); check('no limit on the wait', c4.a === 'still waiting', c4.a);
console.log(`Result: ${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
