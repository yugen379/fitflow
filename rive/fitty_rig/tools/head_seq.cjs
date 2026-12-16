// head_seq.cjs (goal item 2, 2026-12-16): the owner's Gemini 7-view helmet turnaround (art_src/gemini_heads_2026-12-16/
// head_turnaround_7.jpg: his right 45/30/15, front, his left 15/30/45, lit lenses, magenta) -> 25 smooth head steps.
// Images only; writes no markup.
//   node tools/head_seq.cjs prep <work>          : key + split + normalise each view onto one 320x400 canvas (2x the rig's
//                                                  head texture), eye line and neck aligned: <work>/k<i>_c.png + k<i>_a.png,
//                                                  plus <work>/front_ref.png (the rig's own head.webp on the same canvas)
//   node tools/head_seq.cjs join <work> <outdir> : RIFE output s<NN>_c/_a -> <outdir>/head_s<NN>.webp
// Canvas pivot (the neck, = head.webp's origin 0.4977/0.8232 at 2x): originX 0.5, originY 0.83, Image scale 0.27.
const sharp = require(process.env.SHARP || 'sharp');
const fs = require('fs');
const SRC = `${__dirname}/../art_src/gemini_heads_2026-12-16/head_turnaround_7.jpg`;
const W = 320, H = 400, TOP = 8, EYE = 180, NX = 160;   // helmet top at y 8, eye line 180 px below it, neck at x 160
const [cmd, work, outdir] = process.argv.slice(2);
async function canvas(rgba, w, h, s, left, top, i) {      // premultiplied colour + mask, like leg_seq
  const { data, info } = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).resize(Math.round(w * s), Math.round(h * s)).raw().toBuffer({ resolveWithObject: true });
  const col = Buffer.alloc(W * H * 3), msk = Buffer.alloc(W * H * 3);
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const X = x + left, Y = y + top; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
    const sI = (y * info.width + x) * 4, d = (Y * W + X) * 3, a = data[sI + 3] / 255;
    for (let c = 0; c < 3; c++) { col[d + c] = Math.round(data[sI + c] * a); msk[d + c] = data[sI + 3]; }
  }
  await sharp(col, { raw: { width: W, height: H, channels: 3 } }).png().toFile(`${work}/${i}_c.png`);
  await sharp(msk, { raw: { width: W, height: H, channels: 3 } }).png().toFile(`${work}/${i}_a.png`);
}
function measure(px, w, h, x0, x1) {   // alpha bbox top, eye-glow row, neck centre x (bottom 10% of the shape)
  let top = h, bot = 0; for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) if (px[(y * w + x) * 4 + 3] > 128) { if (y < top) top = y; if (y > bot) bot = y; }
  let ey = 0, en = 0;
  for (let y = Math.round(top + (bot - top) * (process.env.EYE_FROM || 0.36)); y < top + (bot - top) * 0.6; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; const r = px[i], g = px[i + 1], b = px[i + 2];
    if (px[i + 3] > 200 && g > 225 && r > 175 && b > 110) { ey += y; en++; } }   // the pale lens core only, not the lime V
  let nx = 0, nn = 0; for (let y = Math.round(bot - (bot - top) * 0.1); y <= bot; y++) for (let x = x0; x < x1; x++) if (px[(y * w + x) * 4 + 3] > 128) { nx += x; nn++; }
  return { top, bot, eye: en ? ey / en : null, neck: nn ? nx / nn : (x0 + x1) / 2, eyePx: en };
}
(async () => {
  if (cmd === 'prep') {
    fs.mkdirSync(work, { recursive: true });
    const { data: d, info } = await sharp(SRC).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const w = info.width, h = info.height, px = Buffer.alloc(w * h * 4);
    for (let p = 0; p < w * h; p++) {           // magenta key with unmix (bg = FF00FF), same rule as art_src/key.cjs
      const r = d[p * 3], g = d[p * 3 + 1], b = d[p * 3 + 2], m = Math.min(r, b) - g;
      let a = 1 - (m - 18) / (255 - 18 - 22); a = Math.max(0, Math.min(1, a));
      let R = r, G = g, B = b; if (a > 0.02 && a < 1) { R = (r - (1 - a) * 255) / a; G = g / a; B = (b - (1 - a) * 255) / a; }
      if (a <= 0.02) R = G = B = 0;
      px[p * 4] = Math.max(0, Math.min(255, R)); px[p * 4 + 1] = Math.max(0, Math.min(255, G)); px[p * 4 + 2] = Math.max(0, Math.min(255, B)); px[p * 4 + 3] = Math.round(a * 255);
    }
    const colOn = []; for (let x = 0; x < w; x++) { let n = 0; for (let y = 0; y < h; y++) if (px[(y * w + x) * 4 + 3] > 128) n++; colOn.push(n > 3); }
    const segs = []; for (let x = 0; x < w; x++) if (colOn[x] && (x === 0 || !colOn[x - 1])) { let e = x; while (e < w && colOn[e]) e++; segs.push([x, e]); }
    const views = segs.filter(s => s[1] - s[0] > 150).sort((p, q) => p[0] - q[0]);
    if (views.length !== 7) throw new Error(`found ${views.length} views: ${JSON.stringify(segs)}`);
    const ref = await sharp(`${__dirname}/../art/head.webp`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    // the rig head's own eye line (its slits, rows 82-98) and top, for the same canvas
    const rm = measure(ref.data, ref.info.width, ref.info.height, 0, ref.info.width);
    const rs = EYE / (90 - rm.top); await canvas(ref.data, ref.info.width, ref.info.height, rs, Math.round(NX - 0.4977 * ref.info.width * rs), Math.round(TOP - rm.top * rs), 'front_ref');
    for (let i = 0; i < 7; i++) {
      const [x0, x1] = views[i], m = measure(px, w, h, x0, x1); if (!m.eye) throw new Error(`view ${i + 1}: no eye glow found`);
      const cw = x1 - x0, ch = m.bot - m.top + 1, crop = Buffer.alloc(cw * ch * 4);
      for (let y = 0; y < ch; y++) px.copy(crop, y * cw * 4, ((y + m.top) * w + x0) * 4, ((y + m.top) * w + x1) * 4);
      const s = EYE / (m.eye - m.top);
      await canvas(crop, cw, ch, s, Math.round(NX - (m.neck - x0) * s), TOP, `k${i + 1}`);
      console.log(`view ${i + 1}: x ${x0}-${x1} top ${m.top} eye ${m.eye.toFixed(0)} (${m.eyePx}px) neck ${m.neck.toFixed(0)} scale ${s.toFixed(3)}`);
    }
    console.log('prep ok', W, H);
  } else if (cmd === 'join') {
    fs.mkdirSync(outdir, { recursive: true });
    const names = fs.readdirSync(work).filter(f => /^s\d\d_c\.png$/.test(f)).sort();
    for (const n of names) {
      const id = n.slice(1, 3);
      const c = await sharp(`${work}/s${id}_c.png`).removeAlpha().raw().toBuffer();
      const a = await sharp(`${work}/s${id}_a.png`).removeAlpha().raw().toBuffer();
      const o = Buffer.alloc(W * H * 4);
      for (let p = 0; p < W * H; p++) {
        let al = (a[p * 3] + a[p * 3 + 1] + a[p * 3 + 2]) / 3; if (al < 6) al = 0;
        for (let k = 0; k < 3; k++) o[p * 4 + k] = al ? Math.min(255, Math.round(c[p * 3 + k] * 255 / al)) : 0;
        o[p * 4 + 3] = Math.round(al);
      }
      await sharp(o, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 90, alphaQuality: 100 }).toFile(`${outdir}/head_s${id}.webp`);
    }
    console.log('join ok', names.length, 'frames');
  } else throw new Error('usage: prep <work> | join <work> <outdir>');
})().catch(e => { console.error(e.message); process.exit(1); });
