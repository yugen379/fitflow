// drag.cjs <reaction> (goal item 6, 2026-12-16): follow-through, so poses don't stop dead and the armour sparks move like
// they have weight. Run after feet.cjs + body.cjs (needs the baked 1:2 y), before eyefix.cjs and apply.sh.
//  1. SETTLE: after every big arm move into a held pose, the arm overshoots by 12% of the move at +5 frames and settles
//     back by +12 (classic overshoot-and-settle). Keys marked ! or ^ (special easing) are left alone.
//  2. OVERLAP (2026-12-17, owner: "the moves between poses are a bit mechanical"): the joints no longer all start and stop on
//     the same frame. The forearm plates (R 8:11 / L 8:21) run 3 frames behind the upper arm and the chest 8:3 3 frames behind
//     the spine 8:2 (a wave up the torso into the spring-lagged helmet). Same keys, same poses, same
//     easings: only later. (Hands 8:12/8:22 are re-keyed by the Hands layer every frame and the neck 8:4 by the LookAt
//     joystick, so keys there would do nothing.)
//  3. HEAD LAG: the helmet (8:6, HeadArt) trails the body's sideways moves through a damped spring (lag ~6 frames, then a
//     small overshoot and settle when the body stops), not a plain delay that stops dead.
//  4. SPARK DRAG: the two shard layers (images 1:61 near, 1:60 far) hang on springs behind the body (near ~5 frames, far ~9),
//     so they swing past and settle when he stops, a loose cloud with depth. (Their groups' y is animated by the Ambient
//     layer; the images' own x/y are free.)
// Idempotent: the head line is rebuilt from a '#drag0' copy, shifted lines from their '#ovl-src' copy (used only while the live
// line is still the one this pass wrote: body.cjs rewrites the arm lines of jumping reactions on every build); shard lines are
// rewritten.                                                                                     node acting/drag.cjs streak
const fs = require('fs');
const r = process.argv[2], file = `${__dirname}/${r}.k`;
let L = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
const dur = r === 'poke' ? 54 : 300;
const SHIFT = { 'R 8:11 rotation': 3, 'L 8:21 rotation': 3, '8:3 rotation': 3 };
const parse = (line, skip) => line.split(' ').slice(skip).map(t => { const [f, v] = t.split(':'); const m = v.match(/[!^v]$/); return { f: +f, v: parseFloat(v), o: m ? m[0] : '' }; });
const sample = (keys, f) => { if (!keys.length) return 0; if (f <= keys[0].f) return keys[0].v; for (let i = 1; i < keys.length; i++) if (f <= keys[i].f) { const a = keys[i - 1], b = keys[i], t = (f - a.f) / (b.f - a.f), s = t * t * (3 - 2 * t); return a.v + (b.v - a.v) * s; } return keys[keys.length - 1].v; };
const fx = v => (+v).toFixed(4).replace(/\.?0+$/, '') || '0';
const headOf = l => l.split(' ').slice(0, l.startsWith('R ') || l.startsWith('L ') ? 3 : 2).join(' ');
// 0. put back the unshifted source of every line this pass shifted last time (if the live line is still that output)
const src = new Map(), outp = new Map();
for (const l of L) { if (l.startsWith('#ovl-src ')) src.set(headOf(l.slice(9)), l.slice(9)); if (l.startsWith('#ovl-out ')) outp.set(headOf(l.slice(9)), l.slice(9)); }
L = L.filter(l => !l.startsWith('#ovl-')).map(l => { const h = headOf(l); return outp.get(h) === l && src.has(h) ? src.get(h) : l; });
// 1. settle
let settled = 0;
L = L.map(l => {
  const m = l.match(/^(R 8:1[01]|L 8:2[01]) rotation /); if (!m) return l;
  const head = l.split(' ').slice(0, 3).join(' '), k = parse(l, 3), out = [];
  for (let i = 0; i < k.length; i++) {
    out.push(k[i]);
    if (i === 0 || k[i].o || (i + 1 < k.length && k[i + 1].o)) continue;
    const d = k[i].v - k[i - 1].v, next = i + 1 < k.length ? k[i + 1] : null;
    const holds = !next || next.f - k[i].f >= 16 || Math.abs(next.v - k[i].v) < 0.05;
    if (Math.abs(d) > 0.35 && holds && (!next || next.f > k[i].f + 13) && k[i].f + 12 < dur) {
      out.push({ f: k[i].f + 5, v: k[i].v + 0.12 * d, o: '' }, { f: k[i].f + 12, v: k[i].v, o: '' }); settled++;
    }
  }
  return `${head} ` + out.map(e => `${e.f}:${fx(e.v)}${e.o}`).join(' ');
});
// 2. overlap: shift every key after frame 0 by N frames (the rest pose at 0 stays; a key pushed past the end is dropped and the
//    end holds the last value)
let shifted = 0;
const notesOut = [];
L = L.map(l => {
  const h = headOf(l), n = SHIFT[h]; if (!n || l.startsWith('#')) return l;
  const skip = h.split(' ').length, k = parse(l, skip), out = [k[0]];
  for (const e of k.slice(1)) if (e.f + n <= dur) out.push({ ...e, f: e.f + n });
  if (out[out.length - 1].f < dur && k[k.length - 1].f >= dur - n) out.push({ f: dur, v: k[k.length - 1].v, o: '' });
  const line = `${h} ` + out.map(e => `${e.f}:${fx(e.v)}${e.o}`).join(' ');
  notesOut.push('#ovl-src ' + l, '#ovl-out ' + line); shifted++; return line;
});
L.push(...notesOut);
// body motion per frame
const xl = L.find(l => l.startsWith('1:2 x ')), yl = L.find(l => l.startsWith('1:2 y '));
const xk = xl ? parse(xl, 2) : [], yk = yl ? parse(yl, 2) : [], X = f => sample(xk, f), Y = f => sample(yk, f);
// damped spring that chases a target track, one step per frame (semi-implicit Euler); returns the follower's position
const spring = (T, w, z) => { const p = [T(0)]; let v = 0; for (let f = 1; f <= dur; f++) { v += w * w * (T(f) - p[f - 1]) - 2 * z * w * v; p.push(p[f - 1] + v); } return p; };
// 3. head lag (8:6 rotation; +rotation tips the helmet toward screen-right, measured from the turn keys)
let h = L.find(l => l.startsWith('#drag0 8:6 rotation '));
if (!h) { const live = L.find(l => l.startsWith('8:6 rotation ')); if (live) { L.push('#drag0 ' + live); h = '#drag0 ' + live; } }
if (h) {
  const hk = parse(h, 3), hx = spring(X, 2 * 0.6 / 6, 0.6), pts = [];   // ramp lag 2z/w = 6 frames, ~10% overshoot
  for (let f = 0; f <= dur; f += 2) {
    const lag = (hx[f] - X(f)) * 0.006;   // body moved right -> head still left behind
    pts.push(`${f}:${fx(sample(hk, f) + Math.max(-0.09, Math.min(0.09, lag)))}`);
  }
  L = L.filter(l => !l.startsWith('8:6 rotation ')); L.push('8:6 rotation ' + pts.join(' '));
}
// 4. spark drag
L = L.filter(l => !/^1:6[01] (x|y) /.test(l));
for (const [id, d, a] of [['1:61', 5, 0.7], ['1:60', 9, 0.9]]) {
  const w = 2 * 0.6 / d, sx = spring(X, w, 0.6), sy = spring(Y, w, 0.6), xs = [], ys = [];   // ramp lag 2z/w = d frames
  for (let f = 0; f <= dur; f += 2) { xs.push(`${f}:${fx((sx[f] - X(f)) * a)}`); ys.push(`${f}:${fx((sy[f] - Y(f)) * a)}`); }
  L.push(`${id} x ${xs.join(' ')}`, `${id} y ${ys.join(' ')}`);
}
const body = L.filter(l => !l.startsWith('#')), notes = L.filter(l => l.startsWith('#'));
fs.writeFileSync(file, [...body, ...notes].join('\n') + '\n');
console.log(r, 'settles', settled, 'shifted', shifted);
