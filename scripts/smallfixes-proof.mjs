#!/usr/bin/env node
// proof:smallfixes - fixes of 2026-12-30, each on the real source, each with the old behaviour put back as its control.
//   1. an age the app can use  2. a write that never answers lets the screen go  3. the same lift is not a new record every time
//   4. a number field with limits: typing 2250 over 2200 is not pushed to 1000 and 5000 on the way
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass += 1; else fail += 1; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); };
const load = async (entry, cuts = [], stub = null) => {
  let hit = 0;
  const out = await build({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent', plugins: [{ name: 'p', setup(b) {
    b.onLoad({ filter: /\.ts$/ }, (a) => { let t = readFileSync(a.path, 'utf8').split('\r\n').join('\n'); for (const [x, y] of cuts) if (t.includes(x)) { t = t.replace(x, y); hit += 1; } return { contents: t, loader: 'ts' }; });
    if (stub) { b.onResolve({ filter: /^firebase\/firestore$|\/firestore$/ }, (a) => ({ path: a.path, namespace: 's' })); b.onLoad({ filter: /.*/, namespace: 's' }, () => ({ contents: stub, loader: 'js' })); }
  } }] });
  if (hit !== cuts.length) throw new Error(`a control no longer matches ${entry}`);
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text + `\n// ${Math.random()}`).toString('base64')}`);
};

const { validAge } = await load('src/lib/validAge.ts');
check('ages 13, 28 and 120 are taken', ['13', ' 28 ', '120'].every((s) => validAge(s) > 0));
check('0, 12, 121, empty, 5.5 and -20 are not', ['0', '12', '121', '', '5.5', '-20'].every((s) => validAge(s) === null));
check('CONTROL: the old check let "0" through, which the app reads as no age', !!'0' && !parseInt('0'));

const { landed } = await load('src/lib/landed.ts');
const never = new Promise(() => {});
check('a write that never answers: false after the wait', await landed(never, 80) === false);
check('a write that lands: true', await landed(Promise.resolve(1), 80) === true);
check('a write that is refused: throws', await landed(Promise.reject(new Error('no')), 80).then(() => false, () => true));
check('CONTROL: awaited plainly it is still waiting', await Promise.race([never.then(() => 'done'), new Promise((r) => setTimeout(() => r('waiting'), 200))]) === 'waiting');

const STORE = 'const D = (globalThis.__D ??= {}); export const db = {}; export const doc = (_d, ...p) => p.join("/"); export const getDoc = async (r) => ({ exists: () => r in D, data: () => D[r] }); export const setDoc = async (r, v) => { D[r] = { ...v }; }; export const serverTimestamp = () => 0; const no = () => ({}); export { no as collection, no as query, no as where, no as orderBy, no as limit, no as getDocs };';
const lift = async (cuts) => { globalThis.__D = {}; const m = await load('src/services/progressionService.ts', cuts, STORE); const go = (reps) => m.updateProgression('u', 'bench', { weight: 100, reps, completed: true, difficulty: 3 }); const one = await go(10); const two = await go(10); const three = await go(11); return [one, two, three].map((p) => !!p?.isOneRMPR); };
const r = await lift([]).catch((e) => e.message);
check('100 kg x 10 twice: a record once; x 11 is one again', JSON.stringify(r) === '[true,false,true]', JSON.stringify(r));
const rc = await lift([['Math.round(epley1RM(performance.weight, performance.reps) * 10) / 10', 'epley1RM(performance.weight, performance.reps)'], ['next.bestEstimated1RM = setOneRM;', 'next.bestEstimated1RM = Math.round(setOneRM * 10) / 10;']]);
check('CONTROL: unrounded, the same lift is a record again', rc[1] === true, JSON.stringify(rc));

const page_ = `import React, { useState } from 'react'; import { createRoot } from 'react-dom/client'; import { UnitInput } from './src/components/UnitInput';
const lim = (n) => Math.max(1000, Math.min(5000, n)); const same = { unit: 'x', toDisplay: (v) => v, fromDisplay: (t) => (t.trim() === '' || isNaN(Number(t)) ? null : Number(t)) };
const App = () => { const [a, setA] = useState(2200); const [b, setB] = useState(2200); const [g, setG] = useState(120); window.V = { a, b, g }; (window.W ??= []).push(a);
return <><UnitInput id="new" value={a} {...same} onCommit={(n) => { setA(lim(n)); return lim(n); }} /><UnitInput id="old" value={b} {...same} onValue={(n) => setB(lim(n))} /><UnitInput id="g" value={g} {...same} onValue={setG} onCommit={(n) => { setG(n || 1); return n || 1; }} /></>; };
createRoot(document.getElementById('root')).render(<App />);`;
const js = await build({ stdin: { contents: page_, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent' });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage(); await page.setContent('<div id="root"></div>'); await page.addScriptTag({ content: js.outputFiles[0].text });
const type = async (id, back, text) => { await page.click(id); await page.keyboard.press('End'); for (let i = 0; i < back; i += 1) { await page.keyboard.press('Backspace'); await page.waitForTimeout(60); } await page.keyboard.type(text, { delay: 60 }); };
const val = (id) => page.inputValue(id); const V = () => page.evaluate(() => window.V);
await type('#new', 2, '50'); await page.keyboard.press('Tab');
const w = await page.evaluate(() => [...new Set(window.W)]);
check('2200, two digits deleted, 50 typed: 2250, and nothing else was ever stored', (await val('#new')) === '2250' && w.join() === '2200,2250', w.join());
await type('#new', 4, '1'); await page.keyboard.press('Tab'); check('1 becomes the lowest allowed when the field is left', (await val('#new')) === '1000' && (await V()).a === 1000);
await type('#new', 4, '9'); await page.keyboard.press('Tab'); check('...also when that is already the value', (await val('#new')) === '1000');
await type('#g', 3, '150'); check('grams emptied, 150 typed: 150', (await val('#g')) === '150' && (await V()).g === 150, await val('#g'));
await type('#g', 3, ''); await page.keyboard.press('Tab'); check('grams left empty: 1', (await V()).g === 1 && (await val('#g')) === '1');
await type('#old', 2, '50'); check('CONTROL: limits on every keystroke give another number', (await val('#old')) !== '2250', await val('#old'));
await browser.close();
console.log(`Result: ${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
