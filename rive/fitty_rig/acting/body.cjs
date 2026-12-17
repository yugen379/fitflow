// body.cjs <reaction> : the arms act out the jump (owner 2026-12-16: "the body must get ready to jump ... the hands
// doing other reaction ... after he jumps, smoothly"). Run after feet.cjs (MODE=seq); reads the baked hip height.
//   dip      : arms swing down and in, elbows bend (winding up)
//   take-off : arms fling up
//   apex     : raised V
//   landing  : arms go out to the sides for balance as the knees absorb
//   then     : eases back into the reaction's own gesture keys
// The hand-written arm lines are kept as "#arm ..." comments, so re-running is safe.
const fs = require('fs');
const r = process.argv[2], file = `${__dirname}/${r}.k`;
let all = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
const ARM = /^(R 8:1[01]|L 8:2[01]) rotation /;
const orig = new Map();
for (const l of all) if (l.startsWith('#arm ')) orig.set(l.slice(5).split(' ').slice(0, 2).join(' '), l.slice(5));
for (const l of all) if (ARM.test(l) && !orig.has(l.split(' ').slice(0, 2).join(' '))) orig.set(l.split(' ').slice(0, 2).join(' '), l);
all = all.filter(l => !ARM.test(l) && !l.startsWith('#arm '));
const yl = all.find(l => l.startsWith('1:2 y ')); if (!yl) throw new Error('no baked 1:2 y');
const y = Array(241).fill(0); for (const t of yl.split(' ').slice(2)) { const [f, v] = t.split(':'); y[+f] = parseFloat(v); }

// jump events
const ft = y.findIndex((v, f) => f > 0 && v < -15);
if (ft < 0) { console.log(r, 'no jump'); process.exit(0); }
let fx0 = ft; while (fx0 > 0 && y[fx0 - 1] < 0) fx0--;
let fb = fx0; for (let f = Math.max(0, fx0 - 30); f < fx0; f++) if (y[f] > y[fb]) fb = f;
let fs0 = fb; while (fs0 > 0 && y[fs0 - 1] > 0.5) fs0--;
let fl = ft; while (fl < 240 && y[fl] < 0) fl++;
let ap = ft; for (let f = ft; f < fl; f++) if (y[f] < y[ap]) ap = f;
let lb = fl; for (let f = fl; f < Math.min(240, fl + 25); f++) if (y[f] > y[lb]) lb = f;
let fe = lb; while (fe < 240 && y[fe] > 0.5) fe++;
const back = Math.min(236, lb + 26);

// poses in right-arm values (an L line gets them mirrored: shoulder 2pi - v, elbow -v). Each reaction has its own
// (judge 2026-12-16: every reaction repeated the same arms-up V); "L" poses apply when the reaction has L lines.
// [shoulder, elbow]: 2.65 hanging, ~1.0 horizontal, 0.6 up; elbow < 0 lifts the forearm, > 0 folds it in
const POSES = {
  default: { fb: [3.0, 0.45], ft: [0.95, 0.3], ap: [0.62, 0.15], fl: [1.0, 0.35], lb: [1.3, 0.55] },
  // job 3 (judge G r1: "jump arms asymmetric", "arms should swing back in the crouch, trail, then drop on landing"): the hero
  // leap, both arms the same: swung straight back and close in the dip, flung up on take-off, fists at the apex, still up
  // (trailing) as he falls, dropped out to the sides as the knees absorb
  streak: { fb: [2.85, 0.1], ft: [0.6, -0.1], ap: [0.6, -0.95], fl: [0.55, -0.3], lb: [2.3, 0.55] },   // job 5 (judge G r3: landings snapped to a T): the landing arms come down, elbows bent
  // the catch: arms swing back, reach up open-handed, take the star at the top, bring it down to the sides
  chest:  { fb: [2.85, 0.1], ft: [0.7, -0.2], ap: [0.75, -0.55], fl: [0.9, -0.5], lb: [1.6, 0.1] },
  // a proud hop with both arms up (no more hands-on-hips for the whole clip)
  rank:   { fb: [2.8, 0.15], ft: [0.6, -0.2], ap: [0.5, -0.3], fl: [0.6, -0.25], lb: [1.5, 0.15] },
};
const PS = POSES[r.replace(/2$/, '')] || POSES.default;   // a variant (streak2 ...) jumps like its base
const poseOf = side => PS[side] || PS.R || PS;
const OVER = { R: 0.18, L: 0.18 };   // after the absorb the arms drop past the pose a little, then settle (follow-through)
const at = (line, f) => { const k = line.split(' ').slice(3).map(t => { const [a, b] = t.split(':'); return [+a, parseFloat(b)]; });
  for (let i = 1; i < k.length; i++) if (f <= k[i][0]) { const t = (f - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * t; }
  return k[k.length - 1][1]; };
const fx = v => (+v).toFixed(4).replace(/\.?0+$/, '');
const out = [];
for (const [key, line] of orig) {
  out.push('#arm ' + line);
  const [side, bone] = key.split(' '), shoulder = bone === '8:10' || bone === '8:20', L = side === 'L';
  const PO = poseOf(side), pv = (p, add = 0) => { const v = PO[p][shoulder ? 0 : 1] + (shoulder ? add : 0); return L ? (shoulder ? 6.2832 - v : -v) : v; };
  const keys = line.split(' ').slice(3).filter(t => { const f = +t.split(':')[0]; return f < fs0 || f > back; });
  const ins = [[fs0, fx(at(line, fs0))], [fb, fx(pv('fb'))], [Math.min(ft + 4, ap - 2), fx(pv('ft')) + '^'], [ap, fx(pv('ap'))],
    [fl, fx(pv('fl'))], [lb, fx(pv('lb'))], [lb + 10, fx(pv('lb', OVER[side]))], [back, fx(at(line, back))]];
  const all2 = keys.map(t => { const [f, v] = t.split(':'); return [+f, v]; }).concat(ins).sort((a, b) => a[0] - b[0])
    .filter((p, i, a) => i === 0 || p[0] > a[i - 1][0]);
  out.push(`${side} ${bone} rotation ` + all2.map(([f, v]) => `${f}:${v}`).join(' '));
}
fs.writeFileSync(file, all.concat(out).join('\n') + '\n');
console.log(r, 'dip', fs0, 'bottom', fb, 'take-off', ft, 'apex', ap, 'land', fl, 'absorb', lb, 'back', back);
