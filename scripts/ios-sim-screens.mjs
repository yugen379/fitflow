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
 * IOS_ONLY=silent ("[silent]"): only the first minute of Home after signing in, three fresh installs. When the page has not answered for
 * 5 s, Apple's `sample` records what its processes are doing (silent_*.txt beside the pictures).
 *
 * Nothing here touches the live server: accounts and data live in the emulators, and the AI
 * address of the test build is this script, which only counts the calls.
 * The remote must never be in a build people get: `prepare` refuses a build that is not a
 * test build, and .github/workflows/ios.yml checks the real build for it.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync, spawn } from 'node:child_process';

const PORT = 8123;
const REMOTE = `<script>/* ff-test-remote */(function(){var B='http://127.0.0.1:${PORT}';
function post(p,b){return fetch(B+p,{method:'POST',body:JSON.stringify(b)}).catch(function(){});}
var P=performance,L=P.now();window.__gaps=[];setInterval(function(){var n=P.now();if(n-L>700)window.__gaps.push([Math.round(L),Math.round(n-L)]);L=n;},100);
var W=window.Worker;if(W){window.__workers=[];window.Worker=function(u,o){try{if(/riveWorker/.test(String(u))&&localStorage.getItem('ff_test_nofitty'))throw new Error('off for this test');}catch(e){if(/off for/.test(e.message))throw e;}var w=new W(u,o);window.__workers.push(w);return w;};window.Worker.prototype=W.prototype;}
addEventListener('error',function(e){if(e.message)post('/error',{m:String(e.message)});});
var w=console.warn;console.warn=function(){try{post('/note',{m:Array.prototype.map.call(arguments,String).join(' ').slice(0,300)});}catch(e){}return w.apply(console,arguments);};
addEventListener('unhandledrejection',function(e){post('/error',{m:String(e.reason&&e.reason.message||e.reason)});});
(async function(){for(;;){try{var j=await(await fetch(B+'/next')).json();if(j.id){var out;try{out=await(0,eval)('(async()=>{'+j.js+'})()');}catch(e){out={error:String(e)};}await post('/done',{id:j.id,out:out===undefined?null:out});}}catch(e){}await new Promise(function(r){setTimeout(r,150);});}})();})();</script>`;

