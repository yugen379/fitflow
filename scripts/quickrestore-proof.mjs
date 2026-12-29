// npm run proof:quickrestore : the installed app's remembered sign-in (src/lib/quickRestore.ts), with the real Firebase SDK in a real browser
// against the local Auth emulator. The server's account check is slowed to 700 ms. Every claim has a control that must come out the other way.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const cfg = JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
const ROOT = new URL('..', import.meta.url);
const MODULE = readFileSync(new URL('src/lib/quickRestore.ts', ROOT), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`  ${ok ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m'} ${n}${d === '' ? '' : ` (${d})`}`); };
const swap = (a, b) => { if (MODULE.split(a).length !== 2) throw new Error(`control text not found once: ${a}`); return MODULE.replace(a, () => b); };

const page = async (module) => (await build({
  stdin: {
    resolveDir: new URL('.', ROOT).pathname.replace(/^\/([A-Za-z]:)/, '$1'), loader: 'ts',
    contents: `import { initializeApp } from 'firebase/app';
import * as A from 'firebase/auth';
import { quickRestore } from 'quick';
const auth = A.initializeAuth(initializeApp(${JSON.stringify({ apiKey: cfg.apiKey, projectId: cfg.projectId, authDomain: cfg.authDomain })}), { persistence: [A.indexedDBLocalPersistence, A.browserLocalPersistence, A.browserSessionPersistence] });
const quick = !location.search.includes('plain');
if (quick) quickRestore(auth);
A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
A.setPersistence(auth, A.browserLocalPersistence);
const t0 = performance.now();
Object.assign(window, { A, auth, seen: [], changed: 0 });
window.addEventListener('ff-account-changed', () => { window.changed++; });
A.onAuthStateChanged(auth, (u) => window.seen.push([u ? u.email : null, Math.round(performance.now() - t0)]));`,
  },
  bundle: true, write: false, format: 'iife', platform: 'browser', conditions: ['browser'],
  plugins: [{ name: 'quick', setup(b) {
    b.onResolve({ filter: /^quick$/ }, () => ({ path: 'quick', namespace: 'q' }));
    b.onLoad({ filter: /.*/, namespace: 'q' }, () => ({ contents: module, loader: 'ts', resolveDir: new URL('.', ROOT).pathname.replace(/^\/([A-Za-z]:)/, '$1') }));
  } }],
})).outputFiles[0].text;

