// Makes every Fitty video 60 fps with real in-between frames (owner, 2026-12-17: "make his animation
// like real smooth like Duolingo ... tons of images").
//
//   FFMPEG=path/to/ffmpeg.exe RIFE=path/to/rife-ncnn-vulkan-dir node scripts/fitty-smooth-build.mjs [clip names...]
//
// RIFE (rife-ncnn-vulkan, model rife-v4.6) makes the in-betweens; it is a local binary, not a project
// dependency. For each clip:
//  - the owner-approved original is read back from git (BASE_COMMIT), so a rebuild never compounds;
//  - an original frame is used as-is wherever a 60 fps tick lands on it (time k/60 = original frame k*fps/60
//    a whole number: every 2nd frame of a 24 fps clip, every frame of a 30 fps one); the frames between are
//    RIFE in-betweens, so the clip keeps its duration and timing and the eye table in FittyVideo still fits;
//  - looping clips get in-betweens from their last frame back into their first (no seam);
//  - the owner's own hard cuts are never morphed across (the nearer original frame is held instead);
//  - background pixels that are black in both neighbours stay exactly black (RIFE leaves faint noise there);
//  - H.264 Main, yuv420p, faststart, same size, the original audio copied untouched; CRF is raised until
//    the file is at most 2x the original.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, statSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { CLIPS, FFMPEG, ROOT, TMP, TARGET_FPS, colourArgs, decodeAll, findCuts, mad, median, mkdirp, originalOf, probe, smoothness, wrapsSmoothly } from './fitty-smooth-lib.mjs';

const RIFE_DIR = process.env.RIFE
  || 'C:/Users/Yugentiran/AppData/Local/Temp/claude/s/668899286100/scratchpad/rife_dl/x/rife-ncnn-vulkan-20221029-windows';
const MODEL = process.env.RIFE_MODEL || 'rife-v4.6';
const SIZE_BUDGET = 2.0;   // x the original file
const G = 20;              // RIFE grid: in-betweens computed every 1/20 of an original interval
const CHUNK = 24;          // original intervals per RIFE run (keeps tmp/ under ~1 GB at 720x1280)
// RIFE v4.6 leans toward the nearer original (measured on idle + punch, 2026-12-17: an in-between asked for
// at t = 0.2 / 0.4 / 0.6 / 0.8 lands at 0.15 / 0.34 / 0.70 / 0.88 of the way, by mean abs difference), so the
// 60 fps steps came out long-short-long (2:1). Asking at the inverse of that curve evens them out; the build
// keeps whichever of the two (uniform, warped) measures smoother for each clip.
const WARP_AT = { 2: 0.25, 4: 0.45, 5: 0.5, 6: 0.55, 8: 0.75 };
const WARP = (t) => WARP_AT[Math.round(t * 10)] ?? t;
const CRF_START = 18;
const want = process.argv.slice(2);
const ff = (args) => execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
const png = (dir, i) => join(dir, `${String(i).padStart(8, '0')}.png`);

for (const clip of CLIPS.filter((c) => !want.length || want.includes(c.name))) {
  try { await buildClip(clip); } catch (e) { console.error(`FAILED ${clip.name}: ${e.stack ?? e}`); process.exitCode = 1; }
}

