// actproof.cjs [scene.rml] (job 3, 2026-12-17): checks judge G's round-1 fix list on a BUILT scene, by forward kinematics
// (fk.cjs) and the real interpolators, for the five judged reactions. Exit 1 on any FAIL.
//  EYES   (item 1) per reaction, with the live eyes showing (EyesAt 1:910 opacity >= 0.9):
//         HAPPY  bottom lid up to half the lens (7:52 y <= 20) with the top lid open, held >= 15 frames (0.25 s)
//         WIDE   pupils out (7:56 scale >= 0.5) with the top lid fully open (7:51 y <= -25), >= 6 frames
//         BLINK  the lids meet (7:51 y >= 10 and 7:52 y <= 20) for >= 2 frames; the top lid is past half (y > 0) <= 20 frames
//         DART   in a reaction with a head turn: the pupils move (>= 2 units, both eyes the same way on screen) >= 4 frames
//                before the first head-view change
//  END    (item 2; job 5: the rest-settle rule became HOLD, see below) the last 1.5 s (frames 210-300): every 0.25 s window moves (head / wrists / chest path >= 2 px), there is a
//         nod (Head 8:5 x dips >= 4 and comes back) and an arm gesture (a wrist travels >= 40 px out and back), and the arms
//         are back at the rest pose (+-0.06 rad) by frame 300 after passing it (overshoot settle)
//  HANDS  (item 3) every frame: neither hand (palm and tip) inside the torso (within 40 px of the pelvis-neck line, between
//         them) or on the helmet (within 62 px of the face centre)
//  NOTICE (item 5) the first body response visible at phone size (head view, head 8 px, a wrist 20 px) comes <= 9 frames (0.15 s) after the
//         star starts to appear; rank looks UP (eyes and pupils move up) in that time
//  START  (item 6) at frame 30 (the judge's third sample, 0.5 s; job 4 ORDER holds the body still until ~0.2 s, eyes and head first)
//         no two reactions hold the same pose (head + wrists differ >= 12 px)
// Points are in the body frame (no camera push-in), artboard px.            node acting/actproof.cjs [scene.rml]
const path = require('path');
const file = process.argv[2] || path.join(__dirname, '..', 'scene.rml');
const K = require('./fk.cjs')(file), T = K.T;
const R5 = ['streak', 'chest', 'rank', 'badge', 'workout'];
let fails = 0, checks = 0; const ok = (c, msg) => { checks++; if (!c) { fails++; console.log('FAIL ' + msg); } return c; };
const runs = (n, pred) => { const out = []; let s = -1; for (let f = 0; f <= n; f++) { const p = pred(f); if (p && s < 0) s = f; if ((!p || f === n) && s >= 0) { out.push([s, p && f === n ? f : f - 1]); s = -1; } } return out; };
const tk = (a, id, p, d) => { const t = T.track(a, id, p); return t || (() => d); };
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2;
  return { t, d: Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)) }; };
const start = {};
// LIDS (job 4 item 3): the reactions shutter their own lid nodes (ReactLidTop/ReactLidBot 19:11-19:14), which no mood-* or other
// non-reaction animation keys, so the app's mood (Eyes layer, drawn over the Body layer) cannot overwrite a reaction's lid acting
{ const S = require('fs').readFileSync(file, 'utf8'), keyers = id => [...S.matchAll(/<LinearAnimation [^>]*name="([^"]+)"[^/>]*>([\s\S]*?)<\/LinearAnimation>/g)]
    .filter(m => m[2].includes(`objectId="${id}"`)).map(m => m[1]);
  for (const id of ['19:11', '19:12', '19:13', '19:14']) { const k = keyers(id), other = k.filter(n => !n.startsWith('react-'));
    ok(R5.every(r => k.includes('react-' + r)) && !other.length, `LIDS ${id}: keyed by ${k.length ? k.join(',') : 'nothing'} (needs all 5 reactions, no mood)`); }
  console.log('lids: reactions key 19:11-19:14; moods key', ['7:51', '7:52'].map(id => keyers(id).filter(n => n.startsWith('mood-')).length).join('/'), 'mood animations on the old lids'); }
