#!/usr/bin/env node
// proof:workoutsave - the real Train screen (src/pages/Workout.tsx) and progressionService, in Chrome, on a stand-in Firestore whose writes
// settle only when the phone is "online":
//   1. a workout finished offline reaches its summary at once (it used to stay on "Saving..." until the phone was online again)
//   2. another tab and back keeps the ticked sets (the kept-alive tab's effects run again and used to put the plan's rows back)
//   3. the next suggestion follows the weight really lifted (it used to start at 20 kg)
//   4. a suggestion still loading when the tab is left arrives anyway
//   5. the Lab's instant suggestion is the one that gets saved
//   6. the app closed mid-workout: the session comes back, and is gone once saved
//   8. a ride saves no kilograms (a hidden 20 kg start used to be saved); 9. a double tap on Done set in a superset ticks one set
//   7. Wi-Fi without internet (a write that never answers): the save lets go after 6 s, writes once, queues nothing
// CONTROLS: each fix is taken out of the real source on its own server, and its check must fail.
//   node scripts/workoutsave-proof.mjs     (PROOF_PORT, default 5481)
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass += 1; else fail += 1; console.log(`  ${ok ? '\x1b[32mPASS' : '\x1b[31mFAIL'}\x1b[0m ${name}${detail ? ` \x1b[2m(${detail})\x1b[0m` : ''}`); };
const PORT = Number(process.env.PROOF_PORT) || 5481;

const HARNESS = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import '/src/index.css';
import { Workout } from '/src/pages/Workout.tsx';
import { configureStore } from '@reduxjs/toolkit';
import { fitnessApi } from '/src/biomechanics/fitnessApi.ts';
import { logWorkout as realLogWorkout } from '/src/services/dataService.ts';
const h = React.createElement;
const Shell = () => { const [hidden, set] = React.useState(false); window.__hide = set; return h(React.Activity, { mode: hidden ? 'hidden' : 'visible' }, h(Workout)); };
const router = createMemoryRouter([{ path: '*', element: h(Shell) }]);
window.__start = (exercises, type = 'Strength') => router.navigate('/workout', { state: { startPlan: { name: 'Proof', type, exercises } } });
window.__save = async () => {
  const S = globalThis.__S; S.added = 0; S.queue = 0; S.hang = true;
  const t0 = performance.now();
  const answer = await Promise.race([realLogWorkout('proof', { type: 'Strength', duration: 1 }), new Promise((r) => setTimeout(() => r('none after 12 s'), 12000))]);
  const ms = Math.round(performance.now() - t0);
  S.land?.(); await new Promise((r) => setTimeout(r, 500));
  const out = { answer, ms, added: S.added, queued: S.queue };
  S.hang = false; out.online = await realLogWorkout('proof', { type: 'Strength', duration: 1 });
  out.liveDate = S.last.timestamp;
  const at = Date.now() - 86400000; await realLogWorkout('proof', { type: 'Strength', duration: 1 }, { queueOnFailure: false, at });
  out.oldDate = S.last.timestamp instanceof Date && S.last.timestamp.getTime() === at;
  return out;
};
window.__lab = async () => {
  const key = { userId: 'proof', exerciseId: 'lab' }, S = globalThis.__S;
  S.docs['users/proof/progression/lab'] = { suggestedWeight: 20, suggestedReps: 10, trend: 'stable', lastUpdated: 0 };
  const store = configureStore({ reducer: { [fitnessApi.reducerPath]: fitnessApi.reducer }, middleware: (g) => g({ serializableCheck: false }).concat(fitnessApi.middleware) });
  const read = () => fitnessApi.endpoints.getProgression.select(key)(store.getState()).data;
  await store.dispatch(fitnessApi.endpoints.getProgression.initiate(key));
  const before = read()?.suggestedWeight;
  const done = store.dispatch(fitnessApi.endpoints.recordSet.initiate({ ...key, reps: 5, weightKg: 100, rpe: 4 }));
  const instant = read()?.suggestedWeight;
  await done;
  return { before, instant, saved: S.docs['users/proof/progression/lab'].suggestedWeight };
};
createRoot(document.getElementById('root')).render(h(RouterProvider, { router }));
window.__ready = true;
`;
const HTML = '<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><link rel="icon" href="data:," /></head><body><div id="root"></div><script type="module" src="/@id/virtual:ws-harness"></script></body></html>';
const S = 'const S = (globalThis.__S ??= { docs: {}, saved: [], online: true, waiting: [] });';
const STUBS = {
  store: `${S} export const doc = (_d, ...p) => ({ path: p.join('/'), id: p[1] ?? 'now' }); const no = () => ({}); export { no as collection, no as query, no as where, no as orderBy, no as limit, no as increment, no as writeBatch };
export const getDocs = async () => ({ docs: [], empty: true, size: 0, forEach: () => {} }); export const updateDoc = async () => {}; export const deleteDoc = async () => {};
export const addDoc = (_c, d) => { S.last = d; S.added = (S.added || 0) + 1; return S.hang ? new Promise((ok) => { S.land = () => ok({ id: 'late' }); }) : Promise.resolve({ id: 'now' }); }; export const serverTimestamp = () => 0;
export const getDoc = async (r) => { if (S.delay) await new Promise((ok) => setTimeout(ok, S.delay)); return { exists: () => r.path in S.docs, data: () => S.docs[r.path] }; };
export const setDoc = (r, v) => { if (r.path.startsWith('workouts/')) { S.last = v; S.added = (S.added || 0) + 1; return S.hang ? new Promise((ok) => { S.land = ok; }) : Promise.resolve(); } S.docs[r.path] = { ...v }; return S.online ? Promise.resolve() : new Promise((ok) => S.waiting.push(ok)); };`,
  db: 'export const db = {};',
  fb: 'export const handleFirestoreError = () => {};',
  catalog: 'export const saveToCatalog = () => {};',
  queue: `${S} export const addToOfflineQueue = async () => { S.queue = (S.queue || 0) + 1; }; export const dropQueued = async () => {}; export const patchQueued = async () => {};`,
  auth: "const profile = { uid: 'proof', weight: 70, points: 0, streak: 1 }; export const useAuth = () => ({ profile, user: { uid: 'proof' }, loading: false });",
  data: `${S} export const logWorkout = async (_u, w) => { S.saved.push(w); return S.online ? 'w' + S.saved.length : 'offline-queued'; }; export const createPost = async () => null; export const getWorkouts = async () => [];`,
  badges: 'export const checkAndAwardBadge = async () => null; export const checkWorkoutTimeBadge = async () => {}; export const checkCalorieBadge = async () => {}; export const checkMacroBadge = async () => {}; export const checkSocialBadge = async () => {}; export const checkWeeklyWorkoutBadge = async () => {};',
  gemini: 'export const generateWorkoutPlan = async () => null;',
  xp: 'export const awardFor = async () => null; export const formCheckAwardFor = async () => null; export const awardXp = async () => {};',
  toast: 'export const useToast = () => ({ toast: () => {}, showToast: () => {} });',
  anatomy: 'export const AnatomyViewer = () => null;',
  slot: 'export const FittySlot = () => null;',
};
const MAP = [[/^firebase\/firestore$/, 'store'], [/lib\/firestore$/, 'db'], [/lib\/firebase$/, 'fb'], [/\/foodCatalogService$/, 'catalog'], [/\/offlineService$/, 'queue'], [/(hooks|\.)\/useAuth$/, "auth"], [/services\/dataService$/, 'data'], [/\/badgeService$/, 'badges'],
  [/services\/geminiService$/, 'gemini'], [/\/xpService$/, 'xp'], [/(hooks|\.)\/useToast$/, 'toast'], [/3d\/AnatomyViewer$/, 'anatomy'], [/session\/FittySlot$/, 'slot']];
const USERS = /src[\\/](pages[\\/]Workout|biomechanics[\\/]fitnessApi|services[\\/](progressionService|dataService)|components[\\/]|hooks[\\/]useUnits)/;
// the fixes taken out (each must be found in the source)
const OLD = [
  ['Workout.tsx', '    if (seededRef.current === seedKey) return;\n', ''],
  ['progressionService.ts', "setDoc(ref, next).catch((error) => console.error('Progression save failed:', error));", 'await setDoc(ref, next);'],
  ['progressionService.ts', 'performance.weight && performance.weight > 0 ? performance.weight : current.suggestedWeight || 20', 'current.suggestedWeight || 20'],
  ['fitnessApi.ts', 'Object.assign(draft, nextSuggestion(draft, { completed: true, difficulty, weight: weightKg, reps }));', 'draft.suggestedWeight += 7.5;'],
  ['Workout.tsx', "      if (here()) { setStep('summary'); setIsSaving(false); }\n", ''],
  ['Workout.tsx', '      if (here()) setPrs(newPRs);\n', "      if (here()) { setPrs(newPRs); setStep('summary'); setIsSaving(false); }\n"],
  ['Workout.tsx', 'const d = readWorkoutDraft(profile.uid);', 'const d = null as any;'],
  ['dataService.ts', 'SAVE_WAIT_MS = 6000', 'SAVE_WAIT_MS = 600000'],
  ['dataService.ts', 'timestamp: loggedAt(at) ?? serverTimestamp(),', 'timestamp: serverTimestamp(),'],
  ['Workout.tsx', 'const startKg = noLoad ? 0 : 20;', 'const startKg = 20;'],
  ['Workout.tsx', 'const tapSlot = group.length > 1 ? targetIdx : -1;', 'const tapSlot = -1;'],
];
const serve = async (old, port) => {
  const cut = new Set();
  const plugin = {
    name: 'ws', enforce: 'pre',
    resolveId(id, from) {
      if (id === 'virtual:ws-harness') return '\0ws-harness';
      if (from && USERS.test(from)) { const m = MAP.find(([re]) => re.test(id)); if (m) return `\0ws-stub-${m[1]}`; }
      return undefined;
    },
    load(id) { if (id === '\0ws-harness') return HARNESS; if (id.startsWith('\0ws-stub-')) return STUBS[id.slice(9)]; return undefined; },
    transform(code, id) {
      if (!old) return undefined;
      let out = code.split('\r\n').join('\n');
      OLD.forEach(([file, a, b], i) => { if (id.split('?')[0].endsWith(file) && out.includes(a)) { out = out.replace(a, b); cut.add(i); } });
      return out;
    },
    configureServer(s) { s.middlewares.use((req, res, next) => { if (!req.url?.startsWith('/ws-harness.html')) return next(); res.setHeader('Content-Type', 'text/html'); res.end(HTML); return undefined; }); },
  };
  const vite = await createServer({ cacheDir: `node_modules/.vite-workoutsave-${port}`, server: { port, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS), plugins: [plugin] });
  await vite.listen();
  return { vite, cut, url: `http://127.0.0.1:${port}/ws-harness.html` };
};

