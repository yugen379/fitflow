// Streak screen evidence (Antigravity, 2026-12-15, GOAL_2AM.md).
// Plays the REAL FittyVictoryStage streak screen (zz-preview/streak/streak.html, demo data) at 360x790 in
// headless Chromium, logs the screen on every animation frame from inside the page, records the screen with
// CDP screencast and builds a contact sheet, one frame every 50 ms.
// Checks: the old number is visible before the roll, the roll starts after the ignite, never two digits in
// one drum window (Codex r9), the new number is settled by 1.6 s, the CTA is usable by 600 ms, Fitty's eyes
// are never covered, he ends hugging (leaning into) the flame, a short tier-coloured flash (strict tier
// palettes: lime #9DFF00 Day 1-6, ruby #C4122F Day 7-13, teal #0FA3A8 Day 14-29, gold #FFD700 Day 30+),
// and no CSS filter on the new layers.
// CONTROLS (must FAIL): the roll skipped (CONTROL=noroll build), the hug removed (his transform forced to
// none), and a layer laid over his eyes.
// Run: node zz-preview/streak-shots.mjs   (starts its own Vite servers on free ports in 5470-5479)
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import net from 'node:net';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = path.join(ROOT, 'zz-preview', 'streak-out');
mkdirSync(OUT, { recursive: true });
const W = 360, H = 790, END_MS = 2600, SLOT = 50;
const C = { g: '\x1b[32m', r: '\x1b[31m', c: '\x1b[36m', x: '\x1b[0m' };

const servers = [];
const usedPorts = new Set();
const free = (port) => new Promise((ok) => {
  const s = net.createServer();
  s.once('error', () => ok(false));
  s.listen(port, '127.0.0.1', () => s.close(() => ok(true)));
});
const startVite = async (control) => {
  let port = 0;
  for (let p = 5470; p <= 5479; p += 1) {
    if (!usedPorts.has(p) && await free(p)) { port = p; usedPorts.add(p); break; }
  }
  if (!port) throw new Error('no free port in 5470-5479');
  const child = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--config', 'zz-preview/vite.streak.mjs'],
    { cwd: ROOT, env: { ...process.env, CONTROL: control ? 'noroll' : '', STREAK_PORT: String(port) }, stdio: 'ignore' });
  servers.push(child);
  const url = `http://127.0.0.1:${port}/zz-preview/streak/streak.html`;
  for (let i = 0; i < 120; i += 1) {
    try {
      const r = await fetch(url);
      if (r.ok && (await r.text()).includes('streak.tsx')) return `http://127.0.0.1:${port}`;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`vite on ${port} did not start`);
};

