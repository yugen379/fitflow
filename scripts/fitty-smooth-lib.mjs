// Shared by scripts/fitty-smooth-build.mjs (makes the 60 fps Fitty clips) and
// scripts/fitty-smooth-proof.mjs (proves they are smooth, unwarped and pure black).
//
// Owner, 2026-12-17: "make his animation like real smooth like Duolingo ... like how does a video
// performs, like tons of images". The clips were 24 fps (win-burst 30): on a 60-120 Hz phone each
// frame was held for 2-3 refreshes (judder). Every clip is now 60 fps with real in-between frames.
//
// Needs an ffmpeg binary (not a project dependency): FFMPEG=path/to/ffmpeg.exe
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const FFMPEG = process.env.FFMPEG
  || 'C:/Users/Yugentiran/AppData/Local/Temp/claude/s/671263973806/scratchpad/judge/ffmpeg.exe';
// The 24 fps originals as the owner approved them, read back from git (never edited in place).
export const BASE_COMMIT = '53ec649';
export const TARGET_FPS = 60;

/** Every Fitty video in the app. loop: plays with the loop attribute somewhere (the last frame
 *  is followed by the first, so the in-betweens after the last frame lead back into the first). */
export const CLIPS = [
  { name: 'fitty-idle', path: 'src/assets/fitty/video/fitty-idle.mp4', loop: true },
  { name: 'fitty-point', path: 'src/assets/fitty/video/fitty-point.mp4' },
  { name: 'fitty-punch', path: 'src/assets/fitty/video/fitty-punch.mp4' },
  { name: 'fitty-rest', path: 'src/assets/fitty/video/fitty-rest.mp4', loop: true },
  { name: 'fitty-power', path: 'src/assets/fitty/video/fitty-power.mp4' },
  { name: 'win-burst', path: 'src/assets/fitty/video/win-burst.mp4' },
  { name: 'fitty-victory-v3', path: 'src/assets/fitty/video/fitty-victory-v3.mp4' },
  { name: 'fitty-welcome', path: 'src/assets/fitty/video/fitty-welcome.mp4' },
  { name: 'fitty-intro-fast-9x16', path: 'src/assets/fitty/fitty-intro-fast-9x16.mp4' },
  { name: 'fitty-cinematic-9x16', path: 'src/assets/fitty/fitty-cinematic-9x16.mp4' },
];

export const TMP = join(ROOT, 'tmp', 'fitty-smooth');
export const mkdirp = (d) => { mkdirSync(d, { recursive: true }); return d; };

/** The approved original (24/30 fps) of a clip, extracted from BASE_COMMIT into tmp/. */
export function originalOf(clip) {
  const out = join(mkdirp(join(TMP, 'orig')), `${clip.name}.mp4`);
  if (!existsSync(out)) {
    writeFileSync(out, execFileSync('git', ['show', `${BASE_COMMIT}:${clip.path}`], { cwd: ROOT, maxBuffer: 1 << 28 }));
  }
  return out;
}

