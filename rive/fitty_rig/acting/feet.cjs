// Legs that visibly BEND in every reaction (owner, 2026-12-16: "I need to see his leg bending").
// Fitty is drawn from the front, so a knee bending forward cannot be made by rotating the straight
// leg pictures (that bows the knees sideways). Instead:
//   * nearly straight (shortening < BENT): the straight legs, foreshortened by exact scaleX, with the
//     foot target exactly at the shin end (no gap, no sideways bend)
//   * bent (crouch, take-off push, tuck in the air, landing): the owner's knee-forward drawing
//     (1:70 / 1:71), scaled to the leg's current hip-to-sole length, kneecaps toward the viewer
//   The two swap in 2 frames at the moment both have the same length, so nothing pops.
// Robots do not stretch: the body squash/stretch keys (1:3 scaleX/scaleY) are removed.
// Crouches are made deeper (CROUCH x) so the bend reads; the hand-written height keys are kept as
// a "#base" comment line so re-running this is safe.
// Usage: node acting/feet.cjs <reaction>
const fs = require('fs');
const r = process.argv[2];
const file = `${__dirname}/${r}.k`;
const DROP = /^(8:30|8:31|8:40|8:41|8:51|8:52|8:32|8:42|1:70|1:71) |^1:3 scale[XY] |^1:2 y /;
const all = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
let base = all.find(l => l.startsWith('#base 1:2 y '));
if (!base) { const y = all.find(l => l.startsWith('1:2 y ')); if (!y) throw new Error('no 1:2 y in ' + r); base = '#base ' + y; }
const lines = all.filter(l => !DROP.test(l) && !l.startsWith('#base '));
const CROUCH = 2.6;      // crouches go this much deeper than the hand-written keys
const TUCK = { R: 0.5, L: 0.5 };   // feet rise by this share of the jump height (a little uneven on purpose)
let keys = base.split(' ').slice(3).map(t => { const [f, v] = t.split(':'); const s = /[!^v]$/.test(v) ? v.slice(-1) : ''; const y = parseFloat(v); return { f: +f, y: y > 0 ? y * CROUCH : y, s }; });
// Every landing from a real jump gets a visible knee bend: the hips sink LAND px over 5 frames
// after touch-down and rise back over the next ABSORB frames (small rebound hops in between are dropped).
const LAND = 42, ABSORB = 24;
for (let i = 1; i < keys.length; i++) {
  if (!(keys[i - 1].y < -15 && keys[i].y >= 0)) continue;
  const c = keys[i].f; keys[i] = { f: c, y: Math.max(keys[i].y * 0.4, 6), s: '' };
  keys = keys.filter(k => !(k.f > c && k.f < c + 5 + ABSORB));
  keys.push({ f: Math.min(239, c + 5), y: LAND, s: '' }, { f: Math.min(239, c + 13), y: LAND * 0.85, s: '' }, { f: Math.min(239, c + 5 + ABSORB), y: 0, s: '' });
  keys.sort((a, b) => a.f - b.f); keys = keys.filter((k, j) => j === 0 || k.f !== keys[j - 1].f);
}

const THIGH = [13.08, 97.98], SHIN = [6.64, 81.33];   // right leg at rest, Jump space (left mirrored)
const HIP = { R: [235, 227], L: [185, 227] };
const KT = 0.62, KS = 0.38;
const LEN = 226, TUCKH = 439 * 0.4, BENT = 30;
const fx = (v, d = 4) => (+v).toFixed(d).replace(/\.?0+$/, '') || '0';
const shorten = (y, side) => (y > 0 ? y : TUCK[side] * -y);
const sT = (y, sd) => 1 - (KT * Math.min(shorten(y, sd), BENT)) / THIGH[1];
const sS = (y, sd) => 1 - (KS * Math.min(shorten(y, sd), BENT)) / SHIN[1];
const track = (id, prop, fn) => `${id} ${prop} ` + keys.map(k => `${k.f}:${fn(k.y)}${k.s}`).join(' ');
const yAt = f => { for (let i = 1; i < keys.length; i++) if (f <= keys[i].f) { const a = keys[i - 1], b = keys[i]; return a.y + (b.y - a.y) * (f - a.f) / (b.f - a.f); } return keys[keys.length - 1].y; };
const ser = m => [...m].sort((p, q) => p[0] - q[0]).map(([f, v]) => `${f}:${v}`).join(' ');

const out = ['#base ' + base.slice(6).replace(/^#base /, ''), track('1:2', 'y', y => fx(y, 2))];
for (const side of ['R', 'L']) {
  const m = side === 'R' ? 1 : -1;
  const [thigh, shin, tgt, foot, bent] = side === 'R' ? ['8:30', '8:31', '8:51', '8:32', '1:70'] : ['8:40', '8:41', '8:52', '8:42', '1:71'];
  out.push(track(thigh, 'scaleX', y => fx(sT(y, side))));
  out.push(track(shin, 'scaleX', y => fx(sS(y, side) / sT(y, side))));   // the shin inherits the thigh's scale
  out.push(track(tgt, 'x', y => fx(HIP[side][0] + m * (sT(y, side) * THIGH[0] + sS(y, side) * SHIN[0]) + m * 0.9, 2)));
  out.push(track(tgt, 'y', y => fx(HIP[side][1] + sT(y, side) * THIGH[1] + sS(y, side) * SHIN[1] - 1.1, 2)));
  out.push(track(bent, 'scaleY', y => fx(Math.min(0.46, Math.max(0.3, 0.4 * (LEN - shorten(y, side)) / TUCKH)))));
  // GRADUAL bend (owner: "it's flipping"): no swap. As the leg shortens, the knee-forward drawing
  // fades in underneath while the straight leg foreshortens and fades out on top, so the kneecap
  // grows toward the viewer over the whole crouch instead of flipping between two pictures.
  const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  // "closing" (grow then shrink by R frames) fills short dips: when the body passes the floor line at
  // take-off the leg stays bent instead of flashing straight for a few frames
  const R = 7, close = a => { const g = a.map((_, i) => Math.max(...a.slice(Math.max(0, i - R), i + R + 1))); return g.map((_, i) => Math.min(...g.slice(Math.max(0, i - R), i + R + 1))); };
  const sh = []; for (let f = 0; f <= 240; f++) sh.push(shorten(yAt(f), side));
  const lo = close(sh.map(x => ss(10, BENT, x))), hi = close(sh.map(x => ss(4, BENT * 0.7, x)));
  // keys every 2 frames, minus the ones inside a hold (same value both sides)
  const bake = (arr, last) => { const k = []; for (let f = 0; f <= 240; f += 2) k.push([f, f === 240 ? last : +fx(arr[f], 3)]);
    return k.filter((p, i) => i === 0 || i === k.length - 1 || !(p[1] === k[i - 1][1] && p[1] === k[i + 1][1])).map(([f, v]) => `${f}:${v}`).join(' '); };
  for (const id of [thigh, tgt]) out.push(`${id} opacity ${bake(lo.map(v => 1 - v), 1)}`);
  out.push(`${bent} opacity ${bake(hi, 0)}`);
}
fs.writeFileSync(file, lines.concat(out).join('\n') + '\n');
console.log(r, 'legs keyed at', keys.length, 'frames');
