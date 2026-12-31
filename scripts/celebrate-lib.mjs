// Shared by scripts/celebrate-evidence.mjs (headless proof) and scripts/phone-perf.mjs (the phone's
// Chrome over CDP): the in-page frame-pacing logger, the flow driver for the QA demo
// (zz-preview/qa/flow.html: 3 missions, then the Grand Finale, then the Perfect Day home), and the
// statistics. Nothing here takes screenshots or starts a screencast.
//
// The driver talks to the page through a tiny interface, so the same code drives Playwright and raw CDP:
//   api.eval(src)        evaluates an expression string in the page and returns its JSON value
//   api.tap(x, y)        a tap at CSS px (Playwright: a mouse click; CDP: a touch)
//   api.log(...)         optional progress output

/**
 * The pacing logger, installed before any app code runs (no capture of any kind):
 *   - one rAF loop: the gap between frames, keyed by the screen that is up ("workout:summary", "G:chest")
 *   - PerformanceObserver: long animation frames (with their scripts) and long tasks
 *   - each screen's start and the first frame its main button is usable
 *   - each tap on a main button, and the first frame the dialog answered it (tap-to-settle)
 * Window globals: __pace (the record), __cur() (the screen), __cta() (the main button now).
 */
export const PACE_INSTRUMENT = () => {
  const P = (window.__pace = { track: false, gaps: [], loaf: [], long: [], steps: [], taps: [], video: { max: 0, still: false }, frames: 0 });
  const cur = () => {
    const g = document.querySelector('[data-testid="grand-finale"]');
    if (g) return `G:${g.getAttribute('data-step')}`;
    const v = document.querySelector('[data-testid="fitty-victory"]');
    if (v) return `${v.getAttribute('data-kind')}:${v.getAttribute('data-step')}`;
    return document.querySelector('[data-testid="demo-perfect-home"]') ? 'perfect-home' : 'menu';
  };
  window.__cur = cur;
  const ctaEl = () => document.querySelector('[data-testid="grand-finale"] [data-testid="grand-cta"]')
    || (document.querySelector('[data-testid="grand-finale"]') ? null : document.querySelector('[data-testid="fitty-victory-cta"]'));
  window.__cta = () => {
    const b = ctaEl();
    if (!b) return null;
    const r = b.getBoundingClientRect();
    let op = 1;
    for (let e = b; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    const usable = !b.disabled && b.getAttribute('aria-hidden') !== 'true' && op > 0.9 && r.height > 30 && r.top >= 0 && r.bottom <= innerHeight + 2;
    return { usable, kind: /tap|chance/i.test(b.textContent || '') ? 'ready' : b.getAttribute('data-cta') /* a shut chest waits for its tap (owner, 2027-01-01) */, text: (b.textContent || '').trim(), x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  // what a tap can change: the screen, the chest phase, a skip, the quest chest's flight
  const sig = () => {
    const g = document.querySelector('[data-testid="grand-finale"]');
    const v = document.querySelector('[data-testid="fitty-victory"]');
    const d = g || v;
    if (!d) return cur();
    const ph = d.querySelector('[data-phase]');
    const q = d.querySelector('[data-fly]');
    // the quest chest's balls leave when the chest says so (data-flying: after its +N has been held), not on the stage's clock
    const fq = d.querySelector('[data-flying]');
    // a finale that is leaving fades out (it unmounts 320 ms later): the fade is the answer the user sees
    const fading = g && Number(getComputedStyle(g).opacity) < 0.98 ? 'fading' : '';
    // a finale screen that has started its exit (it slides back and away, then the next one mounts) has answered too
    // (2026-12-17: CONTINUE on a landed lockup or boost leaves at once instead of remounting it settled first)
    const exiting = g && g.getAttribute('data-exiting') === '1' ? 'exiting' : '';
    return [cur(), fading, exiting, d.getAttribute('data-skipped'), ph ? ph.getAttribute('data-phase') : '', q ? `${fq ? fq.getAttribute('data-flying') : q.getAttribute('data-fly')}${q.getAttribute('data-flown')}` : ''].join('|');
  };
  window.__sig = sig;
  let last = null; let rec = null; let prev = 0; let pending = null;
  addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('[data-testid="fitty-victory-cta"], [data-testid="grand-cta"]') : null;
    if (!b || !P.track) return;
    pending = { t: performance.now(), wall: Date.now(), step: cur(), kind: /tap|chance/i.test(b.textContent || '') ? 'ready' : b.getAttribute('data-cta') /* a shut chest waits for its tap (owner, 2027-01-01) */, text: (b.textContent || '').trim(), sig: sig(), settleMs: null };
    P.taps.push(pending);
  }, true);
  const tick = (now) => {
    P.frames += 1;
    const c = cur();
    if (c !== last) {
      if (rec) rec.end = now;
      rec = { step: c, start: now, wall: Date.now(), ctaAt: null, ctaKind: null, end: null };
      if (P.track) P.steps.push(rec);
      // diagnosis runs (the harness's --profile) line samples up with screens through these marks
      if (P.track && window.__paceMarks) performance.mark(`ff:${c}`);
      last = c;
    }
    if (P.track) {
      if (prev) P.gaps.push([Math.round((now - prev) * 10) / 10, c, Math.round(now)]);
      // the first frame this screen's button can be pressed (checked only until it can)
      if (rec.ctaAt === null && c !== 'menu' && c !== 'perfect-home') { const b = window.__cta(); if (b && b.usable) { rec.ctaAt = now; rec.ctaKind = b.kind; } }
      if (pending && pending.settleMs === null) {
        // (the frame clock starts before the click it follows: the answer is timed when this frame sees it)
        if (sig() !== pending.sig) pending.settleMs = Math.round((performance.now() - pending.t) * 10) / 10;
        else if (now - pending.t > 3000) pending.settleMs = -1;
      }
      if (c === 'workout:clip') {
        const vid = document.querySelector('video[data-testid="fitty-victory-video"]');
        if (vid) P.video.max = Math.max(P.video.max, vid.currentTime);
        if (document.querySelector('[data-testid="fitty-victory-still"]')) P.video.still = true;
      }
    }
    prev = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  try {
    new PerformanceObserver((l) => {
      if (!P.track) return;
      for (const e of l.getEntries()) {
        P.loaf.push({ start: Math.round(e.startTime), dur: Math.round(e.duration), block: Math.round(e.blockingDuration || 0), step: cur(),
          render: Math.round(e.renderStart ? e.startTime + e.duration - e.renderStart : 0),
          layout: Math.round((e.scripts || []).reduce((s, x) => s + (x.forcedStyleAndLayoutDuration || 0), 0)),
          scripts: [...(e.scripts || [])].sort((a, b) => b.duration - a.duration).slice(0, 3).map((x) => ({ dur: Math.round(x.duration), layout: Math.round(x.forcedStyleAndLayoutDuration || 0), inv: String(x.invoker || '').slice(0, 80), src: String(x.sourceURL || '').replace(/^.*\/(src|node_modules)\//, '$1/').replace(/\?.*$/, '') + (x.sourceFunctionName ? `#${x.sourceFunctionName}` : '') })) });
      }
    }).observe({ type: 'long-animation-frame', buffered: false });
  } catch { /* no LoAF in this browser */ }
  try {
    new PerformanceObserver((l) => { if (P.track) for (const e of l.getEntries()) P.long.push([Math.round(e.startTime), Math.round(e.duration), cur()]); }).observe({ entryTypes: ['longtask'] });
  } catch { /* */ }
};

export const MISSIONS = [
  { kind: 'workout', label: '1. Finish a workout' },
  { kind: 'meal', label: '2. Complete the meal mission' },
  { kind: 'steps', label: '3. Reach the step goal' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Plays the demo: each mission's button on the menu, then its flow. A screen's button is pressed
 * only once it is 'ready' (the screen waits for the user) and has been up for `linger` ms (a user who
 * reads it); self-playing beats are never tapped. The third mission runs on into the Grand Finale
 * and ends on the Perfect Day home. `onScreen(step, cta)` is called at every poll (the harness uses it
 * to inject its controls). Returns the taps made.
 */
export const runFlow = async (api, { missions = MISSIONS, linger = 1500, poll = 100, onScreen, timeoutMs = 150000 } = {}) => {
  const taps = [];
  const log = api.log || (() => {});
  for (const m of missions) {
    const at = await api.eval(`(() => { const b = [...document.querySelectorAll('[data-testid="demo-menu"] button')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(m.label)})); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    if (!at) throw new Error(`demo button "${m.label}" not found (is the menu up?)`);
    log(`mission ${m.kind}`);
    await api.tap(at.x, at.y);
    const t0 = Date.now();
    let readyKey = ''; let readySince = 0; let menuSince = 0; let seenFlow = false;
    for (;;) {
      if (Date.now() - t0 > timeoutMs) throw new Error(`mission ${m.kind} did not finish in ${timeoutMs} ms (stuck on ${await api.eval('window.__cur()')})`);
      const s = await api.eval('({ c: window.__cur(), b: window.__cta() })');
      if (s.c !== 'menu' && s.c !== 'perfect-home') seenFlow = true;
      if (s.c === 'perfect-home' && seenFlow) { await sleep(1200); break; }
      // the last mission's flow closes onto the menu for 350 ms before the Grand Finale opens
      if (s.c === 'menu' && seenFlow) { menuSince ||= Date.now(); if (Date.now() - menuSince > 1500) break; } else menuSince = 0;
      if (onScreen) await onScreen(s.c, s.b);
      if (s.b && s.b.usable && s.b.kind === 'ready') {
        const key = `${s.c}|${s.b.text}`;
        if (key !== readyKey) { readyKey = key; readySince = Date.now(); }
        if (Date.now() - readySince >= linger) {
          log(`  tap ${s.b.text} on ${s.c}`);
          taps.push({ step: s.c, text: s.b.text, wall: Date.now() });
          await api.tap(s.b.x, s.b.y);
          readyKey = '';
          await sleep(400);
          continue;
        }
      } else readyKey = '';
      await sleep(poll);
    }
    await sleep(500);
  }
  return taps;
};

const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];

/** p50 / p95 / max frame gap per screen (and over the whole flow), from __pace.gaps. */
export const gapStats = (gaps) => {
  const by = {};
  for (const [g, s] of gaps) { if (s === 'menu' || s === 'perfect-home') continue; (by[s] ||= []).push(g); (by.ALL ||= []).push(g); }
  return Object.fromEntries(Object.entries(by).map(([s, a]) => {
    const b = [...a].sort((x, y) => x - y);
    return [s, { frames: b.length, p50: q(b, 0.5), p95: q(b, 0.95), max: b[b.length - 1], over33: b.filter((x) => x > 33.4).length, over100: b.filter((x) => x > 100).length }];
  }));
};

/** The same, per mission (the frames of each mission's flow; the Grand Finale is its own). */
export const missionStats = (gaps) => {
  const by = {};
  for (const [g, s] of gaps) {
    if (s === 'menu' || s === 'perfect-home') continue;
    const k = s.startsWith('G:') ? 'grand' : s.split(':')[0];
    (by[k] ||= []).push(g);
  }
  return Object.fromEntries(Object.entries(by).map(([k, a]) => { const b = [...a].sort((x, y) => x - y); return [k, { frames: b.length, p50: q(b, 0.5), p95: q(b, 0.95), max: b[b.length - 1], over100: b.filter((x) => x > 100).length }]; }));
};

/** Every gap over `min` ms, with the long animation frames that overlap it (what ran). */
export const bigGaps = (pace, min = 50) => pace.gaps.filter(([g]) => g > min).map(([g, s, at]) => ({
  gap: g, step: s, at,
  loaf: pace.loaf.filter((l) => l.start <= at + 2 && l.start + l.dur >= at - g - 2),
  long: pace.long.filter(([st, d]) => st + d >= at - g - 2 && st <= at + 2),
}));

/** Each screen: how long it was up, and when its button could first be pressed. */
export const screenTable = (pace) => pace.steps.filter((s) => s.step !== 'menu' && s.step !== 'perfect-home').map((s, i, a) => {
  const next = pace.steps[pace.steps.indexOf(s) + 1];
  return { step: s.step, wall: s.wall, lengthMs: Math.round((next ? next.start : s.end ?? s.start) - s.start), ctaMs: s.ctaAt === null ? null : Math.round(s.ctaAt - s.start), cta: s.ctaKind, i };
});
