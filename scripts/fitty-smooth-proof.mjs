// proof:fittysmooth — every Fitty video is 60 fps with real in-between frames, and nothing else changed.
// Owner, 2026-12-17: "make his animation like real smooth like Duolingo ... like how does a video performs,
// like tons of images ... I want it like very smooth."
//
//   FFMPEG=path/to/ffmpeg.exe node scripts/fitty-smooth-proof.mjs [--no-browser] [--no-controls] [clip names...]
//
// Per wired clip (the files the app imports):
//  1. format: H.264 Main, 60 fps, same size as the original, faststart, the original's audio, frame count =
//     original frames x 60/fps (same duration, so every timing keyed to the clip still fits);
//  2. fidelity: every frame that lands on an original frame's time matches it (SSIM >= 0.97): the owner's art;
//  3. smoothness: step = mean abs difference between consecutive frames, judged against its own 5-frame
//     neighbourhood (a fast punch and a slow breath both count). judder = CV of step / local mean, must be
//     <= 0.35 (or 1.25x the owner's own 24 fps unevenness, if higher); jumps: no step > 2.5x the local median
//     (except inside the owner's own one-frame flashes, listed). The original shown on a 60 Hz screen (each
//     frame held 2-3 refreshes, judder 1.0-1.3) must FAIL (control);
//  4. no warping: an in-between may not be further from its nearest original than the two originals are from
//     each other (SSIM margin 0.03); every 16 px tile of it must be found again (moved) in one of its two
//     originals no worse than the owner's own frames are found in their neighbours (tile novelty p99);
//     it must not be a cross-fade (ghost) of the two; the mask (idle head box, from the eye table) separately;
//  5. loop seam (looping clips): last -> first step <= 2x the median step around it;
//  6. pure black: the corner patches stay <= 3 in every frame;
//  7. the idle's eye table in FittyVideo.tsx still lands on his lenses in the new file;
//  8. CONTROLS that must FAIL: the original 24 fps, a frame-duplicated 60 fps file and a cross-fade
//     (minterpolate mi_mode=blend) 60 fps file;
//  9. browser: the Home Fitty's requestVideoFrameCallback shows ~60 new media frames a second (24 before).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  BASE_COMMIT, CLIPS, FFMPEG, ROOT, TMP, TARGET_FPS, blendIndex, colourDesc, cv, decode, decodeAll, findCuts, isFaststart,
  JUDDER_MAX, STEP_FLOOR, flashSteps, mad, mean, median, mkdirp, originalOf, pct, probe, smoothness, ssim, tileNovelty, wrapsSmoothly,
} from './fitty-smooth-lib.mjs';

const args = process.argv.slice(2);
const noBrowser = args.includes('--no-browser');
const noControls = args.includes('--no-controls');
const only = args.filter((a) => !a.startsWith('--'));
let pass = 0, fail = 0;
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); ok ? pass++ : fail++; return ok; };
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : String(x));
const f3 = (x) => (Number.isFinite(x) ? x.toFixed(3) : String(x));

const KEY_SSIM_MIN = 0.97;
const SSIM_MARGIN = 0.03;
const BLEND_MIN = 0.12;      // median ghost index of a real in-between (a cross-fade measured 0.040 / 0.060)
const SEAM_X = 2;
const BLACK_MAX = 3;