const browser = await chromium.launch({ headless: true });
const PLAN = [{ id: 'squat', name: 'Squat', sets: 3, reps: 5, weight: 100 }];
/** One run of the three scenes; what the user would have seen. */
const scenes = async (url) => {
  await warmPage(browser, url);
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
  await page.goto(url, { timeout: 120000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  const out = { errors };
  const start = async () => { await page.evaluate((p) => window.__start(p), PLAN); await page.locator('[data-testid="session"] [data-testid="set-table"]').waitFor({ timeout: 20000 }); await page.waitForTimeout(700); };
  const ticked = () => page.locator('[data-testid="set-table"] [aria-label^="Set "][aria-pressed="true"][aria-label*="done"]').count();
  const reps = () => page.locator('[aria-label="Set 1 reps"]').inputValue();
  // a rest follows each set: skipped, as a person in a hurry does
  const tick = async (n) => {
    await page.locator(`[aria-label="Mark set ${n} done"]`).click();
    const rest = page.locator('[data-testid="rest-state"]');
    if (await rest.waitFor({ timeout: 1500 }).then(() => true, () => false)) { await page.waitForTimeout(700); await page.getByRole('button', { name: /skip rest/i }).click(); await rest.waitFor({ state: 'hidden', timeout: 5000 }); }
  };

  // tick two sets, change the reps, go to another tab, come back
  await start();
  await page.locator('[aria-label="Set 1 reps"]').fill('4');
  await tick(1); await page.waitForTimeout(300); await tick(2); await page.waitForTimeout(300);
  out.before = { ticked: await ticked(), reps: await reps() };
  await page.evaluate(() => window.__hide(true)); await page.waitForTimeout(500);
  await page.evaluate(() => window.__hide(false)); await page.waitForTimeout(900);
  out.after = { ticked: await ticked(), reps: await reps() };

  // finish it offline
  await page.evaluate(() => { globalThis.__S.online = false; });
  if (await page.locator('[data-testid="cta-skip-ahead"]').count()) await page.locator('[data-testid="cta-skip-ahead"]').click(); else await page.locator('[data-testid="cta-advance"]').click();
  const t0 = Date.now();
  out.summary = await page.locator('[data-testid="summary-stats"]').waitFor({ timeout: 6000 }).then(() => Date.now() - t0, () => null);
  Object.assign(out, await page.evaluate(() => ({ saved: globalThis.__S.saved.map((w) => w.exerciseLogs?.[0]?.setLog?.length ?? 0), next: globalThis.__S.docs['users/proof/progression/squat'] ?? Object.values(globalThis.__S.docs)[0] ?? null })));

  // the app closed in the middle of the second exercise, and opened again
  await page.reload(); await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 }); await page.waitForTimeout(800);
  out.afterSaved = await page.locator('[data-testid="session"]').count();
  await page.evaluate(() => window.__start([{ id: 'squat', name: 'Squat', sets: 1, reps: 5, weight: 100 }, { id: 'row', name: 'Row', sets: 3, reps: 5, weight: 60 }]));
  await page.locator('[data-testid="session"] [data-testid="set-table"]').waitFor({ timeout: 20000 }); await page.waitForTimeout(700);
  await tick(1); await page.waitForTimeout(400); await page.locator('[data-testid="cta-advance"]').click(); await page.waitForTimeout(700);
  if (await page.locator('[data-testid="rest-state"]').count()) await page.getByRole('button', { name: /skip rest/i }).click();
  await page.waitForTimeout(700); await page.locator('[aria-label="Set 1 reps"]').fill('8'); await tick(1); await page.waitForTimeout(500);
  await page.reload(); await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 }); await page.waitForTimeout(1200);
  out.resumed = { open: await page.locator('[data-testid="session"]').count(), ...(await page.locator('[aria-label="Set 1 reps"]').count() ? { ticked: await ticked(), reps: await reps(), row: /Row/.test(await page.locator('[data-testid="session"]').innerText()) } : {}) };
  if (out.resumed.open) {
    await page.locator('[data-testid="cta-skip-ahead"], [data-testid="cta-advance"]').first().click();
    await page.locator('[data-testid="summary-stats"]').waitFor({ timeout: 6000 }).catch(() => {});
    out.resumed.saved = await page.evaluate(() => globalThis.__S.saved.map((w) => (w.exerciseLogs || []).map((l) => l.name + ':' + l.setLog.length).join(',')));
    out.resumed.left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ff_workout_draft')).length);
  }
  out.save = await page.evaluate(() => window.__save());
  await page.evaluate(() => localStorage.clear());

  // a slow read of the suggestion (80 kg), with the tab left while it loads
  await page.reload(); await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  await page.evaluate(() => { globalThis.__S.docs = { 'users/proof/progression/row': { suggestedWeight: 80, suggestedReps: 6 } }; globalThis.__S.delay = 2500; });
  await page.evaluate(() => window.__start([{ id: 'row', name: 'Row', sets: 3, reps: 5, weight: 60 }]));
  await page.locator('[data-testid="session"] [data-testid="set-table"]').waitFor({ timeout: 20000 });
  out.slow = { loading: await reps() };
  await page.evaluate(() => window.__hide(true)); await page.waitForTimeout(3200);
  await page.evaluate(() => window.__hide(false)); await page.waitForTimeout(700);
  out.slow.back = await reps();
  await page.evaluate(() => { globalThis.__S.delay = 0; });
  out.lab = await page.evaluate(() => window.__lab());

  // a ride with no numbers in its plan, and a strength exercise with none (which keeps its 20 kg start)
  const quick = async (type) => {
    await page.evaluate(() => { localStorage.clear(); globalThis.__S.docs = {}; globalThis.__S.online = true; });
    await page.reload(); await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
    await page.evaluate((t) => { globalThis.__S.saved = []; window.__start([{ id: 'one', name: 'Easy block' }], t); }, type);
    await page.locator('[data-testid="session"] [data-testid="set-table"]').waitFor({ timeout: 20000 }); await page.waitForTimeout(700);
    await tick(1); await page.waitForTimeout(500);
    await page.locator('[data-testid="cta-skip-ahead"], [data-testid="cta-advance"]').first().click();
    await page.locator('[data-testid="summary-stats"]').waitFor({ timeout: 8000 }).catch(() => {});
    return page.evaluate(() => globalThis.__S.saved.map((w) => w.exerciseLogs?.[0]?.setLog?.map((r) => r.weight)).flat());
  };
  out.ride = await quick('Cycling'); out.lift = await quick('Strength');

  // a superset: two quick taps on the big button, then one more after a moment
  await page.evaluate(() => localStorage.clear());
  await page.reload(); await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  await page.evaluate(() => window.__start([{ id: 'a', name: 'Press', sets: 2, reps: 5, weight: 40, superset: 's1' }, { id: 'b', name: 'Row', sets: 2, reps: 5, weight: 40, superset: 's1' }]));
  await page.locator('[data-testid="cta-done-set"]').waitFor({ timeout: 20000 }); await page.waitForTimeout(900);
  const done = () => page.locator('[aria-label^="Set "][aria-pressed="true"][aria-label*="done"]').count();
  await page.locator('[data-testid="cta-done-set"]').dblclick({ delay: 20 }); await page.waitForTimeout(700);
  out.pair = { double: await done() };
  if (await page.locator('[data-testid="cta-done-set"]').count()) { await page.locator('[data-testid="cta-done-set"]').click(); await page.waitForTimeout(500); }
  out.pair.next = await done();
  await page.context().close();
  return out;
};

