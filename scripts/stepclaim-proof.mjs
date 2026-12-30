#!/usr/bin/env node
// proof:stepclaim - a claim that needs today's steps sends them first (src/services/xpService.ts stepsUp).
// The real xpService runs on a fake server that knows only the steps written to it; the step store and the callable are stand-ins.
// CONTROL: the same scenes on xpService without the fix must lose the energy.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass += 1; else fail += 1; console.log(`  ${ok ? '\x1b[32mPASS' : '\x1b[31mFAIL'}\x1b[0m ${name}${detail ? ` (${detail})` : ''}`); };
const GOAL = 8000;
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

const S = globalThis.__S = {};
const reset = (o = {}) => { store.clear(); Object.assign(S, { owner: 'u', local: 8200, date: today(), server: 7800, offline: false, paid: false, writes: [], calls: [] }, o); };
S.call = async (name, data) => {
  S.calls.push(name);
  const done = S.server >= GOAL;
  if (name === 'claimQuestChest') return data.kind !== 'steps' || done ? { awarded: 25, points: 125 } : { awarded: 0, points: 100, notDone: true };
  if (S.paid) return { chest: 0, bonus: 0, points: 300, level: 1, boostUntil: 5, duplicate: true };
  if (!done) return { chest: 0, bonus: 0, points: 100, level: 1, boostUntil: 0, missing: ['steps'] };
  S.paid = true;
  return { chest: 100, bonus: 100, points: 300, level: 1, boostUntil: Date.now() + 1e6 };
};
const stubs = {
  'firebase/functions': 'export const getFunctions = () => 0; export const httpsCallable = (_f, n) => async (d) => ({ data: await globalThis.__S.call(n, d) });',
  '../lib/firebase': 'export const app = {};',
  '../lib/stepOwner': 'export const stepOwner = () => globalThis.__S.owner;',
  './badgeService': 'export const checkProgressionBadges = async () => [];',
  '../lib/telemetry': 'export const reportSwallowed = () => {};',
  '../lib/pedometer': 'export const pedometer = { getSnapshot: () => ({ date: globalThis.__S.date, steps: globalThis.__S.local, distanceKm: 6, calories: 300, activeMs: 1 }) };',
  './stepSyncService': `export const upsertStepDay = (uid, e, o = {}) => { const S = globalThis.__S; S.writes.push({ ...e, force: !!o.force }); if (S.offline) return new Promise(() => {}); return new Promise((r) => setTimeout(() => { S.server = Math.max(S.server, e.steps); r(true); }, 60)); };`,
};
const load = async (source) => {
  const out = await build({
    stdin: { contents: source, resolveDir: resolve('src/services'), loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stubs', setup: (b) => { b.onResolve({ filter: /.*/ }, (a) => (stubs[a.path] ? { path: a.path, namespace: 'stub' } : undefined)); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path] })); } }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
};
const src = readFileSync('src/services/xpService.ts', 'utf8').split('\r\n').join('\n');
const old = src.replace("    if (kind === 'steps') await stepsUp(uid);\n", '').replace('    await stepsUp(uid);\n', '').replace('    if (r.missing?.length) return null;\n', '');
check('the control really has the fix taken out', src.length - old.length > 90);
const now = await load(src), before = await load(old);

console.log('\nthe goal was just reached; the server still has 7,800 of 8,000');
reset(); let q = await now.claimQuestChest('u', 'steps');
check('steps chest: 25 paid, one claim, forced write first', q?.awarded === 25 && S.calls.length === 1 && S.writes.length === 1 && S.writes[0].force && S.writes[0].steps === 8200, JSON.stringify(q));
reset(); let g = await now.claimTrifecta('u');
check('Grand Chest: 100 + 100 paid and the boost starts', g?.chest === 100 && g.bonus === 100 && g.boostUntil > Date.now(), JSON.stringify(g));
g = await now.claimTrifecta('u');
check('asked again the same day: the same prize shown, not a failure', g?.chest === 100 && g.bonus === 100, JSON.stringify(g));
reset(); await now.claimQuestChest('u', 'meal');
check('a meal or workout chest writes no steps', S.writes.length === 0);
reset({ date: '2020-01-01' }); await now.claimQuestChest('u', 'steps');
check('a count of another day is never sent', S.writes.length === 0);
reset({ owner: 'someone else' }); await now.claimQuestChest('u', 'steps');
check('steps counted for another account on this phone are never sent', S.writes.length === 0);

console.log('\nthe steps cannot be sent');
reset({ offline: true }); const t0 = Date.now(); g = await now.claimTrifecta('u'); const ms = Date.now() - t0;
check('Grand Chest: "try again" (null), never a +0 chest, and it does not hang', g === null && ms < 6500, `${ms} ms`);
S.offline = false; g = await now.claimTrifecta('u');
check('try again once back online pays it', g?.chest === 100, JSON.stringify(g));

console.log('\nCONTROL: without the fix');
reset(); q = await before.claimQuestChest('u', 'steps');
check('CONTROL: the steps chest is lost', q?.awarded === 0 && q.notDone === true, JSON.stringify(q));
reset(); g = await before.claimTrifecta('u');
check('CONTROL: the Grand Chest opens with +0', g?.chest === 0 && g.bonus === 0, JSON.stringify(g));

console.log(`\n${fail ? '\x1b[31m' : '\x1b[32m'}${pass}/${pass + fail} passed\x1b[0m`);
process.exit(fail ? 1 : 0);
