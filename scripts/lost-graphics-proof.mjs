/**
 * The phone takes the graphics away: no 3D picture may throw or stay empty.
 *
 * iPhone walk, 2027-01-01: "null is not an object (evaluating 'i.getShaderInfoLog(P).trim')" on the Steps page.
 * All six three.js pictures are mounted for real, in Safari's engine and in Chromium. Their contexts are taken away while
 * the shaders are being linked, just before the first shader is made, and again on finished pictures. CONTROL: with the guard switched off the same loss must throw.
 * Run: npm run proof:lostgraphics
 */
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { chromium, webkit } from 'playwright';

setTimeout(() => { console.log('FAIL  out of time'); process.exit(1); }, 150000).unref();
const NAMES = ['bars', 'dial', 'macros', 'rings', 'streak', 'orb'];
const ENTRY = `import '/src/index.css';
import React, { useState } from 'react'; import { createRoot } from 'react-dom/client';
import { StepBars3D } from '/src/components/3d/StepBars3D'; import { StepDial } from '/src/components/3d/StepDial';
import { MacroOrbitals } from '/src/components/3d/MacroOrbitals'; import { VolumetricRings } from '/src/components/3d/VolumetricRings';
import { StreakMonument } from '/src/components/3d/StreakMonument'; import { AIEntityOrb } from '/src/components/3d/AIEntityOrb';
const bars = ['M','T','W','T2','F','S','Su'].map((label, i) => ({ label, steps: 2000 + i * 1200, isToday: i === 6 }));
const macros = [['protein','#c6ff3d'],['carbs','#3dd5ff'],['fat','#ffb23d']].map(([id, color]) => ({ id, label: id, grams: 60, targetG: 120, color }));
const rings = ['move','eat','recover'].map((id) => ({ id, label: id, value: 5, goal: 10, unit: 'x', color: '#c6ff3d' }));
const box = { width: 300, height: 190 };
const all = { bars: <StepBars3D bars={bars} goal={7000} />, dial: <StepDial ratio={0.6} className="w-full h-full" />, macros: <MacroOrbitals macros={macros} className="w-full h-full" />, rings: <VolumetricRings rings={rings} className="w-full h-full" />, streak: <StreakMonument streak={9} bestStreak={12} className="w-full h-full" />, orb: <AIEntityOrb className="w-full h-full" /> };
const App = () => <>{Object.entries(all).map(([k, v]) => <div key={k} id={k} style={box}>{v}</div>)}</>;
createRoot(document.getElementById('root')).render(<App />);`;
let swapped = 0;
const server = await createServer({
  configFile: false, root: process.cwd(), logLevel: 'error', server: { port: 5397, host: '127.0.0.1', hmr: false, watch: null }, cacheDir: 'node_modules/.vite-lostgraphics',
  optimizeDeps: { entries: [], include: ['react', 'react-dom/client', 'three', '@react-three/fiber'] },
  plugins: [{
    name: 'lost', enforce: 'pre',
    resolveId: (id) => (id === '/lost-entry.tsx' ? id : null),
    load: (id) => (id === '/lost-entry.tsx' ? ENTRY : null),
    transform(code, id) {
      if (!/SafeCanvas\.tsx$/.test(id.split('?')[0])) return null;
      const out = code.replace('gl.debug.checkShaderErrors = false;', 'gl.debug.checkShaderErrors = !!window.__old;').replace('setLostKey(canvasKey)', 'window.__old || setLostKey(canvasKey)').replace('if (ctx.isContextLost()) return lost();', 'if (window.__old) return draw(scene, camera); if (ctx.isContextLost()) return lost();');
      if (out.includes('= !!window.__old') && out.includes('__old || setLostKey') && out.includes('__old) return draw')) swapped += 1;
      return out;
    },
    configureServer(s) { s.middlewares.use(async (q, r, next) => { if (!q.url.startsWith('/lost.html')) return next(); r.setHeader('content-type', 'text/html'); r.end(await s.transformIndexHtml('/lost.html', '<!doctype html><body><div id="root"></div><script type="module" src="/lost-entry.tsx"></script></body>')); }); },
  }, react(), tailwindcss()],
});
await server.listen();
let bad = 0;
const check = (ok, name, extra = '') => { if (!ok) bad += 1; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `\n      ${extra}` : ''}`); };
const open = async (browser, mode, old) => {
  const page = await browser.newPage({ viewport: { width: 400, height: 1300 } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 120)));
  await page.addInitScript(([m, o]) => {
    window.__old = o; window.__taken = 0; window.__gls = [];
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (...a) {
      const gl = get.apply(this, a);
      if (gl && /webgl/.test(a[0]) && !gl.__seen) {
        gl.__seen = true; const link = gl.linkProgram;
        gl.linkProgram = function (p) { link.call(this, p); if (!window.__gls.includes(gl)) { window.__gls.push(gl); if (m === 'linking') { gl.getExtension('WEBGL_lose_context').loseContext(); window.__taken += 1; } } };
        const make = gl.createShader; // 'creating': gone just before the first shader, as in the iPhone walk of run 53084111331
        gl.createShader = function (t) { if (!window.__gls.includes(gl) && m === 'creating') { window.__gls.push(gl); gl.getExtension('WEBGL_lose_context').loseContext(); window.__taken += 1; } return m === 'creating' ? null : make.call(this, t); }; // an iPhone gives null here
      }
      return gl;
    };
  }, [mode, old]);
  await page.goto('http://127.0.0.1:5397/lost.html');
  await page.waitForFunction(() => window.__gls.length >= 6, null, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const look = () => page.evaluate((names) => Object.fromEntries(names.map((n) => { const e = document.getElementById(n); return [n, e ? { canvas: e.querySelectorAll('canvas').length, drawn: [...e.querySelectorAll('*')].filter((x) => { const r = x.getBoundingClientRect(); const s = getComputedStyle(x); return r.width > 8 && r.height > 8 && x.tagName !== 'CANVAS' && (s.backgroundImage !== 'none' || s.backgroundColor !== 'rgba(0, 0, 0, 0)' || x.tagName.toLowerCase() === 'svg'); }).length } : null]; })), NAMES);
  const before = await look();
  if (mode === 'finished') { await page.evaluate(() => window.__gls.forEach((g) => { g.getExtension('WEBGL_lose_context').loseContext(); window.__taken += 1; })); await page.waitForTimeout(1200); }
  const r = { errors, before, after: await look(), taken: await page.evaluate(() => window.__taken) };
  await page.close(); return r;
};
const say = (o) => NAMES.map((n) => `${n} ${o[n] ? `${o[n].canvas}/${o[n].drawn}` : 'gone'}`).join(', ');
const flat = (o) => NAMES.every((n) => o[n] && o[n].canvas === 0 && o[n].drawn > 0);
await Promise.all([['webkit', webkit], ['chromium', chromium]].map(async ([name, type]) => {
  const browser = await type.launch();
  const well = await open(browser, 'never', false);
  check(NAMES.every((n) => well.after[n]?.canvas === 1) && !well.errors.length, `${name}: with its graphics every picture is 3D`, `canvas/flat: ${say(well.after)} ${well.errors[0] ?? ''}`);
  const old = await open(browser, 'linking', true);
  check(old.taken >= 6 && old.errors.some((e) => /null/.test(e)) && !flat(old.after), `${name}: CONTROL: without the guard the loss throws and nothing flat is shown`, `taken ${old.taken}, errors ${old.errors.length}: ${old.errors[0] ?? 'none'}`);
  const early = await open(browser, 'creating', true);
  check(early.taken >= 6 && early.errors.some((e) => /shaderSource/.test(e)), `${name}: CONTROL: without the guard a loss before the first shader throws as on the iPhone`, `taken ${early.taken}, errors ${early.errors.length}: ${early.errors[0] ?? 'none'}`);
  for (const mode of ['linking', 'creating', 'finished']) {
    const r = await open(browser, mode, false);
    check(r.taken >= 6 && !r.errors.length, `${name}: graphics taken while ${mode}: nothing throws`, `taken ${r.taken} ${r.errors[0] ?? ''}`);
    check(flat(r.after), `${name}: graphics taken while ${mode}: all six show their flat drawing`, `canvas/flat: ${say(r.after)}`);
  }
  await browser.close();
}));
check(swapped > 0, 'the control really switched the guard off');
await server.close();
console.log(bad ? `\n${bad} FAILED` : '\nALL PASSED'); process.exit(bad ? 1 : 0);
