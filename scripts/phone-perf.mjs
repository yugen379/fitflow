// Frame pacing of the reward celebrations on a real phone: the same flow and the same numbers as
// proof:celebrate's pacing run (scripts/celebrate-evidence.mjs), measured in the phone's own Chrome.
//
// It drives the QA demo (zz-preview/qa/flow.html, served on the laptop by
//   npx vite --config zz-preview/vite.qa.mjs   (port 5299)
// and opened on the phone at localhost:5299 through `adb reverse`) over the Chrome DevTools Protocol,
// with the phone's DevTools socket forwarded to the laptop:
//   adb forward tcp:9333 localabstract:chrome_devtools_remote
//
// What it does, and what it does NOT do (so the numbers are the phone's, not the probe's):
//   - finds the open tab at localhost:5299/zz-preview/qa/flow.html (it never opens or closes a tab)
//   - installs the rAF-gap logger + Long Animation Frame / longtask observers (celebrate-lib
//     PACE_INSTRUMENT) for the next load, reloads the tab, and waits for the demo menu
//   - plays the 3 missions and the Grand Finale with touch taps on the ready buttons
//   - NO screencast, NO screenshots, NO CPU throttling, NO device emulation: the page draws exactly
//     as it does in the owner's hand. Between beats it only polls two small functions (~1 ms each).
//   - writes per-screen and per-mission p50/p95/max rAF gaps, the big gaps with their LoAF scripts,
//     CTA times and tap-to-settle times to a summary JSON
//   - at the end it removes its injected script, so the next reload of the tab is clean
//
// Usage:
//   node scripts/phone-perf.mjs [--cdp=http://127.0.0.1:9333] [--match=localhost:5299/zz-preview/qa/flow.html]
//                               [--missions=workout,meal,steps] [--linger=1200] [--out=tmp/phone-perf]
// The page must be in the foreground with the screen on: a hidden tab gets no frames, and the run stops.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACE_INSTRUMENT, runFlow, gapStats, missionStats, bigGaps, screenTable, MISSIONS } from './celebrate-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const CDP = arg('cdp', 'http://127.0.0.1:9333');
const MATCH = arg('match', 'localhost:5299/zz-preview/qa/flow.html');
const LINGER = Number(arg('linger', 1200));
const OUT = path.resolve(ROOT, arg('out', 'tmp/phone-perf'));
const ONLY = arg('missions', '');
const missions = ONLY ? MISSIONS.filter((m) => ONLY.split(',').includes(m.kind)) : MISSIONS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

// ── a minimal CDP client (Node's own WebSocket) ──
const connect = (ws) => new Promise((resolve, reject) => {
  const sock = new WebSocket(ws);
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  sock.addEventListener('message', (ev) => {
    const m = JSON.parse(String(ev.data));
    if (m.id && pending.has(m.id)) {
      const { ok, ko } = pending.get(m.id); pending.delete(m.id);
      if (m.error) ko(new Error(`${m.error.message} (${m.error.code})`)); else ok(m.result);
    } else if (m.method) (listeners.get(m.method) || []).forEach((f) => f(m.params));
  });
  sock.addEventListener('close', () => pending.forEach(({ ko }) => ko(new Error('the DevTools socket closed (is the tab still open?)'))));
  sock.addEventListener('error', () => reject(new Error(`cannot open ${ws}`)));
  sock.addEventListener('open', () => resolve({
    send: (method, params = {}) => new Promise((ok, ko) => { id += 1; pending.set(id, { ok, ko }); sock.send(JSON.stringify({ id, method, params })); }),
    on: (method, f) => listeners.set(method, [...(listeners.get(method) || []), f]),
    close: () => sock.close(),
  }));
});

