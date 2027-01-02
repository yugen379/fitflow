#!/usr/bin/env node
// proof:tabreturn: a dock tab shown again is simply there. React <Activity> runs the page's effects again at every return, so every
// entrance played again and each tap cost 10-20 late frames (owner's phone, 2027-01-02). The REAL DockTabs, with two small pages.
//   1 a motion entrance on the returning page never shows less than its end after its first frame
//   2 neither does a CSS entrance (.ff-cell-in), also not when the "back" mark is taken off 1.5 s later
//   3 the screen the app opens on keeps its entrance
//   4 after a return, an animation started by a press still plays (skipAnimations does not stay on)
//   5 nothing is left invisible
//   6 a page opened behind the splash (lib/tabTour.ts) is really laid out but not to be seen or touched, runs its effects, and is hidden
//     again when the splash leaves; Train and Coach are never opened that way
//   7 what moves all the time or in a tap is not drawn again on every frame (flame, bell dot, dock icon and sparks)
//   CONTROL for 1, 2 and 4: the same run with the cure taken out (or, for 4, never switched back)
//   node scripts/tab-return-proof.mjs

import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer as createViteServer } from 'vite';
import { chromium } from 'playwright';
import { harnessDeps, warmPage } from './vite-warm.mjs';

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) passed += 1; else failed += 1; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); };

const HARNESS = `
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { motion } from 'motion/react';
import '/src/index.css';
import { DockTabs } from '/src/components/layout/DockTabs.tsx';
import { tourTabs, endTour } from '/src/lib/tabTour.ts';
window.__tour = tourTabs; window.__endTour = endTour; window.__ran = [];
const h = React.createElement;
const page = (name) => () => {
  const [x, setX] = useState(0);
  return h('div', null,
    h(motion.div, { id: name + '-motion', initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.5 } }, name),
    h('div', { id: name + '-css', className: 'ff-cell-in' }, name),
    h(motion.div, { id: name + '-press', animate: { x }, transition: { duration: 0.5 }, onClick: () => setX((v) => v + 100) }, 'press'));
};
const quiet = (name) => () => { React.useEffect(() => { window.__ran.push(name); }, []); return h('div', { id: name + '-toured', style: { height: 300 } }, name); };
const tabs = [{ path: '/', Page: page('home') }, { path: '/b', Page: page('b') }, { path: '/track', Page: quiet('track') }, { path: '/workout', Page: quiet('workout') }, { path: '/coach', Page: quiet('coach') }, { path: '/profile', Page: quiet('profile') }];
function App() { const [p, go] = useState('/'); window.__go = go; return h(DockTabs, { tabs, pathname: p }); }
// what each thing looks like in every frame from the page's first
window.__log = []; window.__t0 = performance.now();
const op = (id) => { const e = document.getElementById(id); return e && e.getClientRects().length ? Number(getComputedStyle(e).opacity) : null; };
const tick = () => { window.__log.push({ t: performance.now(), hm: op('home-motion'), hc: op('home-css') }); requestAnimationFrame(tick); };
requestAnimationFrame(tick);
createRoot(document.getElementById('root')).render(h(App));
`;
const HTML = `<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="UTF-8" /></head><body><div id="root"></div><script type="module" src="/@id/virtual:tabreturn"></script></body></html>`;
const take = (code, a, b) => { if (!code.includes(a)) throw new Error(`not in the source: ${a}`); return code.replace(a, () => b); };