if (process.argv[2] === 'prepare') {
  const dist = process.argv[3];
  const js = fs.readdirSync(`${dist}/assets`).filter((f) => f.endsWith('.js'));
  if (!js.some((f) => fs.readFileSync(`${dist}/assets/${f}`, 'utf8').includes('__e2eSignIn'))) { console.error('not a test build: refusing to add the test remote'); process.exit(1); }
  const html = fs.readFileSync(`${dist}/index.html`, 'utf8');
  fs.writeFileSync(`${dist}/index.html`, html.replace(/<script>\/\* ff-test-remote \*\/[\s\S]*?<\/script>/, '').replace('<head>', () => `<head>${REMOTE}`));
  // The test can take the graphics surface of the app's own Fitty thread away, as a phone does.
  const own = js.find((f) => f.startsWith('riveWorker-')), op = `${dist}/assets/${own}`, code = fs.readFileSync(op, 'utf8');
  if (!code.startsWith('/* ff-test-remote */')) fs.writeFileSync(op, `/* ff-test-remote */{let gl=null;const P=self.OffscreenCanvas&&OffscreenCanvas.prototype,G=P&&P.getContext;if(P)P.getContext=function(k,...a){const x=G.call(this,k,...a);if(k==='webgl2'&&x)gl=x;return x;};self.addEventListener('message',(e)=>{if(e.data&&e.data.type==='fflose'&&gl){const x=gl,had=!x.isContextLost();x.getExtension('WEBGL_lose_context')?.loseContext();self.postMessage({type:'fflost',ok:had&&x.isContextLost()});}});}\n${code}`);
  // Fitty's thread for the probe, built readable, with the runtime of the app and (RIVE_NEXT = its folder) another one beside it.
  // Errors are told as they are.
  const { build } = await import('esbuild');
  const SIZE = /this\.push=function\((\w)\)\{\1=\1\+255>>8;/, HIDDEN = /error && error\.isHandledError\s*\?\s*error\.message\s*:\s*"Problem loading file; may be corrupt!";/;
  const probe = async (name, from) => {
    await build({ entryPoints: ['src/components/fitty/celebrate/rive/riveWorker.ts'], bundle: true, format: 'esm', target: 'es2020', outfile: `${dist}/assets/ff-w-${name}.js`, logLevel: 'error',
      plugins: [{ name: 'rive', setup(b) {
        b.onResolve({ filter: /^@rive-app\/canvas$/ }, () => ({ path: path.resolve(from, 'rive.js') }));
        b.onLoad({ filter: /canvas[\\/]rive\.js$/ }, (f) => { const js = fs.readFileSync(f.path, 'utf8'); if (!HIDDEN.test(js)) throw new Error('the runtime reports its errors another way');
          if (!SIZE.test(js)) console.log(`${name}: no room for big moves in this version (the size line is another one)`);
          return { loader: 'js', contents: js.replace(HIDDEN, () => 'error && (error.message + " @ " + error.stack) || String(error);').replace(SIZE, (m, v) => `${m}${v}=Math.max(${v},globalThis.__ffRoom|0);`) }; });
      } }] });
    fs.copyFileSync(path.join(from, 'rive.wasm'), `${dist}/rive/ff-${name}.wasm`);
  };
  await probe('now', 'node_modules/@rive-app/canvas');
  if (process.env.RIVE_NEXT) await probe('next', process.env.RIVE_NEXT);
  fs.writeFileSync(`${dist}/assets/ff-probe-worker.js`, `const q=[];self.onmessage=(e)=>q.push(e);const o=new URL(self.location.href).searchParams,tell=(...a)=>self.postMessage({type:'log',m:a.map((x)=>x&&x.stack?x.message+' '+x.stack:String(x)).join(' ').slice(0,900)});
for(const k of ['error','warn','log'])console[k]=tell;
if(o.get('noroom'))Object.defineProperty(globalThis,'__ffRoom',{get:()=>0,set(){}});
const gls=[],real=OffscreenCanvas.prototype.getContext;
OffscreenCanvas.prototype.getContext=function(kind,at){if(kind!=='webgl2')return real.call(this,kind,at);
 const g=real.call(this,kind,o.get('noaa')?{...at,antialias:false}:at);if(!g){tell('no webgl2',JSON.stringify(at));return g;}
 if(!gls.includes(g)){gls.push(g);const ext=g.getExtension.bind(g);if(o.get('nopls'))g.getExtension=(n)=>/pixel_local/.test(n)?null:ext(n);const d=ext('WEBGL_debug_renderer_info');
 tell('webgl2',JSON.stringify({chip:d&&g.getParameter(d.UNMASKED_RENDERER_WEBGL),version:g.getParameter(g.VERSION),quick:!!ext('WEBGL_shader_pixel_local_storage'),tex:g.getParameter(g.MAX_TEXTURE_SIZE),buf:g.getParameter(g.MAX_RENDERBUFFER_SIZE),view:Array.from(g.getParameter(g.MAX_VIEWPORT_DIMS)||[]),samples:g.getParameter(g.MAX_SAMPLES),aa:g.getContextAttributes()&&g.getContextAttributes().antialias,lost:g.isContextLost()}));}
 return g;};
self.addEventListener('message',(e)=>{if(e.data.type==='ffgl')tell('graphics at the end',JSON.stringify(gls.map((g)=>({lost:g.isContextLost(),error:g.getError(),w:g.drawingBufferWidth,h:g.drawingBufferHeight}))));});
await import('./ff-w-'+(o.get('rive')||'now')+'.js');const go=self.onmessage;for(const e of q)go(e);`);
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

/** The colour of one pixel of a PNG (8 bit RGB or RGBA, as simctl and Playwright write them). */
const pixel = (file, fx, fy) => {
  const b = fs.readFileSync(file), w = b.readUInt32BE(16), h = b.readUInt32BE(20), n = b[25] === 6 ? 4 : 3, wide = b[24] / 8, bpp = n * wide; const parts = [];
  for (let i = 8; i < b.length;) { const len = b.readUInt32BE(i); if (b.toString('latin1', i + 4, i + 8) === 'IDAT') parts.push(b.subarray(i + 8, i + 8 + len)); i += len + 12; }
  const raw = zlib.inflateSync(Buffer.concat(parts)), row = w * bpp, Y = Math.round(fy * h), X = Math.round(fx * w); let up = Buffer.alloc(row), cur;
  for (let y = 0; y <= Y; y++) { const f = raw[y * (row + 1)]; cur = Buffer.from(raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)));
    for (let i = 0; i < row; i++) { const a = i >= bpp ? cur[i - bpp] : 0, u = up[i], c = i >= bpp ? up[i - bpp] : 0; let v = 0; if (f === 1) v = a; else if (f === 2) v = u; else if (f === 3) v = (a + u) >> 1; else if (f === 4) { const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); v = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; } cur[i] = (cur[i] + v) & 255; }
    up = cur; }
  return [0, 1, 2].map((k) => cur[X * bpp + k * wide]);
};
/** How long until what the page has now is really on the screen: a marker is put on it and looked for in a picture. null = not in time.
 *  (On the simulated iPhone a picture can show the page before, though the app itself says it has moved on.) */
