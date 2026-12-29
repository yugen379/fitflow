// Loading bar proof: npm run proof:loadingbar
//
// The splash's bar must show what is really loaded, and in the installed app everything that moves (Fitty, the clips, the sounds,
// the win screens) must be in before it says Ready. Signs in to the e2e build on the emulators, then starts the app again as the
// installed one and writes down every number the bar showed, next to when each file and preparation was really done.
//
// Controls, each in its own start: a clip that never arrives (the bar may not reach 100, the app must open anyway), clips that
// cannot be kept in memory (the "plays from memory" check must see it, and the win must still play), and nobody signed in.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import admin from 'firebase-admin';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { ROOT } from './csp-policy.mjs';

let pass = 0, fail = 0;
const check = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`  ${c ? 'PASS' : 'FAIL'} ${n}${d ? `  (${d})` : ''}`); };
const DIST = ROOT + 'dist-e2e';
if (!existsSync(DIST + '/index.html')) { console.error('dist-e2e is missing: run the e2e build first.'); process.exit(1); }
const cfg = JSON.parse(readFileSync(ROOT + 'firebase-applet-config.json', 'utf8'));
const PORT = 4313, BASE = `http://127.0.0.1:${PORT}`;
const LIMIT = Number(/INSTALLED_DEADLINE_MS = (\d+)/.exec(readFileSync(ROOT + 'src/lib/preload.ts', 'utf8'))[1]);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg' };
const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  let file = normalize(join(DIST, url));
  if (!file.startsWith(normalize(DIST)) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const EMAIL = `bar-${Date.now()}@fitflow.test`, PASSWORD = 'bar-password-123';
const { localId: UID } = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${cfg.apiKey}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }),
}).then((r) => r.json());
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
admin.initializeApp({ projectId: cfg.projectId });
const now = Timestamp.now();
await getFirestore(admin.app(), cfg.firestoreDatabaseId).doc(`users/${UID}`).set({
  uid: UID, displayName: 'Bar Tester', subscriptionType: 'free', trialStartedAt: now, age: 30, weight: 70, height: 175, goal: 'fat_loss',
  healthConditions: ['None'], dietaryPreferences: ['None'], streak: 7, currentStreak: 7, badges: ['pioneer'], points: 100, level: 2,
  createdAt: now, notificationsEnabled: false, activeChallenges: [],
});

const CLIPS = ['fitty-victory-v3', 'fitty-power', 'fitty-punch', 'fitty-rest', 'win-burst', 'fitty-idle', 'fitty-point'];
const browser = await chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
{
  // Fitty is drawn by the graphics chip, as on a phone: without it his rehearsal takes far longer than the app waits
  const p = await browser.newPage();
  console.log('  drawn by: ' + await p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const e = g?.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'no webgl2'; }));
  await p.close();
}
const signIn = async () => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(BASE, { waitUntil: 'load', timeout: 45000 });
  await page.waitForFunction(() => typeof window.__e2eSignIn === 'function', null, { timeout: 30000 });
  // a busy laptop can drop the first try while the app is still starting
  for (let n = 1; ; n += 1) {
    const said = await page.evaluate(([e, p]) => window.__e2eSignIn(e, p).then(() => 'in', (x) => String(x)), [EMAIL, PASSWORD]);
    if (said === 'in') break;
    if (n === 4) throw new Error(said);
    console.log(`  (sign-in) try ${n}: ${said}`);
    await page.waitForTimeout(2000);
  }
  await page.waitForFunction(() => document.body.innerText.includes('MISSION'), null, { timeout: 30000 });
  const state = await context.storageState({ indexedDB: true });
  await context.close();
  return state;
};
const session = await signIn();

/** The app with a long limit: a busy laptop prepares Fitty far slower than a phone, and this start is about what Ready means, not how fast. */
let lengthened = 0;
const patient = (p) => p.route(/assets\/index-[^/]*\.js/, async (r) => {
  const res = await r.fetch();
  const body = await res.text();
  const long = body.replace(/(=4e3,\w+=)8e3(,\w+=1500)/, '$190000$2');
  if (long !== body) lengthened += 1;
  await r.fulfill({ response: res, body: long });
});
/** One start of the app; `routes` breaks something on purpose. */
const start = async ({ signedIn = true, routes = async () => {} } = {}) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, serviceWorkers: 'block', ...(signedIn ? { storageState: session } : {}) });
  const page = await context.newPage();
  const asked = [];
  page.on('request', (r) => asked.push(r.url()));
  await page.addInitScript(() => {
    // the installed app, as main.tsx asks for it; Capacitor's own web answer may not overwrite it
    window.Capacitor = Object.defineProperty({}, 'isNativePlatform', { get: () => () => !window.__booted, set: () => {} });
    performance.setResourceTimingBufferSize(2000);
    window.__bar = [];
    window.__gone = 0;
    const look = () => {
      const splash = document.getElementById('ff-splash');
      const text = document.getElementById('ff-pct')?.textContent ?? '';
      const last = window.__bar.at(-1);
      if (text && last?.text !== text) window.__bar.push({ text, width: splash?.style.getPropertyValue('--ff-progress'), at: performance.now() });
      if (splash?.getAttribute('data-leaving') && !window.__gone) { window.__gone = performance.now(); window.__booted = true; }
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-leaving'] });
  });
  await routes(page);
  await page.goto(BASE, { waitUntil: 'commit', timeout: 45000 });
  await page.waitForFunction(() => window.__gone > 0, null, { timeout: 100000 });
  const seen = await page.evaluate(() => ({
    bar: window.__bar, gone: window.__gone,
    // the first of each: the win screens ask for Fitty's preparation again later, and get the same yes
    marks: Object.fromEntries(performance.getEntriesByType('mark').reverse().map((m) => [m.name, m.startTime])),
    warms: performance.getEntriesByName('fitty-rive-warm').map((m) => Math.round(m.startTime)),
    result: performance.getEntriesByName('ff-preload')[0]?.detail,
    files: performance.getEntriesByType('resource').filter((r) => /\.(mp4|riv|mp3)/.test(r.name)).map((r) => ({ name: r.name.split('/').pop(), end: r.responseEnd })),
  }));
  const pct = seen.bar.map((b) => (b.text === 'Ready' ? 100 : Number(/\d+/.exec(b.text)?.[0])));
  return { ...seen, pct, page, context, asked };
};
/** Plays "Fitty evolved!" and says where its clip came from and whether frames moved. */
const play = async (page) => {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fitty:victory', { detail: 'evolve' })));
  await page.waitForSelector('[data-testid="fitty-victory-video"]', { timeout: 15000 }).catch(() => {});
  await page.waitForFunction(() => (document.querySelector('[data-testid="fitty-victory-video"]')?.currentTime ?? 0) > 0.3, null, { timeout: 15000 }).catch(() => {});
  return page.evaluate(() => { const v = document.querySelector('[data-testid="fitty-victory-video"]'); return { src: v?.currentSrc ?? '', at: v?.currentTime ?? 0 }; });
};
const show = (s) => `bar ${s.pct.join(' ')}; splash left at ${Math.round(s.gone)} ms; missing: ${['fonts', 'shell', 'data', 'routes', 'celebrations', 'motion', 'clips', 'win-screens', 'first-screen'].filter((x) => !s.result?.completed.includes(x)).join(', ') || 'nothing'}`;