const main = async () => {
  let tabs;
  try { tabs = await (await fetch(`${CDP}/json/list`)).json(); } catch (e) {
    throw new Error(`no DevTools at ${CDP} (adb forward tcp:9333 localabstract:chrome_devtools_remote?): ${e.message}`);
  }
  const tab = tabs.find((t) => t.type === 'page' && String(t.url).includes(MATCH));
  if (!tab) throw new Error(`no open tab at ${MATCH}; tabs: ${tabs.filter((t) => t.type === 'page').map((t) => t.url).join(', ') || 'none'}`);
  if (!tab.webSocketDebuggerUrl) throw new Error('the tab has no debugger URL (is DevTools already attached to it from chrome://inspect? close that window)');
  log(`tab: ${tab.title} ${tab.url}`);
  const cdp = await connect(tab.webSocketDebuggerUrl);
  const evaluate = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`page: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result.value;
  };
  const errors = [];
  cdp.on('Runtime.exceptionThrown', (p) => errors.push(String(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text).split('\n').slice(0, 6).join(' | ')));
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  const { identifier } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${PACE_INSTRUMENT.toString()})();` });
  let report = null;
  try {
    // a fresh run: the demo keeps finished missions in localStorage (ff_*), and a run that starts
    // mid-flow silently skips the workout mission
    await evaluate("Object.keys(localStorage).filter((k) => k.startsWith('ff_')).forEach((k) => localStorage.removeItem(k))");
    const loaded = new Promise((r) => cdp.on('Page.loadEventFired', r));
    await cdp.send('Page.reload', { ignoreCache: false });
    await loaded;
    const t0 = Date.now();
    while (!(await evaluate('!!document.querySelector(\'[data-testid="demo-menu"]\') && !!window.__pace'))) {
      if (Date.now() - t0 > 60000) throw new Error('the demo menu did not come up in 60 s after the reload');
      await sleep(250);
    }
    // the demo's own warm-up (the audio engine, the confetti cannon, the Rive files), as in the proof
    await sleep(4000);
    // --fullscreen: the page takes the whole screen (no address bar), so the run is at the phone's full
    // viewport (360x790 on the OPPO), the size the celebrations are reviewed at. A DevTools user gesture.
    if (process.argv.includes('--fullscreen')) {
      await cdp.send('Runtime.evaluate', { expression: 'document.documentElement.requestFullscreen({ navigationUI: "hide" })', userGesture: true, awaitPromise: true });
      await sleep(1500);
    }
    const vis = await evaluate('document.visibilityState');
    if (vis !== 'visible') throw new Error(`the tab is ${vis}: unlock the phone and bring Chrome to the front (a hidden tab gets no frames)`);
    const device = await evaluate('({ ua: navigator.userAgent, w: innerWidth, h: innerHeight, dpr: devicePixelRatio, cores: navigator.hardwareConcurrency || null })');
    // the idle frame clock, before the flow: a 60 / 90 / 120 Hz panel shows here
    const idle = await evaluate(`new Promise((done) => { const g = []; let p = 0; const f = (n) => { if (p) g.push(n - p); p = n; if (g.length < 90) requestAnimationFrame(f); else { g.sort((a, b) => a - b); done({ p50: g[45], max: g[89] }); } }; requestAnimationFrame(f); })`);
    log(`device ${device.w}x${device.h} @${device.dpr}, idle frame p50 ${idle.p50.toFixed(1)} ms`);
    await evaluate('window.__pace.track = true');
    const api = {
      eval: async (src) => {
        const v = await evaluate(src);
        // a hidden tab stops drawing: the numbers after that would be meaningless
        if (await evaluate('document.visibilityState') !== 'visible') throw new Error('the tab went to the background mid-run');
        return v;
      },
      tap: async (x, y) => {
        const p = [{ x, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: p });
        await sleep(40);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      },
      log: (...a) => log(...a),
    };
    const taps = await runFlow(api, { missions, linger: LINGER });
    const pace = await evaluate('(() => { const P = window.__pace; P.track = false; return P; })()');
    const stats = gapStats(pace.gaps);
    const frame = idle.p50;
    report = {
      at: new Date().toISOString(), tab: tab.url, device, idleFrame: idle,
      // judged as proof:celebrate judges the laptop: p95 <= 2 frames, no gap over 100 ms
      budget: { p95: Math.max(33, Math.round(2 * frame)), max: 100 },
      perScreen: stats, perMission: missionStats(pace.gaps), screens: screenTable(pace),
      bigGaps: bigGaps(pace, 50), taps, settle: pace.taps, loaf: pace.loaf, longtasks: pace.long, video: pace.video, errors,
    };
    report.over = Object.entries(stats).filter(([k, v]) => k !== 'ALL' && (v.p95 > report.budget.p95 || v.max > report.budget.max)).map(([k, v]) => `${k} p95 ${v.p95} max ${v.max}`);
  } finally {
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier }).catch(() => {});
    cdp.close();
  }
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, 'phone-perf.json');
  writeFileSync(file, JSON.stringify(report, null, 1));
  log('\nscreen                p50     p95     max');
  for (const [k, v] of Object.entries(report.perScreen)) log(`${k.padEnd(20)} ${String(v.p50).padStart(6)}  ${String(v.p95).padStart(6)}  ${String(v.max).padStart(6)}`);
  log('\nper mission:', JSON.stringify(report.perMission));
  log(report.over.length ? `\nover budget (p95 > ${report.budget.p95} ms or a gap > 100 ms): ${report.over.join('; ')}` : '\nevery screen within budget');
  if (errors.length) log(`page errors: ${errors.slice(0, 3).join(' || ')}`);
  log(`\n${file}`);
};

main().catch((e) => { console.error(`phone-perf: ${e.message}`); process.exit(1); });
