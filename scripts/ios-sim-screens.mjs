/**
 * The signed-in app on a simulated iPhone: every main page is opened in the REAL
 * iPhone app (Apple's own WebView, native plugins), checked, and photographed.
 * The pictures are 1320 x 2868, the size the App Store page wants.
 *
 *   node scripts/ios-sim-screens.mjs prepare <dist>   adds the test remote to a TEST build
 *   node scripts/ios-sim-screens.mjs                  the run (inside firebase emulators:exec)
 *
 * SIM_UDID set (GitHub's Mac): drives the installed app and takes pictures with simctl.
 * Not set (this laptop): the same run in Playwright's WebKit, to test the test. Then IOS_DIST
 * is the prepared folder.
 *
 * IOS_ONLY=fitty ("[fitty]" in the commit message): only Fitty's own thread, started several ways,
 * with the real error of each (the runtime calls every one "may be corrupt").
 *
 * Nothing here touches the live server: accounts and data live in the emulators, and the AI
 * address of the test build is this script, which only counts the calls.
 * The remote must never be in a build people get: `prepare` refuses a build that is not a
 * test build, and .github/workflows/ios.yml checks the real build for it.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const PORT = 8123;
const REMOTE = `<script>/* ff-test-remote */(function(){var B='http://127.0.0.1:${PORT}';
function post(p,b){return fetch(B+p,{method:'POST',body:JSON.stringify(b)}).catch(function(){});}
addEventListener('error',function(e){if(e.message)post('/error',{m:String(e.message)});});
var w=console.warn;console.warn=function(){try{post('/note',{m:Array.prototype.map.call(arguments,String).join(' ').slice(0,300)});}catch(e){}return w.apply(console,arguments);};
addEventListener('unhandledrejection',function(e){post('/error',{m:String(e.reason&&e.reason.message||e.reason)});});
(async function(){for(;;){try{var j=await(await fetch(B+'/next')).json();if(j.id){var out;try{out=await(0,eval)('(async()=>{'+j.js+'})()');}catch(e){out={error:String(e)};}await post('/done',{id:j.id,out:out===undefined?null:out});}}catch(e){}await new Promise(function(r){setTimeout(r,150);});}})();})();</script>`;

if (process.argv[2] === 'prepare') {
  const dist = process.argv[3];
  const js = fs.readdirSync(`${dist}/assets`).filter((f) => f.endsWith('.js'));
  if (!js.some((f) => fs.readFileSync(`${dist}/assets/${f}`, 'utf8').includes('__e2eSignIn'))) { console.error('not a test build: refusing to add the test remote'); process.exit(1); }
  const html = fs.readFileSync(`${dist}/index.html`, 'utf8');
  if (!html.includes('ff-test-remote')) fs.writeFileSync(`${dist}/index.html`, html.replace('<head>', `<head>${REMOTE}`));
  // Fitty's thread for the probe: `nofin` = without the browser's clean-up of forgotten objects. Errors are told as they are.
  const w = js.find((f) => f.startsWith('riveWorker-')), wp = `${dist}/assets/${w}`; let src = fs.readFileSync(wp, 'utf8');
  if (!src.includes('/* ff-real-error */')) {
    const m = src.match(/(\w+)&&\1\.isHandledError\?\1\.message:"Problem loading file; may be corrupt!"/g);
    if (m?.length !== 1) { console.error('the runtime reports its errors another way'); process.exit(1); }
    const v = m[0].split('&&')[0];
    src = src.replace(m[0], () => `/* ff-real-error */(${v}&&(${v}.stack||${v}.message)||String(${v}))`); fs.writeFileSync(wp, src);
  }
  fs.writeFileSync(`${dist}/assets/ff-probe-worker.js`, `const q=[];self.onmessage=(e)=>q.push(e);const o=new URL(self.location.href).searchParams;
if(o.get('nofin'))globalThis.FinalizationRegistry=class{register(){}unregister(){}};
for(const k of ['error','warn']){console[k]=(...a)=>self.postMessage({type:'log',m:a.map((x)=>x&&x.stack||String(x)).join(' ').slice(0,900)});}
await import('./${w}');const go=self.onmessage;for(const e of q)go(e);`);
  fs.copyFileSync('node_modules/@rive-app/canvas/rive_fallback.wasm', `${dist}/rive/rive_fallback.wasm`);
  console.log('test remote added'); process.exit(0);
}

const UDID = process.env.SIM_UDID, SHOTS = path.resolve(process.env.IOS_SHOTS || 'shots'), ID = 'com.fitflow.fitness';
fs.mkdirSync(SHOTS, { recursive: true });
const cfg = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${!c && d ? `\n      ${String(d).slice(0, 700)}` : ''}`); };