console.log('\nA normal start, as the installed app');
{
  const s = await start({ routes: patient });
  console.log('  ' + show(s));
  if (!lengthened) { console.error('the limit was not found in the build'); process.exit(1); }
  const full = s.bar.find((b) => b.text === 'Ready')?.at ?? 0;
  check('the bar reaches Ready', full > 0);
  check('it never goes back', s.pct.every((p, i) => i === 0 || p >= s.pct[i - 1]));
  check('its width is the number it says', s.bar.every((b, i) => !b.width || b.width === `${s.pct[i]}%`));
  const late = CLIPS.filter((c) => { const f = s.files.find((x) => x.name.startsWith(c) && x.name.includes('.mp4')); return !f || !f.end || f.end > full; });
  check('all 7 clips were in before it said Ready', full > 0 && late.length === 0, late.join(', '));
  check('Fitty was read and rehearsed before it said Ready', full > 0 && s.marks['fitty-rive-warm'] < full, `said at ${s.warms.join(', ')} ms, Ready ${Math.round(full)} ms`);
  check('the sounds and confetti were ready before it said Ready', full > 0 && s.marks['ff-boot-warm'] < full);
  check('the first screen was there before it said Ready', full > 0 && s.marks['ff-first-screen'] < full);
  const v = await play(s.page);
  check('"Fitty evolved!" plays from memory', v.src.startsWith('blob:') && v.at > 0.3, `${v.src.slice(0, 30)} at ${v.at.toFixed(2)} s`);
  await s.context.close();
}
console.log('\nControl: one clip never arrives');
{
  const s = await start({ routes: (p) => p.route(/fitty-rest.*\.mp4/, () => {}) });
  console.log('  ' + show(s));
  check('the bar does not say it is all loaded', !s.pct.includes(100), `ended at ${s.pct.at(-1)}%`);
  check('the clips are named as missing', s.result?.timedOut === true && !s.result.completed.includes('clips'));
  check('the app opens anyway, at the limit', s.gone < LIMIT + 2500, `${Math.round(s.gone)} ms, limit ${LIMIT} ms`);
  await s.context.close();
}
console.log('\nControl: the clips cannot be kept in memory');
{
  const s = await start({ routes: (p) => p.route(/\.mp4/, (r) => (r.request().resourceType() === 'media' ? r.continue() : r.abort())) });
  console.log('  ' + show(s));
  check('the bar does not say it is all loaded', !s.pct.includes(100), `ended at ${s.pct.at(-1)}%`);
  const v = await play(s.page);
  check('the win is seen not to come from memory, and still plays from its file', v.src.startsWith('http') && v.at > 0.3, `${v.src.split('/').pop()} at ${v.at.toFixed(2)} s`);
  await s.context.close();
}
console.log('\nControl: one page of the app does not load');
{
  const s = await start({ routes: async (p) => { await patient(p); await p.route(/assets\/Challenges-[^/]*\.js/, (r) => r.abort()); } });
  console.log('  ' + show(s));
  check('the bar does not say it is all loaded, and names the pages', !s.pct.includes(100) && s.result?.failed.join() === 'routes', `ended at ${s.pct.at(-1)}%, failed: ${s.result?.failed.join()}`);
  await s.context.close();
}
console.log('\nNobody signed in');
{
  const s = await start({ signedIn: false });
  console.log('  bar ' + s.pct.join(' ') + `; splash left at ${Math.round(s.gone)} ms`);
  // the data layer is not asked about here: the e2e build itself loads it for its test sign-in (devEmulators.ts); proof:perf does, on the real build
  const heavy = s.asked.filter((u) => /fitty_live\.riv/.test(u) || CLIPS.some((c) => u.includes(c) && u.includes('.mp4')));
  check('no clips and no Fitty file are loaded', heavy.length === 0, heavy.map((u) => u.split('/').pop()).join(', '));
  check('the bar reaches Ready', s.pct.at(-1) === 100);
  await s.context.close();
}
await browser.close();
server.close();
console.log(`\nResult: ${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
