// startoss.cjs (job 3, 2026-12-17): the chest reaction's gag, the reward star (1:900, a child of Root) scooped, tossed and
// caught. Reads the BUILT scene (fk.cjs: where his right palm and both hands are, body frame) and writes the star's keys into
// acting/chest.k (replacing its 1:900 lines), then re-applies react-chest. Run after a build (buildver.sh / act3), then
// verify again.   node acting/startoss.cjs && bash acting/apply.sh chest
//   18-30   appears at his right hip (where the palm scoops) 48-88  rides his right palm through the scoop and the toss
//   88-112  flies up out of his hand, spinning              112-140 hangs at the top, turning, as he watches and crouches
//   140-152 drops into his raised hands at the jump apex    152-170 rides his hands, then bursts (scale up, fade)
const fs = require('fs'), path = require('path');
const scene = path.join(__dirname, '..', 'scene.rml'), K = require('./fk.cjs')(scene), a = 'react-chest';
const O = [240, 680], fx = v => (+v).toFixed(2).replace(/\.?0+$/, '') || '0';
const palm = f => { const p = K.point(a, f, '8:12', 22); return [p[0] - O[0], p[1] - O[1]]; };
const both = f => { const p = K.point(a, f, '8:12', 30), q = K.point(a, f, '8:22', 30); return [(p[0] + q[0]) / 2 - O[0], (p[1] + q[1]) / 2 - O[1] - 18]; };
const X = [], Y = [], S = [], Rt = [], Op = [];
const put = (f, [x, y], s, r, o) => { X.push([f, x]); Y.push([f, y]); S.push([f, s]); Rt.push([f, r]); Op.push([f, o]); };
// it appears where his palm will scoop it (hip height on his right; at the old floor spot his hand could not reach it)
const p48 = palm(48); put(0, p48, 0, -0.9, 0); put(18, p48, 0, -0.9, 0); put(30, p48, 1.25, 0, 1); put(40, p48, 1, 0, 1); put(48, p48, 1, 0, 1);
for (let f = 50; f <= 88; f += 2) put(f, palm(f), 1, 0, 1);
const top = [40, -640], p88 = palm(88);
for (let f = 90; f <= 112; f += 2) { const t = (f - 88) / 24, e = 1 - (1 - t) * (1 - t); put(f, [p88[0] + (top[0] - p88[0]) * e, p88[1] + (top[1] - p88[1]) * e], 1, 6.2832 * e, 1); }
for (let f = 114; f <= 140; f += 2) put(f, [top[0], top[1] + 6 * Math.sin((f - 112) / 9)], 1, 6.2832 + 0.25 * (f - 112) / 28, 1);
const c = both(152);
for (let f = 142; f <= 152; f += 2) { const t = (f - 140) / 12, e = t * t; put(f, [top[0] + (c[0] - top[0]) * e, top[1] + 6 * Math.sin(28 / 9) + (c[1] - top[1] - 6 * Math.sin(28 / 9)) * e], 1, 6.5332, 1); }
for (let f = 154; f <= 162; f += 2) put(f, both(f), 1 + 0.06 * (f - 152), 6.5332, 1);
for (let f = 164; f <= 170; f += 2) put(f, both(f), 1.6 + 0.1 * (f - 164), 6.5332, Math.max(0, 1 - (f - 162) / 8));
put(176, both(176), 2.2, 6.5332, 0); put(300, both(176), 2.2, 6.5332, 0);
const line = (prop, k) => `1:900 ${prop} ` + k.map(([f, v]) => `${f}:${fx(v)}`).join(' ');
const file = path.join(__dirname, 'chest.k');
const L = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).filter(l => !/^1:900 /.test(l));
L.unshift(line('opacity', Op), line('x', X), line('y', Y), line('scaleX', S), line('scaleY', S), line('rotation', Rt));
fs.writeFileSync(file, L.join('\n') + '\n');
console.log('chest star: scoop at', p48.map(v => v.toFixed(0)).join(','), 'toss from', p88.map(v => v.toFixed(0)).join(','), 'caught at', c.map(v => v.toFixed(0)).join(','));