const fixed = await serve(false, PORT);
const a = await scenes(fixed.url); await fixed.vite.close();
console.log('\nthe app');
check('the scene is real: two sets ticked and the reps typed', a.before.ticked === 2 && a.before.reps === '4', JSON.stringify(a.before));
check('another tab and back: the ticked sets and typed reps are still there', a.after.ticked === 2 && a.after.reps === '4', JSON.stringify(a.after));
check('finished offline: the summary is up within 3 s', a.summary !== null && a.summary < 3000, `${a.summary} ms`);
check('saved once, with the two sets done', a.saved.length === 1 && a.saved[0] === 2, JSON.stringify(a.saved));
check('next time it suggests from the 100 kg lifted, not from 20', a.next?.suggestedWeight >= 97.5 && a.next?.suggestedWeight <= 102.5, JSON.stringify(a.next && { w: a.next.suggestedWeight, r: a.next.suggestedReps }));
check('a suggestion still loading when the tab is left arrives anyway', a.slow.loading === '5' && a.slow.back === '6', JSON.stringify(a.slow));
check('the Lab shows at once what gets saved (100 kg, easy: 102.5)', a.lab.before === 20 && a.lab.instant === 102.5 && a.lab.saved === 102.5, JSON.stringify(a.lab));
check('closed after it was saved: no old session comes back', a.afterSaved === 0, `${a.afterSaved}`);
check('the app closed mid-workout: same exercise, ticked set and typed reps come back', a.resumed.open === 1 && a.resumed.ticked === 1 && a.resumed.reps === '8' && a.resumed.row === true, JSON.stringify(a.resumed));
check('...finishing it saves both exercises once and drops the draft', a.resumed.saved?.length === 1 && a.resumed.saved[0] === 'Squat:1,Row:1' && a.resumed.left === 0, JSON.stringify(a.resumed.saved));
check('a save that never answers lets go after 6 s, written once, not queued as well', a.save.answer === 'queued' && a.save.ms < 7000 && a.save.added === 1 && a.save.queued === 0, JSON.stringify(a.save));
check('a normal save still answers with its id', a.save.online === 'now', a.save.online);
check('a ride saves no kilograms; a strength exercise keeps its 20 kg start', a.ride.length > 0 && a.ride.every((w) => w === 0) && a.lift.length > 0 && a.lift.every((w) => w === 20), JSON.stringify([a.ride, a.lift]));
check('superset: a double tap ticks one set, the next tap the other', a.pair.double === 1 && a.pair.next === 2, JSON.stringify(a.pair));
check('a workout from the offline queue keeps its own date; a live one takes the server time', a.save.oldDate === true && a.save.liveDate === 0, JSON.stringify([a.save.oldDate, a.save.liveDate]));
check('no page errors', a.errors.length === 0, a.errors.join(' | '));

