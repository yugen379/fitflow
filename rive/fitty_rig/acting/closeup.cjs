// closeup.cjs (round 14): his face is ~25 px at phone size, so no eye mood can read (every judge round: feelings 2-4).
// Each reaction ends with a short camera push-in on his face (Root 1:1 scaled about his head) for its own emotion beat,
// then pulls back out BEFORE frame 240 so the idle state is never left zoomed. The body is brought to centre for the
// close-up so the head stays framed.   Run after amplify.cjs:   node acting/closeup.cjs
const fs = require('fs');
const S = 4, HEAD_Y = -390, T = [240, 320];          // 4x: at 180 px only then do the lids read (gate 2026-12-16)          // head centre in Root space; where it lands on the canvas
const IN = 236, FULL = 248, HOLD = 284, OUT = 296, END = 300;   // reactions are 300 frames (5 s) since round 19: the close-up fills the last second
const O = [240, 680], CX = T[0] - S * 0, CY = T[1] - S * HEAD_Y;   // Root position that puts the head at T
const MOOD = {  // two eye beats inside the close-up: [from IN, from 204]; LidBot is now 30 wide so lidb 6-11 leaves a happy arch
  streak:  [{ 'E eye': '1.7', 'E pup': '0.75', 'E lidb': '46', 'E lidt': '-25', 'E lidtr': '0' }, { 'E eye': '1.3', 'E pup': '0', 'E lidb': '6', 'E lidt': '-25', 'E lidtr': '0' }],
  chest:   [{ 'E eye': '1.7', 'E pup': '0.75', 'E lidb': '46', 'E lidt': '-25', 'E lidtr': '0' }, { 'E eye': '1.45', 'E pup': '0', 'E lidb': '7', 'E lidt': '-25', 'E lidtr': '0' }],
  badge:   [{ 'E eye': '1.2', 'E pup': '0', 'E lidb': '11', 'E lidt': '-18', 'E lidtr': '0' }, { 'E eye': '1.2', 'E pup': '0', 'E lidb': '8', 'E lidt': '-16', 'E lidtr': '-0.15' }],
  rank:    [{ 'E eye': '1.1', 'E pup': '0', 'E lidb': '30', 'E lidt': '-8', 'E lidtr': '0.25' }, { 'E eye': '1.25', 'E pup': '0', 'E lidb': '10', 'E lidt': '-12', 'E lidtr': '0.2' }],
  workout: [{ 'E eye': '1.1', 'E pup': '0', 'E lidb': '40', 'E lidt': '-6', 'E lidtr': '0.35' }, { 'E eye': '1.3', 'E pup': '0', 'E lidb': '6', 'E lidt': '-25', 'E lidtr': '0' }],
};
const EARLY = { streak: [-8, -33, 14, 20, 32, 40], badge: [8, -33, 14, 20, 32, 40], rank: [0, -35, 14, 22, 44, 54],
  workout: [0, -28.6, 10, 16, 30, 38, { 'E lidtr': '0.35', 'E lidt': '-6', 'E lidb': '40', 'E eye': '1.1' }] };   // eye slide, then zoom in/full/hold/out frames (streak/badge lean from ~34)   // eye slide (1:910 x, y) toward the star
const setFrom = (L, pre, f0, keys) => { let i = L.findIndex(l => l.startsWith('#arm ' + pre + ' ')); const arm = i >= 0; if (!arm) i = L.findIndex(l => l.startsWith(pre + ' '));
  const head = (arm ? '#arm ' : '') + pre, ks = i < 0 ? [] : L[i].slice(head.length + 1).split(' ').filter(t => +t.split(':')[0] < f0);
  const line = `${head} ${ks.concat(keys.split(' ')).join(' ')}`; if (i < 0) L.push(line); else L[i] = line; };