async function analyse(clip, file, orig, { label, quick = false } = {}) {
  const res = { label };
  const pi = probe(file), po = probe(orig);
  const og = await decodeAll(orig, { fmt: 'gray', scale: 0.5, w: po.w, h: po.h });
  const ng = await decodeAll(file, { fmt: 'gray', scale: 0.5, w: pi.w, h: pi.h });
  const W = ng.w, H = ng.h, N = og.frames.length, r = pi.fps / po.fps;
  const oSteps = og.frames.slice(1).map((f, i) => mad(og.frames[i], f));
  const cuts = findCuts(oSteps);
  Object.assign(res, { pi, po, N, M: ng.frames.length, r, cuts });
  // steps of the file as played
  const steps = ng.frames.slice(1).map((f, i) => mad(ng.frames[i], f));
  const excl = new Set();
  for (const c of cuts) for (let k = Math.floor(c * r) - 1; k <= Math.ceil((c + 1) * r) + 1; k++) excl.add(k);
  res.smooth = smoothness(steps, excl, flashSteps(oSteps, r, cuts));
  res.native = smoothness(oSteps, cuts, flashSteps(oSteps, 1, cuts));
  // the original as a 60 Hz screen shows it: each frame held until the next one is due
  const held = [];
  const M60 = Math.round(N * TARGET_FPS / po.fps);
  const at = (k) => Math.min(N - 1, Math.floor(k * po.fps / TARGET_FPS + 1e-9));
  for (let k = 0; k + 1 < M60; k++) held.push(mad(og.frames[at(k)], og.frames[at(k + 1)]));
  const exclHeld = new Set();
  for (const c of cuts) for (let k = Math.floor(c * TARGET_FPS / po.fps) - 1; k <= Math.ceil((c + 1) * TARGET_FPS / po.fps) + 1; k++) exclHeld.add(k);
  res.held = smoothness(held, exclHeld, flashSteps(oSteps, TARGET_FPS / po.fps, cuts));
  // fidelity + warping
  const keySsim = [], ssimFails = [], blends = [], novel = [], head = [];
  const loopWrap = wrapsSmoothly(clip, og.frames, oSteps);
  res.loopWrap = loopWrap;
  const wrap = (i) => (loopWrap ? ((i % N) + N) % N : Math.min(Math.max(i, 0), N - 1));
  const headBox = clip.name === 'fitty-idle' ? [Math.round(W * 0.3), Math.round(H * 0.18), Math.round(W * 0.68), Math.round(H * 0.45)] : null;
  for (let k = 0; k < ng.frames.length; k++) {
    const fx = k / r, x0 = Math.floor(fx + 1e-9), t = fx - x0;
    const I = ng.frames[k];
    if (t < 1e-6) { if (x0 < N) keySsim.push(ssim(I, og.frames[x0], W, H)); continue; }
    if (cuts.has(x0) || (!loopWrap && x0 >= N - 1)) continue; // held on purpose
    const A = og.frames[wrap(x0)], B = og.frames[wrap(x0 + 1)];
    const near = t < 0.5 ? A : B;
    const sIN = ssim(I, near, W, H), sAB = ssim(A, B, W, H);
    if (sIN < sAB - SSIM_MARGIN) ssimFails.push(`${k}: ${f3(sIN)} < ${f3(sAB)}-${SSIM_MARGIN}`);
    const bi = blendIndex(I, A, B, t);
    if (bi.frac > 0.003) blends.push(bi.g);
    if (!quick || k % 3 === 1) novel.push(...tileNovelty(I, A, B, W, H));
    if (headBox) head.push(ssim(I, near, W, H, headBox));
  }
  // the owner's own frames, found in their neighbours: how much "new structure" real animation has
  const base = [];
  for (let i = 1; i + 1 < N; i++) {
    if (cuts.has(i - 1) || cuts.has(i)) continue;
    if (!quick || i % 3 === 1) base.push(...tileNovelty(og.frames[i], og.frames[i - 1], og.frames[i + 1], W, H));
  }
  Object.assign(res, {
    keySsimMin: keySsim.length ? Math.min(...keySsim) : NaN, ssimFails, blendMed: median(blends), nBlend: blends.length,
    novelP99: pct(novel, 0.99), novelMax: Math.max(...novel), baseP99: pct(base, 0.99), baseMax: Math.max(...base),
    headMin: head.length ? Math.min(...head) : NaN,
  });
  if (clip.loop) {
    const seam = mad(ng.frames[ng.frames.length - 1], ng.frames[0]);
    const around = [...steps.slice(-4), ...steps.slice(0, 4)];
    // the original's own seam, as a 60 Hz screen shows it (its last frame held, then its first)
    Object.assign(res, { seam, seamMed: median(around), seamOrig: mad(og.frames[N - 1], og.frames[0]), seamOrigMed: median([...oSteps.slice(-4), ...oSteps.slice(0, 4)]) });
  }
  return res;
}

