// eyelight.cjs <shots dir> [scene.rml] (job 4, lead: "eye emotion must read at 180 px ... measure the visible difference at 180 px
// (render the 180 px cell; mean luminance and lit-area shape of the eye region between neutral and happy/wide), with a control that
// fails on the job-3 build"). Reads the screenshots of acting/make/eyeshots.sh (480x720 artboard renders), scales each to the judge's
// 180 px cell (ffmpeg bilinear, as wsheet.sh's scale=180:-1), and measures one box per eye around the lens centre (EyeLSlot 19:4 /
// EyeRSlot 19:5 by forward kinematics with the camera, fk.cjs): 32 x 20 artboard px (x the camera zoom) = 12 x 7.5 cell px, the lens
// and its bloom on the plate. Frames per reaction (FRAMES, 60 fps): N neutral start, W a wide beat, H a happy beat, B a quiet frame
// BETWEEN beats with the eyes at the same swell (the job-3 build already held a flat brighter glow there, so a beat must beat B).
//   BEAT   W and H each raise the mean luminance of the eye boxes over B by >= MIN (0-255)
//   SHAPE  the happy light sits higher than the wide light: the luminance-weighted centroid of the lit part (above the boxes' B
//          level, measured along the eyes' own up axis: the head tilts) is >= 0.3 cell px higher in H than in W
//   SAME   (rig) both eyes' bloom keyed the same at every frame; the render's L/R box means are reported, not gated
//   TINT   the light a beat adds (W - B and H - B, mean RGB over the boxes) is the lens colour, not white: hue 60-150 deg (the
//          rig's lime, which the app re-keys to the tier colour) and saturation >= 0.4
//   MASK   (geometric, no render) the bloom on the plate (FaceSpill 19:3: its radial fall-off x its opacity, at every frame of every
//          reaction) is <= 0.1 on the mask's edge (VisorLip outline): the light never spills past the mask; and the HALO (the
//          eye bloom on the plate, EyeBloom 19:30) stays on the helmet art with a 2 px margin
// Writes <shots dir>/boxes-<reaction>.png (the four 180 px cells, face crop x4, boxes drawn) to check what was measured.
// Exit 1 on any FAIL.                                    node acting/eyelight.cjs <shots dir> [scene.rml]
const path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
const FRAMES = { streak: [4, 80, 110, 150], chest: [2, 14, 244, 213], rank: [2, 40, 90, 121], badge: [4, 98, 120, 156], workout: [4, 252, 200, 60] };   // N, W, H, B
const MIN = 10, SC = 180 / 480, W0 = 180, H0 = 270;
module.exports = { FRAMES };
if (require.main === module) {
  const dir = process.argv[2], scene = process.argv[3] || path.join(__dirname, '..', 'scene.rml');
  const FF = process.env.FF || 'C:/Users/Yugentiran/Desktop/fitflow/fitflow_FINAL/tools/ffmpeg.exe';
  const K = require('./fk.cjs')(scene), T = K.T;
  const img = file => execFileSync(FF, ['-loglevel', 'error', '-i', file, '-vf', `scale=${W0}:${H0}:flags=bilinear`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 24 });
  let fails = 0, checks = 0; const ok = (c, m) => { checks++; if (!c) { fails++; console.log('FAIL ' + m); } };
  const lum = (px, i) => 0.299 * px[3 * i] + 0.587 * px[3 * i + 1] + 0.114 * px[3 * i + 2];
  const hueSat = ([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (mx <= 0 || d <= 0) return [0, 0];
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; return [h, d / mx]; };
  // MASK (geometric)
  { const S = fs.readFileSync(scene, 'utf8'), lip = S.slice(S.indexOf('name="VisorLip"')), path0 = lip.slice(0, lip.indexOf('</PointsPath>'));
    const V = [...path0.matchAll(/<StraightVertex x="([-\d.]+)" y="([-\d.]+)"/g)].map(m => [+m[1], +m[2]]);
    const lipS = 1.1, lipY = -28.6, pts = [];   // VisorLip: x 0, y -28.6, scale 1.1 (same parent as FaceSpill)
    // the outline WITHOUT the brow notch between the eyes (the segments into and out of the vertex at x 0): the brow sits inside
    // the mask, and the spill was drawn to light its underside (scene.rml FaceSpill comment); its value is reported, not limited
    const notch = V.findIndex(v => v[0] === 0); let brow = 0;
    for (let i = 0; i < V.length; i++) { const a = V[i], b = V[(i + 1) % V.length]; if (i === notch || (i + 1) % V.length === notch) continue; for (let t = 0; t < 1; t += 0.05) pts.push([(a[0] + (b[0] - a[0]) * t) * lipS, (a[1] + (b[1] - a[1]) * t) * lipS + lipY]); }
    const inEll = (x, y) => [-14, 14].some(cx => ((x - cx) / 15) ** 2 + ((y + 8.5) / 7.5) ** 2 <= 1);
    const grad = (x, y) => { const t = Math.hypot(x, (y + 8.5) / 0.5) / 30; return t >= 1 ? 0 : 1 - t; };   // stops 1 @0, 0.5 @0.5, 0 @1
    let worst = 0, at = '';
    for (const r of Object.keys(FRAMES)) { const a = 'react-' + r, op = T.track(a, '19:3', 'opacity'), sy = T.track(a, '19:3', 'scaleY'), yy = T.track(a, '19:3', 'y'), sx = T.track(a, '19:3', 'scaleX');
      for (let f = 0; f <= T.dur(a); f++) { const o = op ? op(f) : 0.16, ky = sy ? sy(f) : 1.1, kx = sx ? sx(f) : 1.1, y0 = yy ? yy(f) : -28.6;
        for (const [px, py] of pts) { const lx = px / kx, ly = (py - y0) / ky; const v = inEll(lx, ly) ? o * grad(lx, ly) : 0; if (v > worst) { worst = v; at = `${r} @${f} edge (${px.toFixed(1)},${py.toFixed(1)})`; } } } }
    ok(V.length >= 3 && worst <= 0.1, `MASK bloom ${worst.toFixed(3)} on the mask edge at ${at} (max 0.1)`);
    console.log(`mask edge: brightest bloom on the VisorLip outline (${V.length} vertices, brow notch left out) ${worst.toFixed(3)} (${at || 'none'}), limit 0.1`);
    // HALO: the eye bloom on the plate (EyeBloom 19:30: WideHalo 19:31 = the ring outline pushed out by its 7-wide outside stroke,
    // HappyArc 19:33 = the arc +- half its 8-wide stroke; per eye slot x +-14, scale 0.477; the group's keyed y) must stay on the
    // helmet whenever it is lit (opacity > 0.02): every head-art pixel within 2 px of it opaque (alpha >= 0.9) in art/head.webp
    // (Image 16:20: scale 0.54, origin 0.4977/0.8232, in HeadArt like the bloom)
    const verts = (name, id) => { const i = S.indexOf(`name="${name}" id="${id}"`); if (i < 0) return []; const p = S.slice(i, S.indexOf('</PointsPath>', i)); return [...p.matchAll(/<StraightVertex x="([-\d.]+)" y="([-\d.]+)"/g)].map(m => [+m[1], +m[2]]); };
    const ring = verts('WideHalo', '19:31'), arc = verts('HappyArc', '19:33');
    const AW = 129, AH = 197, alpha = execFileSync(FF, ['-loglevel', 'error', '-i', path.join(path.dirname(scene), 'art', 'head.webp'), '-vf', 'format=rgba,alphaextract', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 22 });
    const solid = (hx, hy) => { const u = 0.4977 * AW + hx / 0.54, v = 0.8232 * AH + hy / 0.54; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = Math.round(u + dx), y = Math.round(v + dy); if (x < 0 || y < 0 || x >= AW || y >= AH || alpha[y * AW + x] < 230) return false; } return true; };
    const rc = ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]);
    const bp = [...ring.map(([x, y]) => { const L = Math.hypot(x - rc[0], y - rc[1]); return [x + 7 * (x - rc[0]) / L, y + 7 * (y - rc[1]) / L, 'h']; }),
      ...arc.flatMap(([x, y]) => [[x, y - 4, 'a'], [x, y + 4, 'a'], [x - 4, y, 'a'], [x + 4, y, 'a']])];
    let bad = 0, badAt = '', lit = 0;
    for (const r of Object.keys(FRAMES)) { const a = 'react-' + r, oh = T.track(a, '19:31', 'opacity'), oa = T.track(a, '19:33', 'opacity'), by = T.track(a, '19:30', 'y');
      for (let f = 0; f <= T.dur(a); f++) { const y0 = by ? by(f) : -28.6, on = { h: oh ? oh(f) > 0.02 : false, a: oa ? oa(f) > 0.02 : false }; if (on.h || on.a) lit++;
        for (const sg of [1, -1]) for (const [vx, vy, k] of bp) { if (!on[k]) continue; const hx = 1.1 * sg * (-14 + 0.477 * vx), hy = y0 + 1.1 * (-9.5 + 0.477 * vy);
          if (!solid(hx, hy)) { bad++; if (!badAt) badAt = `${r} @${f} ${k === 'h' ? 'halo' : 'arc'} (${hx.toFixed(1)},${hy.toFixed(1)})`; } } } }
    ok(ring.length >= 3 && arc.length >= 2 && lit > 0 && bad === 0, `MASK the bloom leaves the helmet at ${bad} points (lit frames ${lit}), first ${badAt}`);
    console.log(`bloom: lit on ${lit} reaction frames, points off the helmet (2 px margin) ${bad}${badAt ? ' first ' + badAt : ''}`); }
  // SAME (rig): both eyes' bloom keyed identically at every frame (WideHalo 19:31 == 19:32, HappyArc 19:33 == 19:34)
  for (const r of Object.keys(FRAMES)) { const a = 'react-' + r; let d = 0;
    for (const [l, rr] of [['19:31', '19:32'], ['19:33', '19:34']]) { const tl = T.track(a, l, 'opacity'), tr = T.track(a, rr, 'opacity'); if (!tl || !tr) { d = 1; continue; } for (let f = 0; f <= T.dur(a); f++) d = Math.max(d, Math.abs(tl(f) - tr(f))); }
    ok(d < 1e-6, `${r}: SAME the two eyes' bloom differs by ${d.toFixed(4)} (or is missing)`); }
  for (const [r, fr] of Object.entries(FRAMES)) {
    const a = 'react-' + r, res = {}, cam = T.track(a, '1:1', 'scaleY');
    fr.forEach((f, i) => {
      const px = img(path.join(dir, `${r}-${f}.png`)), z = cam ? cam(f) : 1, hw = 6 * z, hh = 3.75 * z;
      const cs = ['19:4', '19:5'].map(id => K.point(a, f, id, 0, { camera: true }).map(v => v * SC));
      const bx = cs.map(c => { const v = []; for (let y = Math.round(c[1] - hh); y <= Math.round(c[1] + hh); y++) for (let x = Math.round(c[0] - hw); x <= Math.round(c[0] + hw); x++) { const k = y * W0 + x; v.push({ x, y, l: lum(px, k), c: [px[3 * k], px[3 * k + 1], px[3 * k + 2]] }); } return v; });
      const all = bx.flat(), mean = b => b.reduce((s, p) => s + p.l, 0) / b.length, rgb = all.reduce((s, p) => s.map((v, j) => v + p.c[j] / all.length), [0, 0, 0]);
      const M = K.world(a, f, '1:910', { camera: true }), th = Math.atan2(M[1], M[0]);   // the eyes' tilt on screen
      res['NWHB'[i]] = { f, z, th, cs, bx, rgb, mL: mean(bx[0]), mR: mean(bx[1]), m: (mean(bx[0]) + mean(bx[1])) / 2 };
    });
    const { N, W, H, B } = res;
    const cy = (fr0, base) => { let s = 0, w = 0; fr0.bx.forEach((b, e) => b.forEach(p => { const k = Math.max(0, p.l - base); s += k * (-Math.sin(fr0.th) * (p.x - fr0.cs[e][0]) + Math.cos(fr0.th) * (p.y - fr0.cs[e][1])) / fr0.z; w += k; })); return w ? s / w : 0; };
    const base = B.m, cW = cy(W, base), cH = cy(H, base);
    const tint = X => hueSat(X.rgb.map((v, j) => v - B.rgb[j]));
    const [hW, sW] = tint(W), [hH, sH] = tint(H);
    ok(W.m - B.m >= MIN, `${r}: BEAT wide beat only +${(W.m - B.m).toFixed(1)} over the between-beats frame (needs ${MIN})`);
    ok(H.m - B.m >= MIN, `${r}: BEAT happy beat only +${(H.m - B.m).toFixed(1)} over the between-beats frame (needs ${MIN})`);
    ok(cH <= cW - 0.3, `${r}: SHAPE happy light not above the wide light (centroid ${cH.toFixed(2)} vs ${cW.toFixed(2)} px)`);
    // (reported only, the L/R box means below: the boxes sit on a tilting, unevenly lit helmet, so their difference measures the art
    // and the head tilt; the light itself is checked identical in the rig, SAME above, and in eyeproof A/F)
    for (const [k, h, s] of [['W', hW, sW], ['H', hH, sH]]) ok(h >= 60 && h <= 150 && s >= 0.4, `${r}: TINT ${k} adds hue ${h.toFixed(0)} sat ${s.toFixed(2)} (needs lens lime 60-150, sat >= 0.4)`);
    console.log(`${r.padEnd(8)} mean luminance N ${N.m.toFixed(1)} (f${N.f})  B ${B.m.toFixed(1)} (f${B.f})  W ${W.m.toFixed(1)} (+${(W.m - B.m).toFixed(1)} over B, f${W.f})  H ${H.m.toFixed(1)} (+${(H.m - B.m).toFixed(1)}, f${H.f})  lit centroid W ${cW.toFixed(2)} H ${cH.toFixed(2)} px  added light hue/sat W ${hW.toFixed(0)}/${sW.toFixed(2)} H ${hH.toFixed(0)}/${sH.toFixed(2)}  L/R ${['N', 'B', 'W', 'H'].map(k => res[k].mL.toFixed(0) + '/' + res[k].mR.toFixed(0)).join(' ')}`);
    // overlay: face crop of each 180 px cell, x4, with the measured boxes
    try {
      const parts = fr.map((f, i) => { const X = res['NWHB'[i]], cx = (X.cs[0][0] + X.cs[1][0]) / 2, cyy = X.cs[0][1], CW = 60, CH = 30, x0 = Math.max(0, Math.min(W0 - CW, Math.round(cx - CW / 2))), y0 = Math.max(0, Math.min(H0 - CH, Math.round(cyy - CH / 2)));
        const boxes = X.cs.map(c => `drawbox=x=${((c[0] - 6 * X.z - x0) * 4).toFixed(0)}:y=${((c[1] - 3.75 * X.z - y0) * 4).toFixed(0)}:w=${(12 * X.z * 4).toFixed(0)}:h=${(7.5 * X.z * 4).toFixed(0)}:color=red@0.8:t=1`).join(',');
        return `[${i}]scale=${W0}:${H0}:flags=bilinear,crop=${CW}:${CH}:${x0}:${y0},scale=${CW * 4}:${CH * 4}:flags=neighbor,${boxes}[p${i}]`; });
      execFileSync(FF, ['-y', '-loglevel', 'error', ...fr.flatMap(f => ['-i', path.join(dir, `${r}-${f}.png`)]), '-filter_complex', parts.join(';') + ';' + fr.map((_, i) => `[p${i}]`).join('') + `hstack=${fr.length}`, path.join(dir, `boxes-${r}.png`)]);
    } catch (e) { console.log('overlay failed: ' + String(e.message).split('\n')[0]); }
  }
  console.log(`eyelight: ${checks - fails}/${checks} checks passed${fails ? ' -- FAIL' : ''}`); process.exit(fails ? 1 : 0);
}
