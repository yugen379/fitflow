// leg_frames.cjs: split the owner's 4-pose leg sheet (straight, 25%, 50%, 75% knee-forward; Gemini, 2026-12-16)
// into one cut-out per pose, keyed off the black background like key_black.cjs, all at the SAME scale,
// and report for each: height and the hip-ball anchor (originX/originY) so the rig can pin every
// drawing at the hip. Converts images only; writes no markup.
//   node tools/leg_frames.cjs <sheet.jpg> <scale>   -> art/leg_b1..b4_{l,r}.webp + JSON on stdout
const sharp = require(process.env.SHARP || 'sharp');
const [src, scaleArg] = process.argv.slice(2); const S = +scaleArg;
async function cut(img, flop) {
  let p = sharp(img).ensureAlpha(); if (flop) p = p.flop();
  const { data, info } = await p.raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, N = W * H, lum = new Float32Array(N);
  for (let i = 0; i < N; i++) lum[i] = Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  const HARD = 16, SOFT = 34;   // JPEG: the black is noisy, so a higher floor than key_black.cjs
  const bg = new Uint8Array(N), q = new Int32Array(N); let h = 0, t = 0;
  const push = i => { if (!bg[i] && lum[i] <= HARD) { bg[i] = 1; q[t++] = i; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); } for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (h < t) { const i = q[h++], x = i % W; if (x > 0) push(i - 1); if (x < W - 1) push(i + 1); if (i >= W) push(i - W); if (i < N - W) push(i + W); }
  // close the leg's outline (grow then shrink by RAD px): the flood leaks into the dark gaps between
  // armour plates, which made ~4% of the inside see-through; this puts those gaps back as solid leg
  const RAD = 7, obj = new Uint8Array(N); for (let i = 0; i < N; i++) obj[i] = bg[i] ? 0 : 1;
  const pass = (src, grow) => { const a = new Uint8Array(N), b = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = grow ? 0 : 1; for (let d = -RAD; d <= RAD && (grow ? !v : v); d++) { const xx = x + d; const s = xx < 0 || xx >= W ? 0 : src[y * W + xx]; v = grow ? v | s : v & s; } a[y * W + x] = v; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = grow ? 0 : 1; for (let d = -RAD; d <= RAD && (grow ? !v : v); d++) { const yy = y + d; const s = yy < 0 || yy >= H ? 0 : a[yy * W + x]; v = grow ? v | s : v & s; } b[y * W + x] = v; }
    return b; };
  const closed = pass(pass(obj, true), false);
  for (let i = 0; i < N; i++) if (closed[i] && bg[i]) { bg[i] = 0; }
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let i = 0; i < N; i++) { let a = 1; if (bg[i]) a = 0; else { const x = i % W; const nb = (x > 0 && bg[i - 1]) || (x < W - 1 && bg[i + 1]) || (i >= W && bg[i - W]) || (i < N - W && bg[i + W]); if (nb) a = Math.min(1, Math.max(0, (lum[i] - HARD) / (SOFT - HARD))); }
    data[i * 4 + 3] = Math.round(a * 255); if (a > 0.05) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  // hip-ball anchor: centre of the solid pixels 40 px below the top of the drawing
  let sx = 0, n = 0; const yy = y0 + 40; for (let x = x0; x <= x1; x++) if (data[(yy * W + x) * 4 + 3] > 128) { sx += x; n++; }
  const hx = sx / n, w = x1 - x0 + 1, hh = y1 - y0 + 1;
  const buf = await sharp(data, { raw: { width: W, height: H, channels: 4 } }).extract({ left: x0, top: y0, width: w, height: hh }).resize(Math.round(w * S), Math.round(hh * S)).webp({ quality: 92, alphaQuality: 100 }).toBuffer();
  return { buf, originX: +((hx - x0) / w).toFixed(4), originY: +(40 / hh).toFixed(4), h: Math.round(hh * S), w: Math.round(w * S) };
}
(async () => {
  const m = await sharp(src).metadata(); const res = {};
  // one pose per column band; COLS="0,380,740,1100" (env) for another sheet, PREFIX names the output (default leg_b)
  const edges = process.env.COLS ? process.env.COLS.split(',').map(Number).concat(m.width) : [0, 760, 1290, 1800, m.width];
  const cols = edges.slice(0, -1).map((a, i) => [a, edges[i + 1]]), PREFIX = process.env.PREFIX || 'leg_b';
  for (let k = 0; k < cols.length; k++) {
    const [a, b] = cols[k]; const part = await sharp(src).extract({ left: a, top: 0, width: b - a, height: m.height }).png().toBuffer();
    for (const [side, flop] of [['l', false], ['r', true]]) {
      const c = await cut(part, flop); await sharp(c.buf).toFile(`art/${PREFIX}${k + 1}_${side}.webp`);
      res[`b${k + 1}_${side}`] = { w: c.w, h: c.h, originX: c.originX, originY: c.originY };
    }
  }
  console.log(JSON.stringify(res));
})();
