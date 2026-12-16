// smooth.cjs [scene.rml] [--before old.rml] [--gate] (owner 2026-12-17: "making his animation like real smooth like Duolingo").
// Reads a BUILT scene and plays every react-* timeline at 60 fps through the real interpolators (timeline.cjs), then:
//  TRACK  forward kinematics of the rig chain Root 1:1 > Jump 1:2 > Squash 1:3 > Canvas > Hips > Pelvis 8:1 > Spine 8:2 > Chest 8:3
//         > Neck 8:4 > Head 8:5 > HeadArt 8:6 > EyesAt 1:910 > Eyes 1:11 > EyeL/EyeR slots, giving 4 points per frame in artboard
//         px: head (EyesAt, the face centre), both lenses, chest (anchorChest 13:20). (Camera push-in included: it is what is seen.
//         The LookAt joystick is at rest, lookX = lookY = 0, as the celebration screens leave it.)
//  JERK   max |third difference| of each point (frame-to-frame change of acceleration), px/frame^3
//  POP    a frame whose step is > 2.5x the median step of the 4 frames either side (and > 1 px): a jump, not a move
//  INBETWEEN every key-to-key change of a transform property (x, y, rotation, scale) bigger than a small threshold takes >= 5
//         frames (>= 4 in-betweens); dense baked curves (keys <= 2 frames apart, with a neighbour as close) are checked by POP instead
//  HEADS  the head-angle pictures (front 16:20 + 25 steps 18:10..18:34): angle never moves more than 2 steps (7.5 deg) in a
//         frame, every turn lasts >= 6 frames, and the front <-> s12 cross-fade lasts >= 6 frames
// --gate: exit 1 on any POP / INBETWEEN / HEADS failure.
const path = require('path'), fs = require('fs');
const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const GATE = args.includes('--gate'), BEFORE = opt('--before');
const file = args.find((a, i) => a.endsWith('.rml') && args[i - 1] !== '--before') || path.join(__dirname, '..', 'scene.rml');