// Runs inside the page on every animation frame while armed.
const PROBE = () => {
  const w = window;
  w.__probe = []; w.__t0 = null; w.__t0Epoch = null; w.__frames = []; w.__armed = false;
  w.__resetProbe = () => { w.__probe = []; w.__t0 = null; w.__t0Epoch = null; w.__frames = []; w.__armed = true; };
  const effOpacity = (el) => {
    let o = 1;
    for (let e = el; e && e !== document.body; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return o;
  };
  const visFrac = (cells, win) => cells.map((e) => {
    const r = e.getBoundingClientRect();
    const ov = Math.max(0, Math.min(r.bottom, win.bottom) - Math.max(r.top, win.top));
    return (r.height ? ov / r.height : 0) * effOpacity(e);
  });
  let n = 0;
  const tick = (now) => {
    if (w.__armed) {
      const root = document.querySelector('[data-testid="win-streak"]');
      if (root && w.__t0 === null) { w.__t0 = now; w.__t0Epoch = performance.timeOrigin + now; }
      if (w.__t0 !== null && root) {
        const t = now - w.__t0;
        w.__frames.push(t);
        const rec = { t };
        const od = root.querySelector('[data-streak-odometer="true"]');
        if (od) {
          const win = od.getBoundingClientRect();
          const drums = [...od.querySelectorAll('[data-testid="odometer-drum"]')];
          const olds = [...od.querySelectorAll('[data-testid="odometer-old"]')];
          const news = [...od.querySelectorAll('[data-testid="odometer-new"]')];
          const ov = visFrac(olds, win);
          const nv = visFrac(news, win);
          rec.oldVis = ov.length ? Math.max(...ov) : 0;
          rec.oldVisMin = ov.length ? Math.min(...ov) : 0;
          rec.newVis = nv.length ? Math.max(...nv) : 0;
          rec.newVisMin = nv.length ? Math.min(...nv) : 0;
          rec.newOffset = news.length ? Math.max(...news.map((e) => Math.abs(e.getBoundingClientRect().top - win.top))) : 99;
          // per-drum Codex r9 check: never two glyphs visible in the same drum column on one frame
          rec.drumBoth = drums.some((d) => {
            const dw = d.getBoundingClientRect();
            const do1 = [...d.querySelectorAll('[data-testid="odometer-old"]')];
            const dn1 = [...d.querySelectorAll('[data-testid="odometer-new"]')];
            const a = do1.length ? Math.max(...visFrac(do1, dw)) : 0;
            const b = dn1.length ? Math.max(...visFrac(dn1, dw)) : 0;
            return a > 0.05 && b > 0.05;
          });
          const num = root.querySelector('[data-testid="streak-number"]');
          rec.numOpacity = effOpacity(num);
          rec.numScale = num.offsetHeight ? num.getBoundingClientRect().height / num.offsetHeight : 1;
          rec.filters = [od, ...od.querySelectorAll('*'), root.querySelector('[data-testid="streak-flash"]')]
            .filter(Boolean).filter((e) => getComputedStyle(e).filter !== 'none').length;
        }
        rec.lit = root.querySelector('[data-testid="ignition-emblem"]')?.getAttribute('data-lit') === 'true';
        const fit = root.querySelector('[data-testid="streak-fitty"]');
        const eyes = root.querySelector('[data-testid="streak-fitty-eyes"]');
        const flame = root.querySelector('[data-testid="win-streak-emblem"]');
        if (fit && eyes && flame) {
          const e = eyes.getBoundingClientRect();
          const f = flame.getBoundingClientRect();
          rec.eyeCx = e.left + e.width / 2;
          rec.flameW = f.width;
          rec.flameCx = f.left + f.width / 2;
          rec.eyesInView = e.top >= 0 && e.left >= 0 && e.right <= innerWidth && e.bottom <= innerHeight;
          const m = getComputedStyle(fit).transform;
          const v = m && m !== 'none' ? m.slice(7, -1).split(',').map(Number) : [1, 0, 0, 1, 0, 0];
          rec.rot = (Math.atan2(v[1], v[0]) * 180) / Math.PI;
          rec.hug = fit.getAttribute('data-hug');
          if (n++ % 2 === 0) {
            const covers = [];
            for (const el of document.querySelectorAll('[style*="z-index"], [class*="z-"]')) {
              if (fit.contains(el) || el.contains(fit)) continue;
              const z = parseInt(getComputedStyle(el).zIndex, 10);
              if (!(z > 10)) continue;
              const r = el.getBoundingClientRect();
              if (r.right <= e.left || r.left >= e.right || r.bottom <= e.top || r.top >= e.bottom) continue;
              if (getComputedStyle(el).visibility === 'hidden' || effOpacity(el) < 0.05) continue;
              covers.push(el.getAttribute('data-testid') || el.tagName);
            }
            rec.covers = covers;
          }
        }
        const fl = root.querySelector('[data-testid="streak-flash"]');
        rec.flash = fl ? effOpacity(fl) : 0;
        rec.flashBg = fl ? getComputedStyle(fl).backgroundImage.slice(0, 80) : '';
        const btn = document.querySelector('[data-testid="fitty-victory-cta"]');
        if (btn) {
          const r = btn.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          rec.cta = !btn.disabled && effOpacity(btn) > 0.9 && r.height >= 44 && r.bottom <= innerHeight && !!hit && (hit === btn || btn.contains(hit));
          rec.ctaShown = effOpacity(btn) > 0.05;
        }
        w.__probe.push(rec);
        if (t > 3100) w.__armed = false;
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const openWarmed = async (browser, base) => {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(PROBE);
  await page.goto(`${base}/zz-preview/streak/streak.html?auto=0`, { waitUntil: 'commit', timeout: 180000 });
  await page.waitForFunction(() => window.__streakReady === true, null, { timeout: 180000 });
  // warm one mount so Rive's artboard, images and layout settle in cache
  await page.evaluate(() => window.__playStreak({ streak: 33, week: 'perfect' }));
  await page.waitForSelector('[data-testid="win-streak"]', { timeout: 60000 });
  await page.waitForTimeout(1900);
  await page.evaluate(() => window.__closeStreak());
  await page.waitForSelector('[data-testid="win-streak"]', { state: 'detached', timeout: 10000 });
  await page.waitForTimeout(120);
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp, errors };
};

const runCase = async (browser, session, { streak = 33, week = 'perfect', label, cover = false, nohug = false, sheet = true } = {}) => {
  const { page, cdp, errors } = session;
  const errStart = errors.length;
  await page.evaluate(({ nohugOn, coverOn }) => {
    document.getElementById('__ctl_nohug')?.remove();
    document.getElementById('__ctl_cover')?.remove();
    if (nohugOn) {
      const s = document.createElement('style');
      s.id = '__ctl_nohug';
      s.textContent = '[data-testid="streak-fitty"]{transform:none!important}';
      document.head.appendChild(s);
    }
    window.__ctlCoverOn = coverOn;
    if (coverOn) {
      const lay = () => {
        if (!window.__ctlCoverOn) return;
        const eyes = document.querySelector('[data-testid="streak-fitty-eyes"]');
        if (!eyes) { requestAnimationFrame(lay); return; }
        const r = eyes.getBoundingClientRect();
        let d = document.getElementById('__ctl_cover');
        if (!d) {
          d = document.createElement('div');
          d.id = '__ctl_cover';
          d.setAttribute('data-testid', 'control-cover');
          document.body.appendChild(d);
        }
        d.style.cssText = `position:fixed;z-index:200;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;background:#9DFF00;pointer-events:none`;
      };
      requestAnimationFrame(lay);
    }
  }, { nohugOn: nohug, coverOn: cover });

  const frames = [];
  const onFrame = (f) => {
    frames.push({ ts: f.metadata.timestamp * 1000, data: f.data });
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  };
  if (sheet) {
    cdp.on('Page.screencastFrame', onFrame);
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 75, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  }
  await page.evaluate(({ s, wk }) => {
    window.__resetProbe();
    window.__playStreak({ streak: s, week: wk });
  }, { s: streak, wk: week });
  await page.waitForSelector('[data-testid="win-streak"]', { timeout: 15000 });
  await page.waitForTimeout(END_MS + 650);
  if (sheet) {
    await cdp.send('Page.stopScreencast').catch(() => {});
    cdp.off('Page.screencastFrame', onFrame);
  }
  const { probe, t0Epoch, gaps } = await page.evaluate(() => {
    window.__ctlCoverOn = false;
    document.getElementById('__ctl_nohug')?.remove();
    document.getElementById('__ctl_cover')?.remove();
    const f = window.__frames;
    const g = f.slice(1).map((t, i) => t - f[i]).filter((_, i) => f[i] < 2600);
    const out = { probe: window.__probe, t0Epoch: window.__t0Epoch, gaps: g };
    window.__closeStreak();
    return out;
  });
  await page.waitForSelector('[data-testid="win-streak"]', { state: 'detached', timeout: 10000 });
  await page.waitForTimeout(80);

  let sheetPath = null;
  if (sheet && frames.length) {
    const slots = [];
    for (let s = 0; s <= END_MS; s += SLOT) {
      const at = t0Epoch + s;
      const pick = frames.filter((f) => f.ts <= at + 12).pop() ?? frames[0];
      slots.push({ s, real: Math.round(pick.ts - t0Epoch), data: pick.data });
    }
    const cols = 9, tw = 160, th = Math.round((H * tw) / W);
    const html = `<body style="margin:0;background:#222;font:12px sans-serif;color:#fff"><div style="padding:6px">${label}: streak ${streak - 1} -> ${streak}, ${week} week, 360x790, one frame per 50 ms (label: slot / screencast frame time)</div><div style="display:grid;grid-template-columns:repeat(${cols},${tw + 4}px)">${slots.map((x) => `<div style="position:relative;width:${tw}px;height:${th + 16}px;margin:2px"><img src="data:image/jpeg;base64,${x.data}" style="width:${tw}px;height:${th}px;display:block"><span style="position:absolute;left:3px;top:2px;background:#000a;padding:0 3px">${x.s} / ${x.real}</span></div>`).join('')}</div></body>`;
    const sp = await browser.newPage({ viewport: { width: cols * (tw + 4) + 4, height: 400 } });
    await sp.setContent(html);
    sheetPath = path.join(OUT, `streak-${label}.png`);
    await sp.screenshot({ path: sheetPath, fullPage: true });
    await sp.close();
  }
  return { probe, gaps, errors: errors.slice(errStart), frames: frames.length, sheetPath };
};

// ── the checks, on one run's frame log ──
const checks = (r, { tierInk = '#C4122F' } = {}) => {
  const p = r.probe.filter((x) => x.oldVis !== undefined);
  const firstLit = r.probe.find((x) => x.lit)?.t ?? Infinity;
  const firstNew = p.find((x) => x.newVis > 0.05)?.t ?? Infinity;
  const oldShown = p.filter((x) => x.t >= 220 && x.t < firstLit && x.oldVisMin >= 0.9 && x.numOpacity >= 0.85);
  const late = p.filter((x) => x.t >= 1600 && x.t <= 3000);
  const both = p.filter((x) => x.drumBoth);
  const ctaAt = r.probe.find((x) => x.cta)?.t ?? Infinity;
  const ctaShownAt = r.probe.find((x) => x.ctaShown)?.t ?? Infinity;
  const ctaLost = r.probe.filter((x) => x.t > ctaAt && x.cta === false);
  const covered = r.probe.filter((x) => x.covers && x.covers.length);
  const outOfView = r.probe.filter((x) => x.eyesInView === false);
  const start = r.probe.find((x) => x.eyeCx !== undefined);
  const end = [...r.probe].reverse().find((x) => x.eyeCx !== undefined && x.t <= 3000);
  const shift = start && end ? (start.eyeCx - end.eyeCx) / end.flameW : 0;
  const flashes = r.probe.filter((x) => x.flash > 0.05);
  const flashSpan = flashes.length ? flashes[flashes.length - 1].t - flashes[0].t : 0;
  const flashPeak = Math.max(0, ...r.probe.map((x) => x.flash));
  const flashInk = flashes[0]?.flashBg ?? '';
  const rgb = (h) => `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`;
  const filters = Math.max(0, ...p.map((x) => x.filters ?? 0));
  const sorted = [...r.gaps].sort((a, b) => a - b);
  return [
    ['old number visible (grey, whole) before the ignite', oldShown.length >= 5, `${oldShown.length} frames from 220 ms to the ignite (${Math.round(firstLit)} ms) show the old digits whole`],
    ['the roll starts AFTER the ignite', firstNew > firstLit + 100, `ignite ${Math.round(firstLit)} ms, first sliver of the new digit ${Math.round(firstNew)} ms`],
    ['never two digits in one window (Codex r9)', both.length === 0, `${both.length} frames with old and new both showing in a drum`],
    ['new number settled by 1.6 s (whole, in place, scale 1)', late.length > 10 && late.every((x) => x.newVisMin >= 0.98 && x.newOffset < 1.5 && Math.abs(x.numScale - 1) < 0.015), `${late.length} frames 1.6-3.0 s; worst offset ${Math.max(0, ...late.map((x) => x.newOffset)).toFixed(2)} px, worst scale ${Math.max(0, ...late.map((x) => Math.abs(x.numScale - 1))).toFixed(3)}`],
    ['CTA usable (visible, enabled, on top) by 600 ms', ctaAt <= 600, `first usable ${Number.isFinite(ctaAt) ? Math.round(ctaAt) : 'never'} ms (first visible ${Number.isFinite(ctaShownAt) ? Math.round(ctaShownAt) : 'never'} ms)`],
    ['CTA stays usable once shown (no layer of the screen takes its taps)', Number.isFinite(ctaAt) && ctaLost.length === 0, `${ctaLost.length} frames after ${Math.round(ctaAt)} ms where it is not hit-testable`],
    ["Fitty's eyes never covered and always on screen", covered.length === 0 && outOfView.length === 0 && !!start, `${covered.length} covered frames${covered[0] ? ` (${covered[0].covers.join(',')} at ${Math.round(covered[0].t)} ms)` : ''}, ${outOfView.length} off screen`],
    ['he ends hugging the flame (moved toward it, leaning into it)', !!end && shift >= 0.06 && end.rot <= -4, `eyes moved ${(shift * 100).toFixed(1)}% of the flame's width toward it; lean ${end ? end.rot.toFixed(1) : '?'} deg`],
    ['a short tier-coloured flash with the hug (<= 400 ms, tier ink)', flashPeak >= 0.25 && flashSpan <= 400 && flashInk.includes(rgb(tierInk)), `peak ${flashPeak.toFixed(2)}, ${Math.round(flashSpan)} ms, starts ${flashes[0] ? Math.round(flashes[0].t) : '-'} ms, ${flashInk.slice(0, 55)}`],
    ['no CSS filter on the new layers (number, flash)', filters === 0, `${filters} filtered elements`],
    ['no page errors', r.errors.length === 0, r.errors.slice(0, 2).join(' | ') || 'none'],
    ['frame log (headless, informational)', true, `${r.gaps.length} frames to 2.6 s, p95 gap ${sorted[Math.floor(sorted.length * 0.95)]?.toFixed(1)} ms, max ${sorted[sorted.length - 1]?.toFixed(1)} ms`],
  ];
};

const report = [];
let pass = 0, fail = 0;
const print = (title, list, expectFail = null) => {
  console.log(`\n${C.c}${title}${C.x}`);
  report.push(`\n## ${title}`);
  for (const [name, ok, detail] of list) {
    const want = expectFail && expectFail.includes(name) ? !ok : ok;
    const tag = expectFail && expectFail.includes(name) ? (ok ? 'CONTROL DID NOT FAIL' : 'CONTROL FAILS (good)') : ok ? 'PASS' : 'FAIL';
    if (expectFail && !expectFail.includes(name)) continue;
    want ? pass++ : fail++;
    console.log(`${want ? C.g : C.r}${tag}${C.x} ${name}: ${detail}`);
    report.push(`- ${tag} ${name}: ${detail}`);
  }
};

try {
  const [base, cbase] = await Promise.all([startVite(false), startVite(true)]);
  const browser = await chromium.launch();
  const session = await openWarmed(browser, base);
  const day33 = await runCase(browser, session, { streak: 33, week: 'perfect', label: 'day33-perfect' });
  print('Day 32 -> 33, Perfect Week (Codex r15 comparison beat; Day 30+ gold #FFD700)', checks(day33, { tierInk: '#FFD700' }));
  const day16 = await runCase(browser, session, { streak: 16, week: 'routine', label: 'day16-teal', sheet: false });
  print('Day 15 -> 16, routine week (Days 14-29: teal #0FA3A8)', checks(day16, { tierInk: '#0FA3A8' }));
  const day12 = await runCase(browser, session, { streak: 12, week: 'routine', label: 'day12-routine' });
  print('Day 11 -> 12, routine week (Days 7-13: ruby #C4122F)', checks(day12, { tierInk: '#C4122F' }));
  const day5 = await runCase(browser, session, { streak: 5, week: 'routine', label: 'day5-routine' });
  print('Day 4 -> 5, routine week (Days 1-6: lime #9DFF00, never red)', checks(day5, { tierInk: '#9DFF00' }));
  const day10 = await runCase(browser, session, { streak: 10, week: 'routine', label: 'day9to10-carry' });
  print('Day 9 -> 10, a carry (two drums)', checks(day10, { tierInk: '#C4122F' }));
  const nohug = await runCase(browser, session, { streak: 33, week: 'perfect', label: 'control-nohug', nohug: true, sheet: false });
  print('CONTROL: the hug removed (his transform forced to none)', checks(nohug, { tierInk: '#FFD700' }), ['he ends hugging the flame (moved toward it, leaning into it)']);
  const cover = await runCase(browser, session, { streak: 33, week: 'perfect', label: 'control-cover', cover: true, sheet: false });
  print('CONTROL: a layer laid over his eyes', checks(cover, { tierInk: '#FFD700' }), ["Fitty's eyes never covered and always on screen"]);
  await session.ctx.close();

  const csession = await openWarmed(browser, cbase);
  const noroll = await runCase(browser, csession, { streak: 33, week: 'perfect', label: 'control-noroll' });
  print('CONTROL: the roll skipped (new number from the first frame)', checks(noroll, { tierInk: '#FFD700' }), ['old number visible (grey, whole) before the ignite', 'the roll starts AFTER the ignite']);
  await csession.ctx.close();
  await browser.close();

  writeFileSync(path.join(OUT, 'streak-checks.md'), `# streak-shots.mjs ${new Date().toISOString()}\n${report.join('\n')}\n\n${pass} ok, ${fail} not ok\n`);
  writeFileSync(path.join(OUT, 'day33-probe.json'), JSON.stringify(day33.probe.filter((_, i) => i % 3 === 0), null, 0));
  console.log(`\n${fail ? C.r : C.g}${pass} ok, ${fail} not ok${C.x}  (sheets and log in zz-preview/streak-out/)`);
  process.exitCode = fail ? 1 : 0;
} finally {
  servers.forEach((s) => s.kill());
}
