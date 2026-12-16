// variants.cjs (goal item 3, 2026-12-16): a second version of every reaction (react-<r>2), so the 10th streak is not the
// 1st. A variant keeps its base's opening (anticipation, star, jump) and changes what makes it read differently:
// its own held end pose (arms + hands), its own close-up feeling, and (heads.cjs PATH) its own head look.
// The page picks a version at random. Run in rebuild.sh right after the base keys are restored, before heads/visor.
//   node acting/variants.cjs
const fs = require('fs');
const END = 300;
// [prefix, f0, keys]: keys from f0 replace the base's keys from f0 (same rule as restage.cjs, now to frame 300)
const FIST = (f) => [['16:1 opacity', f, `${f}:1 ${END}:1`], ['16:2 opacity', f, `${f}:0 ${END}:0`], ['16:3 opacity', f, `${f}:0 ${END}:0`], ['16:4 opacity', f, `${f}:0 ${END}:0`], ['16:30 opacity', f, `${f}:0 ${END}:0`], ['1:44 opacity', f, `${f}:0 ${END}:0`]];
const FISTL = (f) => [['16:11 opacity', f, `${f}:1 ${END}:1`], ['16:12 opacity', f, `${f}:0 ${END}:0`], ['16:13 opacity', f, `${f}:0 ${END}:0`], ['16:14 opacity', f, `${f}:0 ${END}:0`], ['16:10 opacity', f, `${f}:0 ${END}:0`], ['1:45 opacity', f, `${f}:0 ${END}:0`]];
const PALM = (f) => [['16:3 opacity', f, `${f}:1 ${END}:1`], ['16:1 opacity', f, `${f}:0 ${END}:0`], ['16:2 opacity', f, `${f}:0 ${END}:0`], ['16:4 opacity', f, `${f}:0 ${END}:0`], ['16:30 opacity', f, `${f}:0 ${END}:0`], ['1:44 opacity', f, `${f}:0 ${END}:0`]];
const PALML = (f) => [['16:13 opacity', f, `${f}:1 ${END}:1`], ['16:11 opacity', f, `${f}:0 ${END}:0`], ['16:12 opacity', f, `${f}:0 ${END}:0`], ['16:14 opacity', f, `${f}:0 ${END}:0`], ['16:10 opacity', f, `${f}:0 ${END}:0`], ['1:45 opacity', f, `${f}:0 ${END}:0`]];
const BASE = (f) => [['16:30 opacity', f, `${f}:1 ${END}:1`], ['16:1 opacity', f, `${f}:0 ${END}:0`], ['16:2 opacity', f, `${f}:0 ${END}:0`], ['16:3 opacity', f, `${f}:0 ${END}:0`], ['16:4 opacity', f, `${f}:0 ${END}:0`], ['1:44 opacity', f, `${f}:0.55 ${END}:0.55`]];
const BASEL = (f) => [['16:10 opacity', f, `${f}:1 ${END}:1`], ['16:11 opacity', f, `${f}:0 ${END}:0`], ['16:12 opacity', f, `${f}:0 ${END}:0`], ['16:13 opacity', f, `${f}:0 ${END}:0`], ['16:14 opacity', f, `${f}:0 ${END}:0`], ['1:45 opacity', f, `${f}:0.55 ${END}:0.55`]];
// close-up feelings: [beat 1 (frames 242-260), beat 2 (266-300)]; values for E eye / pup / lidb / lidt / lidtr
const WIDE = { eye: 1.7, pup: 0.75, lidb: 46, lidt: -25, lidtr: 0 }, ARCH = { eye: 1.3, pup: 0, lidb: 6, lidt: -25, lidtr: 0 };
const SMUG = { eye: 1.1, pup: 0, lidb: 30, lidt: -8, lidtr: 0.25 }, SMUG2 = { eye: 1.25, pup: 0, lidb: 10, lidt: -12, lidtr: 0.2 };
const DET = { eye: 1.1, pup: 0, lidb: 40, lidt: -6, lidtr: 0.35 }, SOFT = { eye: 1.2, pup: 0, lidb: 8, lidt: -16, lidtr: -0.15 };
const V = {
  streak: { f0: 172, arms: [['R 8:10 rotation', 172, '172:1.0 200:0.62 300:0.62'], ['R 8:11 rotation', 172, '172:-1.6 200:0.15 300:0.15'],
    ['L 8:20 rotation', 172, '172:5.2832 200:5.6632 300:5.6632'], ['L 8:21 rotation', 172, '172:1.6 200:-0.15 300:-0.15'],
    ['1:2 rotation', 172, '172:0 300:0'], ['1:2 x', 172, '172:0 300:0']], hands: [...PALM(174), ...PALML(174)], mood: [ARCH, SOFT], wink: true },
  badge: { f0: 150, arms: [['R 8:10 rotation', 150, '150:2.2 162:0.75 300:0.75'], ['R 8:11 rotation', 150, '162:-1.2 174:-1.6 186:-1.0 198:-1.6 210:-1.1 300:-1.2'],
    ['L 8:20 rotation', 150, '150:4.0832 162:5.5332 300:5.5332'], ['L 8:21 rotation', 150, '162:1.2 174:1.6 186:1.0 198:1.6 210:1.1 300:1.2'],
    ['1:2 rotation', 150, '150:-0.03 174:0.08 188:-0.08 202:0.08 216:-0.04 300:-0.04'], ['1:2 x', 150, '150:0 174:12 188:-12 202:12 230:0 300:0']],
    hands: [...FIST(156), ...FISTL(156)], mood: [WIDE, ARCH] },
  chest: { f0: 150, arms: [['R 8:10 rotation', 150, '150:1.6 164:2.45 300:2.45'], ['R 8:11 rotation', 150, '164:1.3 300:1.3'],
    ['L 8:20 rotation', 150, '150:4.6832 164:3.983 300:3.983'], ['L 8:21 rotation', 150, '164:-1.4 300:-1.4'],
    ['1:2 rotation', 150, '150:0 166:0.12 182:0.03 198:0.12 214:0.03 230:0.12 236:0.12 248:0 300:0'], ['1:2 x', 150, '150:0 168:40 236:40 248:0 300:0']],
    hands: [...BASE(160), ...BASEL(160)], mood: [SMUG, SMUG2], wink: true },
  rank: { f0: 140, arms: [['R 8:10 rotation', 140, '140:2.2 154:1.0! 300:1.0'], ['R 8:11 rotation', 140, '154:-1.6 164:-1.95 174:-1.6 186:-1.95 300:-1.8'],
    ['L 8:20 rotation', 140, '140:4.0832 154:5.2832! 300:5.2832'], ['L 8:21 rotation', 140, '154:1.6 164:1.95 174:1.6 186:1.95 300:1.8'],
    ['1:2 x', 140, '140:40 160:0 300:0'], ['1:2 rotation', 140, '140:0.12 160:0 300:0']],
    hands: [...FIST(148), ...FISTL(148)], mood: [DET, ARCH] },
  workout: { f0: 190, arms: [['R 8:10 rotation', 190, '190:1.0 204:0.5 300:0.5'], ['R 8:11 rotation', 190, '190:-1.6 204:-0.15 300:-0.15'],
    ['L 8:20 rotation', 190, '190:5.2832 206:3.983 300:3.983'], ['L 8:21 rotation', 190, '190:1.6 206:-1.4 300:-1.4'],
    ['1:2 rotation', 190, '206:0 220:0.06 234:0 300:0']],
    hands: [...FIST(192), ...BASEL(198)], mood: [WIDE, ARCH] },
};
const setFrom = (L, pre, f0, keys) => {
  let i = L.findIndex(l => l.startsWith('#arm ' + pre + ' '));
  const arm = i >= 0; if (!arm) i = L.findIndex(l => l.startsWith(pre + ' '));
  if (i < 0) { L.push(`${pre} 0:${pre.includes('opacity') ? 0 : keys.split(' ')[0].split(':')[1]} ${keys}`); return; }
  const head = (arm ? '#arm ' : '') + pre, ks = L[i].slice(head.length + 1).split(' ').filter(t => +t.split(':')[0] < f0);
  L[i] = `${head} ${ks.concat(keys.split(' ')).join(' ')}`;
};
for (const [r, v] of Object.entries(V)) {
  let L = fs.readFileSync(`${__dirname}/${r}.k`, 'utf8').split(/\r?\n/).filter(Boolean).filter(l => !/^7:60 scaleY /.test(l));
  for (const [pre, f0, keys] of [...v.arms, ...v.hands]) setFrom(L, pre, f0, keys);
  for (const p of ['eye', 'pup', 'lidb', 'lidt', 'lidtr']) {
    const [b1, b2] = v.mood;
    setFrom(L, `E ${p}`, 237, `242:${b1[p]} 260:${b1[p]} 266:${b2[p]} ${END}:${b2[p]}`);
  }
  if (v.wink) {   // the right eye (screen-left) winks once in the close-up hold, like rank's
    const e = v.mood[1].eye; const el = L.find(l => l.startsWith('E eye '));
    const pre = el.split(' ').slice(2).filter(t => +t.split(':')[0] < 266).join(' ');
    L.push(`7:60 scaleY ${pre} 266:${e} 270:0.12 278:0.12 284:${e} ${END}:${e}`);
  }
  fs.writeFileSync(`${__dirname}/${r}2.k`, L.join('\n') + '\n');
  console.log(`${r}2 from ${r}: end pose from ${v.f0}, close-up ${v.wink ? '+ wink' : ''}`);
}
