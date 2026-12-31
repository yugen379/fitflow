#!/usr/bin/env node
// Celebration sounds and voices on a browser with the iPhone's rule: sound only wakes from inside a touch.
// Chromium with --autoplay-policy=user-gesture-required keeps that rule for media elements; for the sound
// engine the page is given the same rule (Safari's own behaviour, imitated). A real iPhone is still the last word. The engine is built before any touch, one touch lands on an empty spot, and long after it a timer
// (as a celebration does) asks for an effect and a voice. What is measured is the signal reaching the speaker.
// Control: the same page with the sources of `--control=<commit>` (default 95a9b5b, before the fix) must be silent.
//   npm run proof:iphonesound
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';

const control = process.argv.find((a) => a.startsWith('--control='))?.slice(10) ?? '95a9b5b';
const root = resolve('.');
const voice = readdirSync('public/sounds/voice/workout').find((f) => f.endsWith('.mp3'));
const bundle = async (commit) => (await build({
  stdin: { contents: "import * as w from './src/components/fitty/winSfx.ts'; window.W = w;", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, format: 'iife', define: { 'import.meta.env': '{"BASE_URL":"/"}' }, logLevel: 'error',
  plugins: commit ? [{ name: 'old', setup(b) {
    b.onLoad({ filter: /[\\/]src[\\/].*\.tsx?$/ }, (a) => ({ contents: execFileSync('git', ['show', `${commit}:./${relative(root, a.path).replaceAll('\\', '/')}`], { encoding: 'utf8' }), loader: a.path.endsWith('x') ? 'tsx' : 'ts' }));
  } }] : [],
})).outputFiles[0].text;
const code = { new: await bundle(), old: await bundle(control) };
// Runs in the page by itself: anything Playwright evaluates counts as a touch, so it may only look at the end.
const scene = async (src) => {
  const wait = (ms) => new Promise((k) => setTimeout(k, ms));
  window.W.warmSfx();
  await wait(7500); // the test's one touch comes at about 1.5 s and is long over
  window.W.sfx.open(); const effect = await window.__peak(1200);
  window.W.say(src); const speech = await window.__peak(2500);
  window.__done = { effect, speech, state: window.__ctx?.state ?? 'none', media: window.__media };
};
const server = createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/') { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(`<body style="height:600px">page<script>localStorage.setItem('ff_victory_sound','on')</script><script src="/${u.search.slice(1)}.js"></script><script>(${scene})(${JSON.stringify(`/sounds/voice/workout/${voice}`)})</script>`); return; }
  if (code[u.pathname.slice(1, -3)]) { r.setHeader('content-type', 'text/javascript; charset=utf-8'); r.end(code[u.pathname.slice(1, -3)]); return; }
  const f = join('public', decodeURIComponent(u.pathname));
  if (u.pathname.includes('..') || !existsSync(f)) { r.statusCode = 404; r.end(); return; }
  r.setHeader('content-type', f.endsWith('.mp3') ? 'audio/mpeg' : 'application/octet-stream'); r.end(readFileSync(f));
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });

const run = async (which, touch) => {
  const page = await (await browser.newContext({ hasTouch: true, viewport: { width: 400, height: 700 } })).newPage();
  await page.addInitScript(() => {
    window.__media = []; window.__taps = [];
    // Safari's rule for the sound engine, which Chromium does not keep here: asleep until resume() inside a touch.
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor(...a) { super(...a); void super.suspend(); }
      resume() { return navigator.userActivation.isActive ? super.resume() : new Promise(() => {}); }
    };
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to === this.context.destination) { const m = this.context.createAnalyser(); connect.call(this, m); window.__taps.push(m); window.__ctx = this.context; }
      return connect.call(this, to, ...rest);
    };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { return play.call(this).then(() => { window.__media.push('played'); }, (e) => { window.__media.push(e.name); throw e; }); };
    window.__peak = async (ms) => { let p = 0; const t = performance.now(); while (performance.now() - t < ms) { for (const m of window.__taps) { const d = new Float32Array(m.fftSize); m.getFloatTimeDomainData(d); for (const v of d) p = Math.max(p, Math.abs(v)); } await new Promise((k) => setTimeout(k, 15)); } return p; };
  });
  await page.goto(url + '?' + which);
  await page.waitForTimeout(1500);
  if (touch) await page.touchscreen.tap(200, 500);
  await page.waitForTimeout(11500);
  const result = await page.evaluate(async () => { for (let i = 0; i < 100 && !window.__done; i++) await new Promise((k) => setTimeout(k, 100)); return window.__done; });
  await page.close();
  return result;
};
const [now, before, untouched] = await Promise.all([run('new', true), run('old', true), run('new', false)]);
await browser.close(); server.close();
const show = (r) => `effect ${r.effect.toFixed(3)}, voice ${r.speech.toFixed(3)}, engine ${r.state}, media element ${r.media.join('/') || 'not used'}`;
let bad = 0;
const check = (ok, name, r) => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${show(r)}`); };
check(now.effect > 0.01 && now.speech > 0.01, 'after one touch, a later celebration is heard', now);
check(now.media.includes('NotAllowedError'), 'the browser really refuses the voice as a media element', now);
check(before.effect < 0.001 && before.speech < 0.001, `control ${control}: silent before the fix`, before);
check(untouched.effect < 0.001 && untouched.speech < 0.001, 'control: silent without any touch', untouched);
process.exit(bad ? 1 : 0);
