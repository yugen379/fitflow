// emote.cjs: emotion marks + a wink for each reaction (judge 2026-12-16: "the helmet face does not communicate a clear
// emotion beat"; the face is ~20 px at phone size). Writes the Joy sparkles (1:921), the Startle lines (1:922) and a
// right-eye wink (7:60 scaleY, which then overrides the E shorthand for that eye) into acting/<reaction>.k.
// Re-running replaces what it wrote. Timings are frames at 60 fps, matched to each reaction's beats.
//   node acting/emote.cjs
const fs = require('fs');
const PLAN = {
  streak:  { startle: [[20, 44]], joy: [[116, 152], [178, 214]], wink: 216 },
  chest:   { startle: [[78, 108]], joy: [[150, 196]], wink: 206 },
  badge:   { startle: [[22, 42]], joy: [[116, 176]], wink: 182 },
  rank:    { startle: [[26, 46]], joy: [[146, 200]], wink: 166 },
  workout: { startle: [], joy: [[36, 70], [190, 226]], wink: 206 },
};
const ser = m => [...m].sort((a, b) => a[0] - b[0]).map(([f, v]) => `${f}:${v}`).join(' ');
const at = (line, f) => { const k = line.split(' ').slice(2).map(t => { const [a, b] = t.split(':'); return [+a, parseFloat(b)]; });
  for (let i = 1; i < k.length; i++) if (f <= k[i][0]) { const t = (f - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * t; }
  return k[k.length - 1][1]; };
for (const [r, P] of Object.entries(PLAN)) {
  const F = `${__dirname}/${r}.k`;
  let L = fs.readFileSync(F, 'utf8').split(/\r?\n/).filter(l => l && !/^(1:921|1:922|7:60 scaleY) /.test(l));
  const win = (ws, kind) => { const op = new Map([[0, 0], [240, 0]]), sc = new Map([[0, 0.5], [240, 0.5]]), ro = new Map([[0, 0], [240, 0]]);
    for (const [s, e] of ws) {
      op.set(s - 2, 0); op.set(s + 4, 1); op.set(e - 6, 1); op.set(e + 4, 0);
      sc.set(s - 2, kind === 'joy' ? 0.3 : 0.5); const big = kind === 'joy' ? 1.4 : 1; sc.set(s + 6, 1.2 * big); sc.set(s + 12, big); sc.set(e, big); sc.set(e + 4, 0.6);
      if (kind === 'joy') { ro.set(s - 2, -0.35); ro.set(e + 4, 0.35); }
    }
    const id = kind === 'joy' ? '1:921' : '1:922';
    return [`${id} opacity ${ser(op)}`, `${id} scaleX ${ser(sc)}`, `${id} scaleY ${ser(sc)}`].concat(kind === 'joy' ? [`${id} rotation ${ser(ro)}`] : []); };
  const add = [...win(P.joy, 'joy'), ...(P.startle.length ? win(P.startle, 'startle') : [])];
  // wink: the right lens closes for 8 frames inside a happy squint, then reopens
  const eye = L.find(l => l.startsWith('E eye '));
  if (eye && P.wink) { const w = P.wink, k = new Map(eye.split(' ').slice(2).map(t => { const [a, b] = t.split(':'); return [+a, b.replace(/[!^v]$/, '')]; }));
    for (const f of [...k.keys()]) if (f > w - 5 && f < w + 14) k.delete(f);
    k.set(w - 5, +at(eye, w - 5).toFixed(3)); k.set(w, 0.12); k.set(w + 8, 0.12); k.set(w + 14, +at(eye, w + 14).toFixed(3));
    add.push(`7:60 scaleY ${ser(k)}`);
    const li = L.findIndex(l => l.startsWith('E lidb '));
    if (li >= 0) { const m = new Map(L[li].split(' ').slice(2).map(t => { const [a, b] = t.split(':'); return [+a, b]; }));
      for (const f of [...m.keys()]) if (f > w - 14 && f < w + 22) m.delete(f);
      m.set(w - 14, 46); m.set(w - 6, 17); m.set(w + 14, 17); m.set(w + 22, 46); L[li] = `E lidb ${ser(m)}`; }
  }
  const b = L.findIndex(l => l.startsWith('#base')); L.splice(b < 0 ? L.length : b, 0, ...add);
  fs.writeFileSync(F, L.join('\n') + '\n'); console.log(r, add.length, 'lines');
}