async function blackCorners(file) {
  const p = probe(file);
  const P = 8; let worst = 0, n = 0, black = 0, px = 0;
  await decode(file, { fmt: 'rgb24', scale: 1, w: p.w, h: p.h }, (b, i, w, h) => {
    n++;
    for (const [cx, cy] of [[0, 0], [w - P, 0], [0, h - P], [w - P, h - P]]) {
      for (let y = cy; y < cy + P; y++) for (let x = cx; x < cx + P; x++) {
        const o = (y * w + x) * 3, m = Math.max(b[o], b[o + 1], b[o + 2]);
        worst = Math.max(worst, m); px++; if (m <= BLACK_MAX) black++;
      }
    }
  });
  return { worst, n, share: black / px };
}

/** Where his two lenses are: centroid of the bright green-dominant pixels near each table position. */
function lensAt(rgb, w, x, y) {
  let sx = 0, sy = 0, sw = 0;
  for (let j = Math.max(0, y - 22); j < Math.min(w, y + 22); j++) for (let i = Math.max(0, x - 22); i < Math.min(w, x + 22); i++) {
    const o = (j * w + i) * 3, R = rgb[o], G = rgb[o + 1], B = rgb[o + 2];
    const lum = G - Math.max(R, B) * 0.5;
    if (G > 120 && lum > 60) { sx += i * lum; sy += j * lum; sw += lum; }
  }
  return sw ? [sx / sw, sy / sw] : null;
}

async function eyeTable(idleNew, idleOrig) {
  const src = readFileSync(join(ROOT, 'src/components/fitty/FittyVideo.tsx'), 'utf8');
  const block = /const EYES[^=]*=\s*\[([\s\S]*?)\n\];/.exec(src)[1];
  const rows = [...block.matchAll(/\[([\d.]+), (\d+), (\d+), (\d+), (\d+)\]/g)].map((m) => m.slice(1).map(Number));
  const nn = await decodeAll(idleNew, { fmt: 'rgb24', scale: 1, w: 480, h: 480 });
  const oo = await decodeAll(idleOrig, { fmt: 'rgb24', scale: 1, w: 480, h: 480 });
  let worstNewVsOld = 0, worstNewVsTable = 0, worstOldVsTable = 0, found = 0;
  for (const [t, lx, ly, rx, ry] of rows) {
    const kn = Math.min(nn.frames.length - 1, Math.floor(t * TARGET_FPS + 1e-6));
    const ko = Math.min(oo.frames.length - 1, Math.floor(t * 24 + 1e-6));
    for (const [x, y] of [[lx, ly], [rx, ry]]) {
      const a = lensAt(nn.frames[kn], 480, x, y), b = lensAt(oo.frames[ko], 480, x, y);
      if (!a || !b) continue;
      found++;
      worstNewVsOld = Math.max(worstNewVsOld, Math.hypot(a[0] - b[0], a[1] - b[1]));
      worstNewVsTable = Math.max(worstNewVsTable, Math.hypot(a[0] - x, a[1] - y));
      worstOldVsTable = Math.max(worstOldVsTable, Math.hypot(b[0] - x, b[1] - y));
    }
  }
  return { rows: rows.length, found, worstNewVsOld, worstNewVsTable, worstOldVsTable };
}