/** ffmpeg's view of a file: size, fps, frame count is counted separately. */
export function probe(file) {
  let text = '';
  try { execFileSync(FFMPEG, ['-hide_banner', '-i', file], { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { text = String(e.stderr); }
  const v = /Stream #\S+.*Video: (\w+) \(([^)]*)\).*?, (\d+)x(\d+)[ ,].*?, ([\d.]+) fps/.exec(text);
  const dur = /Duration: (\d+):(\d+):([\d.]+)/.exec(text);
  return {
    codec: v?.[1], profile: v?.[2], w: Number(v?.[3]), h: Number(v?.[4]), fps: Number(v?.[5]),
    duration: dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : NaN,
    audio: /Stream #\S+.*Audio:/.test(text),
    faststart: null,
    text,
  };
}

/** The original's colour description, exactly ("yuv420p(tv, smpte170m/bt709/iec61966-2-1, progressive)",
 *  "yuv420p(tv, smpte170m/unknown/unknown, ...)" or untagged "yuv420p(progressive)"): never stamp tags
 *  the original did not have, that can change how a player renders the greens. */
export function colourDesc(text) {
  return /Video: h264[^\n]*?(yuv420p\([^)]*\))/.exec(text)?.[1] ?? '';
}
export function colourArgs(text) {
  const d = colourDesc(text);
  const m = /\((?:(tv|pc), )?(?:([\w-]+)(?:\/([\w-]+)\/([\w-]+))?, )?progressive\)/.exec(d);
  if (!m) return [];
  const out = [];
  if (m[1]) out.push('-color_range', m[1]);
  if (m[2] && m[2] !== 'unknown') out.push('-colorspace', m[2]);
  if (m[3] && m[3] !== 'unknown') out.push('-color_primaries', m[3]);
  if (m[4] && m[4] !== 'unknown') out.push('-color_trc', m[4]);
  return out;
}

/** moov before mdat = plays before the whole file has arrived. */
export function isFaststart(buf) {
  let i = 0;
  while (i + 8 <= buf.length) {
    const size = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    if (type === 'moov') return true;
    if (type === 'mdat') return false;
    if (size < 8) return false;
    i += size;
  }
  return false;
}

/** Stream every decoded frame of `file` to onFrame(buf, index). fmt 'gray' or 'rgb24'; scale = 1 or 0.5. */
export function decode(file, { fmt = 'gray', scale = 1, w, h, extraVf = '' }, onFrame) {
  const sw = Math.round(w * scale / 2) * 2, sh = Math.round(h * scale / 2) * 2;
  const bpp = fmt === 'gray' ? 1 : 3;
  const size = sw * sh * bpp;
  const vf = [extraVf, `scale=${sw}:${sh}:flags=area:in_color_matrix=bt601:in_range=tv`, `format=${fmt}`].filter(Boolean).join(',');
  return new Promise((res, rej) => {
    const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', vf, '-vsync', 'passthrough', '-f', 'rawvideo', '-']);
    let pending = Buffer.alloc(0); let n = 0; let err = '';
    p.stdout.on('data', (d) => {
      pending = pending.length ? Buffer.concat([pending, d]) : d;
      while (pending.length >= size) { onFrame(Buffer.from(pending.subarray(0, size)), n++, sw, sh); pending = pending.subarray(size); }
    });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => (code === 0 ? res({ frames: n, w: sw, h: sh }) : rej(new Error(`ffmpeg decode ${file}: ${err}`))));
  });
}

export async function decodeAll(file, opts) {
  const frames = [];
  const r = await decode(file, opts, (b) => frames.push(b));
  return { ...r, frames };
}

// ── Metrics ────────────────────────────────────────────────────────────────
export const mad = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };

/** Mean SSIM over 8x8 windows (stride 4) of two gray frames. Windows that are black in both are skipped
 *  (the pure black background would otherwise make every frame look identical). */
export function ssim(a, b, w, h, box = null) {
  const C1 = (0.01 * 255) ** 2, C2 = (0.03 * 255) ** 2;
  const [x0, y0, x1, y1] = box ?? [0, 0, w, h];
  let sum = 0, n = 0;
  for (let y = y0; y + 8 <= y1; y += 4) {
    for (let x = x0; x + 8 <= x1; x += 4) {
      let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, mx = 0;
      for (let j = 0; j < 8; j++) {
        let o = (y + j) * w + x;
        for (let i = 0; i < 8; i++, o++) {
          const va = a[o], vb = b[o];
          sa += va; sb += vb; saa += va * va; sbb += vb * vb; sab += va * vb;
          if (va > mx) mx = va; if (vb > mx) mx = vb;
        }
      }
      if (mx <= 20) continue; // background in both (gray <= 20 after tv->pc is visually black)
      const ma = sa / 64, mb = sb / 64;
      const va = saa / 64 - ma * ma, vb = sbb / 64 - mb * mb, cov = sab / 64 - ma * mb;
      sum += ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
      n++;
    }
  }
  return n ? sum / n : 1;
}

/** "New structure" in frame `f`: for every non-black TxT tile, the best match (mean abs error) anywhere
 *  within +-R px in ref frames a and b. A real in-between is made of moved pieces of its neighbours, so
 *  every tile is found again; a warp, smear or ghost makes tiles that exist in neither. Returns the
 *  tile errors (one per non-black tile). Coarse search (step 2) then a +-2 refine. */
export function tileNovelty(f, a, b, w, h, T = 16, R = 24) {
  const errs = [];
  const tileErr = (ref, x, y, dx, dy, best) => {
    const rx = x + dx, ry = y + dy;
    if (rx < 0 || ry < 0 || rx + T > w || ry + T > h) return Infinity;
    let s = 0; const lim = best * T * T;
    for (let j = 0; j < T; j++) {
      let o = (y + j) * w + x, q = (ry + j) * w + rx;
      for (let i = 0; i < T; i++) s += Math.abs(f[o++] - ref[q++]);
      if (s > lim) return Infinity;
    }
    return s / (T * T);
  };
  for (let y = 0; y + T <= h; y += T) {
    for (let x = 0; x + T <= w; x += T) {
      let mx = 0;
      for (let j = 0; j < T; j += 2) { const o = (y + j) * w + x; for (let i = 0; i < T; i += 2) if (f[o + i] > mx) mx = f[o + i]; }
      if (mx <= 24) continue;
      let best = 1e9;
      for (const ref of [a, b]) {
        let bx = 0, by = 0, bb = 1e9;
        for (let dy = -R; dy <= R; dy += 2) for (let dx = -R; dx <= R; dx += 2) {
          const e = tileErr(ref, x, y, dx, dy, bb); if (e < bb) { bb = e; bx = dx; by = dy; }
        }
        for (let dy = by - 2; dy <= by + 2; dy++) for (let dx = bx - 2; dx <= bx + 2; dx++) {
          const e = tileErr(ref, x, y, dx, dy, bb); if (e < bb) bb = e;
        }
        if (bb < best) best = bb;
      }
      errs.push(best);
    }
  }
  return errs;
}

