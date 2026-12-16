// inbetween.cjs <reaction> (owner 2026-12-17: "real smooth like Duolingo"): every pose change of a transform gets at least
// MIN-1 in-between frames. Runs LAST, right before apply.sh. For each hand-keyed (sparse) line, a key-to-key change bigger
// than a small threshold that happens in fewer than MIN frames is widened: the move starts earlier (out of the hold before
// it), or, if there is no hold to take from, ends later (into the hold after it). Values and easing marks are unchanged.
// Dense baked curves (keys <= 2 frames apart) are smooth by construction and left alone (smooth.cjs checks them by motion).
// Idempotent: a widened line already satisfies the rule.                                    node acting/inbetween.cjs streak
const fs = require('fs');
const r = process.argv[2], file = `${__dirname}/${r}.k`, MIN = 5;
const TH = { x: 1.5, y: 1.5, rotation: 0.03, scaleX: 0.02, scaleY: 0.02 }, ETH = { eye: 0.02, pup: 0.02, lidt: 1.5, lidb: 1.5, lidtr: 0.03 };
let L = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean), fixed = 0, left = [];
L = L.map(l => {
  if (l.startsWith('#')) return l;
  const w = l.split(' '), skip = w[0] === 'R' || w[0] === 'L' ? 3 : 2, th = w[0] === 'E' ? ETH[w[1]] : TH[w[skip - 1]];
  if (th === undefined) return l;
  const k = w.slice(skip).map(t => { const [f, v] = t.split(':'); const m = v.match(/[!^v]$/); return { f: +f, v: parseFloat(v), o: m ? m[0] : '' }; });
  const gap = i => k[i].f - k[i - 1].f, before = fixed;
  for (let i = 1; i < k.length; i++) {
    const g = gap(i), d = Math.abs(k[i].v - k[i - 1].v);
    const dense = g <= 2 && ((i >= 2 && gap(i - 1) <= 2) || (i + 1 < k.length && gap(i + 1) <= 2));
    if (g >= MIN || d <= th || dense) continue;
    // start earlier: k[i-1] moves to k[i].f - MIN, if what is before it is a hold of the same value (or far enough)
    const fe = k[i].f - MIN, prev = i >= 2 ? k[i - 2] : null;
    if (fe >= 0 && (!prev || (fe > prev.f && (Math.abs(prev.v - k[i - 1].v) < 1e-9 || fe - prev.f >= MIN)))) { k[i - 1].f = fe; fixed++; continue; }
    // end later: k[i] moves to k[i-1].f + MIN, if what is after it is a hold of the same value (or far enough)
    const fl = k[i - 1].f + MIN, next = i + 1 < k.length ? k[i + 1] : null;
    if (!next || (fl < next.f && (Math.abs(next.v - k[i].v) < 1e-9 || next.f - fl >= MIN))) { k[i].f = fl; fixed++; continue; }
    left.push(`${w.slice(0, skip).join(' ')} ${k[i - 1].f}->${k[i].f}`);
  }
  return fixed === before ? l : `${w.slice(0, skip).join(' ')} ` + k.map(e => `${e.f}:${w.slice(skip).find(t => parseFloat(t.split(':')[1]) === e.v && t.endsWith(e.o)).split(':')[1]}`).join(' ');
});
fs.writeFileSync(file, L.join('\n') + '\n');
console.log(r, 'in-betweens widened', fixed, left.length ? 'NOT FIXABLE: ' + left.join(', ') : '');