const run = async (port, edits = {}, oldCss = '') => {
  const plugin = {
    name: 'tab-return-proof', enforce: 'pre',
    resolveId(s) { return s === 'virtual:tabreturn' ? '\0tabreturn' : null; },
    load(id) { return id === '\0tabreturn' ? HARNESS : null; },
    transform(code, id) {
      const p = id.split('?')[0].replace(/\\/g, '/');
      for (const [file, [a, b]] of Object.entries(edits)) if (p.endsWith(file)) return take(code.replace(/\r\n/g, '\n'), a, b);
      return null;
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/tabreturn.html')) return next();
        res.setHeader('Content-Type', 'text/html');
        res.end(await server.transformIndexHtml(req.url, HTML));
      });
    },
  };
  const vite = await createViteServer({ server: { port, host: '127.0.0.1', strictPort: true, hmr: false }, logLevel: 'silent', optimizeDeps: harnessDeps(HARNESS),
    plugins: [plugin], cacheDir: join(tmpdir(), `fitflow-tabreturn-vite-${port}`) });
  await vite.listen();
  const url = `http://127.0.0.1:${port}/tabreturn.html`;
  await warmPage(browser, url);
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForSelector('#home-motion', { timeout: 60000 });
  await page.waitForTimeout(1200);
  // how long it was seen at less than full, in ms (a frame counts from the one before it)
  const unseen = (key, from) => page.evaluate(([k, f]) => { const l = window.__log.filter((e) => e.t >= f && e[k] !== null); return Math.round(l.reduce((s, e, i) => s + (e[k] < 1 ? (l[i + 1]?.t ?? e.t) - e.t : 0), 0)); }, [key, from]);
  const lowest = (key, from) => page.evaluate(([k, f]) => Math.min(...window.__log.filter((e) => e.t >= f && e[k] !== null).map((e) => e[k])), [key, from]);
  const first = { m: await lowest('hm', 0), c: await lowest('hc', 0) };
  await page.evaluate(() => window.__go('/b'));
  await page.waitForTimeout(400);
  const from = await page.evaluate(() => { const t = performance.now(); window.__go('/'); return t; });
  await page.waitForTimeout(1000);
  await page.evaluate(() => document.getElementById('home-press').click());
  await page.waitForTimeout(200);
  const mid = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.getElementById('home-press')).transform).m41);
  await page.waitForTimeout(1000); // past the 1.5 s of the back mark
  const back = { m: await unseen('hm', from), c: await unseen('hc', from) };
  if (process.env.SHOW) console.log(JSON.stringify(await page.evaluate((f) => window.__log.filter((e) => e.t >= f).slice(0, 14).map((e) => [Math.round(e.t - f), e.hm, e.hc]), from)));
  const end = await page.evaluate(() => ['home-motion', 'home-css'].map((id) => Number(getComputedStyle(document.getElementById(id)).opacity)));
  const look = () => page.evaluate(() => { const m = document.getElementById('track-toured')?.closest('main'); const c = m && getComputedStyle(m); return m ? { shown: m.getClientRects().length > 0, opacity: Number(c.opacity), pointer: c.pointerEvents, inert: m.inert, ran: [...window.__ran] } : null; });
  await page.evaluate(() => { void window.__tour('/'); });
  await page.waitForTimeout(500);
  const during = await look();
  await page.evaluate(() => window.__endTour());
  await page.waitForTimeout(300);
  const after = await look();
  const again = await page.evaluate(async () => { void window.__tour('/'); await new Promise((r) => setTimeout(r, 300)); return document.getElementById('track-toured').closest('main').getClientRects().length > 0; });
  await page.evaluate(() => window.__go('/track'));
  await page.waitForTimeout(300);
  const real = await look();
  if (oldCss) await page.addStyleTag({ content: oldCss });
  const css = await page.evaluate(() => { const probe = (c, p) => { const e = document.createElement('span'); e.className = c; document.body.append(e); const s = getComputedStyle(e, p); const r = { will: s.willChange, name: s.animationName }; e.remove(); return r; }; const glow = probe('breathing-glow', '::after'); const keys = [...document.styleSheets].flatMap(function all(s) { return [...(s.cssRules ?? [])].flatMap((r) => (r.type === CSSRule.KEYFRAMES_RULE ? [r] : r.cssRules ? all(r) : [])); }).filter((r) => r.name === 'ff-breathe').map((r) => r.cssText).join(' ');
    return { flame: probe('ff-flicker').will, hit: probe('ff-dock-hit').will, spark: probe('ff-dock-spark').will, glow: glow.name, glowSelf: probe('breathing-glow').name, keys }; });
  await page.close(); await vite.close();
  return { first, back, mid, end, errors, during, after, again, real, css };
};

