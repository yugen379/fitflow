// eyesize.cjs (round 11): the face must read at 180 px. The whole eye group (EyesAt 1:910, rest scale 1.1) swells
// on surprise and pops on delight, and the held end poses get a small secondary action.   node acting/eyesize.cjs
const fs = require('fs');
const S = 1.1;
const swell = ws => { const m = new Map([[0, S], [240, S]]);
  for (const [s, e, k] of ws) { m.set(s, S); m.set(s + 5, +(S * k * 1.08).toFixed(3)); m.set(s + 10, +(S * k).toFixed(3)); m.set(e, +(S * k).toFixed(3)); m.set(e + 8, S); }
  return [...m].sort((a, b) => a[0] - b[0]).map(([f, v]) => `${f}:${v}`).join(' '); };
const P = {
  streak:  { eyes: [[20, 60, 1.35], [120, 170, 1.22]] },
  chest:   { eyes: [[30, 74, 1.2], [80, 112, 1.4], [196, 232, 1.2]],
             set: [['8:2 rotation', 186, '186:0 198:0.06 210:-0.06 222:0.06 234:0 240:0']] },
  badge:   { eyes: [[22, 60, 1.35], [116, 150, 1.2]],
             set: [['1:2 rotation', 200, '200:-0.03 212:0.03 224:-0.03 236:0.03 240:0.03'], ['8:6 rotation', 174, '174:1.4808 190:1.6308 206:1.4808 222:1.6308 240:1.5708']] },
  rank:    { eyes: [[24, 80, 1.3]] },
  workout: { eyes: [[30, 64, 1.18], [190, 226, 1.18]] },
};
for (const [r, p] of Object.entries(P)) {
  const F = `${__dirname}/${r}.k`;
  let L = fs.readFileSync(F, 'utf8').split(/\r?\n/).filter(l => l && !/^(1:910|8:6) scale[XY] /.test(l));
  for (const [pre, f0, keys] of p.set || []) {
    let i = L.findIndex(l => l.startsWith('#arm ' + pre + ' ')); const arm = i >= 0; if (!arm) i = L.findIndex(l => l.startsWith(pre + ' '));
    const head = (arm ? '#arm ' : '') + pre, ks = i < 0 ? [] : L[i].slice(head.length + 1).split(' ').filter(t => +t.split(':')[0] < f0);
    const line = `${head} ${ks.concat(keys.split(' ')).join(' ')}`; if (i < 0) L.push(line); else L[i] = line;
  }
  const sw = swell(p.eyes), b = L.findIndex(l => l.startsWith('#base'));
  // the head pops with the eyes (cartoon squash-and-stretch of the head, the art itself unchanged); rest scale 1
  const hs = swell(p.eyes.map(([s, e, k]) => [s, e, 1 + (k - 1) * 0.6])).split(' ').map(t => { const [f, v] = t.split(':'); return f + ':' + (+v / S).toFixed(3); }).join(' ');
  L.splice(b, 0, `1:910 scaleX ${sw}`, `1:910 scaleY ${sw}`);   // head pop dropped: at 180 px a 1.3x helmet reads as a ball (r12)
  fs.writeFileSync(F, L.join('\n') + '\n'); console.log(r, 'eyes', sw);
}
