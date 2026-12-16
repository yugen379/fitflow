// closeup.cjs (round 14): his face is ~25 px at phone size, so no eye mood can read (every judge round: feelings 2-4).
// Each reaction ends with a short camera push-in on his face (Root 1:1 scaled about his head) for its own emotion beat,
// then pulls back out BEFORE frame 240 so the idle state is never left zoomed. The body is brought to centre for the
// close-up so the head stays framed.   Run after amplify.cjs:   node acting/closeup.cjs
const fs = require('fs');
const S = 4, HEAD_Y = -390, T = [240, 320];          // 4x: at 180 px only then do the lids read (gate 2026-12-16)          // head centre in Root space; where it lands on the canvas
const IN = 178, FULL = 190, HOLD = 224, OUT = 236;
const O = [240, 680], CX = T[0] - S * 0, CY = T[1] - S * HEAD_Y;   // Root position that puts the head at T
const MOOD = {  // two eye beats inside the close-up: [from IN, from 204]; LidBot is now 30 wide so lidb 6-11 leaves a happy arch
  streak:  [{ 'E eye': '1.7', 'E pup': '0.75', 'E lidb': '46', 'E lidt': '-25', 'E lidtr': '0' }, { 'E eye': '1.3', 'E pup': '0', 'E lidb': '6', 'E lidt': '-25', 'E lidtr': '0' }],
  chest:   [{ 'E eye': '1.7', 'E pup': '0.75', 'E lidb': '46', 'E lidt': '-25', 'E lidtr': '0' }, { 'E eye': '1.45', 'E pup': '0', 'E lidb': '7', 'E lidt': '-25', 'E lidtr': '0' }],
  badge:   [{ 'E eye': '1.2', 'E pup': '0', 'E lidb': '11', 'E lidt': '-18', 'E lidtr': '0' }, { 'E eye': '1.2', 'E pup': '0', 'E lidb': '8', 'E lidt': '-16', 'E lidtr': '-0.15' }],
  rank:    [{ 'E eye': '1.1', 'E pup': '0', 'E lidb': '30', 'E lidt': '-8', 'E lidtr': '0.25' }, { 'E eye': '1.25', 'E pup': '0', 'E lidb': '10', 'E lidt': '-12', 'E lidtr': '0.2' }],
  workout: [{ 'E eye': '1.1', 'E pup': '0', 'E lidb': '40', 'E lidt': '-6', 'E lidtr': '0.35' }, { 'E eye': '1.3', 'E pup': '0', 'E lidb': '6', 'E lidt': '-25', 'E lidtr': '0' }],
};
const setFrom = (L, pre, f0, keys) => { let i = L.findIndex(l => l.startsWith('#arm ' + pre + ' ')); const arm = i >= 0; if (!arm) i = L.findIndex(l => l.startsWith(pre + ' '));
  const head = (arm ? '#arm ' : '') + pre, ks = i < 0 ? [] : L[i].slice(head.length + 1).split(' ').filter(t => +t.split(':')[0] < f0);
  const line = `${head} ${ks.concat(keys.split(' ')).join(' ')}`; if (i < 0) L.push(line); else L[i] = line; };
const at = (L, pre, f) => { const l = L.find(x => x.startsWith(pre + ' ')); if (!l) return null; const k = l.slice(pre.length + 1).split(' ').map(t => { const [a, b] = t.split(':'); return [+a, parseFloat(b)]; });
  for (let i = 1; i < k.length; i++) if (f <= k[i][0]) return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * (f - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return k[k.length - 1][1]; };
for (const [r, m] of Object.entries(MOOD)) {
  const F = `${__dirname}/${r}.k`; let L = fs.readFileSync(F, 'utf8').split(/\r?\n/).filter(l => l && !/^1:1 (scaleX|scaleY|x|y) /.test(l));
  const zoom = `0:1 ${IN}:1 ${FULL}:${S}^ ${HOLD}:${S} ${OUT}:1v 240:1`;
  L.push(`1:1 scaleX ${zoom}`, `1:1 scaleY ${zoom}`, `1:1 x 0:${O[0]} ${IN}:${O[0]} ${FULL}:${CX}^ ${HOLD}:${CX} ${OUT}:${O[0]}v 240:${O[0]}`,
         `1:1 y 0:${O[1]} ${IN}:${O[1]} ${FULL}:${CY}^ ${HOLD}:${CY} ${OUT}:${O[1]}v 240:${O[1]}`);
  // centre the body for the close-up (lean and travel ease to 0), eyes look straight at the viewer
  for (const pre of ['1:2 x', '1:2 rotation', '8:2 rotation', '8:3 rotation', '8:4 rotation']) { const v = at(L, pre, IN); if (v !== null) setFrom(L, pre, IN, `${IN}:${+v.toFixed(4)} ${FULL}:0 240:0`); }
  for (const [pre, rest] of [['1:910 x', 0], ['1:910 y', -28.6]]) { const v = at(L, pre, IN); if (v !== null) setFrom(L, pre, IN, `${IN}:${+v.toFixed(3)} ${FULL}:${rest} 240:${rest}`); }
  for (const pre of Object.keys(m[0])) { const v0 = at(L, pre, IN), a = m[0][pre], b = m[1][pre]; setFrom(L, pre, IN, `${IN}:${v0 === null ? a : +v0.toFixed(4)} ${IN + 6}:${a} 202:${a} 208:${b} 240:${b}`); }
  // a slow head tilt toward the viewer while close (8:6 rest 1.5708)
  setFrom(L, '8:6 rotation', IN, `${IN}:${+(at(L, '8:6 rotation', IN) || 1.5708).toFixed(4)} ${FULL}:1.5708 ${FULL + 14}:${r === 'rank' ? 1.4708 : 1.6508} 240:${r === 'rank' ? 1.4708 : 1.6508}`);
  fs.writeFileSync(F, L.join('\n') + '\n'); console.log(r, 'close-up', IN, '-', OUT);
}