let browser;
for (const channel of ['chrome', 'msedge', undefined]) {
  try { browser = await chromium.launch(channel ? { channel, headless: true } : { headless: true }); break; } catch { /* next */ }
}
if (!browser) throw new Error('no browser');
/** Both end on the frame after the page is shown; that first frame is under the tab's own fade. */
const ONE_FRAME = 40;
const PORT = Number(process.env.PROOF_PORT || 5271);
const good = await run(PORT);
check('a motion entrance does not replay on return', good.back.m <= ONE_FRAME, `not full for ${good.back.m} ms`);
check('a CSS entrance does not replay on return', good.back.c <= ONE_FRAME, `not full for ${good.back.c} ms`);
check('the screen the app opens on keeps its entrance', good.first.m < 0.5, `lowest opacity ${good.first.m}`);
check('a press after the return still animates', good.mid > 2 && good.mid < 98, `at ${good.mid.toFixed(0)} of 100 px after 0.2 s`);
check('nothing is left invisible', good.end.every((o) => o === 1), good.end.join(', '));
check('no errors on the page', good.errors.length === 0, good.errors[0] ?? '');
check('behind the splash the page is laid out, at 0.4%, and cannot be touched', !!good.during?.shown && good.during.opacity > 0 && good.during.opacity < 0.01 && good.during.pointer === 'none' && good.during.inert, JSON.stringify(good.during));
check('only Fuel and You run their effects there, not Train and not Coach', ['track', 'profile'].every((n) => good.during?.ran.includes(n)) && !good.during.ran.some((n) => n === 'workout' || n === 'coach'), good.during?.ran.join(', '));
check('it is hidden when the splash leaves, and does not start again', good.after?.shown === false && good.again === false);
check('a real tap then shows it fully', !!good.real?.shown && good.real.opacity === 1 && good.real.pointer !== 'none' && !good.real.inert, JSON.stringify(good.real));
const calm = (c) => [c.flame, c.hit, c.spark].every((w) => w.includes('transform')) && c.glow === 'ff-breathe' && c.glowSelf === 'none' && !/shadow/.test(c.keys);
check('flame, dock icon, sparks and bell dot are not drawn again on every frame', calm(good.css), JSON.stringify(good.css).slice(0, 160));
const iphone = await run(PORT, { '/lib/tabTour.ts': ['isIosApp())', 'true)'] });
check('on the iPhone no tab is opened behind the splash (elsewhere one is, above)', !iphone.during?.shown && good.during?.shown === true, JSON.stringify(iphone.during));
const noCure = await run(PORT, { '/lib/tabReturn.ts': ['skipAnimations = true', 'skipAnimations = false'], '/layout/DockTabs.tsx': ['data-back={back || undefined}', ''] });
check('CONTROL without the cure the motion entrance replays', noCure.back.m > 300, `not full for ${noCure.back.m} ms`);
check('CONTROL without the cure the CSS entrance replays', noCure.back.c > 120, `not full for ${noCure.back.c} ms`);
const stuck = await run(PORT, { '/lib/tabReturn.ts': ['skipAnimations = false', 'skipAnimations = true'], '/lib/tabTour.ts': ['ended = true; show?.(NONE);', ''] }, '.ff-flicker { will-change: auto !important; }');
check('CONTROL without the end the page stays over the app', stuck.after?.shown === true);
check('CONTROL without will-change the flame check fails', !calm(stuck.css), stuck.css.flame);
check('CONTROL left switched on, the press jumps', !(stuck.mid > 2 && stuck.mid < 98), `at ${stuck.mid.toFixed(0)} of 100 px after 0.2 s`);
await browser.close();
console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
