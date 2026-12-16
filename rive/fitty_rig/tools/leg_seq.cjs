// leg_seq.cjs: the owner's 4 knee-forward leg drawings (leg_b1..b4_l) -> 49 smooth in-between steps.
// Converts images only; writes no markup.
//   node tools/leg_seq.cjs prep  <work>          : each drawing on one 400x520 canvas, hip point at (200,15):
//                                                  <work>/k<i>_c.png (colour on black) and k<i>_a.png (outline mask)
//   node tools/leg_seq.cjs join  <work> <outdir>  : <work>/s<NN>_c.png + s<NN>_a.png (made by RIFE) -> <outdir>/leg_s<NN>.webp
//                                                  (colour divided back out of the mask, so edges carry no black fringe)
const sharp = require(process.env.SHARP || 'sharp');
const fs = require('fs');
// v2 (2026-12-16): the owner's ORIGINAL leg design, Gemini sheet leg_bend_sheet_v2_original_design.png cut by
// leg_frames.cjs (PREFIX=leg_o): sizes and hip anchors from its output. Canvas 200x560, hip point at (100,40).
const W = 200, H = 560, OX = 100, OY = 40;
// LEGJSON (env): the JSON leg_frames.cjs printed; otherwise the 4-pose v2 sheet below
const LEG = process.env.LEGJSON
  ? Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.LEGJSON, 'utf8'))).filter(([k]) => k.endsWith('_l')).map(([k, v]) => [k.slice(1, -2), [v.w, v.h, v.originX, v.originY]]))
  : { 1: [98, 507, 0.5, 0.0528], 2: [98, 462, 0.5034, 0.0581], 3: [101, 417, 0.45, 0.0643], 4: [117, 382, 0.38, 0.0702] };
// the b1 origin was realigned in the rig by the leg's centre of mass (scene originX 0.7876 for b1_l, 0.4319/0.4526/0.4796 b2..b4)
const ALIGN = Object.fromEntries(Object.entries(LEG).map(([k, v]) => [k, v[2]]));
const [cmd, work, outdir] = process.argv.slice(2);
(async () => {
  if (cmd === 'prep') {
    fs.mkdirSync(work, { recursive: true });
    for (let i = 1; i <= Object.keys(LEG).length; i++) {
      const [w, h, , oy] = LEG[i];
      const src = `${__dirname}/../art/leg_o${i}_l.webp`;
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