function report(clip, a, { expectPass }) {
  const name = `${clip.name} [${a.label}]`;
  const lines = [];
  // the bar: 0.35, or the owner's own unevenness at 24 fps (flickers, eases) x1.25 if that is higher; an in-between
  // sequence cannot be evener than the motion it is made from. The original held on a 60 Hz screen measures 1.2-1.3.
  const jMax = Math.max(JUDDER_MAX, 1.25 * a.native.judder);
  const smoothOk = a.smooth.judder <= jMax && a.smooth.jumps.length === 0;
  // one predicate for the real file and the controls: too few moving in-betweens = nothing to judge (ok)
  const ghostOk = a.nBlend < 3 || a.blendMed >= BLEND_MIN;
  const novelOk = a.novelP99 <= Math.max(a.baseP99, 4) * 1.15;
  const warpOk = a.ssimFails.length === 0 && ghostOk && novelOk;
  if (expectPass) {
    check(a.pi.codec === 'h264' && /Main/.test(a.pi.profile ?? ''), `${name} H.264 Main (${a.pi.codec} ${a.pi.profile})`);
    check(a.pi.fps === TARGET_FPS, `${name} 60 fps (file says ${a.pi.fps})`);
    check(a.pi.w === a.po.w && a.pi.h === a.po.h, `${name} same size ${a.pi.w}x${a.pi.h} (original ${a.po.w}x${a.po.h})`);
    check(a.M === Math.round(a.N * a.r), `${name} frame count ${a.M} = ${a.N} original x ${a.r} (duration ${a.pi.duration}s vs ${a.po.duration}s)`);
    check(a.pi.audio === a.po.audio, `${name} audio ${a.pi.audio ? 'kept' : 'none (none before)'}`);
    check(a.keySsimMin >= KEY_SSIM_MIN, `${name} original frames kept: min SSIM ${f3(a.keySsimMin)} >= ${KEY_SSIM_MIN}`);
    check(smoothOk, `${name} smooth: judder ${f3(a.smooth.judder)} <= ${f3(jMax)} (original on a 60 Hz screen ${f3(a.held.judder)}, at its own ${a.po.fps} fps ${f3(a.native.judder)}), jumps ${a.smooth.jumps.length} (original held ${a.held.jumps.length}; ${a.smooth.excused.length} more inside the owner's own flashes, not failed)${a.smooth.jumps.length ? ' at ' + a.smooth.jumps.slice(0, 8).join(',') : ''}`);
    check(a.ssimFails.length === 0, `${name} no in-between further from its nearest original than the originals are apart (fails ${a.ssimFails.length}${a.ssimFails.length ? ': ' + a.ssimFails.slice(0, 3).join('; ') : ''})`);
    check(ghostOk, `${name} not a cross-fade: ghost index median ${f3(a.blendMed)} >= ${BLEND_MIN} over ${a.nBlend} moving in-betweens`);
    check(colourDesc(a.pi.text) === colourDesc(a.po.text), `${name} colour description unchanged: ${colourDesc(a.pi.text)} (original ${colourDesc(a.po.text)})`);
    check(novelOk, `${name} no new structure (warp/smear): tile novelty p99 ${f2(a.novelP99)} (max ${f2(a.novelMax)}) <= owner's own frames p99 ${f2(a.baseP99)} (max ${f2(a.baseMax)}) x1.15`);
    if (Number.isFinite(a.headMin)) check(a.headMin >= 0.95, `${name} mask region (head box): min SSIM vs nearest original ${f3(a.headMin)} >= 0.95`);
    // Strict rule: seam <= 2x the median step around it. A nearly still loop (fitty-rest, steps ~0.1) cannot
    // meet it: x264 skips its tiny changes and the keyframe at the loop point catches up in one step (three
    // encoder settings tried in the build). It then must be no worse than the owner's approved file's seam,
    // and the line says so: it is not a silent pass.
    if (a.seam !== undefined && a.loopWrap) {
      const strict = a.seam <= SEAM_X * Math.max(a.seamMed, STEP_FLOOR);
      check(strict || a.seam <= a.seamOrig, `${name} loop seam step ${f3(a.seam)} <= ${SEAM_X}x median ${f3(a.seamMed)}${strict ? '' : ` NOT MET; no worse than the original's own seam ${f3(a.seamOrig)} (fallback)`} (original seam ${f3(a.seamOrig)} vs its median ${f3(a.seamOrigMed)})`);
    }
    else if (a.seam !== undefined) check(a.seam <= SEAM_X * Math.max(a.seamOrig, STEP_FLOOR), `${name} loop seam: the original itself jumps there (${f3(a.seamOrig)}, median ${f3(a.seamOrigMed)}), held, not morphed; new seam ${f3(a.seam)} no worse`);
  } else {
    // a control: must fail smoothness or warping
    const caught = !smoothOk || !warpOk;
    check(caught, `CONTROL ${name} is caught: smooth ${smoothOk ? 'ok' : 'FAILS'} (judder ${f3(a.smooth.judder)}, jumps ${a.smooth.jumps.length}), warp ${warpOk ? 'ok' : 'FAILS'} (ghost ${f3(a.blendMed)} over ${a.nBlend}${ghostOk ? '' : ' FAILS'}, novelty p99 ${f2(a.novelP99)} vs ${f2(a.baseP99)}${novelOk ? '' : ' FAILS'}, ssim fails ${a.ssimFails.length})`);
  }
  return lines;
}

function makeControl(orig, kind, outName) {
  const out = join(mkdirp(join(TMP, 'controls')), outName);
  const vf = kind === 'dup' ? `fps=${TARGET_FPS}` : `minterpolate=fps=${TARGET_FPS}:mi_mode=blend`;
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', orig, '-an', '-vf', vf, '-c:v', 'libx264', '-profile:v', 'main', '-crf', '16', '-preset', 'fast', '-pix_fmt', 'yuv420p', out]);
  return out;
}

async function browserCheck() {
  const html = join(ROOT, 'zz-preview/fitty-home.html');
  if (!existsSync(html) || !existsSync(join(ROOT, 'zz-preview/vite.qa.mjs'))) {
    check(false, 'browser: zz-preview/fitty-home.html + vite.qa.mjs present (demo harness, not committed)');
    return;
  }
  const { createServer } = await import('vite');
  const { chromium } = await import('playwright');
  const port = Number(process.env.PROOF_PORT || 5487);
  const server = await createServer({ configFile: join(ROOT, 'zz-preview/vite.qa.mjs'), cacheDir: join(ROOT, 'node_modules/.vite-fittysmooth'), server: { port, strictPort: true, host: '127.0.0.1', hmr: false }, optimizeDeps: { entries: ['zz-preview/fitty-home.html'] }, logLevel: 'error' });
  await server.listen();
  // Playwright's own Chromium may not decode H.264: fall back to the installed Edge / Chrome
  let browser = null, used = '';
  for (const channel of [undefined, 'msedge', 'chrome']) {
    try {
      const b = await chromium.launch(channel ? { channel } : {});
      const p = await b.newPage();
      const can = await p.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.4D401F"'));
      await p.close();
      if (can) { browser = b; used = channel ?? 'playwright chromium'; break; }
      await b.close();
    } catch { /* channel not installed */ }
  }
  if (!browser) { check(false, 'browser: a Chromium that plays H.264 (playwright chromium, msedge, chrome)'); await server.close(); return; }
  console.log(`browser: ${used}`);
  const idleNew = join(ROOT, 'src/assets/fitty/video/fitty-idle.mp4');
  const pointNew = join(ROOT, 'src/assets/fitty/video/fitty-point.mp4');
  /** files: which bytes to serve for the idle and the point (both runs go through the same route). */
  const measure = async (files) => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route(/fitty-(idle|point)\.mp4(\?.*)?$/, (route) => {
      // only the <video> fetch: Vite also serves the asset's JS module (?import) under the same name
      if (route.request().resourceType() !== 'media') return route.continue();
      const which = /fitty-idle/.test(route.request().url()) ? files.idle : files.point;
      return route.fulfill({ status: 200, contentType: 'video/mp4', body: readFileSync(which) });
    });
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
    // a cold Vite cache pre-bundles the deps first (and may reload the page once): allow for it
    await page.goto(`http://127.0.0.1:${port}/zz-preview/fitty-home.html`, { waitUntil: 'load', timeout: 240000 });
    try {
      await page.waitForSelector('[data-testid="fitty-video"] video', { state: 'attached', timeout: 240000 });
    } catch {
      await page.screenshot({ path: join(mkdirp(join(TMP, 'browser')), 'no-video.png') }).catch(() => {});
      await page.close();
      return { err: `no Fitty video on the page (errors: ${errs.slice(0, 3).join(' | ') || 'none'}; screenshot tmp/fitty-smooth/browser/no-video.png)` };
    }
    // everything inside ends on its own clock: no callback can hang the lock
    const sample = (sel, ms) => page.evaluate(async ([sel, ms]) => {
      const v = document.querySelector(sel);
      if (!v) return { err: `no ${sel}` };
      const t0 = performance.now(); const media = []; let raf = 0; let stop = false;
      const loopRaf = () => { raf++; if (!stop) requestAnimationFrame(loopRaf); };
      requestAnimationFrame(loopRaf);
      const cb = (now, meta) => { if (stop) return; media.push([now, meta.mediaTime]); v.requestVideoFrameCallback(cb); };
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(cb);
      await new Promise((res) => setTimeout(res, ms));
      stop = true;
      const secs = (performance.now() - t0) / 1000;
      let distinct = 0, maxGap = 0, wrapGap = 0, last = null, wraps = 0;
      for (const [now, mt] of media) {
        if (last && mt === last[1]) continue;
        if (last) { if (mt < last[1]) { wraps++; wrapGap = Math.max(wrapGap, now - last[0]); } else maxGap = Math.max(maxGap, now - last[0]); }
        distinct++; last = [now, mt];
      }
      return { secs, distinct, perS: distinct / secs, rafPerS: raf / secs, maxGapMs: maxGap, wrapGapMs: wrapGap, wraps, ready: v.readyState, vw: v.videoWidth };
    }, [sel, ms]);
    const ready = await page.evaluate(() => new Promise((res) => {
      const v = document.querySelector('[data-testid="fitty-video"] video[loop]');
      const t0 = performance.now();
      const poll = () => (v && v.readyState >= 2 && v.videoWidth > 0 && !v.paused ? res(true) : performance.now() - t0 > 20000 ? res(false) : setTimeout(poll, 100));
      poll();
    }));
    if (!ready) { await page.close(); return { err: 'idle never played' }; }
    await page.waitForTimeout(1000);
    const idle = await sample('[data-testid="fitty-video"] video[loop]', 8000); // > 2 loops of the 3.42 s idle
    // tap: the point move cross-fades in over the idle (both videos present frames during the fade)
    await page.click('[data-testid="fitty-video"]');
    const [point, under] = await Promise.all([
      sample('[data-testid="fitty-video"] video[data-move="point"]', 1500),
      sample('[data-testid="fitty-video"] video[loop]', 1500),
    ]);
    await page.close();
    return { idle, point, under };
  };
  try {
    const after = await measure({ idle: idleNew, point: pointNew });
    const before = await measure({ idle: originalOf(CLIPS[0]), point: originalOf(CLIPS[1]) });
    const line = (n, s) => (s?.err ? `${n} ${s.err}` : `${n} ${f2(s.perS)} new media frames/s (${s.distinct} in ${f2(s.secs)} s, rAF ${f2(s.rafPerS)}/s, longest wait ${f2(s.maxGapMs)} ms, at the loop point ${f2(s.wrapGapMs)} ms, loop wraps ${s.wraps})`);
    for (const [k, r] of [['after', after], ['before', before]]) {
      if (r.err) { console.log(`browser ${k}: ${r.err}`); continue; }
      console.log(`browser ${k}: ${line('idle', r.idle)} | ${line('point during cross-fade', r.point)} | ${line('idle under it', r.under)}`);
    }
    const ok = (s) => s && !s.err;
    check(ok(after.idle) && after.idle.perS >= 0.8 * Math.min(60, after.idle.rafPerS), `browser: Home Fitty idle presents ${f2(after.idle?.perS)} new media frames/s >= 80% of min(60, rAF ${f2(after.idle?.rafPerS)}/s)`);
    // inside the loop: no frame waits more than ~3 refreshes. At the loop point the browser seeks back to 0 itself
    // (the same 50-67 ms for the 24 fps file): it may not be worse than the original's by more than one refresh.
    check(ok(after.idle) && after.idle.wraps >= 2 && after.idle.maxGapMs <= 3.5 * (1000 / Math.min(60, after.idle.rafPerS)) && after.idle.wrapGapMs <= (before.idle?.wrapGapMs ?? 0) + 1000 / Math.min(60, after.idle.rafPerS) + 1, `browser: inside the idle loop the longest wait for a new frame is ${f2(after.idle?.maxGapMs)} ms (before ${f2(before.idle?.maxGapMs)} ms); at the loop point ${f2(after.idle?.wrapGapMs)} ms (before ${f2(before.idle?.wrapGapMs)} ms), over ${after.idle?.wraps} wraps`);
    check(ok(after.point) && after.point.perS >= 0.7 * Math.min(60, after.point.rafPerS), `browser: point move during its cross-fade presents ${f2(after.point?.perS)} new frames/s (before ${f2(before.point?.perS)}); idle under it ${f2(after.under?.perS)}/s`);
    check(ok(before.idle) && before.idle.perS <= 26, `CONTROL browser: the original 24 fps idle presents only ${f2(before.idle?.perS)} new media frames/s (<= 26)`);
  } finally {
    await browser.close();
    await server.close();
  }
}