// ORDER (job 4, judge O item 1: "the eyes move to the target first, then the head (~80-120 ms later), then the body"): per
// reaction, the first frame each group leaves its frame-0 value: EYES (reaction lids 19:11/19:12 y > 0.5, pupils 7:56 scale /
// x > 0.02 / 0.3), HEAD (8:6 rotation > 0.005, 8:5 x > 0.3), BODY (arms 8:10/8:20 rotation > 0.005, hips 1:2 x > 0.3, lean 1:2
// rotation > 0.003, spine 8:2 rotation > 0.005). Needs head - eyes >= 5 frames and body - head >= 3 frames.
// ENDS (job 4, lead: "each of the five judged reactions ends on its own pose facing the viewer"): at frame 262 the two wrists of
// every pair of reactions differ by >= 30 px in sum (no two ends share a pose).
{ const leave = (a, tr) => { let first = 999; for (const [id, p, eps] of tr) { const t = T.track(a, id, p); if (!t) continue; const v0 = t(0); for (let f = 1; f <= 120; f++) if (Math.abs(t(f) - v0) > eps) { first = Math.min(first, f); break; } } return first; };
  const EYES = [['19:11', 'y', 0.5], ['19:12', 'y', 0.5], ['7:56', 'scaleX', 0.02], ['7:56', 'x', 0.3]], HEAD = [['8:6', 'rotation', 0.005], ['8:5', 'x', 0.3]],
    BODY = [['8:10', 'rotation', 0.005], ['8:20', 'rotation', 0.005], ['1:2', 'x', 0.3], ['1:2', 'rotation', 0.003], ['8:2', 'rotation', 0.005]];
  const o = R5.map(r => { const a = 'react-' + r, e = leave(a, EYES), h = leave(a, HEAD), b = leave(a, BODY);
    ok(h - e >= 5 && b - h >= 3, `ORDER ${r}: eyes ${e}, head ${h}, body ${b} (needs head >= eyes + 5, body >= head + 3)`); return `${r} eyes ${e} head ${h} body ${b}`; });
  console.log('order (first frame leaving rest): ' + o.join(' | '));
  const W = R5.map(r => [K.point('react-' + r, 262, '8:12', 0), K.point('react-' + r, 262, '8:22', 0)]), pr = [];
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) { const d = dist(W[i][0], W[j][0]) + dist(W[i][1], W[j][1]); pr.push(`${R5[i]}/${R5[j]} ${d.toFixed(0)}`);
    ok(d >= 30, `ENDS ${R5[i]} and ${R5[j]} end on the same pose (wrists differ ${d.toFixed(0)} px at frame 262)`); }
  console.log('end poses (wrist distance at 262, px): ' + pr.join(', ')); }