/** How much a frame I at fraction t between a and b looks like a cross-fade of them (ghosting) rather than
 *  moved pixels: in the pixels that change between a and b, mean |I - lerp(a,b,t)| / mean |a - b|.
 *  ~0 = a cross-fade (double image); a motion-compensated in-between is clearly above it. */
export function blendIndex(I, a, b, t) {
  let num = 0, den = 0, n = 0;
  for (let i = 0; i < I.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d < 16) continue;
    num += Math.abs(I[i] - (a[i] * (1 - t) + b[i] * t)); den += d; n++;
  }
  return { g: den ? num / den : NaN, frac: n / I.length };
}

export const median = (xs) => { const s = [...xs].sort((p, q) => p - q); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
export const mean = (xs) => xs.reduce((p, q) => p + q, 0) / (xs.length || 1);
export const pct = (xs, p) => { const s = [...xs].sort((u, v) => u - v); return s.length ? s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))] : NaN; };
export const cv = (xs) => { const m = mean(xs); return m ? Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) / m : NaN; };

export const JUDDER_MAX = 0.35;   // CV of (step / mean of its 5-step neighbourhood)
export const JUMP_X = 2.5;        // a step > 2.5x its neighbourhood median is a jump
export const STEP_FLOOR = 0.25;   // gray levels: a neighbourhood moving less than this is still (encoder noise)

/** Smoothness of a step sequence (step = mean abs difference of consecutive frames). Each step is judged
 *  against its own 5-step neighbourhood, so a fast punch and a slow breath both count.
 *  exclude: steps across the owner's hard cuts. excuse: steps inside the owner's own one-frame flashes
 *  (a jump there is the art, reported but not failed). */
export function smoothness(steps, exclude = new Set(), excuse = new Set()) {
  const r = [], jumps = [], excused = [];
  for (let k = 0; k < steps.length; k++) {
    if (exclude.has(k)) continue;
    const win = [];
    for (let j = k - 2; j <= k + 2; j++) if (j >= 0 && j < steps.length && !exclude.has(j)) win.push(steps[j]);
    const m = mean(win);
    if (m < STEP_FLOOR) continue; // still: nothing to judder
    r.push(steps[k] / m);
    const med = median(win);
    if (steps[k] > JUMP_X * Math.max(med, STEP_FLOOR / 2) && steps[k] > 1) (excuse.has(k) ? excused : jumps).push(k);
  }
  return { judder: cv(r), n: r.length, jumps, excused };
}

/** Original intervals that are a sudden spike in the owner's edit (a flash, a flicker): step > JUMP_X x the
 *  median of the 3 steps either side. Mapped to the step indices of a sequence at r x the original rate. */
export function flashSteps(oSteps, r, cuts = new Set()) {
  const spikes = new Set();
  oSteps.forEach((s, i) => {
    const win = [];
    for (let j = i - 3; j <= i + 3; j++) if (j !== i && j >= 0 && j < oSteps.length) win.push(oSteps[j]);
    if (s > 1 && s > JUMP_X * median(win) && !cuts.has(i)) spikes.add(i);
  });
  const out = new Set();
  const n = Math.round((oSteps.length + 1) * r);
  for (let k = 0; k + 1 < n; k++) {
    for (let x = Math.floor(k / r + 1e-9) - 1; x <= Math.floor((k + 1) / r + 1e-9); x++) if (spikes.has(x)) out.add(k);
  }
  return out;
}

/** A looping clip whose last frame leads smoothly back into its first: in-betweens are made across the
 *  wrap. A loop that jumps there in the owner's own file is held instead (never morphed). */
export function wrapsSmoothly(clip, frames, steps) {
  if (!clip.loop) return false;
  const w = mad(frames[frames.length - 1], frames[0]);
  return !(w > 18 && w > 5 * median(steps));
}

/** Source cuts (hard scene changes in the owner's own edit): never interpolated across. */
export function findCuts(steps) {
  const cuts = new Set();
  steps.forEach((s, i) => {
    const win = steps.slice(Math.max(0, i - 3), i + 4).filter((_, j) => j !== Math.min(3, i));
    if (s > 18 && s > 5 * median(win)) cuts.add(i);
  });
  return cuts;
}