let hue = 0;
const onScreen = async (ms = 40000) => {
  hue = (hue + 1) % 2; const want = hue ? [255, 0, 255] : [0, 0, 255], f = path.join(SHOTS, '_marker.png'), t0 = Date.now(); let took = null;
  const put = await run(`document.getElementById('ff-mark')?.remove(); const d = document.createElement('div'); d.id = 'ff-mark'; d.style.cssText = 'position:fixed;left:0;top:40%;width:100%;height:20%;z-index:2147483647;pointer-events:none;background:rgb(${want})'; document.body.append(d); return 1`, 30000);
  const near = (c) => c.every((v, i) => Math.abs(v - want[i]) < 60);
  while (put && Date.now() - t0 < ms) { await phone.shot(f); if (near(pixel(f, 0.5, 0.5))) { took = Date.now() - t0; break; } await sleep(150); }
  await run(`document.getElementById('ff-mark')?.remove(); return 1`);
  for (let i = 0; took !== null && i < 40; i++) { await sleep(150); await phone.shot(f); if (!near(pixel(f, 0.5, 0.5))) break; }
  fs.rmSync(f, { force: true }); return took;
};
const go = (route) => run(`history.pushState({}, '', ${JSON.stringify(route)}); dispatchEvent(new PopStateEvent('popstate', { state: {} })); return 1`);
/** Words a person can really see: on the screen, with nothing on top of them. (Until 2027-01-01 the words behind a win screen counted.) */
const SEE = `(window.__see = window.__see || ((w) => { const it = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; (n = it.nextNode());) { if (!n.data.toLowerCase().includes(w.toLowerCase())) continue; const g = document.createRange(); g.selectNodeContents(n); const b = g.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2; if (!b.width || x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue; const top = document.elementFromPoint(x, y), own = n.parentElement; if (top && (top.contains(own) && top !== document.body && top !== document.documentElement || own.contains(top))) return true; } return false; }))`;
const seen = (w) => `${SEE}(${JSON.stringify(w)})`;
const READY = `!document.getElementById('ff-splash')`;
const PAGES = [['home', '/', 'MISSION'], ['fuel', '/track', 'NUTRITION'], ['train', '/workout', 'TRAIN'], ['steps', '/steps', 'STEP ANALYTICS'], ['pro', '/pro', 'Pro'], ['lab', '/lab', 'BIOMECHANICS LAB'],
  ['community', '/community', 'That hill'], ['profile', '/profile', 'Alex'], ['settings', '/settings', 'SETTINGS'], ['recovery', '/wellness', 'RECOVERY'], ['outdoor', '/explore', 'OUTDOOR'], ['library', '/library', 'LIBRARY'],
  ['analytics', '/analytics', 'ANALYTICS'], ['mealplan', '/meal-plan', 'MEAL PLANS'], ['macros', '/nutrition-goals', 'MACRO SPLIT'], ['badges', '/achievements', 'ACHIEVEMENTS'], ['squads', '/squads', 'Create squad'], ['delete', '/delete-account', 'Delete your account']];

