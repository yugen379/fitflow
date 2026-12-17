// eyelight.cjs <shots dir> [scene.rml] (job 4, lead: "eye emotion must read at 180 px ... measure the visible difference at 180 px").
// Takes the screenshots of acting/make/eyeshots.sh (480x720 artboard renders), scales each to the judge's 180 px cell (ffmpeg,
// bilinear), and measures the eye region: one box per eye around the lens centre (EyeLSlot 19:4 / EyeRSlot 19:5 by forward
// kinematics, fk.cjs), 32 x 20 artboard px = 12 x 7.5 cell px, lens + its bloom on the plate. Per reaction, against its neutral
// frame N:
//   BRIGHT  wide (W) and happy (H) beats raise the mean luminance of the eye boxes by >= MIN (0-255 scale)
//   SHAPE   the happy light sits higher than the wide light: the luminance-weighted centroid of the lit part (above the box's
//           neutral level) is >= 0.3 cell px higher in H than in W (the bottom lid's arc cuts the light from below)
//   SAME    both eyes the same: |mean L - mean R| <= 6 in every frame
// Exit 1 on any FAIL.                                   node acting/eyelight.cjs tmp/eyeshots [scene.rml]
const path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
const FRAMES = { streak: [4, 80, 110], chest: [2, 14, 194], rank: [2, 40, 90], badge: [4, 98, 120], workout: [4, 252, 200] };   // N, W, H
const MIN = 10, SC = 180 / 480;
module.exports = { FRAMES };
if (require.main === module) {
  const dir = process.argv[2], scene = process.argv[3] || path.join(__dirname, '..', 'scene.rml');
  const FF = process.env.FF || 'C:/Users/Yugentiran/Desktop/fitflow/fitflow_FINAL/tools/ffmpeg.exe';
  const K = require('./fk.cjs')(scene);
  const W0 = 180, H0 = 270;
  const img = file => execFileSync(FF, ['-loglevel', 'error', '-i', file, '-vf', `scale=${W0}:${H0}:flags=bilinear`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 24 });
  let fails = 0, checks = 0; const ok = (c, m) => { checks++; if (!c) { fails++; console.log('FAIL ' + m); } };
  const box = (px, c) => { const v = []; for (let y = Math.floor(c[1] - 3.75); y <= Math.ceil(c[1] + 3.75); y++) for (let x = Math.floor(c[0] - 6); x <= Math.ceil(c[0] + 6); x++) v.push({ x, y, l: px[y * W0 + x] }); return v; };
  const res = {};
  for (const [r, fr] of Object.entries(FRAMES)) {
    const a = 'react-' + r; res[r] = {};
    fr.forEach((f, i) => {
      const px = img(path.join(dir, `${r}-${f}.png`));
      const cs = ['19:4', '19:5'].map(id => K.point(a, f, id, 0, { camera: true }).map(v => v * SC));
      const bx = cs.map(c => box(px, c)), mean = b => b.reduce((s, p) => s + p.l, 0) / b.length;
      res[r]['NWH'[i]] = { f, cs, bx, mL: mean(bx[0]), mR: mean(bx[1]), m: (mean(bx[0]) + mean(bx[1])) / 2 };
    });
    const { N, W, H } = res[r];
    const cy = (fr0, base) => { let s = 0, w = 0; fr0.bx.forEach((b, e) => b.forEach(p => { const k = Math.max(0, p.l - base); s += k * (p.y - fr0.cs[e][1]); w += k; })); return w ? s / w : 0; };
    const base = Math.min(...N.bx.flat().map(p => p.l)) + 0.5 * (N.m - Math.min(...N.bx.flat().map(p => p.l)));
    const cW = cy(W, base), cH = cy(H, base);
    ok(W.m - N.m >= MIN, `${r}: BRIGHT wide beat only +${(W.m - N.m).toFixed(1)} over neutral (needs ${MIN})`);
    ok(H.m - N.m >= MIN, `${r}: BRIGHT happy beat only +${(H.m - N.m).toFixed(1)} over neutral (needs ${MIN})`);
    ok(cH <= cW - 0.3, `${r}: SHAPE happy light not above the wide light (centroid ${cH.toFixed(2)} vs ${cW.toFixed(2)} px)`);
    for (const k of ['N', 'W', 'H']) ok(Math.abs(res[r][k].mL - res[r][k].mR) <= 6, `${r}: SAME eyes differ by ${Math.abs(res[r][k].mL - res[r][k].mR).toFixed(1)} at ${k}`);
    console.log(`${r.padEnd(8)} mean luminance N ${N.m.toFixed(1)} (f${N.f})  W ${W.m.toFixed(1)} (+${(W.m - N.m).toFixed(1)}, f${W.f})  H ${H.m.toFixed(1)} (+${(H.m - N.m).toFixed(1)}, f${H.f})  lit centroid W ${cW.toFixed(2)} H ${cH.toFixed(2)} px  L/R ${['N', 'W', 'H'].map(k => res[r][k].mL.toFixed(0) + '/' + res[r][k].mR.toFixed(0)).join(' ')}`);
  }
  console.log(`eyelight: ${checks - fails}/${checks} checks passed${fails ? ' -- FAIL' : ''}`); process.exit(fails ? 1 : 0);
}