function analyse(f0) {
  const S = fs.readFileSync(f0, 'utf8'), T = require('./timeline.cjs')(f0);
  // static transforms of the chain, by id or name
  const node = key => { const m = S.match(new RegExp(`<(\\w+) ([^>]*?)(?:name="${key}"|id="${key}")[^>]*>`)); if (!m) throw new Error('no ' + key);
    const a = m[2] + m[0]; const g = (k, d) => { const x = a.match(new RegExp(`\\b${k}="([-0-9.e]+)"`)); return x ? +x[1] : d; };
    return { tag: m[1], x: g('x', 0), y: g('y', 0), rotation: g('rotation', 0), scaleX: g('scaleX', 1), scaleY: g('scaleY', 1), length: g('length', 0), id: (a.match(/ id="([^"]+)"/) || [])[1] }; };
  const CHAIN = ['1:1', '1:2', '1:3', '1:4', '8:50', '8:1', '8:2', '8:3', '8:4', '8:5', '8:6', '1:910', '1:11'].map(node);
  const anchor = node('13:20'), slotL = node('EyeLSlot'), slotR = node('EyeRSlot');
  const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
  const local = (n, x, y, r, sx, sy) => { const c = Math.cos(r), s = Math.sin(r); return [c * sx, s * sx, -s * sy, c * sy, x, y]; };
  const out = {};
  for (const a of T.anims().filter(n => n.startsWith('react-'))) {
    const dur = T.dur(a), tr = {}; const get = (n, p, f) => { const k = n.id + p; if (!(k in tr)) tr[k] = n.id ? T.track(a, n.id, p) : null; return tr[k] ? tr[k](f) : n[p]; };
    const pts = { head: [], lensL: [], lensR: [], chest: [] };
    for (let f = 0; f <= dur; f++) {
      let M = [1, 0, 0, 1, 0, 0], prev = null, atChest = null;
      for (const n of CHAIN) {
        // a child Bone sits at the tip of its parent bone
        const x = n.tag === 'Bone' && prev ? prev.length : get(n, 'x', f), y = n.tag === 'Bone' ? 0 : get(n, 'y', f);
        M = mul(M, local(n, x, y, get(n, 'rotation', f), get(n, 'scaleX', f), get(n, 'scaleY', f)));
        if (n.id === '8:3') atChest = M;
        prev = n;
      }
      const P = (A, n) => { const m = mul(A, local(n, n.x, n.y, n.rotation, n.scaleX, n.scaleY)); return [m[4], m[5]]; };
      pts.head.push([M[4], M[5]]); pts.lensL.push(P(M, slotL)); pts.lensR.push(P(M, slotR)); pts.chest.push(P(atChest, anchor));
    }
    const res = { points: {}, pops: [], inb: [], heads: [] };
    for (const [k, p] of Object.entries(pts)) {
      const step = p.map((q, i) => i ? Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0);
      let jerk = 0; for (let i = 3; i < p.length; i++) jerk = Math.max(jerk, Math.hypot(...[0, 1].map(d => p[i][d] - 3 * p[i - 1][d] + 3 * p[i - 2][d] - p[i - 3][d])));
      for (let i = 1; i < step.length; i++) {
        const w = []; for (let j = i - 4; j <= i + 4; j++) if (j >= 1 && j < step.length && j !== i) w.push(step[j]);
        w.sort((u, v) => u - v); const med = w[Math.floor(w.length / 2)];
        if (step[i] > 1 && step[i] > 2.5 * med) res.pops.push(`${k}@${i} step ${step[i].toFixed(2)} vs median ${med.toFixed(2)}`);
      }
      res.points[k] = { jerk: +jerk.toFixed(3), maxStep: +Math.max(...step).toFixed(2) };
    }
    // in-betweens: transform keys
    const TH = { x: 1.5, y: 1.5, rotation: 0.03, scaleX: 0.02, scaleY: 0.02 };
    const body = S.slice(S.search(new RegExp(`<LinearAnimation [^>]*name="${a}"`)));
    const anim = body.slice(0, body.indexOf('</LinearAnimation>'));
    for (const ko of anim.matchAll(/<KeyedObject objectId="([^"]+)">([\s\S]*?)<\/KeyedObject>/g)) for (const kp of ko[2].matchAll(/<KeyedProperty property="(\w+)">([\s\S]*?)<\/KeyedProperty>/g)) {
      if (!(kp[1] in TH)) continue;
      const k = [...kp[2].matchAll(/<KeyFrameDouble ([^>]*?)\/?>/g)].map(m => [+m[1].match(/frame="(\d+)"/)[1], +m[1].match(/value="([^"]+)"/)[1], (m[1].match(/interpolationType="(\w+)"/) || [0, 'hold'])[1]]);
      for (let i = 1; i < k.length; i++) {
        const g = k[i][0] - k[i - 1][0], d = Math.abs(k[i][1] - k[i - 1][1]);
        // EASING: a move between two keys must be eased (cubic), never linear or a hold-then-jump
        if (d > TH[kp[1]] && k[i - 1][2] !== 'cubic') res.inb.push(`${ko[1]} ${kp[1]} ${k[i - 1][0]}->${k[i][0]} is ${k[i - 1][2]}, not eased`);
        const dense = g <= 2 && ((i >= 2 && k[i - 1][0] - k[i - 2][0] <= 2) || (i + 1 < k.length && k[i + 1][0] - k[i][0] <= 2));
        if (g < 5 && d > TH[kp[1]] && !dense) res.inb.push(`${ko[1]} ${kp[1]} ${k[i - 1][0]}->${k[i][0]} (${k[i - 1][1]}->${k[i][1]})`);
      }
    }
    // head angle pictures
    const front = T.track(a, '16:20', 'opacity'), stepT = [...Array(25).keys()].map(s => T.track(a, `18:${10 + s}`, 'opacity'));
    if (front && stepT.every(Boolean)) {
      const ang = []; for (let f = 0; f <= dur; f++) { let best = 12, bv = front(f); stepT.forEach((t, s) => { if (t(f) > bv + 1e-9) { bv = t(f); best = s; } }); ang.push(best); }
      let maxA = 0, at = 0; for (let f = 1; f <= dur; f++) { const d = Math.abs(ang[f] - ang[f - 1]); if (d > maxA) { maxA = d; at = f; } }
      if (maxA > 2) res.heads.push(`angle jumps ${maxA} steps at frame ${at}`);
      // turns: runs away from 12; the sweep from 12 to the held angle must take >= 6 frames
      // (a turn = from a held front (2 frames) to the first frame of the held angle: 3 frames the same; a double take sweeping
      // THROUGH the front is one sweep, checked by the angle step)
      for (let f = 2; f <= dur; f++) if (ang[f - 2] === 12 && ang[f - 1] === 12 && ang[f] !== 12) { let e = f; while (e + 2 <= dur && !(ang[e] === ang[e + 1] && ang[e] === ang[e + 2])) e++; const n = e - (f - 1); if (n < 6 && Math.abs(ang[e] - 12) > 2) res.heads.push(`turn ${f - 1}-${e} reaches ${ang[e]} in ${n} frames`); }
      // cross-fade front <-> s12: frames where the original head is between 0 and 1 (s12 is over it)
      const s12 = stepT[12]; let run = 0, runs = [];
      for (let f = 0; f <= dur + 1; f++) { const mid = f <= dur && s12(f) > 0.001 && s12(f) < 0.999; if (mid) run++; else if (run) { runs.push(run); run = 0; } }
      const short = runs.filter(n => n + 1 < 6); if (short.length) res.heads.push(`front/s12 cross-fades of ${short.map(n => n + 1).join(',')} frames (< 6)`);
      res.maxAngleStep = maxA;
    }
    out[a] = res;
  }
  return out;
}
const now = analyse(file), old = BEFORE ? analyse(BEFORE) : null;
let fails = 0;
for (const [a, r] of Object.entries(now)) {
  const o = old && old[a];
  console.log(`${a}: jerk px/f^3 ` + Object.entries(r.points).map(([k, v]) => `${k} ${o ? o.points[k].jerk + '>' : ''}${v.jerk}`).join(' ') +
    ` | pops ${o ? o.pops.length + '>' : ''}${r.pops.length} | short in-betweens ${o ? o.inb.length + '>' : ''}${r.inb.length} | head angle step ${o ? o.maxAngleStep + '>' : ''}${r.maxAngleStep} | head issues ${o ? o.heads.length + '>' : ''}${r.heads.length}`);
  for (const l of [...r.pops.slice(0, 4), ...r.inb.slice(0, 6), ...r.heads]) console.log('    ' + l);
  fails += r.pops.length + r.inb.length + r.heads.length;
}
console.log(`smooth: ${fails ? 'FAIL ' + fails + ' issues' : 'PASS (no pops, every pose change >= 4 in-betweens, head turns sweep <= 2 steps/frame over >= 6 frames, 6-frame cross-fades)'}`);
if (GATE) process.exit(fails ? 1 : 0);
