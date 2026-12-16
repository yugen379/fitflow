// amplify.cjs (round 13): judge r12 "the head and torso stay nearly fixed". Scales every deviation from rest of the
// body lean (1:2 rotation), travel (1:2 x), spine (8:2/8:3/8:4) and head tilt (8:6) by a factor. Idempotent: the
// unscaled lines are kept as "#amp" copies and re-read on each run.   AMP=2 node acting/amplify.cjs
const fs = require('fs');
const K = { '1:2 rotation': [0, 2.2], '1:2 x': [0, 1.8], '8:2 rotation': [0, 1.3], '8:3 rotation': [0, 1.3], '8:4 rotation': [0, 1.3], '8:6 rotation': [1.5708, 1] };
for (const r of ['streak', 'chest', 'badge', 'rank', 'workout']) {
  const F = `${__dirname}/${r}.k`; let L = fs.readFileSync(F, 'utf8').split(/\r?\n/).filter(Boolean);
  const amp = new Map(L.filter(l => l.startsWith('#amp ')).map(l => [l.slice(5).split(' ').slice(0, 2).join(' '), l.slice(5)]));
  L = L.filter(l => !l.startsWith('#amp '));
  for (const [key, [rest, k]] of Object.entries(K)) {
    let i = L.findIndex(l => l.startsWith(key + ' ')); if (i < 0) continue;
    const src = amp.get(key) || L[i];
    L[i] = key + ' ' + src.slice(key.length + 1).split(' ').map(t => { const [f, v] = t.split(':'); const m = /[!^v]$/.test(v) ? v.slice(-1) : '';
      return `${f}:${+(rest + (parseFloat(v) - rest) * k).toFixed(4)}${m}`; }).join(' ');
    L.push('#amp ' + src);
  }
  fs.writeFileSync(F, L.join('\n') + '\n'); console.log(r, 'amplified');
}