// ---- a made-up person with a week of use ----
const EMAIL = 'alex@fitflow.test', PASSWORD = 'e2e-password-123';
const { default: admin } = await import('firebase-admin');
const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
const { localId: UID } = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${cfg.apiKey}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }) }).then((r) => r.json());
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
admin.initializeApp({ projectId: cfg.projectId });
const db = getFirestore(admin.app(), cfg.firestoreDatabaseId);
const NOW = Date.now(), DAY = 86400000;
const at = (n, h) => { const d = new Date(NOW - n * DAY); d.setHours(h, 10, 0, 0); return Timestamp.fromMillis(Math.min(d.getTime(), NOW - 60000 * (24 - h))); };
const key = (n) => { const d = new Date(NOW - n * DAY); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
await db.doc(`users/${UID}`).set({ uid: UID, displayName: 'Alex', photoURL: '', email: EMAIL, subscriptionType: 'free', age: 30, weight: 70, height: 175, goal: 'fat_loss',
  healthConditions: ['None'], dietaryPreferences: ['None'], streak: 5, currentStreak: 5, macroTargets: { mode: 'percent', calorieTarget: 2200 }, badges: ['pioneer'], points: 420, level: 3,
  createdAt: Timestamp.fromMillis(NOW - 12 * DAY), notificationsEnabled: false, activeChallenges: [] });
await db.doc(`public_profiles/${UID}`).set({ displayName: 'Alex', photoURL: '', points: 420, streak: 5, level: 3, goal: 'fat_loss' });
const STEPS = [6240, 8120, 7430, 9015, 5870, 10240, 6980];
const jobs = STEPS.map((steps, n) => db.doc(`step_days/${UID}_${key(n)}`).set({ userId: UID, day: key(n), steps, distanceKm: +(steps * 0.00073).toFixed(2), calories: Math.round(steps * 0.04), activeMs: steps * 600, source: 'motion', timestamp: at(n, 12) }));
for (let n = 0; n < 5; n++) jobs.push(db.doc(`activity_days/${UID}_${key(n)}`).set({ userId: UID, day: key(n), acted: true, timestamp: at(n, 8) }));
for (const n of [1, 3, 4]) jobs.push(db.collection('workouts').add({ userId: UID, name: 'Upper body strength', type: 'Strength', duration: 35, caloriesBurned: 210, timestamp: at(n, 18), exercises: [] }));
for (const [name, calories, protein, carbs, fats, mealType, h] of [['Oatmeal with banana', 290, 9, 56, 5, 'breakfast', 8], ['Chicken rice', 610, 32, 75, 19, 'lunch', 12]]) {
  jobs.push(db.collection('meals').add({ userId: UID, name, calories, protein, carbs, fats, fat: fats, mealType, timestamp: at(0, h) }));
}
jobs.push(db.collection('posts').add({ userId: 'someone', username: 'Sam', userPhoto: '', content: 'Morning run done. That hill gets easier.', likesCount: 0, commentsCount: 0, createdAt: Timestamp.now() }));
await Promise.all(jobs);

// ---- the remote's other half ----
const queue = [], waiting = new Map(), errors = [], notes = [], T0 = Date.now(); let nextId = 1, polls = 0, ai = 0;
const server = http.createServer((q, r) => {
  r.setHeader('Access-Control-Allow-Origin', '*'); r.setHeader('Access-Control-Allow-Headers', 'authorization,content-type'); // "*" does not cover authorization
  let body = ''; q.on('data', (c) => { body += c; }); q.on('end', () => {
    if (q.method === 'OPTIONS') return r.end();
    if (q.url === '/next') { polls++; r.setHeader('Content-Type', 'application/json'); return r.end(JSON.stringify(queue.shift() || {})); }
    if (q.url === '/done') { const m = JSON.parse(body); waiting.get(m.id)?.(m.out); waiting.delete(m.id); return r.end(); }
    if (q.url === '/note') { const { m } = JSON.parse(body); if (/Fitty|rive/i.test(m)) { notes.push(m); console.log(`      (${Math.round((Date.now() - T0) / 1000)} s) app says: ${m}`); } return r.end(); }
    if (q.url === '/error') { errors.push(JSON.parse(body).m); return r.end(); }
    if (q.url.startsWith('/ai')) { ai++; r.statusCode = 503; return r.end('{}'); }
    r.statusCode = 404; r.end();
  });
}).listen(PORT, '127.0.0.1');
/** Runs code inside the app. null = no answer in time. */
const run = (js, ms = 15000) => new Promise((res) => { const id = nextId++; waiting.set(id, res); queue.push({ id, js }); setTimeout(() => { if (waiting.delete(id)) { const i = queue.findIndex((x) => x.id === id); if (i >= 0) queue.splice(i, 1); res(null); } }, ms); });
const until = async (expr, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await run(`return !!(${expr})`, 4000)) return true; await sleep(250); } return false; };