const before = await serve(true, PORT + 1);
const b = await scenes(before.url); await before.vite.close();
console.log('\nCONTROLS (the fixes taken out)');
check('every fix was found in the source', before.cut.size === OLD.length, `${before.cut.size}`);
check('CONTROL: another tab and back loses the ticked sets', b.before.ticked === 2 && b.after.ticked === 0, JSON.stringify([b.before, b.after]));
check('CONTROL: finished offline, no summary after 6 s', b.summary === null, `${b.summary}`);
check('CONTROL: the next suggestion is about 20 kg', b.next?.suggestedWeight < 30, JSON.stringify(b.next && b.next.suggestedWeight));
check('CONTROL: the Lab shows one number and saves another', b.lab.instant !== b.lab.saved, JSON.stringify(b.lab));
check('CONTROL: the app closed mid-workout, nothing comes back', b.resumed.open === 0, JSON.stringify(b.resumed));
check('CONTROL: a save that never answers is still waiting after 12 s', b.save.answer !== 'queued', JSON.stringify(b.save));
check('CONTROL: the offline workout gets the date it was sent', b.save.oldDate === false, JSON.stringify(b.save.oldDate));
check('CONTROL: a ride is saved with 20 kg', b.ride.includes(20), JSON.stringify(b.ride));
check('CONTROL: a double tap in a superset ticks two sets', b.pair.double === 2, JSON.stringify(b.pair));
await browser.close();
console.log(`\n${fail ? '\x1b[31m' : '\x1b[32m'}${pass}/${pass + fail} passed\x1b[0m`);
process.exit(fail ? 1 : 0);