const scripts = {
  app: await page(MODULE),
  noSignOut: await page(swap('await signOut(auth);', '')),
  staysArmed: await page(swap('armed = false; if (window.fetch === once) window.fetch = real;', '')),
  noRecheck: await page(swap('void recheck(auth, user); }, RECHECK_AFTER_MS', '}, RECHECK_AFTER_MS')),
};
const server = createServer((q, r) => {
  const m = q.url.match(/^\/(\w+)\.js/);
  if (m) { r.setHeader('content-type', 'text/javascript'); r.end(scripts[m[1]]); return; }
  r.setHeader('content-type', 'text/html'); r.end(`<!doctype html><script src="/${new URL(q.url, 'http://x').searchParams.get('s') || 'app'}.js"></script>`);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.on('listening', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const EMU = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const admin = async (path, body) => { const r = await fetch(`${EMU}/projects/${cfg.projectId}/${path}`, { method: 'POST', headers: { authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${path} ${r.status} ${await r.text()}`); };
let n = 0;
const browser = await chromium.launch();

/** A fresh phone with one signed-in account; `start` opens the app again on it. */
const phone = async () => {
  const email = `quick${++n}@fitflow.test`, ctx = await browser.newContext();
  const seedPage = await ctx.newPage();
  await seedPage.goto(`${BASE}/?plain`);
  const uid = await seedPage.evaluate(async (e) => { await auth.authStateReady(); return (await A.createUserWithEmailAndPassword(auth, e, 'test-only-password')).user.uid; }, email);
  await seedPage.close();
  const start = async (query, { offline = false } = {}) => {
    const p = await ctx.newPage(), calls = [];
    p.offlineNow = offline;
    await p.route(/accounts:lookup|securetoken/, async (route) => {
      calls.push(/lookup/.test(route.request().url()) ? 'lookup' : 'token');
      if (p.offlineNow) { await route.abort('internetdisconnected'); return; }
      await new Promise((r) => setTimeout(r, 700)); await route.continue().catch(() => {});
    });
    await p.goto(`${BASE}/?${query}`);
    await p.waitForFunction(() => window.seen.length > 0);
    return { p, calls, first: (await p.evaluate(() => window.seen))[0], now: () => p.evaluate(() => auth.currentUser?.email ?? null) };
  };
  return { email, uid, ctx, start };
};
const wait = (p, ms) => p.waitForTimeout(ms);

console.log('\nA remembered sign-in');
{
  const d = await phone();
  const a = await d.start('s=app');
  check('the user is there without waiting for the server', a.first[0] === d.email && a.first[1] < 500, `${a.first[1]} ms`);
  check('nothing was asked before that', a.calls.length === 0, a.calls.join() || 'no calls');
  await wait(a.p, 4500);
  check('the real check runs afterwards, once, and the user stays', a.calls.join() === 'lookup' && await a.now() === d.email, a.calls.join());
  await a.p.close();
  const c = await d.start('plain');
  check('CONTROL, without it the user waits for the server', c.first[1] >= 700, `${c.first[1]} ms`);
  await c.p.close();
}
console.log('\nAn account that is gone');
for (const [what, act] of [['deleted', (u) => admin('accounts:delete', { localId: u })], ['disabled', (u) => admin('accounts:update', { localId: u, disableUser: true })]]) {
  const e = await phone(); await act(e.uid);
  const c = await e.start('s=noRecheck'); await wait(c.p, 4500);
  check(`CONTROL, ${what}: without the later check the account would stay in`, await c.now() === e.email);
  const d = await phone(); await act(d.uid);
  const a = await d.start('s=app'); await wait(a.p, 4500);
  const seen = await a.p.evaluate(() => window.seen);
  check(`${what}: remembered at first, then signed out by the check`, seen.length === 2 && seen[0][0] === d.email && seen[1][0] === null, JSON.stringify(seen));
  await a.p.close();
  const again = await d.start('s=app');
  check(`${what}: still signed out at the next start`, again.first[0] === null);
}
{ // an answer the SDK itself only signs out for at a start, not at a later check
  const refused = async (query) => {
    const d = await phone(), p = await d.ctx.newPage();
    await p.route(/accounts:lookup/, (r) => r.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"error":{"code":400,"message":"INVALID_ID_TOKEN"}}' }));
    await p.goto(`${BASE}/?${query}`); await wait(p, 4500);
    return p.evaluate(() => auth.currentUser?.email ?? null);
  };
  check('a refused token: signed out by the check', await refused('s=app') === null);
  check('CONTROL, that one would stay in without our own sign-out', await refused('s=noSignOut') !== null);
  check('the SDK alone signs out for it too', await refused('plain') === null);
}
console.log('\nA daily open: the token has expired');
{
  const d = await phone();
  const age = async () => { const p = await d.ctx.newPage(); await p.route('**/*.js', (r) => r.abort()); await p.goto(BASE); const k = await p.evaluate(() => { const key = Object.keys(localStorage).find((x) => x.startsWith('firebase:authUser:')); const v = JSON.parse(localStorage.getItem(key)); v.stsTokenManager.expirationTime = Date.now() - 86400000; localStorage.setItem(key, JSON.stringify(v)); return key; }); await p.close(); return k; };
  await age();
  const a = await d.start('s=app');
  check('the user is there at once', a.first[0] === d.email && a.first[1] < 500, `${a.first[1]} ms`);
  check('a token asked for right away is a new one', await a.p.evaluate(async () => { await auth.currentUser.getIdToken(); return auth.currentUser.stsTokenManager.expirationTime > Date.now(); }) && a.calls[0] === 'token', a.calls.join());
  await a.p.close(); await age();
  const c = await d.start('plain');
  check('CONTROL, without it the user waits for a token and then for the check', c.first[1] >= 1400, `${c.first[1]} ms`);
}
console.log('\nNo network');
{
  const d = await phone();
  const a = await d.start('s=app', { offline: true }); await wait(a.p, 4500);
  check('the user stays', await a.now() === d.email);
  await admin('accounts:delete', { localId: d.uid });
  a.p.offlineNow = false; await a.p.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(a.p, 1500);
  check('back online the check runs and a deleted account is signed out', await a.now() === null, a.calls.join());
}
console.log('\nSigning in and out');
{
  const d = await phone();
  const a = await d.start('s=app'); await a.p.evaluate(() => A.signOut(auth)); await a.p.close();
  const b = await d.start('s=app');
  check('signed out stays signed out at the next start', b.first[0] === null);
  const signIn = (p) => p.evaluate(async (e) => { try { return (await A.signInWithEmailAndPassword(auth, e, 'test-only-password')).user.email; } catch (x) { return x.code; } }, d.email);
  check('a fresh sign-in works', await signIn(b.p) === d.email);
  await b.p.evaluate(() => A.signOut(auth)); await b.p.close();
  const c = await d.start('s=staysArmed');
  const r = await signIn(c.p);
  check('CONTROL, a block that never switched off would break that sign-in', r === 'auth/network-request-failed', r);
}
console.log('\nThe email was verified elsewhere');
{
  const d = await phone(); await admin('accounts:update', { localId: d.uid, emailVerified: true });
  const c = await d.start('s=noRecheck'); await wait(c.p, 4500);
  check('CONTROL, without the later check the app would not hear of it', await c.p.evaluate(() => window.changed) === 0);
  await c.p.close();
  const a = await d.start('s=app'); await wait(a.p, 4500);
  check('the app hears of it in the same session', await a.p.evaluate(() => window.changed) === 1 && await a.p.evaluate(() => auth.currentUser.emailVerified));
}
console.log('\nWiring');
{
  const src = readFileSync(new URL('src/lib/firebase.ts', ROOT), 'utf8').replace(/\r\n/g, '\n');
  const wired = (s) => /: getAuth\(app\);\n(\/\/.*\n)*if \(Capacitor\.isNativePlatform\(\)\) quickRestore\(auth\);/.test(s);
  check('used in the installed app only, right after the SDK is created', wired(src));
  check('CONTROL, without the platform condition that check fails', !wired(src.replace('if (Capacitor.isNativePlatform()) quickRestore', 'quickRestore')));
}
await browser.close(); server.close();
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
