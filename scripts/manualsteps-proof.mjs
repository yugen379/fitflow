/** Steps typed in from a watch: the real pedometer.ts with a stand-in database. Each rule has a control that must fail. */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const dir = new URL('../tmp/manualsteps-proof/', import.meta.url); mkdirSync(dir, { recursive: true });
const PED = readFileSync(new URL('../src/lib/pedometer.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${n}${ok ? '' : `  got ${d}`}`); };
const rest = (ms) => new Promise((r) => setTimeout(r, ms));
const put = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
const db = new Map(), local = new Map();
const later = (v) => { const q = {}; setTimeout(() => { q.result = v(); q.onsuccess?.(); }, 5); return q; };
const objectStore = () => ({ get: (k) => later(() => db.get(k)), getAllKeys: () => later(() => [...db.keys()]), put: (v, k) => { db.set(k, structuredClone(v)); }, delete: (k) => { db.delete(k); }, transaction: later(() => undefined) });
put('indexedDB', { open: () => later(() => ({ transaction: () => ({ objectStore }) })) });
const page = () => ({ addEventListener() {}, removeEventListener() {} });
put('window', page()); put('document', { ...page(), visibilityState: 'visible' }); put('DeviceMotionEvent', class {});
put('localStorage', { getItem: (k) => local.get(k) ?? null, setItem: (k, v) => local.set(k, v), removeItem: (k) => local.delete(k) });
let n = 0;
const start = async (edit = (x) => x) => {
  const id = `${process.pid}_${++n}`, out = edit(PED);
  if (edit.control && out === PED) throw new Error('control changed nothing');
  writeFileSync(new URL(`own${id}.ts`, dir), readFileSync(new URL('../src/lib/stepOwner.ts', import.meta.url)));
  writeFileSync(new URL(`ped${id}.ts`, dir), out.replace(/from '\.\/stepOwner'/g, `from './own${id}.ts'`).replace(/from '\.\/(step[DF])/g, "from '../../src/lib/$1").replace(/from '\.\.\//g, "from '../../src/"));
  const [o, p] = await Promise.all([import(new URL(`own${id}.ts`, dir).href), import(new URL(`ped${id}.ts`, dir).href)]);
  o.setStepOwner('A'); return { ...o, ...p, get now() { return p.pedometer.getSnapshot(); } };
};
const control = (f) => Object.assign(f, { control: true });
const clean = () => { db.clear(); local.clear(); };
try {
  // the phone's own counter overwrites its number with every reading
  const counter = async (e) => { clean(); const a = await start(e); await a.pedometer.setAuthoritativeCount(3000); const ok = await a.pedometer.addManualSteps(2000); await a.pedometer.setAuthoritativeCount(3010); return { a, ok, s: a.now }; };
  const one = await counter();
  check('3,000 counted + 2,000 typed, then the counter says 3,010: 5,010', one.ok && one.s.steps === 5010 && one.s.manual === 2000, JSON.stringify(one.s));
  const cc = await counter(control((t) => t.replace('this.manual += n;', 'this.steps += n;')));
  check('CONTROL: typed into the counted number, the next reading wipes them', cc.s.steps === 3010, cc.s.steps);
  check('distance and calories follow the whole number', Math.abs(one.s.distanceKm / one.a.snapshotFrom('x', 5010, 0).distanceKm - 1) < 1e-9 && one.s.calories > 0);

  // closing and opening, with the cloud copy (whole number) read back
  const again = async (e) => { clean(); const a = await start(e); await a.pedometer.adoptDeviceCount(3000); const sent = []; a.pedometer.setSyncHandler((s) => sent.push(s.steps)); await a.pedometer.addManualSteps(2000); await rest(30);
    const b = await start(e); await b.pedometer.adoptCloudTotal(5000); return { b, sent, s: b.now }; };
  const two = await again();
  check('the cloud gets the whole number at once', two.sent.at(-1) === 5000, two.sent);
  check('opened again with the cloud copy of 5,000: still 5,000', two.s.steps === 5000, two.s.steps);
  const c2 = await again(control((t) => t.replace('Math.max(0, total - this.manual)', 'total')));
  check('CONTROL: the cloud copy held against the counted part adds them twice', c2.s.steps === 7000, c2.s.steps);
  await two.b.pedometer.adoptCloudTotal(6000); check('a cloud copy that is really ahead is taken', two.b.now.steps === 6000, two.b.now.steps);
  check('the day in the history is the whole number', (await two.b.readStoredDay(two.b.localDateKey())).steps === 5000, (await two.b.readStoredDay(two.b.localDateKey())).steps);

  // numbers that are not steps
  const bad = []; for (const v of [0, -5, NaN, Infinity, 'x', 99999]) bad.push(await two.b.pedometer.addManualSteps(v));
  check('0, minus, not a number and more than a day can hold are refused', bad.every((x) => x === false) && two.b.now.steps === 6000, `${bad} ${two.b.now.steps}`);

  // another account, and midnight
  two.b.setStepOwner('B'); await rest(40); check('the next account starts at 0', two.b.now.steps === 0 && two.b.now.manual === 0, two.b.now.steps);
  two.b.setStepOwner('A'); await rest(40); check('the first one has its typed steps back', two.b.now.manual === 2000, two.b.now.manual);
  const RealDate = Date; const next = class extends RealDate { constructor(...x) { if (x.length) super(...x); else super(RealDate.now() + 86400000); } static now() { return RealDate.now() + 86400000; } };
  put('Date', next); await two.b.pedometer.adoptDeviceCount(10); put('Date', RealDate);
  check('after midnight they stay with yesterday', two.b.now.steps === 10 && two.b.now.manual === 0, JSON.stringify(two.b.now));
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(`${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
