// visor.cjs (goal item 1, 2026-12-16): the eye group EyesAt 1:910 swells and slides on feeling beats, but its clip (Visor 7:71,
// a sibling at the same rest transform x0 y-28.6 s1.1) never moved, so every swell was cropped to the small art slit and the
// eyes read as "tiny slits" at phone size. This copies 1:910's x/y/scale keys onto 7:71, so the whole socket (lens, lids, rings,
// clip) grows as one piece. At rest both are 1.1, so the resting face is exactly the original head art.
// BOOST: during the reaction body (frames A..B) the eyes stay at least this big, so feelings read in the full-body shots too.
// Idempotent: drops old 7:71 lines and rewrites the 1:910 scale from its '#eyes0' copy.            node acting/visor.cjs
const fs = require('fs');
const BOOST = { streak: 1.34, chest: 1.34, badge: 1.32, rank: 1.32, workout: 1.3, streak2: 1.34, chest2: 1.34, badge2: 1.32, rank2: 1.32, workout2: 1.3 };   // x1.2 of rest; more reads as goggles
const A = 18, B = 228, REST = 1.1;
for (const r of Object.keys(BOOST)) {
  const F = `${__dirname}/${r}.k`; let L = fs.readFileSync(F, 'utf8').split(/\r?\n/).filter(Boolean);
  // keep a pristine copy of the original 1:910 scale lines
  for (const ax of ['scaleX', 'scaleY']) {
    const live = L.findIndex(l => l.startsWith(`1:910 ${ax} `)), saved = L.findIndex(l => l.startsWith(`#eyes0 1:910 ${ax} `));
    if (saved < 0 && live >= 0) L.push(`#eyes0 ${L[live]}`);
  }
  L = L.filter(l => !/^7:71 (x|y|scaleX|scaleY) /.test(l));   // its opacity belongs to heads.cjs
  for (const ax of ['scaleX', 'scaleY']) {
    const src = L.find(l => l.startsWith(`#eyes0 1:910 ${ax} `)).slice(7);
    const keys = src.split(' ').slice(2).map(k => { const [f, v] = k.split(':'); return [ +f, parseFloat(v) ]; });
    const b = BOOST[r];
    // floor the scale at the boost between A and B, easing in/out over 8 frames
    const floor = f => f < A || f > B ? REST : f < A + 8 ? REST + (b - REST) * (f - A) / 8 : f > B - 8 ? REST + (b - REST) * (B - f) / 8 : b;
    const frames = [...new Set([...keys.map(k => k[0]), A, A + 8, B - 8, B])].sort((p, q) => p - q);
    const at = f => { let i = keys.findIndex(k => k[0] >= f); if (i < 0) return keys[keys.length - 1][1]; if (i === 0 || keys[i][0] === f) return keys[i][1];
      const [f0, v0] = keys[i - 1], [f1, v1] = keys[i]; return v0 + (v1 - v0) * (f - f0) / (f1 - f0); };
    const line = `1:910 ${ax} ` + frames.map(f => `${f}:${+Math.max(at(f), floor(f)).toFixed(3)}`).join(' ');
    L[L.findIndex(l => l.startsWith(`1:910 ${ax} `))] = line;
  }
  // the clip follows the eyes' slides, but grows ONLY with the boost floor: swells above it stay cropped by the socket as
  // before (that crop gives the almond mood shapes, and the close-ups were tuned with it)
  for (const p of ['x', 'y']) { const s = L.find(l => l.startsWith(`1:910 ${p} `)); if (s) L.push(s.replace('1:910', '7:71')); }
  const b2 = BOOST[r], fl = f => f < A || f > B ? REST : f < A + 8 ? REST + (b2 - REST) * (f - A) / 8 : f > B - 8 ? REST + (b2 - REST) * (B - f) / 8 : b2;
  for (const ax of ['scaleX', 'scaleY']) L.push(`7:71 ${ax} ` + [0, A, A + 8, B - 8, B, 300].map(f => `${f}:${+fl(f).toFixed(3)}`).join(' '));
  const b = L.findIndex(l => l.startsWith('#')); const body = L.filter(l => !l.startsWith('#')), notes = L.filter(l => l.startsWith('#'));
  fs.writeFileSync(F, [...body, ...notes].join('\n') + '\n'); console.log(r, 'boost', BOOST[r]);
}
