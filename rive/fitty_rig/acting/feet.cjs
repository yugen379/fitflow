// Legs that visibly BEND in every reaction (owner, 2026-12-16: "I need to see his leg bending").
// Fitty is drawn from the front, so a knee bending forward cannot be made by rotating the straight
// leg pictures (that bows the knees sideways). Instead:
//   * nearly straight (shortening < BENT): the straight legs, foreshortened by exact scaleX, with the
//     foot target exactly at the shin end (no gap, no sideways bend)
//   * bent (crouch, take-off push, tuck in the air, landing): the owner's knee-forward drawing
//     (1:70 / 1:71), scaled to the leg's current hip-to-sole length, kneecaps toward the viewer
//   The two swap in 2 frames at the moment both have the same length, so nothing pops.
// Robots do not stretch: the body squash/stretch keys (1:3 scaleX/scaleY) are removed.
// Crouches are made deeper (CROUCH x) so the bend reads; the hand-written height keys are kept as
// a "#base" comment line so re-running this is safe.
// Usage: node acting/feet.cjs <reaction>
const fs = require('fs');
const r = process.argv[2];
const file = `${__dirname}/${r}.k`;
const DROP = /^(1:11 y|8:30|8:31|8:40|8:41|8:51|8:52|8:32|8:42|1:70|1:71|1:7[2-9]|1:2[0-4][0-9]|1:3[0-4][0-9]) |^1:3 scale[XY] |^1:2 y /;
const all = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
let base = all.find(l => l.startsWith('#base 1:2 y '));
if (!base) { const y = all.find(l => l.startsWith('1:2 y ')); if (!y) throw new Error('no 1:2 y in ' + r); base = '#base ' + y; }
const lines = all.filter(l => !DROP.test(l) && !l.startsWith('#base '));
// D (owner 2026-12-16): the bend must show BEFORE the jump, not in the air: deeper dip, legs nearly straight in the air
const SEQ = (process.env.MODE || '') === 'seq';
const CROUCH = SEQ ? 3.8 : 2.6;      // crouches go this much deeper than the hand-written keys
const TUCK = SEQ ? { R: 0.12, L: 0.12 } : { R: 0.5, L: 0.5 };   // feet rise by this share of the jump height
let keys = base.split(' ').slice(3).map(t => { const [f, v] = t.split(':'); const s = /[!^v]$/.test(v) ? v.slice(-1) : ''; const y = parseFloat(v); return { f: +f, y: y > 0 ? y * CROUCH : y, s }; });
// VERSION D jumps like a person (owner 2026-12-16: "like when they squat and jump"): no held squat before a
// take-off. Each jump starts from standing, dips in DIP frames and springs straight up out of the bottom.
const DIP = 16;
if ((process.env.MODE || '') === 'seq') {
  for (let i = 0; i + 1 < keys.length; i++) {
    if (!(keys[i].y > 0 && keys[i + 1].y < -15)) continue;
    const fb = keys[i].f, fs = Math.max(16, fb - DIP);
    let j = i - 1; while (j >= 0 && (keys[j].f > fs || keys[j].y > 2)) j--;   // the slow sink and any held crouch
    keys.splice(j + 1, i - j - 1, { f: fs, y: 0, s: '' });
    i = j + 2;
    // push-off: the legs straighten over PUSH frames, speeding up (feet still on the ground), and only
    // then leave it; before this the whole deep bend straightened in about one frame (a visible snap)
    const PUSH = 5;
    if (keys[i + 1] && keys[i + 1].f > fb + PUSH + 3) { keys[i].s = 'v'; keys.splice(i + 1, 0, { f: fb + PUSH, y: 0, s: '^' }); i++; }
  }
  keys = keys.filter((k, j) => j === 0 || k.f > keys[j - 1].f);
}
// Every landing from a real jump gets a visible knee bend: the hips sink LAND px over 5 frames
// after touch-down and rise back over the next ABSORB frames (small rebound hops in between are dropped).
// D (owner 2026-12-16, phone: "he jumps after he lands ... make his landing slower, I want to see it clearly"):
// one clear jump, a soft landing (he slows into the ground instead of accelerating), a deeper bend over LANDF
// frames and a slow rise; any hop that would start inside that window is dropped.
const LAND = SEQ ? 56 : 42, ABSORB = SEQ ? 40 : 24, LANDF = SEQ ? 9 : 5;
// D (owner 2026-12-16: "make him jump higher, like real height"): every real jump becomes a ballistic arc
// (fast up, slow at the top, fast down) JUMPH px high (~a quarter of his ~470 px height) and JUMPT frames in
// the air. The extra air time comes out of the landing window (it lands later, the rise ends at most d-10
// frames later), so the rest of the reaction keeps its timing.
const JUMPH = +(process.env.JUMPH || 130), JUMPT = +(process.env.JUMPT || 34);
const BALL = [], ABS_AT = new Map();
if (SEQ) for (let i = 0; i + 1 < keys.length; i++) {
  if (!(keys[i].y >= 0 && keys[i + 1].y < -15)) continue;
  let j = i + 1; while (j < keys.length && keys[j].y < 0) j++;
  if (j >= keys.length) break;
  const ft = keys[i].f, oldT = keys[j].f - ft, d = Math.max(0, Math.min(30, JUMPT - oldT)), T = oldT + d;
  const H = JUMPH * Math.min(1, (T / JUMPT) ** 2), c = keys[j].f + d;
  BALL.push({ ft, T, H });
  ABS_AT.set(c, ABSORB - Math.min(d, 10));
  const land = { ...keys[j], f: c };
  keys = keys.slice(0, i + 1).concat([{ f: ft + Math.round(T / 2), y: -H, s: '' }, land], keys.slice(j + 1).filter(k => k.f > c));
  break;   // one real jump per reaction; later hops fall inside its landing and are dropped there
}
if (SEQ) for (const k of keys) if (k.s === 'v' && k.y < -15) k.s = '';
for (let i = 1; i < keys.length; i++) {
  if (!(keys[i - 1].y < -15 && keys[i].y >= 0)) continue;
  const c = keys[i].f, AB = ABS_AT.get(c) || ABSORB;
  // ballistic landings keep falling into the bend (fast, then slowing); the rest settle in softly
  keys[i] = { f: c, y: Math.max(keys[i].y * 0.4, 6), s: ABS_AT.has(c) ? '^' : '' };
  keys = keys.filter(k => !(k.f > c && k.f < c + LANDF + AB + (SEQ ? 20 : 0)));
  keys.push({ f: Math.min(239, c + LANDF), y: LAND, s: '' }, { f: Math.min(239, c + LANDF + 8), y: LAND * 0.85, s: '' }, { f: Math.min(239, c + LANDF + AB), y: 0, s: '' });
  keys.sort((a, b) => a.f - b.f); keys = keys.filter((k, j) => j === 0 || k.f !== keys[j - 1].f);
}
// D: a crouch that neither follows a landing nor leads into a jump is left over from a hop the landing rule
// dropped (workout 111->112 went 0 -> 26 px in one frame); remove it
if ((process.env.MODE || '') === 'seq') {
  for (let i = 1; i < keys.length; i++) {
    if (!(keys[i].y > 2 && keys[i - 1].y <= 2 && keys[i - 1].y >= -15)) continue;
    let j = i; while (j + 1 < keys.length && keys[j + 1].y > 2) j++;
    const next = keys[j + 1], after = keys[j + 2];
    // leads into a jump: straight into the air, or through the push-off key (y 0, then air within 10 frames)
    if (next && (next.y < -15 || (after && after.y < -15 && (after.f - next.f <= 10 || BALL.some(b => b.ft === next.f))))) { i = j; continue; }
    keys.splice(i, j - i + 1); i--;
  }
}