const at = (L, pre, f) => { const l = L.find(x => x.startsWith(pre + ' ')); if (!l) return null; const k = l.slice(pre.length + 1).split(' ').map(t => { const [a, b] = t.split(':'); return [+a, parseFloat(b)]; });
  for (let i = 1; i < k.length; i++) if (f <= k[i][0]) return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * (f - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return k[k.length - 1][1]; };
for (const [r, m] of Object.entries(MOOD)) {
  const F = `${__dirname}/${r}.k`; let L = fs.readFileSync(F, 'utf8').split(/\r?\n/).filter(l => l && !/^1:1 (scaleX|scaleY|x|y) /.test(l));
  // early: when the star appears, a 2.4x push-in where his eyes go wide and slide toward it (gaze), then out for the reach
  const E = EARLY[r], ES = 2.4, ECY = 420 - ES * HEAD_Y;
  const pre = E ? (s, c, o) => `0:${o} 14:${o} 22:${s}^ 44:${s} 54:${o}v ` : () => '0:' ;
  const zoom = (E ? `0:1 ${E[2]}:1 ${E[3]}:${ES}^ ${E[4]}:${ES} ${E[5]}:1v ` : '0:1 ') + `  ${IN}:1 ${FULL}:${S}^ ${HOLD}:${S} ${OUT}:1v ${END}:1`.trim();
  const zx = (E ? `0:${O[0]} ${E[5]}:${O[0]} ` : `0:${O[0]} `) + `  ${IN}:${O[0]} ${FULL}:${CX}^ ${HOLD}:${CX} ${OUT}:${O[0]}v ${END}:${O[0]}`.trim();
  const zy = (E ? `0:${O[1]} ${E[2]}:${O[1]} ${E[3]}:${ECY}^ ${E[4]}:${ECY} ${E[5]}:${O[1]}v ` : `0:${O[1]} `) + `  ${IN}:${O[1]} ${FULL}:${CY}^ ${HOLD}:${CY} ${OUT}:${O[1]}v ${END}:${O[1]}`.trim();
  L.push(`1:1 scaleX ${zoom}`, `1:1 scaleY ${zoom}`, `1:1 x ${zx}`, `1:1 y ${zy}`);
  if (E) { const ex = at(L, '1:910 x', 14) || 0, ey = at(L, '1:910 y', 14) || -28.6;
    const keep = (pre2, f0, f1) => { const l = L.find(x => x.startsWith(pre2 + ' ')); return l ? l.slice(pre2.length + 1).split(' ').filter(t => { const f = +t.split(':')[0]; return f < f0 || f > f1; }) : []; };
    const kx = keep('1:910 x', 14, 56), ky = keep('1:910 y', 14, 56);
    const ins = (ks, add) => ks.concat(add).sort((a, b) => +a.split(':')[0] - +b.split(':')[0]).join(' ');
    const ix = L.findIndex(x => x.startsWith('1:910 x ')), iy = L.findIndex(x => x.startsWith('1:910 y '));
    const lx = '1:910 x ' + ins(kx, [`14:${+ex.toFixed(2)}`, `22:${E[0]}`, `44:${E[0]}`, `56:${+(at(L, '1:910 x', 56) || 0).toFixed(2)}`]);
    const ly = '1:910 y ' + ins(ky, [`14:${+ey.toFixed(2)}`, `22:${E[1]}`, `44:${E[1]}`, `56:${+(at(L, '1:910 y', 56) || -28.6).toFixed(2)}`]);
    if (ix >= 0) L[ix] = lx; else L.push(lx); if (iy >= 0) L[iy] = ly; else L.push(ly);
    if (E[6]) for (const [k, v] of Object.entries(E[6])) { const i = L.findIndex(x => x.startsWith(k + ' ')); const v0 = at(L, k, E[2]), v1 = at(L, k, E[5] + 4);
      const ks = i < 0 ? [] : L[i].slice(k.length + 1).split(' ').filter(tk => { const f = +tk.split(':')[0]; return f < E[2] || f > E[5] + 4; });
      const line = k + ' ' + ks.concat([`${E[2]}:${+(v0 ?? +v).toFixed(4)}`, `${E[3]}:${v}`, `${E[4]}:${v}`, `${E[5] + 4}:${+(v1 ?? +v).toFixed(4)}`]).sort((a, b) => +a.split(':')[0] - +b.split(':')[0]).join(' ');
      if (i < 0) L.push(line); else L[i] = line; } }
  // centre the body for the close-up (lean and travel ease to 0), eyes look straight at the viewer
  for (const pre of ['1:2 x', '1:2 rotation', '8:2 rotation', '8:3 rotation', '8:4 rotation']) { const v = at(L, pre, IN); if (v !== null) setFrom(L, pre, IN, `${IN}:${+v.toFixed(4)} ${FULL}:0 ${END}:0`); }
  for (const [pre, rest] of [['1:910 x', 0], ['1:910 y', -28.6]]) { const v = at(L, pre, IN); if (v !== null) setFrom(L, pre, IN, `${IN}:${+v.toFixed(3)} ${FULL}:${rest} ${END}:${rest}`); }
  for (const pre of Object.keys(m[0])) { const v0 = at(L, pre, IN), a = m[0][pre], b = m[1][pre]; setFrom(L, pre, IN, `${IN}:${v0 === null ? a : +v0.toFixed(4)} ${IN + 6}:${a} ${IN + 24}:${a} ${IN + 30}:${b} ${END}:${b}`); }
  // a slow head tilt toward the viewer while close (8:6 rest 1.5708)
  setFrom(L, '8:6 rotation', IN, `${IN}:${+(at(L, '8:6 rotation', IN) || 1.5708).toFixed(4)} ${FULL}:1.5708 ${FULL + 14}:${r === 'rank' ? 1.4708 : 1.6508} ${END}:${r === 'rank' ? 1.4708 : 1.6508}`);
  // to the viewer: a thumbs-up beside his face (chest) and a wink (rank), inside the close-up
  if (r === 'chest') { setFrom(L, 'R 8:10 rotation', 190, '200:0.62 240:0.62'); setFrom(L, 'R 8:11 rotation', 190, '200:0.15 240:0.15');   // a thumbs-up was tried: at 4x the hand can't reach the frame (dropped)
    setFrom(L, '16:3 opacity', 0, '0:0 36:0 38:1 240:1'); setFrom(L, '16:4 opacity', 0, '0:0 240:0'); }
  if (r === 'rank') { const e = L.find(x => x.startsWith('E eye ')); const W = 270; const k = e.slice(6).split(' ').map(x => x.split(':')).filter(([f]) => +f < W - 4 || +f > W + 14);
    const ev = at(L, 'E eye', W - 4); k.push([String(W - 4), String(+ev.toFixed(3))], [String(W), '0.12'], [String(W + 8), '0.12'], [String(W + 14), String(+ev.toFixed(3))]);
    L = L.filter(x => !x.startsWith('7:60 scaleY ')); L.push('7:60 scaleY ' + k.sort((a, b) => +a[0] - +b[0]).map(([f, v]) => f + ':' + v.replace(/[!^v]$/, '')).join(' ')); }
  fs.writeFileSync(F, L.join('\n') + '\n'); console.log(r, 'close-up', IN, '-', OUT);
}
