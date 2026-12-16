// knee_panel.cjs: lime knee panels on the 7 key leg drawings (owner 2026-12-16: "add lime panels on the knees").
// A shield panel (flat top, pointed bottom, like the knee plate's own outline) is drawn on each knee plate:
// glowing lime trim in the body's colour plus a faint fill. Run on the keys, then rebuild the 49 steps (RIFE),
// so the panel moves with the bend.   node tools/knee_panel.cjs <in dir> <out dir>
const sharp = require(process.env.SHARP || 'sharp'); const fs = require('fs');
const [IN, OUT] = process.argv.slice(2);
// panel per key drawing (stored px): centre x, centre y, width, height; 2,3 / 5,6 are in between 1-4 / 4-7
const K1 = [50, 232, 30, 52], K4 = [47, 182, 36, 54], K7 = [67, 132, 40, 52];
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const KNEE = JSON.parse(process.env.KNEE || 'null') || [K1, lerp(K1, K4, 1 / 3), lerp(K1, K4, 2 / 3), K4, lerp(K4, K7, 1 / 3), lerp(K4, K7, 2 / 3), K7];
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (let k = 1; k <= 7; k++) {
    const { data, info } = await sharp(fs.readFileSync(`${IN}/leg_o${k}_l.webp`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const W = info.width, H = info.height, [cx, cy, pw, ph] = KNEE[k - 1];
    const P = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.12], [0, 0.5], [-0.5, 0.12]].map(([u, v]) => [cx + u * pw, cy + v * ph]);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4; if (data[i + 3] < 200) continue;
      let dist = 1e9, inside = false;
      for (let e = 0; e < P.length; e++) { const [ax, ay] = P[e], [bx, by] = P[(e + 1) % P.length];
        const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
        dist = Math.min(dist, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
        if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) inside = !inside; }
      const core = Math.max(0, Math.min(1, 1.6 - dist)), glw = Math.exp(-dist / 2.6) * 0.55, fill = inside ? 0.16 : 0;
      const w = Math.min(1, Math.max(core, glw, fill));
      if (w <= 0.01) continue;
      const L = core > 0 ? [205, 255, 120] : [147, 198, 50];
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(Math.min(255, data[i + c] * (1 - w) + L[c] * w));
    }
    const buf = await sharp(data, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 95, alphaQuality: 100 }).toBuffer();
    fs.writeFileSync(`${OUT}/leg_o${k}_l.webp`, buf);
  }
  console.log('knee panels on 7 keys ->', OUT);
})();