const THIGH = [13.08, 97.98], SHIN = [6.64, 81.33];   // right leg at rest, Jump space (left mirrored)
const HIP = { R: [235, 227], L: [185, 227] };
const KT = 0.62, KS = 0.38;
// MODE (env): "drawn" = version B, the owner's bend drawings; "mesh" = version A, one picture squashed smoothly
const MODE = process.env.MODE || 'drawn';
const LEN = 226, TUCKH = 439 * 0.4, BENT = MODE === 'mesh' ? 70 : 30;
const fx = (v, d = 4) => (+v).toFixed(d).replace(/\.?0+$/, '') || '0';
const shorten = (y, side) => (y > 0 ? y : TUCK[side] * -y);
const sT = (y, sd) => 1 - (KT * Math.min(shorten(y, sd), BENT)) / THIGH[1];
const sS = (y, sd) => 1 - (KS * Math.min(shorten(y, sd), BENT)) / SHIN[1];
const track = (id, prop, fn) => `${id} ${prop} ` + keys.map(k => `${k.f}:${fn(k.y)}${k.s}`).join(' ');
// D: the height is baked every frame from this eased curve and the legs read the same curve, so the feet
// stay exactly on the floor (a key's mark shapes the segment after it: ^ snaps out, v falls, plain eases)
const EASE = { '': t => t * t * (3 - 2 * t), '!': t => t * t * (3 - 2 * t), '^': t => 1 - (1 - t) ** 3, v: t => t * t };
const yAt = f => { for (const b of BALL) if (f > b.ft && f < b.ft + b.T) { const u = (f - b.ft) / b.T; return -b.H * 4 * u * (1 - u); }
  for (let i = 1; i < keys.length; i++) if (f <= keys[i].f) { const a = keys[i - 1], b = keys[i], t = (f - a.f) / (b.f - a.f);
  return a.y + (b.y - a.y) * (MODE === 'seq' ? EASE[a.s](t) : t); } return keys[keys.length - 1].y; };