for (const r of R5) {
  const a = 'react-' + r, N = 300, line = [];
  const vis = tk(a, '1:910', 'opacity', 1), lt = tk(a, '19:11', 'y', -25), lb = tk(a, '19:12', 'y', 46), pu = tk(a, '7:56', 'scaleX', 0);
  const px = tk(a, '7:56', 'x', 1), qx = tk(a, '7:66', 'x', 1), py = tk(a, '7:56', 'y', 1);
  const front = tk(a, '16:20', 'opacity', 1), star = T.track(a, '1:900', 'opacity');
  // EYES
  const happy = runs(N, f => vis(f) >= 0.9 && lb(f) <= 20 && lt(f) <= -20).filter(([s, e]) => e - s + 1 >= 15);
  const wide = runs(N, f => vis(f) >= 0.9 && pu(f) >= 0.5 && lt(f) <= -25).filter(([s, e]) => e - s + 1 >= 6);
  const shut = runs(N, f => vis(f) >= 0.9 && lt(f) >= 10 && lb(f) <= 20).filter(([s, e]) => e - s + 1 >= 2);
  const blink = shut.filter(([s, e]) => { let b = s; while (b > 0 && lt(b - 1) > 0) b--; let c = e; while (c < N && lt(c + 1) > 0) c++; return c - b <= 20; });
  ok(happy.length, `${r}: EYES no happy beat (bottom lid up >= 0.25 s with the eyes showing)`);
  ok(wide.length, `${r}: EYES no wide beat (pupils out, lids open >= 6 frames)`);
  ok(blink.length, `${r}: EYES no blink (lids meeting, <= 20 frames)`);
  const turn = (() => { for (let f = 1; f <= N; f++) if (front(f) < 0.99) return f; return -1; })();
  let dart = -1; for (let f = 0; f <= N; f++) if (Math.abs(px(f) - 1) >= 2 || Math.abs(py(f) - 1) >= 2) { dart = f; break; }
  const same = [...Array(N + 1).keys()].every(f => Math.abs((px(f) - 1) + (qx(f) - 1)) < 1e-6);
  if (turn > 0) ok(dart >= 0 && dart <= turn - 4, `${r}: EYES no dart before the head turn (dart ${dart}, turn ${turn})`);
  ok(same, `${r}: EYES pupils do not move the same way on screen`);
  line.push(`happy ${happy.map(x => x.join('-')).join(',') || '-'}`, `wide ${wide.map(x => x.join('-')).join(',') || '-'}`,
    `blink ${blink.map(x => x.join('-')).join(',') || '-'}`, `dart ${dart} turn ${turn}`);
  // FK points
  const P = []; for (let f = 0; f <= N; f++) P.push({ head: K.point(a, f, '1:910'), chest: K.point(a, f, '8:3', 25), pelvis: K.point(a, f, '8:1'), neck: K.point(a, f, '8:4'),
    wR: K.point(a, f, '8:12'), wL: K.point(a, f, '8:22'), pR: K.point(a, f, '8:12', 22), pL: K.point(a, f, '8:22', 22), tR: K.point(a, f, '8:12', 44), tL: K.point(a, f, '8:22', 44) });
  // END
  let still = [];
  for (let s = 210; s + 15 <= N; s += 5) { let m = 0; for (const k of ['head', 'wR', 'wL', 'chest']) { let l = 0; for (let f = s + 1; f <= s + 15; f++) l += dist(P[f][k], P[f - 1][k]); m = Math.max(m, l); } if (m < 2) still.push(s); }
  const hx = tk(a, '8:5', 'x', 12); let nodOk = false; for (let f = 200; f <= 290; f++) if (hx(f) <= 8) { for (let g = f; g <= N; g++) if (hx(g) >= 11.5) { nodOk = true; break; } break; }
  let gest = 0; for (const k of ['wR', 'wL']) { const o = P[200][k]; for (let f = 200; f <= 290; f++) gest = Math.max(gest, dist(P[f][k], o)); }
  const r10 = tk(a, '8:10', 'rotation', 2.6516), l20 = tk(a, '8:20', 'rotation', 3.6315);
  const atRest = Math.abs(r10(N) - 2.6516) <= 0.06 && Math.abs(l20(N) - 3.6315) <= 0.06;
  let passR = false; for (let f = 240; f < N; f++) if ((r10(f) - 2.6516) * (r10(f + 1) - 2.6516) < 0 || (l20(f) - 3.6315) * (l20(f + 1) - 3.6315) < 0) { passR = true; break; }
  ok(!still.length, `${r}: END frozen 0.25 s windows from frames ${still.join(',')}`);
  ok(nodOk, `${r}: END no nod to the viewer in the last 1.5 s`);
  ok(gest >= 40, `${r}: END no arm gesture in the last 1.5 s (wrist travel ${gest.toFixed(0)} px)`);
  // job 5 (judge G round 3: "hold the finished end poses to the clip end with a breathing settle ... No arm drop"): replaces the
  // job-3 rule (arms settle back to rest through an overshoot). HOLD = at frame N an arm is still in its gesture (>= 0.3 rad off
  // rest) and neither arm drops toward rest by more than 0.25 rad after frame 270
  const off = f => Math.max(Math.abs(r10(f) - 2.6516), Math.abs(l20(f) - 3.6315));
  let drop = 0; for (let f = 270; f <= N; f++) drop = Math.max(drop, Math.abs(r10(270) - 2.6516) - Math.abs(r10(f) - 2.6516), Math.abs(l20(270) - 3.6315) - Math.abs(l20(f) - 3.6315));
  ok(off(N) >= 0.3 && drop <= 0.25, `${r}: HOLD end pose dropped (off rest at ${N}: ${off(N).toFixed(2)} rad, drop after 270: ${drop.toFixed(2)} rad; rest at 300 ${atRest}, passes rest ${passR})`);
  line.push(`end still ${still.length} nod ${nodOk} gesture ${gest.toFixed(0)}px rest ${atRest}/${passR}`);
  // HANDS
  let worst = { torso: 99, head: 999 }, bad = [];
  for (let f = 0; f <= N; f++) for (const k of ['pR', 'pL', 'tR', 'tL']) {
    const q = P[f][k], sd = segDist(q, P[f].pelvis, P[f].neck), hd = dist(q, P[f].head);
    if (sd.t > 0 && sd.t < 1.05) worst.torso = Math.min(worst.torso, sd.d); worst.head = Math.min(worst.head, hd);
    if ((sd.t > 0 && sd.t < 1.05 && sd.d < 40) || hd < 62) bad.push(`${k}@${f}`);
  }
  ok(!bad.length, `${r}: HANDS over the torso / on the helmet at ${bad.slice(0, 6).join(' ')}${bad.length > 6 ? ' ... (' + bad.length + ')' : ''}`);
  line.push(`hands min torso ${worst.torso.toFixed(0)}px head ${worst.head.toFixed(0)}px`);
  // NOTICE
  if (star) {
    let s0 = -1; for (let f = 0; f <= N; f++) if (star(f) > 0.05) { s0 = f; break; }
    // a response VISIBLE at phone size (judge: "the star is on screen while the mascot remains completely neutral"; pupils are
    // ~1 px there, so they do not count): a head-view change, a wrist 20 px or the head 8 px away from where they were
    let resp = -1;
    if (s0 >= 0) for (let f = s0; f <= N && resp < 0; f++) if (front(f) < 0.99 || dist(P[f].head, P[s0].head) >= 8 || dist(P[f].wR, P[s0].wR) >= 20 || dist(P[f].wL, P[s0].wL) >= 20) resp = f;
    const lag = resp - s0;
    if (s0 >= 0) ok(resp >= 0 && lag <= 9, `${r}: NOTICE lag ${lag} frames after the star (star ${s0})`);    if (s0 >= 0 && r === 'rank') { const ey = tk(a, '1:910', 'y', -28.6); ok(ey(s0 + 9) <= -32 && py(s0 + 9) <= -2, `rank: NOTICE does not look up (eyes y ${ey(s0 + 9).toFixed(1)}, pupil y ${py(s0 + 9).toFixed(1)})`); }
    if (s0 >= 0) line.push(`notice star ${s0} lag ${lag}f`);
  }
  start[r] = [P[30].head, P[30].wR, P[30].wL];
  console.log(`${r.padEnd(8)} ${line.join(' | ')}`);
}
for (let i = 0; i < R5.length; i++) for (let j = i + 1; j < R5.length; j++) {
  const d = Math.max(...[0, 1, 2].map(k => dist(start[R5[i]][k], start[R5[j]][k])));
  ok(d >= 12, `START ${R5[i]} and ${R5[j]} hold the same pose at frame 30 (max point difference ${d.toFixed(1)} px)`);
}
// JOB 5 (lead 2026-12-17): ONEJUMP only streak leaves the ground (hips 1:2 y < -15 px); SQUASH the streak leap squashes and
// stretches ~12% (Squash 1:3 scaleY <= 0.89 and >= 1.11); COMPRESS every reaction compresses its body before a beat (1:3 scaleY
// <= 0.95 at some frame, not only an arm dip); LOOKUP the streak head looks up at the apex (chin 8:5 x >= 16)
{ const sum = [];
  for (const r of R5) { const a = 'react-' + r, N = T.dur(a), y = tk(a, '1:2', 'y', 0), s = tk(a, '1:3', 'scaleY', 1), ch = tk(a, '8:5', 'x', 12);
    let ymin = 0, ap = 0, smin = 1, smax = 1; for (let f = 0; f <= N; f++) { if (y(f) < ymin) { ymin = y(f); ap = f; } smin = Math.min(smin, s(f)); smax = Math.max(smax, s(f)); }
    const air = ymin < -15; sum.push(`${r} air ${air ? 'yes' : 'no'} (min y ${ymin.toFixed(0)}) squash ${smin.toFixed(3)}..${smax.toFixed(3)}${air ? ` chin@apex ${ch(ap).toFixed(1)}` : ''}`);
    ok(air === (r === 'streak'), `ONEJUMP ${r}: ${air ? 'leaves the ground' : 'no jump'} (min hip y ${ymin.toFixed(1)})`);
    ok(smin <= 0.95, `COMPRESS ${r}: no body compress (1:3 scaleY min ${smin.toFixed(3)})`);
    if (r === 'streak') { ok(smin <= 0.89 && smax >= 1.11, `SQUASH streak: ${smin.toFixed(3)}..${smax.toFixed(3)} (needs <= 0.89 and >= 1.11)`);
      ok(air && ch(ap) >= 16, `LOOKUP streak: chin ${ch(ap).toFixed(1)} at the apex ${ap} (needs >= 16)`); } }
  console.log('job 5: ' + sum.join(' | '));
  // TPOSE (judge G round 3: "delete every horizontal T-pose or A-pose reset"): an arm held straight out to the side (shoulder
  // 1.2-2.25 rad, 2.65 hangs and ~1.0 is horizontal; elbow within 0.45 of straight) for more than 10 frames in a row
  const tp = [];
  for (const r of R5) { const a = 'react-' + r, N = T.dur(a), s1 = tk(a, '8:10', 'rotation', 2.6516), e1 = tk(a, '8:11', 'rotation', 0), s2 = tk(a, '8:20', 'rotation', 3.6315), e2 = tk(a, '8:21', 'rotation', 0);
    const out = f => [[s1(f), e1(f)], [6.2832 - s2(f), -e2(f)]].some(([s, e]) => s >= 1.2 && s <= 2.25 && Math.abs(e) < 0.45);
    const long = runs(N, out).filter(([x, y]) => y - x + 1 > 10);
    tp.push(`${r} ${long.length ? long.map(([x, y]) => x + '-' + y).join(',') : 'none'}`);
    ok(!long.length, `TPOSE ${r}: arms held straight out at frames ${long.map(([x, y]) => x + '-' + y).join(',')}`); }
  console.log('straight-out arm holds > 10 frames: ' + tp.join(' | ')); }
console.log(`actproof: ${checks - fails}/${checks} checks passed${fails ? ' -- FAIL' : ''}`); process.exit(fails ? 1 : 0);
