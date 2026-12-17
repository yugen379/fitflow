// startoss.cjs [chest|rank] (job 3, reworked job 5 2026-12-17): the reward star (1:900, a child of Root) handled by his hands.
// Reads the BUILT scene (fk.cjs: where his right palm is, body frame) and writes the star's keys into acting/<r>.k (replacing its
// 1:900 lines), then re-apply that reaction. Run after a build (buildver.sh / act3), then verify again.
//   node acting/startoss.cjs chest && bash acting/apply.sh chest && node acting/startoss.cjs rank && bash acting/apply.sh rank
// job 5 (lead: "keep the jump in ONE reaction only (streak). The others become distinct gags"):
//  chest  12-24 pops in low on his right, where his palm will scoop it; bobs there through the glance and the double-take
//         84-100 rides his right palm (he hopped to it), 100-114 bursts (scale up, fade)
//  rank   0-40 appears and rises above his head (as before); 56-68 drops into his raised right hand; 68-200 held up proudly
//         (rides the hand); 200-214 bursts (scale up, fade)
const fs = require('fs'), path = require('path');
const r = process.argv[2] || 'chest';
const scene = path.join(__dirname, '..', 'scene.rml'), K = require('./fk.cjs')(scene), a = 'react-' + r;
const O = [240, 680], fx = v => (+v).toFixed(2).replace(/\.?0+$/, '') || '0';
const palm = (f, d = 22) => { const p = K.point(a, f, '8:12', d); return [p[0] - O[0], p[1] - O[1]]; };
const X = [], Y = [], S = [], Rt = [], Op = [];
const put = (f, [x, y], s, rot, o) => { X.push([f, x]); Y.push([f, y]); S.push([f, s]); Rt.push([f, rot]); Op.push([f, o]); };
const burst = (f0, at) => { for (let f = f0 + 2; f <= f0 + 14; f += 2) put(f, at(f), 1 + 0.08 * (f - f0), 0.3 * (f - f0) / 14, Math.max(0, 1 - (f - f0) / 14)); put(300, at(f0 + 14), 2.1, 0.3, 0); };
let msg;
if (r === 'chest') {
  const S0 = palm(84);
  put(0, S0, 0, -0.9, 0); put(12, S0, 0, -0.9, 0); put(20, S0, 1.25, 0, 1); put(26, S0, 1, 0, 1);
  for (let f = 34; f <= 74; f += 8) put(f, [S0[0], S0[1] - 5 * Math.sin((f - 26) / 8 * Math.PI / 2)], 1, 0.08 * Math.sin((f - 26) / 16 * Math.PI), 1);   // a slow bob, key every 8 frames (smooth.cjs: >= 4 in-betweens)
  for (let f = 84; f <= 100; f += 2) put(f, palm(f), 1, 0, 1);
  burst(100, () => palm(100));
  msg = `chest star: waits at ${S0.map(v => v.toFixed(0))}, scooped 84, burst 100`;
} else if (r === 'rank') {
  const up = [0, -610], h = f => palm(f, 30);
  put(0, [0, -420], 0, 0, 0); put(18, [0, -420], 0.4, -1.2, 0); put(30, [0, -560], 1, -0.4, 1); put(40, up, 1.2, 0, 1); put(50, up, 1, 0, 1);
  const c = h(68);
  for (let f = 52; f <= 66; f += 2) { const t = (f - 50) / 18, e = t * t; put(f, [up[0] + (c[0] - up[0]) * e, up[1] + (c[1] - up[1]) * e], 1, 0, 1); }
  for (let f = 68; f <= 200; f += 2) put(f, h(f), f < 76 ? 1 + 0.15 * Math.sin((f - 68) / 8 * Math.PI) : 1, 0.06 * Math.sin((f - 68) / 16), 1);
  burst(200, () => h(200));
  msg = `rank star: caught at ${c.map(v => v.toFixed(0))} (68), held to 200, burst`;
} else throw new Error('startoss: chest or rank');
const line = (prop, k) => `1:900 ${prop} ` + k.sort((p, q) => p[0] - q[0]).filter((p, i, A) => i === 0 || p[0] > A[i - 1][0]).map(([f, v]) => `${f}:${fx(v)}`).join(' ');
const file = path.join(__dirname, r + '.k');
const L = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).filter(l => !/^1:900 /.test(l));
L.unshift(line('opacity', Op), line('x', X), line('y', Y), line('scaleX', S), line('scaleY', S), line('rotation', Rt));
fs.writeFileSync(file, L.join('\n') + '\n');
console.log(msg);
