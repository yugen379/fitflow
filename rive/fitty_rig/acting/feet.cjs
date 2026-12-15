// Real jumps: derive the foot-target keys from a reaction's body height (1:2 y),
// so the leg IK does the work instead of the whole body sliding up stiff.
//   on the floor (y > 0, crouch): feet stay planted, so the knees bend
//   in the air (y < 0): feet tuck up toward the hips and toes point down
// Usage: node acting/feet.cjs <reaction>   (rewrites the feet lines of acting/<reaction>.k)
const fs = require('fs');
const r = process.argv[2];
const file = `${__dirname}/${r}.k`;
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(l => l && !/^(8:51|8:52|8:32|8:42) /.test(l));
const yl = lines.find(l => l.startsWith('1:2 y '));
if (!yl) throw new Error('no 1:2 y in ' + r);
const keys = yl.split(' ').slice(2).map(t => { const [f, v] = t.split(':'); const s = /[!^v]$/.test(v) ? v.slice(-1) : ''; return { f: +f, y: parseFloat(v), s }; });
const TUCK = 0.36, IN = 16, TOE = 0.45, LIFT = 80;
const fx = v => (+v).toFixed(3).replace(/\.?0+$/, '') || '0';
const track = (id, prop, rest, fn) => `${id} ${prop} ` + keys.map(k => `${k.f}:${fx(rest + fn(k.y))}${k.s}`).join(' ');
const air = y => (y < 0 ? Math.min(1, -y / LIFT) : 0);
const out = [
  track('8:51', 'y', 405.2, y => (y > 0 ? -y : TUCK * y)),
  track('8:52', 'y', 405.2, y => (y > 0 ? -y : TUCK * y)),
  track('8:51', 'x', 255.6, y => -IN * air(y)),
  track('8:52', 'x', 164.4, y => IN * air(y)),
  track('8:32', 'rotation', 0, y => TOE * air(y)),
  track('8:42', 'rotation', 0, y => -TOE * air(y)),
];
fs.writeFileSync(file, lines.concat(out).join('\n') + '\n');
console.log(r, 'feet keys:', keys.length);
