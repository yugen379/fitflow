/** Two accounts on one phone: the real pedometer.ts, stepOwner.ts and backgroundSteps.ts, with a stand-in database and native counter. */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const dir = new URL('../tmp/stepowner-proof/', import.meta.url);
mkdirSync(dir, { recursive: true });
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const PED = read('../src/lib/pedometer.ts'), OWN = read('../src/lib/stepOwner.ts'), BG = read('../src/lib/backgroundSteps.ts');

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`); };
const rest = (ms) => new Promise((r) => setTimeout(r, ms));
const put = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });

const db = new Map(); const local = new Map();
const later = (value) => { const q = {}; setTimeout(() => { q.result = value(); q.onsuccess?.(); }, 10); return q; };
const objectStore = () => ({
  get: (k) => later(() => db.get(k)), getAllKeys: () => later(() => [...db.keys()]),
  put: (v, k) => { db.set(k, structuredClone(v)); }, delete: (k) => { db.delete(k); }, transaction: later(() => undefined),
});
put('indexedDB', { open: () => later(() => ({ transaction: () => ({ objectStore }) })) });
const page = () => ({ addEventListener() {}, removeEventListener() {} });
put('window', page()); put('document', { ...page(), visibilityState: 'visible' }); put('DeviceMotionEvent', class {});
put('localStorage', { getItem: (k) => local.get(k) ?? null, setItem: (k, v) => local.set(k, v), removeItem: (k) => local.delete(k) });

let n = 0;
/** A start of the app: the same storage, fresh modules. */
const start = async ({ ped = (x) => x, own = (x) => x, bg = (x) => x } = {}) => {
  const id = `${process.pid}_${++n}`;
  const fix = (s) => s.replace(/from '\.\/stepOwner'/g, `from './own${id}.ts'`).replace("from '@capacitor/core'", `from './cap${id}.ts'`).replace(/from '\.\/(step[DF])/g, "from '../../src/lib/$1").replace(/from '\.\.\//g, "from '../../src/");
  for (const [name, text, edit] of [['own', OWN, own], ['ped', PED, ped], ['bg', BG, bg]]) {
    const out = edit(text);
    if (edit !== undefined && edit.control && out === text) throw new Error(`control for ${name} changed nothing`);
    writeFileSync(new URL(`${name}${id}.ts`, dir), fix(out));
  }
  writeFileSync(new URL(`cap${id}.ts`, dir), "export const Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };\nexport const registerPlugin = () => (globalThis as any).NATIVE;\n");
  const [o, p, b] = await Promise.all(['own', 'ped', 'bg'].map((x) => import(new URL(`${x}${id}.ts`, dir).href)));
  return { ...o, ...p, ...b };
};
const control = (f) => Object.assign(f, { control: true });
const clean = () => { db.clear(); local.clear(); };
const steps = (a) => a.pedometer.getSnapshot().steps;

try {
  let a = await start(); const today = a.localDateKey();
  // 1. the update: days stored without an owner
  clean(); db.set(`ff-pedometer:${today}`, { steps: 3000, activeMs: 0 }); db.set('ff-pedometer:2026-12-01', { steps: 8000, activeMs: 0 });
  a = await start(); a.setStepOwner('A'); await a.pedometer.adoptDeviceCount(1);
  check('after the update the signed-in account keeps today', steps(a) === 3000, steps(a));
  check('and its earlier days', (await a.readStoredDay('2026-12-01')).steps === 8000);

  // 2. A -> B, with a save still waiting and a sync handler of A
  const toB = async (o) => {
    clean(); const x = await start(o); x.setStepOwner('A'); await x.pedometer.adoptDeviceCount(9000);
    const sent = []; x.pedometer.setSyncHandler((s) => sent.push(s.steps));
    const late = x.pedometer.setAuthoritativeCount(9100); x.setStepOwner('B'); await late;
    await rest(60); const got = steps(x); x.pedometer.stop(); await rest(40);
    return { x, got, sent };
  };
  const s = await toB();
  check('another account signs in: it starts at 0', s.got === 0, s.got);
  check("the first account's waiting save is not sent for the second", s.sent.length === 0, s.sent);
  check("the first account's day is kept on the phone", db.get(`ff-pedometer:A:${today}`)?.steps === 9000, JSON.stringify([...db]));
  await s.x.pedometer.adoptDeviceCount(250); s.x.pedometer.stop(); await rest(40);
  s.x.setStepOwner('A'); await rest(60);
  check('the first account comes back: 9,000 again', steps(s.x) === 9000, steps(s.x));
  s.x.setStepOwner('B'); await rest(60);
  check('and the second one has its own 250', steps(s.x) === 250, steps(s.x));
  const c = await toB({ own: control((t) => t.replace('listeners.forEach((f) => f(uid, before));', '')) });
  check('CONTROL: without the switch the second account sees them and sends them', c.got >= 9000 && c.sent.length > 0, `${c.got} ${c.sent}`);

  // 3. an answer that was still under way for A
  const under = async (o) => { clean(); const x = await start(o); x.setStepOwner('A'); const slow = x.pedometer.adoptDeviceCount(7777); x.setStepOwner('B'); await slow; await rest(60); return steps(x); };
  const u = await under(); check('a reading under way during the switch is dropped', u === 0, u);
  const uc = await under({ ped: control((t) => t.replaceAll("if (turn !== this.turn) return; // the last account's count", '')) });
  check('CONTROL: without that rule it lands on the second account', uc === 7777, uc);

  // 4. closing and opening; signing out and in again
  clean(); a = await start(); a.setStepOwner('A'); await a.pedometer.adoptDeviceCount(4000); a.pedometer.stop(); await rest(40);
  a = await start(); await a.pedometer.adoptDeviceCount(1);
  check('next start, before the sign-in is known: still that account', steps(a) === 4000 && a.stepOwner() === 'A', steps(a));
  a.setStepOwner('A'); await rest(40); check('same account signs in again: nothing changes', steps(a) === 4000, steps(a));

  // 5. older days are not the second account's; deletion
  clean(); db.set('ff-pedometer:2026-12-01', { steps: 8000, activeMs: 0 });
  a = await start(); a.setStepOwner('A'); a.setStepOwner('B');
  check("the second account does not see the first one's old days", (await a.readStoredDay('2026-12-01')).steps === 0);
  a.setStepOwner('A'); await a.pedometer.adoptDeviceCount(600); await a.forgetStoredDays('A'); await rest(40);
  check('deleted account: its days and the old ones are gone', ![...db.keys()].some((k) => k.includes(':A:') || k === 'ff-pedometer:2026-12-01'), [...db.keys()]);
  a.setStepOwner('C'); await rest(60); check('and the next account starts at 0', steps(a) === 0, steps(a));

  // 6. the bridge to the native counter
  const native = async (o) => {
    clean(); const log = []; const held = { owner: '', of: { '': 0, A: 5000, B: 0 } }; let fire;
    globalThis.NATIVE = {
      setOwner: async ({ uid }) => { await rest(15); held.owner = uid; log.push(`owner ${uid}`); },
      getToday: async () => { log.push('today'); return { day: today, steps: held.of[held.owner], owner: held.owner }; },
      getHistory: async () => { log.push('history'); return { days: { [held.owner || 'x']: 1 } }; }, setBody: async () => { log.push(`body ${held.owner}`); },
      addListener: async (_n, f) => { fire = f; return { remove: async () => {} }; },
    };
    const x = await start(o); x.setStepOwner('A'); const one = await x.readTodayBackgroundSteps();
    const heard = []; await x.onBackgroundSteps((e) => heard.push(e.steps));
    x.setStepOwner('B'); fire({ day: today, steps: 5010, owner: 'A' });
    const [two, hist] = await Promise.all([x.readTodayBackgroundSteps(), x.readBackgroundHistory(), x.setBackgroundBody(80)]);
    fire({ day: today, steps: 7, owner: 'B' });
    return { one, two, hist, heard, log };
  };
  const b = await native();
  check('the native count is read only after the counter knows the account', b.one === 5000 && b.two === 0 && b.log[0] === 'owner A' && b.log[2] === 'owner B', JSON.stringify(b));
  check('history and weight wait for it too', b.hist.B === 1 && !b.hist.A && b.log.includes('body B') && !b.log.includes('body A'), JSON.stringify(b));
  check('a count sent just before the switch is ignored, the next is heard', JSON.stringify(b.heard) === '[7]', b.heard);
  const bc = await native({ bg: control((t) => t.replace('if (event?.owner && event.owner !== stepOwner()) return;', '').replace('nativeOwner = { uid, done: BackgroundSteps.setOwner({ uid }) }', 'nativeOwner = { uid, done: Promise.resolve() }').replace('if (uid && today?.owner !== uid) return 0;', '')) });
  check('CONTROL: without it the late count is heard and the native owner is never set', bc.heard.includes(5010) && !bc.log.some((l) => l.startsWith('owner')), JSON.stringify(bc));

  // 7. the screens use it
  const uses = (p, re) => re.test(read(p));
  check('sign-in sets the owner', uses('../src/hooks/useAuth.tsx', /else setStepOwner\(user\.uid\)/));
  check('the cloud copy is sent for the account it was counted for', uses('../src/hooks/useSteps.ts', /if \(stepOwner\(\) !== uid\) return;[^\n]*\n\s+void upsertStepDay\(uid,/));
  check('the steps chest is not claimed with another account\'s steps', uses('../src/services/xpService.ts', /if \(stepOwner\(\) !== uid\) return;/));
  check('deleting the account erases them', uses('../src/pages/Settings.tsx', /'deleteAccount'\)\(\);\n\s+await forgetSteps\(profile\.uid\)/));
} finally { await rest(4200); rmSync(dir, { recursive: true, force: true }); }
console.log(`\nResult: ${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