const ser = m => [...m].sort((p, q) => p[0] - q[0]).map(([f, v]) => `${f}:${v}`).join(' ');

const out = ['#base ' + base.slice(6).replace(/^#base /, ''), MODE === 'seq'
  ? '1:2 y ' + Array.from({ length: 241 }, (_, f) => `${f}:${fx(yAt(f), 2)}`).join(' ')
  : track('1:2', 'y', y => fx(y, 2))];
// VERSION C turn amount: 0 standing, 1 fully turned; follows the bend (closed so it does not flicker)
const TURN = (() => {
  const R = 8, close = a0 => { const z = Array(R).fill(0), a = z.concat(a0, z);
    const g = a.map((_, i) => Math.max(...a.slice(Math.max(0, i - R), i + R + 1)));
    const c = g.map((_, i) => Math.min(...g.slice(Math.max(0, i - R), i + R + 1))); return c.slice(R, R + a0.length); };
  const raw = close(Array.from({ length: 241 }, (_, f) => Math.max(shorten(yAt(f), 'R'), shorten(yAt(f), 'L'))));
  // soften: average over 9 frames so the turn eases in and out
  const sh = raw.map((_, i) => { let a = 0, n = 0; for (let j = i - 4; j <= i + 4; j++) if (j >= 0 && j <= 240) { a += raw[j]; n++; } return a / n; });
  const t = sh.map(x => { const u = Math.min(1, Math.max(0, (x - 4) / 26)); return u * u * (3 - 2 * u); });
  return { sh, t, NARROW: +(process.env.NARROW || 0.14), FOOT: +(process.env.FOOT || 6), EYE: +(process.env.EYE || 7) };
})();
if (MODE === 'turn') {
  const at = fn => { const k = []; for (let f = 0; f <= 240; f += 2) k.push(`${f}:${fx(fn(f), 4)}`); return k.join(' '); };
  out.push(`1:3 scaleX ${at(f => 1 - TURN.NARROW * TURN.t[f])}`);
  out.push(`1:11 y ${at(f => -TURN.EYE * TURN.t[f])}`);
}
for (const side of ['R', 'L']) {
  const m = side === 'R' ? 1 : -1;
  const [thigh, shin, tgt, foot, bent] = side === 'R' ? ['8:30', '8:31', '8:51', '8:32', '1:70'] : ['8:40', '8:41', '8:52', '8:42', '1:71'];
  if (MODE === 'turn') {
    // VERSION C (3/4 turn): the straight leg pictures, never switched, never scaled. The body turns a
    // little to the side as he bends (Squash narrows = foreshortening, eyes slide toward the turn) and
    // both IK legs bend the SAME way (the build flips IK L), so each knee folds like a side-on jump.
    const sh = TURN.sh, k = [];
    for (let f = 0; f <= 240; f += 2) {
      const sx = 1 - TURN.NARROW * TURN.t[f], s = Math.min(sh[f] * (side === 'R' ? 1 : 1), 95);
      const ex = 210 + (HIP[side][0] + m * (THIGH[0] + SHIN[0]) + m * 0.9 - 210) * sx + TURN.FOOT * TURN.t[f];
      const ey = HIP[side][1] + THIGH[1] + SHIN[1] - 1.1 - s;
      k.push([f, fx(ex, 2), fx(ey, 2)]);
    }
    out.push(`${tgt} x ` + k.map(([f, x]) => `${f}:${x}`).join(' '), `${tgt} y ` + k.map(([f, , y]) => `${f}:${y}`).join(' '));
    continue;
  }
  out.push(track(thigh, 'scaleX', y => fx(sT(y, side))));
  out.push(track(shin, 'scaleX', y => fx(sS(y, side) / sT(y, side))));   // the shin inherits the thigh's scale
  out.push(track(tgt, 'x', y => fx(HIP[side][0] + m * (sT(y, side) * THIGH[0] + sS(y, side) * SHIN[0]) + m * 0.9, 2)));
  out.push(track(tgt, 'y', y => fx(HIP[side][1] + sT(y, side) * THIGH[1] + sS(y, side) * SHIN[1] - 1.1, 2)));
  if (MODE === 'seq') {
    // VERSION D (owner 2026-12-16: "smooth like a video, like Duolingo"): 49 knee-forward steps (RIFE
    // in-betweens of the owner's 25/50/75% drawings, art/legseq). The bend picks the step; the next step
    // fades in on top by the remaining fraction, so consecutive frames never jump. Straight..25% is the
    // first step at its own length (scaleY), so standing and the start of the dip are one picture.
    // The build hides the rig's own legs for D and shows step 0 at rest (scene defaults).
    // KH: stored heights (px) of the key drawings, spread evenly over steps 0..48 (tools/leg_seq.cjs);
    // the step shown is the one whose leg length at scale K matches the hip-to-sole length right now
    const K = 0.461, FULL = 232, KH = (process.env.KH || '510,488,464,441,418,396,384').split(',').map(Number), SEG = 48 / (KH.length - 1);
    const hOf = i => { const j = Math.min(KH.length - 2, Math.floor(i / SEG)); return KH[j] + (KH[j + 1] - KH[j]) * (i - j * SEG) / SEG; };
    const idxOf = x => { const want = (FULL - x) / K; if (want >= KH[0]) return 0; if (want <= KH[KH.length - 1]) return 48;
      let lo = 0, hi = 48; for (let n = 0; n < 30; n++) { const mid = (lo + hi) / 2; if (hOf(mid) > want) lo = mid; else hi = mid; } return (lo + hi) / 2; };
    const base = side === 'R' ? 200 : 300, op = Array.from({ length: 49 }, () => Array(241).fill(0)), sy = [];
    // the leg follows the exact baked height: straight at take-off and touch-down, no closing filter
    const raw = Array.from({ length: 241 }, (_, f) => shorten(yAt(f), side));
    const SH = raw.map((v, f) => (raw[Math.max(0, f - 1)] + 2 * v + raw[Math.min(240, f + 1)]) / 4);
    for (let f = 0; f <= 240; f++) {
      const x = SH[f], ix = idxOf(x), i = Math.min(47, Math.floor(ix)), fr = ix - i;
      if (ix >= 48) op[48][f] = 1; else { op[i][f] = 1; op[i + 1][f] = +fr.toFixed(3); }
      sy.push(Math.min(K * 1.12, Math.max(K * 0.9, (FULL - x) / hOf(ix))));
    }
    const bake = (arr, st = 1) => { const k = []; for (let f = 0; f <= 240; f += st) k.push([f, +fx(arr[f], 3)]);
      if (k[k.length - 1][0] !== 240) k.push([240, +fx(arr[240], 3)]);
      return k.filter((p, j) => j === 0 || j === k.length - 1 || !(p[1] === k[j - 1][1] && p[1] === k[j + 1][1])).map(([f, v]) => `${f}:${v}`).join(' '); };
    for (let n = 0; n <= 48; n++) if (n === 0 || op[n].some(v => v > 0)) out.push(`1:${base + n} opacity ${bake(op[n])}`);
    out.push(`1:${base} scaleY ${bake(sy, 2)}`);
    for (let n = 1; n <= 48; n++) if (op[n].some(v => v > 0)) out.push(`1:${base + n} scaleY ${bake(sy, 2)}`);
    continue;
  }
  if (MODE === 'mesh') {
    // VERSION A (mesh bend): one leg picture, never switched. The skinned thigh and shin meshes shorten
    // (the knee coming at the viewer) and the thigh swells a little at the knee, continuously.
    out.push(track(thigh, 'scaleY', y => fx(1 + 0.6 * (1 - sT(y, side)))));
    out.push(track(shin, 'scaleY', y => fx((1 + 0.3 * (1 - sS(y, side))) / (1 + 0.6 * (1 - sT(y, side))))));
    continue;
  }
  // DRAWN BEND (owner's 4-pose sheet, 2026-12-16): as the leg shortens, the leg steps through the drawings
  // rig straight -> b1 straight -> b2 25% -> b3 50% -> b4 75%, like hand-drawn animation. Each next drawing
  // fades in UNDER the current one before the current one fades out, so no frame is see-through or flips.
  // Each drawing is also stretched a few % to the leg's exact current length, so the foot stays planted.
  const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  // "closing" (grow then shrink by R frames) fills short dips: when the body passes the floor line at
  // take-off the leg stays bent instead of flashing straight for a few frames
  // padded with zeros (standing) at both ends, so the edges of the timeline are not treated as bent
  const R = 7, close = a0 => { const z = Array(R).fill(0), a = z.concat(a0, z);
    const g = a.map((_, i) => Math.max(...a.slice(Math.max(0, i - R), i + R + 1)));
    const c = g.map((_, i) => Math.min(...g.slice(Math.max(0, i - R), i + R + 1))); return c.slice(R, R + a0.length); };
  const sh = close(Array.from({ length: 241 }, (_, f) => shorten(yAt(f), side)));
  const sd = side === 'R' ? 'r' : 'l';
  const ids = side === 'R' ? ['1:72', '1:73', '1:74', '1:75'] : ['1:76', '1:77', '1:78', '1:79'];   // b1..b4
  const H = [503, 459, 419, 394], K = 0.461, FULL = 232;   // drawing heights (stored px) and display scale
  const C = [0, 4, FULL - H[1] * K, FULL - H[2] * K, FULL - H[3] * K];   // shortening at which each stage is exact
  const op = [[], [], [], [], []];   // stage 0 = the rig's own straight leg, 1..4 = b1..b4
  // one drawing at a time (the nearest to the current bend, with a little hysteresis so it never
  // flickers between two), like hand-drawn animation; a change of drawing gets one half-way frame
  const stage = []; let cur = 0;
  for (let f = 0; f <= 240; f++) {
    let best = cur; for (let i = 0; i < 5; i++) if (Math.abs(sh[f] - C[i]) < Math.abs(sh[f] - C[best]) - 1.5) best = i;
    // the state machine blends idle into the reaction over its first 250 ms (15 frames): opacity keyed
    // there would be half-mixed with idle's, so the drawings only take over after it
    cur = f === 240 || f < 16 ? 0 : best; stage.push(cur);
  }
  for (let f = 0; f <= 240; f++) { for (let j = 0; j < 5; j++) op[j].push(stage[f] === j ? 1 : 0); }
  for (let f = 1; f <= 240; f++) { const a = stage[f - 1], b = stage[f]; if (a === b) continue;
    // 3-frame hand-over; the drawing underneath is always solid, so no frame is see-through
    const fade = [0.75, 0.45, 0.15];
    for (let d = 0; d < 3 && f + d <= 239; d++) {
      if (stage[f + d] !== b) break;
      if (b > a) op[a][f + d] = fade[d];                       // more bent: new one underneath, old one fades off
      else { op[b][f + d] = 1 - fade[d]; op[a][f + d] = 1; }   // straightening: new one fades in on top
    }
  }
  const bake = (arr, st = 1) => { const k = []; for (let f = 0; f <= 240; f += st) k.push([f, +fx(arr[f], 3)]);
    return k.filter((p, i) => i === 0 || i === k.length - 1 || !(p[1] === k[i - 1][1] && p[1] === k[i + 1][1])).map(([f, v]) => `${f}:${v}`).join(' '); };
  for (const id of [thigh, tgt]) out.push(`${id} opacity ${bake(op[0])}`);
  for (let j = 0; j < 4; j++) {
    out.push(`${ids[j]} opacity ${bake(op[j + 1])}`);
    const sy = sh.map(x => Math.min(K * 1.08, Math.max(K * 0.9, (FULL - x) / H[j])));
    out.push(`${ids[j]} scaleY ${bake(sy, 4)}`);
  }
}
fs.writeFileSync(file, lines.concat(out).join('\n') + '\n');
console.log(r, 'legs keyed at', keys.length, 'frames');