// ---- the phone: the simulator, or WebKit on the laptop ----
let phone;
if (UDID) {
  const sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8' });
  phone = {
    launch: () => sim('launch', UDID, ID), stop: () => { try { sim('terminate', UDID, ID); } catch { /* not running */ } },
    shot: (f) => { sim('io', UDID, 'screenshot', f); }, look: (l) => { sim('ui', UDID, 'appearance', l); },
    alive: () => new RegExp(`^\\d+\\s.*UIKitApplication:${ID}`, 'm').test(sim('spawn', UDID, 'launchctl', 'list')), end: async () => {},
  };
  // Apple's own pictures show 9:41 and a full battery.
  sim('status_bar', UDID, 'override', '--time', '9:41', '--batteryState', 'charged', '--batteryLevel', '100', '--wifiBars', '3', '--cellularBars', '4');
} else {
  const { [process.env.IOS_BROWSER || 'webkit']: webkit } = await import('playwright');
  const DIST = path.resolve(process.env.IOS_DIST);
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg' };
  const web = http.createServer((q, r) => { let f = path.join(DIST, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); r.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); }).listen(0, '127.0.0.1');
  await new Promise((r) => web.once('listening', r));
  const browser = await webkit.launch(); const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  await ctx.addInitScript(() => { const w = { messageHandlers: { bridge: { postMessage() {} } } }; try { Object.defineProperty(window, 'webkit', { value: w, configurable: true, writable: true }); } catch { window.webkit = w; } });
  const page = await ctx.newPage();
  phone = { launch: () => page.goto(`http://127.0.0.1:${web.address().port}`), stop: () => {}, shot: (f) => page.screenshot({ path: f }), look: () => {}, alive: () => true, end: async () => { await browser.close(); web.close(); } };
}

const go = (route) => run(`history.pushState({}, '', ${JSON.stringify(route)}); dispatchEvent(new PopStateEvent('popstate', { state: {} })); return 1`);
const READY = `!document.getElementById('ff-splash')`;
const PAGES = [['home', '/', 'MISSION'], ['fuel', '/track', 'NUTRITION'], ['train', '/workout', 'TRAIN'], ['steps', '/steps', 'STEP ANALYTICS'], ['pro', '/pro', 'Pro'], ['lab', '/lab', 'BIOMECHANICS LAB'],
  ['community', '/community', 'That hill'], ['profile', '/profile', 'Alex'], ['settings', '/settings', 'SETTINGS'], ['recovery', '/wellness', 'RECOVERY'], ['outdoor', '/explore', 'OUTDOOR'], ['library', '/library', 'LIBRARY'],
  ['analytics', '/analytics', 'ANALYTICS'], ['mealplan', '/meal-plan', 'MEAL PLANS'], ['macros', '/nutrition-goals', 'MACRO SPLIT'], ['badges', '/achievements', 'ACHIEVEMENTS'], ['squads', '/squads', 'Create squad'], ['delete', '/delete-account', 'Delete your account']];