try {
  phone.look('dark'); await phone.launch();
  ok('the app starts and answers', await until(`typeof window.__e2eSignIn === 'function'`, 150000), `${polls} polls, ${errors.join(' | ')}`);
  ok('CONTROL: the page check says no to words that are not there', !(await until(`document.body.innerText.includes('no such words 4711')`, 1500)));
  await run(`localStorage.setItem('ff-theme', 'dark'); localStorage.setItem('ff_stickers', 'off'); localStorage.setItem('ff_ai_consent', 'no'); localStorage.setItem('ff_streak_seen_${UID}', '5'); const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return String(k).startsWith('ff_weekly_recap_') ? '1' : g.call(this, k); }; return 1`);
  if (process.env.IOS_ONLY === 'fitty') {
    console.log(`      ${JSON.stringify(await run(`return { ua: navigator.userAgent, cores: navigator.hardwareConcurrency, off: typeof OffscreenCanvas, fin: typeof FinalizationRegistry }`))}`);
    const works = [];
    for (const [name, o] of [['as in the app', {}], ['quick path off', { nopls: 1 }], ['no extra room', { noroom: 1 }], ['newer engine', { rive: 'next' }], ['edges not smoothed', { noaa: 1 }], ['small file', { file: 'fitty_rig' }]]) {
      if (o.rive && !fs.existsSync(`${process.env.IOS_DIST || 'dist'}/rive/ff-${o.rive}.wasm`)) { console.log(`      ${name}: not in this build`); continue; }
      const c = { rive: 'now', tint: 'blaze', file: 'fitty_live', ...o };
      const out = await run(`const c = ${JSON.stringify(c)}, t0 = performance.now(), log = [], at = () => Math.round(performance.now() - t0);
        const w = new Worker('/assets/ff-probe-worker.js?' + new URLSearchParams(Object.fromEntries(Object.entries(c).filter(([k]) => /^no|rive/.test(k)))), { type: 'module' });
        const u = (p) => new URL(p, location.href).href, cv = document.createElement('canvas'); cv.width = 480; cv.height = 780;
        cv.style.cssText = 'position:fixed;inset:0;margin:auto;width:240px;height:390px;z-index:99999;background:#000'; document.body.append(cv); const off = cv.transferControlToOffscreen();
        const end = await new Promise((done) => { setTimeout(() => done('no answer in 75 s'), 75000);
          w.onerror = (e) => done('worker error: ' + e.message);
          w.onmessage = (e) => { const m = e.data; if (m.type === 'log') { if (log.length < 12 && !/deprecated/.test(m.m)) log.push(at() + ' ms ' + m.m); return; } if (m.type === 'fired') return; log.push(at() + ' ms ' + m.type + (m.ok === undefined ? '' : ' ' + m.ok)); if (m.type === 'fail') done(m.reason); if (m.type === 'playing') setTimeout(() => done('PLAYS'), 4000); };
          w.postMessage({ type: 'mount', id: 1, canvas: off, wasm: u('/rive/ff-' + c.rive + '.wasm'), src: u('/animations/' + c.file + '.riv'), tint: c.tint, stateMachine: 'MascotSM', alignBottom: true, numbers: {}, bools: {}, rehearsal: { width: 846, height: 1376, blocks: 8, stateMachine: 'MascotSM' } }, [off]); });
        w.postMessage({ type: 'ffgl' }); await new Promise((r) => setTimeout(r, 800)); window.__probe = () => { w.terminate(); cv.remove(); }; return { end, log };`, 90000);
      if (out?.end === 'PLAYS') works.push(name);
      await phone.shot(`${SHOTS}/fitty_${works.length}_${name.replace(/\W+/g, '_')}.png`);
      await run('window.__probe?.(); return 1');
      console.log(`      ${name}: ${out ? `${out.end}\n        ${out.log.join('\n        ')}` : 'the page did not answer'}`);
    }
    ok('Fitty plays on his own thread as in the app', works.includes('as in the app'), `works: ${works.join(', ') || 'none'}`);
    console.log(`\n${pass}/${pass + fail} passed`); await phone.end(); server.close(); process.exit(fail ? 1 : 0);
  }
  // A fresh simulator can leave its first requests unanswered for half a minute: try again, and say how often it took.
  let signed, tries = 0;
  while (signed !== 'in' && tries < 3) { tries++; signed = await run(`await window.__e2eSignIn(${JSON.stringify(EMAIL)}, ${JSON.stringify(PASSWORD)}); return 'in'`, 40000); if (signed !== 'in') await sleep(5000); }
  console.log(`      signed in at try ${tries}: ${JSON.stringify(signed)}`);
  ok('signs in', signed === 'in', JSON.stringify(signed));
  // Without an account every page below is the sign-in page: 40 minutes that say nothing.
  if (signed !== 'in') { await phone.shot(`${SHOTS}/no_sign_in.png`); throw new Error('not signed in, so the walk stops here'); }

  if (process.env.IOS_ONLY === 'lost') {
    // the share of his canvas that has him in it, or why there is none
    const look = () => run(`const b = [...document.querySelectorAll('[data-rive-name=fitty_live]')].find((e) => e.getBoundingClientRect().width); const still = [...document.querySelectorAll('[data-testid=fitty-live-still]')].some((e) => { const q = e.getBoundingClientRect(); return q.width > 40 && q.height > 40; });
      const c = b?.querySelector('canvas'); if (!c || !c.width) return { state: b?.dataset.rive ?? 'none', still, part: 0 };
      const k = document.createElement('canvas'); k.width = 96; k.height = 156; const x = k.getContext('2d'); x.drawImage(c, 0, 0, 96, 156); const d = x.getImageData(0, 0, 96, 156).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++;
      return { state: b.dataset.rive, still, part: Math.round((n / (96 * 156)) * 1000) / 10 };`);
    const lose = () => run(`return await new Promise((done) => { setTimeout(() => done(false), 3000); window.__workers.forEach((w) => { w.addEventListener('message', (e) => { if (e.data.type === 'fflost' && e.data.ok) done(true); }); w.postMessage({ type: 'fflose' }); }); })`);
    const wait = async (f, ms) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await look(); if (v && f(v)) return v; await sleep(300); } return v; };
    const whole = (v) => v.state === 'playing' && v.part > 8;
    const a = await wait(whole, 25000); ok('he plays on Home', whole(a), JSON.stringify(a)); await phone.shot(`${SHOTS}/lost_0.png`);
    for (let n = 1; n <= 3; n++) {
      const gone = await lose(); if (gone !== true) { ok('the test did take the surface away', false, JSON.stringify(gone)); break; }
      await sleep(700); const m = await look(); await sleep(1500); const v = await wait(whole, 15000);
      ok(`surface taken away, time ${n}: he is whole again`, whole(v), JSON.stringify(v)); console.log(`      just after: ${JSON.stringify(m)}, then: ${JSON.stringify(v)}`);
      if (n === 1) await phone.shot(`${SHOTS}/lost_1.png`);
      if (!whole(v)) break;
    }
    await lose(); await sleep(6000); const e = await look();
    ok('after too many losses his still picture stays', e?.still && e.state !== 'playing', JSON.stringify(e)); await phone.shot(`${SHOTS}/lost_4.png`);
    ok('no crash reached the page', !errors.some((m) => /bounds|wasm/i.test(m)), errors.join(' | '));
    console.log(`\n${pass}/${pass + fail} passed`); await phone.end(); server.close(); process.exit(fail ? 1 : 0);
  }
  // A long silence here with a CRASHED: SimMetalHost (AppleParavirtGPU) is GitHub's virtual Mac losing its pretend graphics chip: the page waits
  // until WebKit's graphics process is back, 40 s on a busy Mac (runs 53276547037, 53278139017). A real iPhone has no such driver.
  // How long Home leaves the person waiting: the longest time the page answered nothing in its first 60 s.
  const listen = async (round) => {
    let longest = 0, last = Date.now(), caught = 0; const end = Date.now() + 60000;
    // `sample` stops the process for a moment only; it is started beside the walk, which goes on asking
    const watch = setInterval(() => { if (!UDID || caught >= 2 || Date.now() - last < 5000 + caught * 6000) return; caught++;
      spawn('sh', ['-c', `uptime; ps -Ao pid,pcpu,comm -r | head -12; for p in $(pgrep -f 'WebKit.WebContent|WebKit.GPU|App.app/App'); do sample $p 3 -file '${SHOTS}/silent_${round}_${caught}_'$p.txt >/dev/null 2>&1 & done; wait`], { stdio: ['ignore', 'inherit', 'inherit'] }); }, 500);
    while (Date.now() < end) { const a = await run('return 1', 60000); const now = Date.now(); longest = Math.max(longest, now - last); last = now; if (!a) break; await sleep(200); }
    clearInterval(watch); return longest;
  };
  /** Apple's own reports of whatever crashed in this run, beside the pictures: who, and the top of the thread that fell. */
  const crashes = () => { if (!UDID) return 0; const from = path.join(process.env.HOME, 'Library/Logs/DiagnosticReports'); let n = 0;
    for (const f of fs.existsSync(from) ? fs.readdirSync(from).filter((x) => /\.ips$/.test(x)) : []) { const to = path.join(SHOTS, `crash_${f}`); if (fs.existsSync(to)) continue; fs.copyFileSync(path.join(from, f), to); n++;
      try { const t = fs.readFileSync(to, 'utf8'), d = JSON.parse(t.slice(t.indexOf('\n') + 1)), th = d.threads.find((x) => x.triggered) ?? d.threads[0];
        console.log(`      CRASHED: ${d.procName} ${d.captureTime} ${JSON.stringify(d.exception)} ${JSON.stringify(d.termination ?? {})} ${JSON.stringify(d.asi ?? {})}\n        ${th.name ?? th.queue ?? ''}\n        ${th.frames.slice(0, 22).map((x) => `${d.usedImages[x.imageIndex]?.name} ${x.symbol ?? x.imageOffset}`).join('\n        ')}`); } catch (e) { console.log(`      crash report ${f} not read: ${e.message}`); } }
    return n; };
  const longest = await listen(1);
  ok('Home answers while Fitty is being prepared (never silent for 10 s)', longest < 10000, `${longest} ms`); console.log(`      longest silence ${longest} ms; the page's own gaps [at, ms]: ${JSON.stringify(await run('return window.__gaps'))}`);
  if (process.env.IOS_ONLY === 'silent') {
    for (let n = 2; n <= 3; n++) {
      phone.stop(); for (const a of [['uninstall', UDID, ID], ['install', UDID, process.env.SIM_APP]]) execFileSync('xcrun', ['simctl', ...a]); await sleep(2000); await phone.launch(); await until(`typeof window.__e2eSignIn === 'function' && ${READY}`, 90000);
      const again = await run(`await window.__e2eSignIn(${JSON.stringify(EMAIL)}, ${JSON.stringify(PASSWORD)}); return 'in'`, 40000);
      const ms = await listen(n); ok(`fresh install ${n}: Home answers`, again === 'in' && ms < 10000, `signed in: ${again}, longest ${ms} ms, gaps ${JSON.stringify(await run('return window.__gaps'))}`);
    }
    await sleep(15000); crashes();
    console.log(`\n${pass}/${pass + fail} passed`); await phone.end(); server.close(); process.exit(fail ? 1 : 0);
  }
  { const f = path.join(SHOTS, '_marker.png'); await phone.shot(f); ok('CONTROL: without the marker its colour is not found', !pixel(f, 0.5, 0.5).every((v, i) => Math.abs(v - [255, 0, 255][i]) < 60)); fs.rmSync(f, { force: true }); }
  await run(`const g = navigator.geolocation; window.__asked = 0; for (const k of ['getCurrentPosition', 'watchPosition']) { const f = g[k].bind(g); g[k] = (...a) => { window.__asked++; return f(...a); }; } return 1`);
  const bad = [];
  for (const [name, route, words] of PAGES) {
    errors.length = 0; await go(route);
    const shown = await until(`${READY} && location.pathname === ${JSON.stringify(route)} && ${seen(words)}`, 25000);
    await until(`!/(^|\\n)(Loading|Building your)/.test(document.body.innerText)`, 8000);
    await sleep(2500); // the figure in the lab and the short notices need a moment more
    if (name === 'lab' || name === 'train') await sleep(4500);
    const info = await run(`return { broke: /Something broke/i.test(document.body.innerText), wide: document.documentElement.scrollWidth - innerWidth, w: innerWidth, h: innerHeight }`, 6000);
    const late = await onScreen(); await phone.shot(`${SHOTS}/${name}.png`);
    const why = [late === null && 'not on the screen in 40 s', !shown && `"${words}" is not to be seen`, !info && 'no answer', info?.broke && 'Something broke', info?.wide > 1 && `${info.wide} px too wide`, errors.length && `error: ${errors.slice(0, 3).join(' | ')}`].filter(Boolean);
    console.log(`      ${name}: ${why.length ? why.join(', ') : 'fine'} ${JSON.stringify(info)} on the screen after ${late} ms`);
    if (why.length) bad.push(`${name}: ${why.join(', ')}`);
  }
  const under = await run(`const d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000'; document.body.append(d); const a = ${seen('Delete your account')}; d.remove(); return [a, ${seen('Delete your account')}]`);
  ok('CONTROL: words behind a full-screen cover do not count, the same words without it do', under?.[0] === false && under?.[1] === true, JSON.stringify(under));
  ok(`all ${PAGES.length} pages open in the signed-in app`, bad.length === 0, bad.join('\n      '));

  if (UDID) { // A bright block is scrolled up behind the clock: it must be covered there (clockStrip in AppDelegate.swift).
    await go('/settings'); await until(`${READY}`, 15000); const f = path.join(SHOTS, 'clock.png');
    await run(`const d = document.createElement('div'); d.id = 'ff_under'; d.style.cssText = 'position:absolute;top:0;left:0;right:0;height:3000px;z-index:30;background:#f0f'; document.body.append(d); scrollTo(0, 400); return scrollY`);
    const bright = (y) => { const p = pixel(f, 0.04, y); return !!p && [255, 0, 255].every((v, i) => Math.abs(p[i] - v) < 60); };
    await sleep(3000); await phone.shot(f); const behind = bright(0.035), below = bright(0.09);
    await run(`document.getElementById('ff_under').remove(); scrollTo(0, 0); return 1`); fs.rmSync(f, { force: true });
    // Without the strip the same block WAS seen there (run 53077880286), so this can fail.
    ok('CONTROL: the block is on the screen right below the clock', below);
    ok('a scrolled page does not show behind the clock', !behind);
  }
  ok('no page asks for the location by itself', await run('return window.__asked') === 0, String(await run('return window.__asked')));
  if (!UDID) { await go('/explore'); await sleep(1500); await run(`[...document.querySelectorAll('button')].find((e) => /Start run/.test(e.innerText))?.click()`); await sleep(1000); ok('CONTROL: Start on the Outdoor page does ask', await run('return window.__asked') > 0); }
  await go('/steps'); ok('the steps saved for today are on the screen', await until(seen('6,240'), 8000), String(await run(`return document.body.innerText.slice(0, 300)`)));

  // Coach: the AI question, "Not now", and the app's own answer.
  await run(`localStorage.removeItem('ff_ai_consent'); return 1`); await go('/coach'); await until(`${READY} && document.querySelector('textarea')`); await sleep(1500);
  ok('the coach page is the one to be seen', await until(`(() => { const b = document.querySelector('textarea')?.getBoundingClientRect(); const e = b && document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return e?.tagName === 'TEXTAREA'; })()`, 15000), String(await run(`const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return location.pathname + ' ' + e?.outerHTML.slice(0, 200)`)));
  await onScreen(); await phone.shot(`${SHOTS}/coach_start.png`);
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
  // The same start with and without Fitty's thread: what does he cost the rest of the app?
  for (const off of [false, true, false, true]) {
    await run(`localStorage.${off ? "setItem('ff_test_nofitty', '1')" : "removeItem('ff_test_nofitty')"}; return 1`); phone.stop(); await sleep(1500); await phone.launch(); const t0 = Date.now();
    await until(`${READY} && document.body.innerText.includes('MISSION')`, 60000); const home = Date.now() - t0, first = await onScreen(); const took = [];
    for (const route of ['/track', '/steps', '/', '/workout', '/pro']) { await go(route); await sleep(400); took.push(await onScreen()); }
    const gaps = await run('return window.__gaps');
    console.log(`      start ${off ? 'WITHOUT' : 'with'} his thread: Home after ${home} ms, on the screen +${first}; five page changes on the screen after ${took.join(', ')} ms; silent (at, ms) ${JSON.stringify(gaps)}`);
  }
  await run(`localStorage.removeItem('ff_test_nofitty'); return 1`);
  crashes();
  ok('the app is still running at the end', phone.alive());
  ok('Fitty was never started again on the page\'s own thread', !notes.some((n) => /on this thread instead/.test(n)), notes.join(' | '));
} catch (e) { ok('the run finished', false, e.stack); }
console.log(`\n${pass}/${pass + fail} passed`);
await phone.end(); server.close(); process.exit(fail ? 1 : 0);
