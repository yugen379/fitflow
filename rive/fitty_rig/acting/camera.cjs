// camera.cjs <reaction> (owner, 2026-12-16: "remove [the zoom], keep push-in for big moments"). Runs last, before apply.sh.
// The round-14 close-ups (closeup.cjs, baked into the .k files) hard-zoomed twice per reaction: a 2.4x face shot at ~0.3 s
// and a 4x face shot in the last second, each snapping in over 0.2 s. On the phone that read as "he gets bigger, smaller".
//  - everyday reactions (workout, badge, and their versions): no camera move at all, Fitty stays full body
//  - big moments (streak milestone, rank up, chest): ONE smooth push-in at the end to head-and-shoulders (2.2x):
//    eases in over 0.5 s, holds, eases back out over 0.33 s so the idle is never left zoomed
const fs = require('fs');
const r = process.argv[2], file = `${__dirname}/${r}.k`;
let L = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
L = L.filter(l => !/^1:1 (scaleX|scaleY|x|y) /.test(l));
const BIG = ['streak', 'chest', 'rank'].includes(r.replace(/2$/, ''));
if (BIG) {
  const S = 2.2, HEAD_Y = -390, O = [240, 680], CY = 320 - S * HEAD_Y;   // head centre lands at canvas y 320 (as closeup.cjs)
  const IN = 230, FULL = 260, HOLD = 280, OUT = 300;
  const ease = t => t * t * (3 - 2 * t), fx = v => +v.toFixed(4);
  const amt = f => f <= IN ? 0 : f < FULL ? ease((f - IN) / (FULL - IN)) : f <= HOLD ? 1 : f < OUT ? ease(1 - (f - HOLD) / (OUT - HOLD)) : 0;
  const fr = [0, IN]; for (let f = IN + 2; f < OUT; f += 2) fr.push(f); fr.push(OUT);
  const sc = fr.map(f => `${f}:${fx(1 + (S - 1) * amt(f))}`).join(' ');
  const y = fr.map(f => `${f}:${fx(O[1] + (CY - O[1]) * amt(f))}`).join(' ');
  // job 4: on the chest the push-in frames head + the raised thumbs-up: the frame centre sits DX = 40 px to his left of the
  // head (his right hand is on the viewer's right), so the thumb (Root x up to ~380) stays inside the 2.2x frame
  const DX = r.replace(/2$/, '') === 'chest' ? 40 : 0, x = DX ? fr.map(f => `${f}:${fx(O[0] - S * DX * amt(f))}`).join(' ') : `0:${O[0]} ${OUT}:${O[0]}`;
  L.push(`1:1 scaleX ${sc}`, `1:1 scaleY ${sc}`, `1:1 y ${y}`, `1:1 x ${x}`);
}
const body = L.filter(l => !l.startsWith('#')), notes = L.filter(l => l.startsWith('#'));
fs.writeFileSync(file, [...body, ...notes].join('\n') + '\n');
console.log(r, BIG ? 'push-in' : 'no zoom');
