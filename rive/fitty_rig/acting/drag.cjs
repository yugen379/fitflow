// drag.cjs <reaction> (goal item 6, 2026-12-16): follow-through, so poses don't stop dead and the armour sparks move like
// they have weight. Run after feet.cjs + body.cjs (needs the baked 1:2 y), before apply.sh.
//  1. SETTLE: after every big arm move into a held pose, the arm overshoots by 12% of the move at +5 frames and settles
//     back by +12 (classic overshoot-and-settle). Keys marked ! or ^ (special easing) are left alone.
//  2. HEAD LAG: the helmet (8:6, HeadArt) trails the body's sideways moves: rotation offset from the body's recent motion.
//  3. SPARK DRAG: the two shard layers (images 1:61 near, 1:60 far) trail the body at 5 and 9 frames, so they read as a
//     loose cloud with depth, not a sticker glued to him. (Their groups' y is animated by the Ambient layer; the images'
//     own x/y are free.)
// Idempotent: the head line is rebuilt from a '#drag0' copy; shard lines are rewritten.          node acting/drag.cjs streak
const fs = require('fs');
const r = process.argv[2], file = `${__dirname}/${r}.k`;
let L = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
const dur = r === 'poke' ? 54 : 300;
const parse = (line, skip) => line.split(' ').slice(skip).map(t => { const [f, v] = t.split(':'); const m = v.match(/[!^v]$/); return { f: +f, v: parseFloat(v), o: m ? m[0] : '' }; });
const sample = (keys, f) => { if (!keys.length) return 0; if (f <= keys[0].f) return keys[0].v; for (let i = 1; i < keys.length; i++) if (f <= keys[i].f) { const a = keys[i - 1], b = keys[i], t = (f - a.f) / (b.f - a.f), s = t * t * (3 - 2 * t); return a.v + (b.v - a.v) * s; } return keys[keys.length - 1].v; };
const fx = v => (+v).toFixed(4).replace(/\.?0+$/, '') || '0';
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
// body motion per frame
const xl = L.find(l => l.startsWith('1:2 x ')), yl = L.find(l => l.startsWith('1:2 y '));
const xk = xl ? parse(xl, 2) : [], yk = yl ? parse(yl, 2) : [], X = f => sample(xk, f), Y = f => sample(yk, f);
// 2. head lag (8:6 rotation; +rotation tips the helmet toward screen-right, measured from the turn keys)
let h = L.find(l => l.startsWith('#drag0 8:6 rotation '));
if (!h) { const live = L.find(l => l.startsWith('8:6 rotation ')); if (live) { L.push('#drag0 ' + live); h = '#drag0 ' + live; } }
if (h) {
  const hk = parse(h, 3); const pts = [];
  for (let f = 0; f <= dur; f += 2) {
    const lag = (X(Math.max(0, f - 6)) - X(f)) * 0.006;   // body moved right -> head still left behind
    pts.push(`${f}:${fx(sample(hk, f) + Math.max(-0.09, Math.min(0.09, lag)))}`);
  }
  L = L.filter(l => !l.startsWith('8:6 rotation ')); L.push('8:6 rotation ' + pts.join(' '));
}
// 3. spark drag
L = L.filter(l => !/^1:6[01] (x|y) /.test(l));
for (const [id, d, a] of [['1:61', 5, 0.7], ['1:60', 9, 0.9]]) {
  const xs = [], ys = [];
  for (let f = 0; f <= dur; f += 2) { const p = Math.max(0, f - d); xs.push(`${f}:${fx((X(p) - X(f)) * a)}`); ys.push(`${f}:${fx((Y(p) - Y(f)) * a)}`); }
  L.push(`${id} x ${xs.join(' ')}`, `${id} y ${ys.join(' ')}`);
}
const body = L.filter(l => !l.startsWith('#')), notes = L.filter(l => l.startsWith('#'));
fs.writeFileSync(file, [...body, ...notes].join('\n') + '\n');
console.log(r, 'settles', settled);
