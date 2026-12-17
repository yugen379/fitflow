// squash.cjs <reaction> (owner 2026-12-17: "real smooth like Duolingo"): squash and stretch on the jump, and a small torso
// twist on head turns, so he is not a flat cut-out. Run after feet.cjs + body.cjs + drag.cjs (reads the baked 1:2 y and the
// head-turn 1:910 opacity), before eyefix.cjs. Rewrites its own lines every run (idempotent).
//  SQUASH  Squash 1:3 (pivot at his soles, the whole figure): a small squash at the bottom of the dip, a stretch on the way up,
//          round at the apex, a stretch as he falls, a squash in the landing bend, then a soft settle through a small
//          overshoot. Volume kept: scaleX = 1 / scaleY on every key. Subtle (<= 7%), so the helmet never reads as a ball.
//  TWIST   Spine 8:2 scaleY (bone width) narrows 3% while the head is turned (the head-turn spans where the live eyes fade
//          out), eased over 8 frames: the torso turns a little with the head instead of staying flat to camera.
const fs = require('fs');
const r = process.argv[2], file = `${__dirname}/${r}.k`;
const dur = r === 'poke' ? 54 : 300;
let L = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
L = L.filter(l => !/^(1:3 scale[XY]|8:2 scaleY) /.test(l));
const fx = v => (+v).toFixed(4).replace(/\.?0+$/, '') || '0';
const yl = L.find(l => l.startsWith('1:2 y '));
const Y = new Array(dur + 1).fill(0);
if (yl) { const k = yl.split(' ').slice(2).map(t => t.split(':').map(parseFloat)); for (let f = 0; f <= dur; f++) { let v = k[k.length - 1][1]; for (let i = 1; i < k.length; i++) if (f <= k[i][0]) { const [f0, v0] = k[i - 1], [f1, v1] = k[i]; v = v0 + (v1 - v0) * (f - f0) / (f1 - f0); break; } Y[f] = v; } }
const sq = [[0, 1]];
const air = Y.findIndex(v => v < -15);
if (air > 0) {
  let to = air; while (to > 0 && Y[to - 1] < 0) to--;                          // last ground frame (push-off)
  let fb = to; for (let f = Math.max(0, to - 24); f < to; f++) if (Y[f] > Y[fb]) fb = f;   // bottom of the dip
  let land = air; while (land < dur && Y[land] < 0) land++;                     // touch-down
  let ap = air; for (let f = air; f < land; f++) if (Y[f] < Y[ap]) ap = f;       // apex
  let lb = land; for (let f = land; f < Math.min(dur, land + 30); f++) if (Y[f] > Y[lb]) lb = f;   // deepest landing bend
  const big = Y[ap] < -40, s = big ? 1 : 0.6;                                   // a hop (rank) gets less
  const k = (f, v) => sq.push([Math.round(f), 1 + (v - 1) * s]);
  const pre = Math.max(18, fb - 10);
  // job 5 (lead: "squash/stretch ~12% on take-off and landing"): the streak leap (the one jump left) 0.88 / 1.12, the rest as before
  const BIG = r.replace(/2$/, '') === 'streak', Q = BIG ? { fb: 0.88, to: 1.12, fall: 1.06, lb: 0.88, ov: 1.03 } : { fb: 0.96, to: 1.05, fall: 1.04, lb: 0.93, ov: 1.015 };
  k(pre, 1); k(fb, Q.fb); k(to + Math.max(3, Math.round((ap - to) * 0.3)), Q.to); k(ap, 1); k(land - Math.max(2, Math.round((land - ap) * 0.25)), Q.fall);   // job 3: the streak leap's take-off stretch 1.05 -> 1.08 (judge: 5-10%); in rank's short hop 1.08 snaps the head back (smooth.cjs POP)
  k(lb, Q.lb); k(lb + 10, Q.ov); k(lb + 20, 1);
}
// job 5 (lead: "a body compress for anticipation (not only the arm dip)"): '#sq f:v ...' notes (act3.cjs) add whole-body squash keys
for (const l of L.filter(l => l.startsWith('#sq '))) for (const t of l.split(' ').slice(1)) { const [f, v] = t.split(':').map(Number); sq.push([f, v]); }
sq.push([dur, 1]);
const keys = sq.sort((a, b) => a[0] - b[0]).filter((p, i, a) => i === 0 || p[0] - a[i - 1][0] >= 5 || p[0] === dur);
if (keys.length > 2) { L.push('1:3 scaleY ' + keys.map(([f, v]) => `${f}:${fx(v)}`).join(' ')); L.push('1:3 scaleX ' + keys.map(([f, v]) => `${f}:${fx(1 / v)}`).join(' ')); }
// twist
const op = L.find(l => l.startsWith('1:910 opacity '));
const tw = [[0, 1]];
if (op) {
  const k = op.split(' ').slice(2).map(t => t.split(':').map(Number));
  for (let i = 1; i < k.length; i++) {
    if (k[i - 1][1] === 1 && k[i][1] < 1) tw.push([Math.max(tw[tw.length - 1][0] + 1, k[i - 1][0]), 1], [k[i - 1][0] + 8, 0.97]);
    if (k[i - 1][1] < 1 && k[i][1] === 1) tw.push([Math.max(tw[tw.length - 1][0] + 5, k[i][0] - 4), 0.97], [k[i][0] + 4, 1]);
  }
}
tw.push([dur, 1]);
const twk = tw.filter((p, i, a) => i === 0 || p[0] > a[i - 1][0]);
if (twk.length > 2) L.push('8:2 scaleY ' + twk.map(([f, v]) => `${f}:${fx(v)}`).join(' '));
const body = L.filter(l => !l.startsWith('#')), notes = L.filter(l => l.startsWith('#'));
fs.writeFileSync(file, [...body, ...notes].join('\n') + '\n');
console.log(r, 'squash', keys.length > 2 ? keys.map(([f, v]) => `${f}:${fx(v)}`).join(' ') : 'none', '| twist', twk.length > 2 ? twk.map(([f, v]) => `${f}:${v}`).join(' ') : 'none');
