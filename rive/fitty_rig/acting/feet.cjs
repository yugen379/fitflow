// Legs that bend FORWARD (toward the viewer) instead of bowing out sideways.
// Fitty is drawn from the front, so a knee coming forward shows up as a shorter thigh and shin
// (foreshortening). For every key of the body height (1:2 y) this works out how much shorter
// the leg must look, shortens thigh and shin by exactly that much, and puts the foot target
// exactly at the shortened leg's end. The IK then has nothing to bend, so the knees never splay
// sideways and the foot always sits on the end of the shin (no gap, no dangling foot).
//   on the floor (y > 0, crouch): the hips drop by y and the feet stay planted
//   in the air (y < 0): the knees come up, feet tuck under, toes point down
// Usage: node acting/feet.cjs <reaction>   (rewrites the leg and foot lines of acting/<reaction>.k)
const fs = require('fs');
const r = process.argv[2];
const file = `${__dirname}/${r}.k`;
const LEG = /^(8:30|8:31|8:40|8:41|8:51|8:52|8:32|8:42) /;
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(l => l && !LEG.test(l));
const yl = lines.find(l => l.startsWith('1:2 y '));
if (!yl) throw new Error('no 1:2 y in ' + r);
const keys = yl.split(' ').slice(2).map(t => { const [f, v] = t.split(':'); const s = /[!^v]$/.test(v) ? v.slice(-1) : ''; return { f: +f, y: parseFloat(v), s }; });

const TUCK = 0.5;        // in the air the feet rise by this share of the jump height
const THIGH = [13.08, 97.98], SHIN = [6.64, 81.33];   // right leg at rest, in Jump space (left is mirrored)
const HIP = { R: [235, 227], L: [185, 227] };
const KT = 0.62, KS = 0.38;  // share of the shortening taken by the thigh (the knee comes forward) and the shin
const fx = (v, d = 4) => (+v).toFixed(d).replace(/\.?0+$/, '') || '0';
const shorten = y => (y > 0 ? y : TUCK * -y);           // how much shorter the leg looks
const air = y => (y < 0 ? Math.min(1, -y / 80) : 0);
const sT = y => 1 - (KT * shorten(y)) / THIGH[1];
const sS = y => 1 - (KS * shorten(y)) / SHIN[1];
const track = (id, prop, fn) => `${id} ${prop} ` + keys.map(k => `${k.f}:${fn(k.y)}${k.s}`).join(' ');
const out = [];
for (const side of ['R', 'L']) {
  const m = side === 'R' ? 1 : -1;
  const [thigh, shin, tgt, foot] = side === 'R' ? ['8:30', '8:31', '8:51', '8:32'] : ['8:40', '8:41', '8:52', '8:42'];
  out.push(track(thigh, 'scaleX', y => fx(sT(y))));
  // the shin inherits the thigh's scale, so divide it back out
  out.push(track(shin, 'scaleX', y => fx(sS(y) / sT(y))));
  // the knee coming at the camera looks a little wider
  out.push(track(thigh, 'scaleY', y => fx(1 + 0.9 * (1 - sT(y)))));
  out.push(track(shin, 'scaleY', y => fx((1 + 0.5 * (1 - sS(y))) / (1 + 0.9 * (1 - sT(y))))));
  out.push(track(tgt, 'x', y => fx(HIP[side][0] + m * (sT(y) * THIGH[0] + sS(y) * SHIN[0]) + m * 0.9, 2)));
  out.push(track(tgt, 'y', y => fx(HIP[side][1] + sT(y) * THIGH[1] + sS(y) * SHIN[1] - 1.1, 2)));
  // toes point down in the air: the foot looks longer from the front
  out.push(track(foot, 'scaleY', y => fx(0.36 * (1 + 0.35 * air(y)))));
}
fs.writeFileSync(file, lines.concat(out).join('\n') + '\n');
console.log(r, 'legs keyed at', keys.length, 'frames');
