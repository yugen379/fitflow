// leg_seq.cjs: the owner's 4 knee-forward leg drawings (leg_b1..b4_l) -> 49 smooth in-between steps.
// Converts images only; writes no markup.
//   node tools/leg_seq.cjs prep  <work>          : each drawing on one 400x520 canvas, hip point at (200,15):
//                                                  <work>/k<i>_c.png (colour on black) and k<i>_a.png (outline mask)
//   node tools/leg_seq.cjs join  <work> <outdir>  : <work>/s<NN>_c.png + s<NN>_a.png (made by RIFE) -> <outdir>/leg_s<NN>.webp
//                                                  (colour divided back out of the mask, so edges carry no black fringe)
const sharp = require(process.env.SHARP || 'sharp');
const fs = require('fs');
const W = 400, H = 520, OX = 200, OY = 15;
const LEG = { 1: [252, 503, 0.8029, 0.0286], 2: [105, 459, 0.5154, 0.0314], 3: [112, 419, 0.5209, 0.0344], 4: [116, 394, 0.514, 0.0365] };
// the b1 origin was realigned in the rig by the leg's centre of mass (scene originX 0.7876 for b1_l, 0.4319/0.4526/0.4796 b2..b4)
const ALIGN = { 1: 0.7876, 2: 0.4319, 3: 0.4526, 4: 0.4796 };
const [cmd, work, outdir] = process.argv.slice(2);
(async () => {
  if (cmd === 'prep') {
    fs.mkdirSync(work, { recursive: true });
    for (let i = 1; i <= 4; i++) {
      const [w, h, , oy] = LEG[i];
      const src = `${__dirname}/../art/leg_b${i}_l.webp`;
      const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      if (info.width !== w || info.height !== h) throw new Error(`b${i} size ${info.width}x${info.height}`);
      const left = Math.round(OX - ALIGN[i] * w), top = Math.round(OY - oy * h);
      const col = Buffer.alloc(W * H * 3), msk = Buffer.alloc(W * H * 3);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const X = x + left, Y = y + top; if (X < 0 || Y < 0 || X >= W || Y >= H) throw new Error(`b${i} off canvas`);
        const s = (y * w + x) * 4, d = (Y * W + X) * 3, a = data[s + 3] / 255;
        for (let c = 0; c < 3; c++) { col[d + c] = Math.round(data[s + c] * a); msk[d + c] = data[s + 3]; }
      }
      await sharp(col, { raw: { width: W, height: H, channels: 3 } }).png().toFile(`${work}/k${i}_c.png`);
      await sharp(msk, { raw: { width: W, height: H, channels: 3 } }).png().toFile(`${work}/k${i}_a.png`);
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
        let al = (a[p * 3] + a[p * 3 + 1] + a[p * 3 + 2]) / 3; if (al < 6) al = 0;   // RIFE noise in the empty background
        for (let k = 0; k < 3; k++) o[p * 4 + k] = al ? Math.min(255, Math.round(c[p * 3 + k] * 255 / al)) : 0;
        o[p * 4 + 3] = Math.round(al);
      }
      await sharp(o, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 90, alphaQuality: 100 }).toFile(`${outdir}/leg_s${id}.webp`);
    }
    console.log('join ok', names.length, 'frames');
  } else throw new Error('usage: prep <work> | join <work> <outdir>');
})().catch(e => { console.error(e.message); process.exit(1); });