async function buildClip(clip) {
  const t0 = Date.now();
  const orig = originalOf(clip);
  const info = probe(orig);
  const r = TARGET_FPS / info.fps;
  const work = join(TMP, clip.name);
  rmSync(work, { recursive: true, force: true });
  const inDir = mkdirp(join(work, 'in')), rifeDir = mkdirp(join(work, 'rife')), outDir = mkdirp(join(work, 'final'));

  // cuts in the owner's edit, from the 24 fps frames
  const g = await decodeAll(orig, { fmt: 'gray', scale: 0.5, w: info.w, h: info.h });
  const N = g.frames.length;
  const steps = g.frames.slice(1).map((f, i) => mad(g.frames[i], f));
  const cuts = findCuts(steps);
  const top = steps.map((s, i) => [s, i]).sort((p, q) => q[0] - p[0]).slice(0, 8);
  console.log(`${clip.name}: median step ${median(steps).toFixed(2)}, top steps ${top.map(([s, i]) => `${i}->${i + 1}:${s.toFixed(1)}`).join(' ')}`);
  // a loop whose last frame does not lead into its first (a jump in the owner's own file) is held, not morphed
  const loopWrap = wrapsSmoothly(clip, g.frames, steps);
  if (clip.loop) {
    const wrapStep = mad(g.frames[N - 1], g.frames[0]);
    console.log(`${clip.name}: loop wrap step ${wrapStep.toFixed(2)} -> ${loopWrap ? 'interpolated' : 'HELD (a jump in the original)'}`);
  }

  // originals as RGB PNG (1-based), then the pad frame: the first frame again for a loop, else the last held
  ff(['-i', orig, '-vf', 'scale=in_color_matrix=bt601:in_range=tv,format=rgb24', '-vsync', 'passthrough', '-start_number', '1', png(inDir, 0).replace('00000000', '%08d')]);
  const have = readdirSync(inDir).length;
  if (have !== N) throw new Error(`${clip.name}: ${have} png vs ${N} decoded frames`);
  const NP = N + 1;
  copyFileSync(png(inDir, loopWrap ? 1 : N), png(inDir, NP));

  // which 60 fps frames are originals, in-betweens, or held (a cut, or the end of a one-shot clip)
  const M = Math.round(N * r);
  const plan = [];
  for (let k = 0; k < M; k++) {
    const fx = k / r, x0 = Math.floor(fx + 1e-9), t = +(fx - x0).toFixed(4);
    if (t < 1e-4) plan.push({ k, kind: 'kept', x0 });
    else if (cuts.has(x0) || (!loopWrap && x0 >= N - 1)) plan.push({ k, kind: 'held', x0: Math.round(fx) });
    else plan.push({ k, kind: 'rife', x0, t });
  }

  // RIFE on a fine grid (G steps per original interval), a chunk at a time so the disk stays small; then
  // each in-between is taken at its uniform time t AND at the warped time WARP[t] (see top of file)
  const ins = readdirSync(inDir).sort();
  const cand = { uniform: mkdirp(join(work, 'cand-uniform')), warped: mkdirp(join(work, 'cand-warped')) };
  for (let s = 0; s < NP - 1; s += CHUNK) {
    const L = Math.min(CHUNK + 1, NP - s); // frames s..s+L-1, pairs s..s+L-2
    const cIn = mkdirp(join(work, 'chunk-in')), cOut = mkdirp(join(work, 'chunk-out'));
    for (let i = 0; i < L; i++) copyFileSync(join(inDir, ins[s + i]), png(cIn, i + 1));
    // rife-ncnn-vulkan -n: output i (0-based) is at source position i * L / (L * G) = i / G (measured)
    // the GPU is shared with other agents' work: one failed run is retried, then once more on 1 thread each
    const rifeArgs = ['-i', cIn, '-o', cOut, '-m', join(RIFE_DIR, MODEL), '-n', String(L * G), '-f', '%08d.png', '-g', process.env.RIFE_GPU ?? '1'];
    for (let attempt = 0; ; attempt++) {
      try {
        execFileSync(join(RIFE_DIR, 'rife-ncnn-vulkan.exe'), attempt < 2 ? rifeArgs : [...rifeArgs, '-j', '1:1:1'], { stdio: ['ignore', 'ignore', 'pipe'] });
        break;
      } catch (e) {
        if (attempt >= 2) throw e;
        console.log(`${clip.name}: rife chunk ${s} failed (exit ${e.status}), retry ${attempt + 1}`);
        rmSync(cOut, { recursive: true, force: true }); mkdirp(cOut);
      }
    }
    const outs = readdirSync(cOut).sort();
    if (outs.length !== L * G) throw new Error(`${clip.name}: rife chunk ${s} made ${outs.length}, wanted ${L * G}`);
    for (const f of plan) {
      if (f.kind !== 'rife' || f.x0 < s || f.x0 > s + L - 2) continue;
      for (const [v, tv] of [['uniform', f.t], ['warped', WARP(f.t)]]) {
        copyFileSync(join(cOut, outs[Math.round((f.x0 - s + tv) * G)]), png(cand[v], f.k + 1));
      }
    }
    rmSync(cIn, { recursive: true, force: true }); rmSync(cOut, { recursive: true, force: true });
  }

  const raw = async (file) => (await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }));
  const src = (i) => png(inDir, (loopWrap ? ((i % N) + N) % N : Math.min(Math.max(i, 0), N - 1)) + 1);
  const fileOf = (f, v) => (f.kind === 'rife' ? png(cand[v], f.k + 1) : src(f.x0));

  // pick the variant whose motion is evener (same step measure as the proof, on half-size gray frames)
  const judderOf = async (v) => {
    const fr = [];
    for (const f of plan) fr.push(await sharp(fileOf(f, v)).greyscale().resize(Math.round(info.w / 2), Math.round(info.h / 2)).raw().toBuffer());
    const st = fr.slice(1).map((x, i) => mad(fr[i], x));
    const excl = new Set();
    for (const c of cuts) for (let k = Math.floor(c * r) - 1; k <= Math.ceil((c + 1) * r) + 1; k++) excl.add(k);
    return smoothness(st, excl).judder;
  };
  const jU = await judderOf('uniform'), jW = await judderOf('warped');
  const variant = jW < jU ? 'warped' : 'uniform';
  console.log(`${clip.name}: judder uniform ${jU.toFixed(3)} vs warped ${jW.toFixed(3)} -> ${variant}`);

  let kept = 0, made = 0, held = 0, cleaned = 0;
  for (const f of plan) {
    const out = png(outDir, f.k + 1);
    if (f.kind === 'kept') { copyFileSync(src(f.x0), out); kept++; continue; }
    if (f.kind === 'held') { copyFileSync(src(f.x0), out); held++; continue; }
    const I = await raw(fileOf(f, variant));
    const A = await raw(src(f.x0)), B = await raw(src(f.x0 + 1));
    const d = I.data, a = A.data, b = B.data;
    for (let p = 0; p < d.length; p += 3) {
      if (Math.max(a[p], a[p + 1], a[p + 2], b[p], b[p + 1], b[p + 2]) <= 3 && (d[p] | d[p + 1] | d[p + 2])) {
        d[p] = 0; d[p + 1] = 0; d[p + 2] = 0; cleaned++;
      }
    }
    await sharp(d, { raw: I.info }).png({ compressionLevel: 1 }).toFile(out);
    made++;
  }

  // encode: smallest CRF from CRF_START that fits the size budget. A loop must not pop at its seam: x264
  // drops tiny residuals on slow motion (DCT decimation), so the last frames lag and the keyframe at the
  // loop point catches up in one visible step; loops whose seam pops are re-encoded without decimation.
  const target = join(ROOT, clip.path);
  const origSize = statSync(orig).size;
  const colour = colourArgs(info.text);
  const level = info.w * info.h > 414720 ? '4.0' : '3.1';
  // never more than 2x; and a clip the service worker precaches today (< 3 MB, vite.config workbox
  // maximumFileSizeToCacheInBytes) must stay precachable
  const budget = Math.min(origSize * SIZE_BUDGET, origSize < 3000000 ? 2950000 : Infinity);
  const enc = join(work, 'out.mp4');
  const encode = (crf, x264) => {
    ff(['-framerate', String(TARGET_FPS), '-start_number', '1', '-i', png(outDir, 0).replace('00000000', '%08d'),
      ...(info.audio ? ['-i', orig, '-map', '0:v', '-map', '1:a', '-c:a', 'copy'] : []),
      '-vf', 'scale=out_color_matrix=bt601:out_range=tv,format=yuv420p',
      '-c:v', 'libx264', '-profile:v', 'main', '-level', level, '-preset', 'veryslow', '-x264-params', x264, '-crf', String(crf),
      ...colour, '-movflags', '+faststart', enc]);
    return statSync(enc).size;
  };
  const seamOf = async () => {
    const d = await decodeAll(enc, { fmt: 'gray', scale: 0.5, w: info.w, h: info.h });
    const st = d.frames.slice(1).map((x, i) => mad(d.frames[i], x));
    return { seam: mad(d.frames[d.frames.length - 1], d.frames[0]), med: median([...st.slice(-4), ...st.slice(0, 4)]) };
  };
  const PARAMS = ['ref=4:bframes=3'];
  // grain-style: keep tiny residuals, and keyframes no sharper than the frames between them
  if (clip.loop && loopWrap) PARAMS.push('ref=4:bframes=3:no-dct-decimate=1:deadzone-inter=6:deadzone-intra=6', 'ref=4:bframes=3:no-dct-decimate=1:deadzone-inter=6:deadzone-intra=6:ipratio=1.1:pbratio=1.1');
  const lowestFit = (x264) => { for (let c = CRF_START; c <= 30; c++) { const sz = encode(c, x264); if (sz <= budget) return { crf: c, size: sz }; } return null; };
  let crf, size, used, best = null;
  for (const x264 of PARAMS) {
    const fit = lowestFit(x264);
    if (!fit) continue;
    if (PARAMS.length === 1) { ({ crf, size } = fit); used = x264; best = { done: true }; break; }
    const s = await seamOf();
    const ratio = s.seam / Math.max(s.med, 0.25);
    console.log(`${clip.name}: crf ${fit.crf} [${x264}] ${(fit.size / 1024).toFixed(0)} KB, seam ${s.seam.toFixed(2)} vs median ${s.med.toFixed(2)} (${ratio.toFixed(2)}x)`);
    if (!best || ratio < best.ratio) best = { ...fit, x264, ratio };
    if (ratio <= 2) { ({ crf, size } = fit); used = x264; best.done = true; break; }
  }
  if (!best) throw new Error(`${clip.name}: no CRF <= 30 fits ${(budget / 1024).toFixed(0)} KB`);
  if (!best.done) {
    crf = best.crf; used = best.x264; size = encode(crf, used);
    console.log(`${clip.name}: no setting met the seam rule; kept the best seam (crf ${crf} [${used}], ${best.ratio.toFixed(2)}x median)`);
  }
  console.log(`${clip.name}: x264 ${used}, variant ${variant}`);
  copyFileSync(enc, target);
  console.log(`${clip.name}: ${N}f @${info.fps} -> ${M}f @60 (kept ${kept}, rife ${made}, held ${held}, cuts [${[...cuts].join(',')}], bg px cleaned ${cleaned}) crf ${crf} ${(origSize / 1024).toFixed(0)} KB -> ${(size / 1024).toFixed(0)} KB (${(size / origSize).toFixed(2)}x, budget ${(budget / 1024).toFixed(0)} KB) ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
if (!existsSync(FFMPEG)) console.error('FFMPEG not found');
