// key_black.cjs: cut a part rendered on PURE BLACK out of its background.
// Black armour on a black background cannot be keyed by colour, so this flood-fills the background
// inward from the borders through near-black pixels only, then feathers the edge by darkness.
// Converts images only; writes no markup.
//   node tools/key_black.cjs <src.png> <out.webp> <scale> [flop]
const sharp = require(process.env.SHARP || 'sharp');
const [src, out, scaleArg, flop] = process.argv.slice(2);
(async () => {
  let img = sharp(src).ensureAlpha(); if (flop === 'flop') img = img.flop();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, N = W * H;
  const lum = new Float32Array(N);
  for (let i = 0; i < N; i++) lum[i] = Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  const HARD = 9, SOFT = 26;                  // <=HARD is background, HARD..SOFT is the feathered edge
  const bg = new Uint8Array(N), q = new Int32Array(N); let h = 0, t = 0;
  const push = i => { if (!bg[i] && lum[i] <= HARD) { bg[i] = 1; q[t++] = i; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (h < t) { const i = q[h++], x = i % W; if (x > 0) push(i - 1); if (x < W - 1) push(i + 1); if (i >= W) push(i - W); if (i < N - W) push(i + W); }
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let i = 0; i < N; i++) {
    let a = 1;
    if (bg[i]) a = 0;
    else { // edge pixel next to background: fade by darkness
      const x = i % W; const nb = (x > 0 && bg[i - 1]) || (x < W - 1 && bg[i + 1]) || (i >= W && bg[i - W]) || (i < N - W && bg[i + W]);
      if (nb) a = Math.min(1, Math.max(0, (lum[i] - HARD) / (SOFT - HARD)));
    }
    data[i * 4 + 3] = Math.round(a * 255);
    if (a > 0.05) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const pad = 4; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const s = +scaleArg, w = Math.round((x1 - x0 + 1) * s), hh = Math.round((y1 - y0 + 1) * s);
  await sharp(data, { raw: { width: W, height: H, channels: 4 } }).extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 })
    .resize(w, hh).webp({ quality: 92, alphaQuality: 100 }).toFile(out);
  console.log(out, w + 'x' + hh, 'crop', x0, y0, x1, y1);
})();
