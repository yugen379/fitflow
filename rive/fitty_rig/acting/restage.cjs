// restage.cjs (2026-12-16, after judge round 9): change the lever from small details to whole-body shapes.
// - drops the emote marks and wink (round 9: not seen by the judge)
// - no reaction reuses "one arm up, other hand on hip" (the judge's "repeated wave/salute")
// - every reaction ends on its own held pose to the last frame instead of drifting back to neutral
// setFrom(prefix, f0, keys) keeps the keys before f0 and appends the new ones; it edits the "#arm" copy when
// body.cjs keeps one (jump reactions), else the line itself.   node acting/restage.cjs
const fs = require('fs');
const P = {
  streak: [
    ['R 8:10 rotation', 172, '172:0.75 240:0.75'],
    ['R 8:11 rotation', 172, '172:-1.2 184:-1.6 196:-1.0 208:-1.6 220:-1.1 240:-1.2'],
    ['L 8:20 rotation', 172, '172:5.5332 240:5.5332'],
    ['L 8:21 rotation', 172, '172:1.2 184:1.6 196:1.0 208:1.6 220:1.1 240:1.2'],
    ['16:1 opacity', 0, '0:0 94:0 96:1 240:1'], ['16:30 opacity', 0, '0:1 94:1 96:0 240:0'], ['1:44 opacity', 0, '0:0.55 94:0.55 96:0 240:0'],
    ['16:11 opacity', 0, '0:0 170:0 172:1 240:1'], ['16:10 opacity', 0, '0:1 30:1 32:0 72:0 74:1 170:1 172:0 240:0'],
    ['1:45 opacity', 0, '0:0.55 30:0.55 32:0 72:0 74:0.55 170:0.55 172:0 240:0'],
    ['1:2 rotation', 172, '172:0 186:0.08 200:-0.08 214:0.08 228:-0.04 240:-0.04'],
    ['1:2 x', 172, '172:0 186:12 200:-12 214:12 240:0'],
    ['E lidb', 150, '150:17 240:17'],
  ],
  rank: [
    ['R 8:10 rotation', 140, '140:2.45 240:2.45'], ['R 8:11 rotation', 140, '140:1.3 240:1.3'],
    ['L 8:20 rotation', 140, '140:3.983 240:3.983'], ['L 8:21 rotation', 140, '140:-1.4 240:-1.4'],
    ['16:3 opacity', 0, '0:0 240:0'], ['16:30 opacity', 0, '0:1 240:1'], ['1:44 opacity', 0, '0:0.55 240:0.55'],
    ['1:2 rotation', 140, '140:0 156:0.12 172:0.03 188:0.12 204:0.03 220:0.12 240:0.12'], ['1:2 x', 140, '140:0 158:40 240:40'],
    ['8:2 rotation', 140, '140:0 152:-0.12 240:-0.12'], ['8:3 rotation', 140, '140:0 152:-0.096 240:-0.096'], ['8:4 rotation', 140, '140:0 152:-0.072 240:-0.072'],
    ['8:6 rotation', 140, '140:1.5708 156:1.4108 240:1.4108'],
    ['E lidb', 140, '150:28 240:28'], ['E lidt', 140, '140:-10 240:-10'],
  ],
  workout: [   // punches with the other fist up in a guard (no hand on the hip), the final double flex held
    ['R 8:10 rotation', 120, '132:2.7 176:2.7 190:1.0! 240:1.0'],
    ['R 8:11 rotation', 120, '132:2.6 176:2.6 190:-1.6 200:-1.95 210:-1.6 222:-1.95 240:-1.8'],
    ['L 8:20 rotation', 76, '80:3.5832 118:3.5832 140:5.7832! 152:5.1832 162:5.7832! 174:5.1832 190:5.2832! 240:5.2832'],
    ['L 8:21 rotation', 76, '80:-2.6 118:-2.6 140:0.1 152:1.7 162:0.1 174:1.7 190:1.6 200:1.95 210:1.6 222:1.95 240:1.8'],
    ['16:1 opacity', 0, '0:0 30:0 32:1 240:1'], ['16:30 opacity', 0, '0:1 30:1 32:0 240:0'], ['1:44 opacity', 0, '0:0.55 30:0.55 32:0 240:0'],
    ['16:11 opacity', 0, '0:0 30:0 32:1 240:1'], ['16:10 opacity', 0, '0:1 30:1 32:0 240:0'], ['1:45 opacity', 0, '0:0.55 30:0.55 32:0 240:0'],
    ['1:2 x', 180, '180:-22 200:0 240:0'], ['E lidb', 186, '186:46 200:17 240:17'],
  ],
  badge: [   // both hands on the heart, held
    ['R 8:10 rotation', 200, '240:2.9'], ['R 8:11 rotation', 200, '240:2.3'],
    ['L 8:20 rotation', 54, '100:3.6315 116:3.3832 240:3.3832'], ['L 8:21 rotation', 54, '100:0.0205 116:-2.3 240:-2.3'],
    ['16:3 opacity', 0, '0:0 104:0 106:1 240:1'], ['16:30 opacity', 0, '0:1 40:1 42:0 96:0 98:1 104:1 106:0 240:0'],
    ['1:44 opacity', 0, '0:0.55 40:0.55 42:0 96:0 98:0.55 104:0.55 106:0 240:0'],
    ['16:13 opacity', 0, '0:0 112:0 114:1 240:1'], ['16:10 opacity', 0, '0:1 112:1 114:0 240:0'], ['1:45 opacity', 0, '0:0.55 112:0.55 114:0 240:0'],
    ['1:2 rotation', 200, '240:-0.03'], ['8:2 rotation', 200, '240:-0.06'], ['E lidb', 196, '196:17 240:17'],
  ],
  chest: [   // a held open "ta-da" V with palms
    ['R 8:10 rotation', 112, '112:1.0 200:0.62 240:0.62'], ['R 8:11 rotation', 112, '112:-1.6 200:0.15 240:0.15'],
    ['L 8:20 rotation', 112, '112:5.2832 200:5.6632 240:5.6632'], ['L 8:21 rotation', 112, '112:1.6 200:-0.15 240:-0.15'],
    ['16:3 opacity', 0, '0:0 36:0 38:1 240:1'], ['16:30 opacity', 0, '0:1 36:1 38:0 240:0'], ['1:44 opacity', 0, '0:0.55 36:0.55 38:0 240:0'],
    ['16:13 opacity', 0, '0:0 80:0 82:1 240:1'], ['16:10 opacity', 0, '0:1 80:1 82:0 240:0'], ['1:45 opacity', 0, '0:0.55 80:0.55 82:0 240:0'],
    ['E lidb', 182, '182:17 240:17'],
  ],
};
for (const [r, edits] of Object.entries(P)) {
  const F = `${__dirname}/${r}.k`;
  let L = fs.readFileSync(F, 'utf8').split(/\r?\n/).filter(l => l && !/^(1:921|1:922|7:60 scaleY) /.test(l));
  for (const [pre, f0, keys] of edits) {
    let i = L.findIndex(l => l.startsWith('#arm ' + pre + ' '));
    const arm = i >= 0; if (!arm) i = L.findIndex(l => l.startsWith(pre + ' '));
    if (i < 0) { L.push(`${pre} ${keys}`); continue; }
    const head = (arm ? '#arm ' : '') + pre, ks = L[i].slice(head.length + 1).split(' ').filter(t => +t.split(':')[0] < f0);
    L[i] = `${head} ${ks.concat(keys.split(' ')).join(' ')}`;
  }
  fs.writeFileSync(F, L.join('\n') + '\n'); console.log(r, 'restaged');
}