try {
  phone.look('dark'); await phone.launch();
  ok('the app starts and answers', await until(`typeof window.__e2eSignIn === 'function'`, 60000), `${polls} polls, ${errors.join(' | ')}`);
  ok('CONTROL: the page check says no to words that are not there', !(await until(`document.body.innerText.includes('no such words 4711')`, 1500)));
  await run(`localStorage.setItem('ff-theme', 'dark'); localStorage.setItem('ff_stickers', 'off'); localStorage.setItem('ff_ai_consent', 'no'); const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).startsWith('ff_weekly_recap_') ? '1' : g.call(this, k); }; return 1`);
  if (process.env.IOS_ONLY === 'fitty') {
    console.log(`      ${JSON.stringify(await run(`return { ua: navigator.userAgent, cores: navigator.hardwareConcurrency, off: typeof OffscreenCanvas, fin: typeof FinalizationRegistry }`))}`);
    const works = [];
    for (const [name, o] of [['as in the app', {}], ['no clean-up of forgotten objects', { nofin: 1 }], ['compatibility engine', { wasm: 'rive_fallback' }], ['his own colour', { tint: null }], ['small file', { file: 'fitty_rig' }], ['as in the app, again', {}]]) {
      const c = { nofin: 0, wasm: 'rive', tint: 'blaze', file: 'fitty_live', ...o };
      const out = await run(`const c = ${JSON.stringify(c)}, t0 = performance.now(), log = [], at = () => Math.round(performance.now() - t0);
        const w = new Worker('/assets/ff-probe-worker.js' + (c.nofin ? '?nofin=1' : ''), { type: 'module' });
        const u = (p) => new URL(p, location.href).href, cv = document.createElement('canvas'); cv.width = 480; cv.height = 780;
        cv.style.cssText = 'position:fixed;inset:0;margin:auto;width:240px;height:390px;z-index:99999;background:#000'; document.body.append(cv); const off = cv.transferControlToOffscreen();
        const end = await new Promise((done) => { setTimeout(() => done('no answer in 75 s'), 75000);
          w.onerror = (e) => done('worker error: ' + e.message);
          w.onmessage = (e) => { const m = e.data; if (m.type === 'log') { if (log.length < 6 && !/deprecated/.test(m.m)) log.push(at() + ' ms ' + m.m); return; } if (m.type === 'fired') return; log.push(at() + ' ms ' + m.type + (m.ok === undefined ? '' : ' ' + m.ok)); if (m.type === 'fail') done(m.reason); if (m.type === 'playing') setTimeout(() => done('PLAYS'), 4000); };
          w.postMessage({ type: 'mount', id: 1, canvas: off, wasm: u('/rive/' + c.wasm + '.wasm'), src: u('/animations/' + c.file + '.riv'), tint: c.tint, stateMachine: 'MascotSM', alignBottom: true, numbers: {}, bools: {}, rehearsal: { width: 846, height: 1376, blocks: 8, stateMachine: 'MascotSM' } }, [off]); });
        window.__probe = () => { w.terminate(); cv.remove(); }; return { end, log };`, 90000);
      if (out?.end === 'PLAYS') works.push(name);
      await phone.shot(`${SHOTS}/fitty_${works.length}_${name.replace(/\W+/g, '_')}.png`);
      await run('window.__probe?.(); return 1');
      console.log(`      ${name}: ${out ? `${out.end}\n        ${out.log.join('\n        ')}` : 'the page did not answer'}`);
    }
    ok('Fitty plays on his own thread as in the app', works.includes('as in the app'), `works: ${works.join(', ') || 'none'}`);
    console.log(`\n${pass}/${pass + fail} passed`); await phone.end(); server.close(); process.exit(fail ? 1 : 0);
  }
  const signed = await run(`await window.__e2eSignIn(${JSON.stringify(EMAIL)}, ${JSON.stringify(PASSWORD)}); return 'in'`, 30000);
  ok('signs in', signed === 'in', JSON.stringify(signed));

  // How long Home leaves the person waiting: the longest time the page answered nothing in its first 60 s.
  let longest = 0; { const end = Date.now() + 60000; let last = Date.now(); while (Date.now() < end) { const a = await run('return 1', 60000); const now = Date.now(); longest = Math.max(longest, now - last); last = now; if (!a) break; await sleep(200); } }
  ok('Home answers while Fitty is being prepared (never silent for 10 s)', longest < 10000, `${longest} ms`); console.log(`      longest silence ${longest} ms`);
  await run(`const g = navigator.geolocation; window.__asked = 0; for (const k of ['getCurrentPosition', 'watchPosition']) { const f = g[k].bind(g); g[k] = (...a) => { window.__asked++; return f(...a); }; } return 1`);
  const bad = [];
  for (const [name, route, words] of PAGES) {
    errors.length = 0; await go(route);
    const seen = await until(`${READY} && location.pathname === ${JSON.stringify(route)} && document.body.innerText.includes(${JSON.stringify(words)})`, 25000);
    await until(`!/(^|\\n)(Loading|Building your)/.test(document.body.innerText)`, 8000);
    await sleep(2500); // the figure in the lab and the short notices need a moment more
    if (name === 'lab' || name === 'train') await sleep(4500);
    const info = await run(`return { broke: /Something broke/i.test(document.body.innerText), wide: document.documentElement.scrollWidth - innerWidth, w: innerWidth, h: innerHeight }`, 6000);
    await phone.shot(`${SHOTS}/${name}.png`);
    const why = [!seen && `no "${words}"`, !info && 'no answer', info?.broke && 'Something broke', info?.wide > 1 && `${info.wide} px too wide`, errors.length && `error: ${errors.slice(0, 3).join(' | ')}`].filter(Boolean);
    console.log(`      ${name}: ${why.length ? why.join(', ') : 'fine'} ${JSON.stringify(info)}`);
    if (why.length) bad.push(`${name}: ${why.join(', ')}`);
  }
  ok(`all ${PAGES.length} pages open in the signed-in app`, bad.length === 0, bad.join('\n      '));

  ok('no page asks for the location by itself', await run('return window.__asked') === 0, String(await run('return window.__asked')));
  if (!UDID) { await go('/explore'); await sleep(1500); await run(`[...document.querySelectorAll('button')].find((e) => /Start run/.test(e.innerText))?.click()`); await sleep(1000); ok('CONTROL: Start on the Outdoor page does ask', await run('return window.__asked') > 0); }
  await go('/steps'); ok('the steps saved for today are on the screen', await until(`document.body.innerText.includes('6240')`, 8000), String(await run(`return document.body.innerText.slice(0, 300)`)));

  // Coach: the AI question, "Not now", and the app's own answer.
  await run(`localStorage.removeItem('ff_ai_consent'); return 1`); await go('/coach'); await until(`${READY} && document.querySelector('textarea')`); await sleep(1500);
  await phone.shot(`${SHOTS}/coach_start.png`);
  const ask = (q) => run(`const b = document.querySelector('textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(b, ${JSON.stringify(q)}); b.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 400)); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return 1`);
  const press = (words) => run(`const b = [...document.querySelectorAll('button')].find((e) => e.innerText.trim() === ${JSON.stringify(words)} && e.getBoundingClientRect().width); b?.click(); return !!b`);
  await ask('What should I eat after my workout?');
  ok('the first question to the coach asks for permission', await until(`document.querySelector('[data-testid=ai-consent]')`, 10000));
  await sleep(1500); await phone.shot(`${SHOTS}/ai_question.png`);
  await press('Not now');
  const before = ai;
  ok('after "Not now" the coach still answers', await until(`localStorage.getItem('ff_coach_chat_${UID}') && JSON.parse(localStorage.getItem('ff_coach_chat_${UID}')).some((m) => m.role === 'coach')`, 25000));
  ok('and nothing went to the AI', ai === 0 && before === 0, `${ai} calls`);
  await sleep(2500); await phone.shot(`${SHOTS}/coach.png`);
  // CONTROL for the count: with a yes, the same question must reach it.
  await run(`localStorage.setItem('ff_ai_consent', 'yes'); return 1`); await ask('How do I do a proper squat?');
  for (let i = 0; i < 40 && !ai; i++) await sleep(500);
  ok('CONTROL: with a yes a question does go to the AI', ai > 0, JSON.stringify(await run(`return { consent: localStorage.getItem('ff_ai_consent'), boxes: [...document.querySelectorAll('textarea')].map((e) => [e.placeholder, e.value, e.getBoundingClientRect().width]), chat: (localStorage.getItem('ff_coach_chat_${UID}') || '').slice(-300) }`)) + errors.join(' | '));

  // Light look, closed and opened again: still signed in.
  phone.look('light'); await run(`localStorage.setItem('ff-theme', 'light'); return 1`); phone.stop(); await sleep(1500); await phone.launch();
  const back = await until(`${READY} && document.body.innerText.includes('MISSION')`, 60000);
  await sleep(3000); await phone.shot(`${SHOTS}/home_light.png`);
  ok('after closing and opening the app the person is still signed in', back);
  ok('the app is still running at the end', phone.alive());
  ok('Fitty was never started again on the page\'s own thread', !notes.some((n) => /on this thread instead/.test(n)), notes.join(' | '));
} catch (e) { ok('the run finished', false, e.stack); }
console.log(`\n${pass}/${pass + fail} passed`);
await phone.end(); server.close(); process.exit(fail ? 1 : 0);