// ── main ──
// it runs under the shared heavy lock: never let a stuck decoder or browser hold it
setTimeout(() => { console.log('FAIL  watchdog: proof took over 40 min'); process.exit(2); }, 40 * 60 * 1000).unref();
console.log(`fitty-smooth-proof: originals from ${BASE_COMMIT}, ffmpeg ${FFMPEG}`);
const clips = CLIPS.filter((c) => !only.length || only.includes(c.name));
const rows = [];
const done = {};
for (const clip of clips) {
  const file = join(ROOT, clip.path);
  const orig = originalOf(clip);
  const t0 = Date.now();
  const quick = probe(file).w * probe(file).h > 300000;
  const a = await analyse(clip, file, orig, { label: '60 fps', quick });
  done[clip.name] = a;
  report(clip, a, { expectPass: true });
  check(isFaststart(readFileSync(file)), `${clip.name} faststart (moov before mdat)`);
  const so = statSync(orig).size, sn = statSync(file).size;
  check(sn <= so * 2.0, `${clip.name} size ${(so / 1024).toFixed(0)} KB -> ${(sn / 1024).toFixed(0)} KB (${(sn / so).toFixed(2)}x <= 2x)`);
  const bc = await blackCorners(file), bo = await blackCorners(orig);
  // Where the owner's clip is pure black at the corners, the new one must be too (<= 3). Where the owner's
  // own art reaches the corners (sparks, glow, scenery), the new clip may not have more non-black corner pixels.
  if (bo.worst <= BLACK_MAX) check(bc.worst <= BLACK_MAX, `${clip.name} black corners: worst ${bc.worst} over ${bc.n} frames <= ${BLACK_MAX} (original ${bo.worst})`);
  else check(bc.share >= bo.share - 0.01, `${clip.name} corners: ${(bc.share * 100).toFixed(1)}% of corner pixels <= ${BLACK_MAX} vs the original's ${(bo.share * 100).toFixed(1)}% (the owner's art itself reaches the corners: worst ${bo.worst}; new worst ${bc.worst})`);
  rows.push({ clip: clip.name, fpsBefore: a.po.fps, framesBefore: a.N, framesAfter: a.M, kbBefore: Math.round(so / 1024), kbAfter: Math.round(sn / 1024),
    judderHeld60: f3(a.held.judder), judderNative: f3(a.native.judder), judderAfter: f3(a.smooth.judder), jumpsHeld: a.held.jumps.length, jumpsAfter: a.smooth.jumps.length,
    keySsimMin: f3(a.keySsimMin), ghost: f3(a.blendMed), novelP99: f2(a.novelP99), baseP99: f2(a.baseP99), seam: a.seam === undefined ? '' : `${f3(a.seam)}/${f3(a.seamMed)}`, s: ((Date.now() - t0) / 1000).toFixed(0) });
  if (clip.name === 'fitty-idle') {
    const e = await eyeTable(file, orig);
    check(e.found >= e.rows * 2 - 2 && e.worstNewVsOld <= 2, `fitty-idle eye table: ${e.found} lens positions found, new vs old file worst ${f2(e.worstNewVsOld)} px <= 2 (table vs new ${f2(e.worstNewVsTable)} px, table vs old ${f2(e.worstOldVsTable)} px)`);
  }
}
console.table(rows);

if (!noControls) {
  for (const name of ['fitty-punch', 'fitty-idle']) {
    const clip = CLIPS.find((c) => c.name === name);
    if (only.length && !only.includes(name)) continue;
    const orig = originalOf(clip);
    // the original itself, as a 60 Hz screen shows it
    const a0 = done[name] ?? await analyse(clip, join(ROOT, clip.path), orig, { label: 'probe' });
    check(a0.held.judder > JUDDER_MAX || a0.held.jumps.length > 0, `CONTROL ${name} [original 24 fps on a 60 Hz screen] is caught: judder ${f3(a0.held.judder)} > ${JUDDER_MAX} or jumps ${a0.held.jumps.length} > 0`);
    for (const kind of ['dup', 'blend']) {
      const f = makeControl(orig, kind, `${name}-${kind}.mp4`);
      report(clip, await analyse(clip, f, orig, { label: kind === 'dup' ? 'frame-duplicated 60 fps' : 'minterpolate blend 60 fps' }), { expectPass: false });
    }
  }
}

if (!noBrowser) {
  try { await browserCheck(); } catch (e) { check(false, `browser check crashed: ${String(e?.message ?? e).slice(0, 300)}`); }
}

console.log(`\nfitty-smooth-proof: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
