// eyeproof.cjs [scene.rml] (owner 2026-12-17: lenses "visibly bigger and brighter during reactions ... but it must fit in the eye
// socket"; and never again "one thing is smaller, one thing is bigger"). Reads the BUILT scene and samples timelines at every
// frame through the real interpolators (timeline.cjs).
// The eye a viewer sees = lens scale (7:50 / 7:60, keyed by the Body states or, when the app passes mood != 0, by the Eyes layer's
// mood) x its slot (19:4 / 19:5, the react swell) x the Ambient blink (Eyes 1:11 scaleY about the lens line). The Ambient layer
// keys 1:11 scaleY on every frame of its loop, so the blink can land on ANY frame of any state: every fit check below is done
// for every distinct blink value the Ambient loop reaches (set B), not only at blink 1.
// Per react-*:
//   A  left eye == right eye (lens x slot, scaleX and scaleY) and glow-ring slot == eye slot, at every frame
//   B  left pupil == right pupil (7:56 vs 7:66) at every frame
//   C  the eye fits the socket opening at every frame and every blink value: socketfit clearance >= 0
//   D  NO eye-size swell (owner rule, lead 2026-12-17 job 5: "REMOVE the eyefix slot swell"): the eye scale never leaves rest
//   E  rest restored: first and last frame at the rest scale 1.06; the socket group 1:910 at 1.1 and the visor clip 7:71
//      never scaled (unkeyed or 1.1)
//   F  the light acts instead: socket glow 19:1 == 19:2 at every frame and lifted >= 0.1 above its rest at some beat
// Per Body state idle / celebrate / hype (lead 2026-12-17, the blink overshoot pushed the rest lens out of the socket):
//   G  left == right at every frame, slots at rest, and C (every frame x every blink value)
// Per mood (the Eyes layer, mood != 0) x react-*:
//   H  no swell on top of the mood either (react / mood <= 1.0001) and C holds for mood x react x every blink value
//      (mood-wink is reported, not gated: a one-eye mood, unused by the app; the owner rule says both eyes match)
// Exit 1 on any failure.
const path = require('path');
const file = process.argv[2] || path.join(__dirname, '..', 'scene.rml');
const T = require('./timeline.cjs')(file);
process.env.SOCKET_SCENE = file;   // socket geometry and the Eyes pivot from the same scene
const { fit } = require('./socketfit.cjs');
const REST = 1.06, EPS = 1e-6, SLOT = 0.45;
let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  FAIL ' + msg); } };
const cache = new Map();
const clear = (side, x, y, b) => { const k = `${side}|${x.toFixed(4)}|${y.toFixed(4)}|${b}`; if (!cache.has(k)) cache.set(k, fit(+x.toFixed(4), b, side, +y.toFixed(4)).clearance); return cache.get(k); };
// B: every blink value the Ambient loop reaches (Eyes 1:11 scaleY), rounded to 0.005, plus 1
const amb = T.anims().find(n => n.startsWith('ambient')); const ab = amb && T.track(amb, '1:11', 'scaleY');
const B = [...new Set([1, ...(ab ? [...Array(T.dur(amb) + 1).keys()].map(f => Math.round(ab(f) / 0.005) * 0.005) : [])].map(v => +v.toFixed(3)))].sort((a, b) => a - b);
console.log(`blink values checked (Ambient 1:11 scaleY): ${B.length}, ${B[0]} .. ${B[B.length - 1]}`);
const worstOver = (side, x, y) => { let w = Infinity, wb = 1; for (const b of B) { const c = clear(side, x, y, b); if (c < w) { w = c; wb = b; } } return [w, wb]; };
// eye tracks of an animation: lens (own keys or `lens` override) x slot
function eyes(a, lensOverride) {
  const g = (id, p) => T.track(a, id, p), one = () => 1;
  const lens = lensOverride || { lx: g('7:50', 'scaleX'), ly: g('7:50', 'scaleY'), rx: g('7:60', 'scaleX'), ry: g('7:60', 'scaleY') };
  const s = { lx: g('19:4', 'scaleX'), ly: g('19:4', 'scaleY'), rx: g('19:5', 'scaleX'), ry: g('19:5', 'scaleY'), glx: g('19:6', 'scaleX'), gly: g('19:6', 'scaleY'), grx: g('19:7', 'scaleX'), gry: g('19:7', 'scaleY') };
  const k = t => t ? f => Math.abs(t(f)) / SLOT : one;
  return { has: !!(lens.lx || lens.rx), lens, slot: s,
    L: f => [(lens.lx || one)(f) * k(s.lx)(f), (lens.ly || lens.lx || one)(f) * k(s.ly)(f)],
    R: f => [(lens.rx || one)(f) * k(s.rx)(f), (lens.ry || lens.rx || one)(f) * k(s.ry)(f)],
    ringsMatch: f => ['x', 'y'].every(ax => Math.abs(k(s['l' + ax])(f) - k(s['gl' + ax])(f)) < EPS && Math.abs(k(s['r' + ax])(f) - k(s['gr' + ax])(f)) < EPS) };
}
function scan(a, e) {
  const dur = T.dur(a); let maxDiff = 0, ring = true, worst = Infinity, worstF = 0, worstB = 1;
  for (let f = 0; f <= dur; f++) {
    const l = e.L(f), r = e.R(f);
    maxDiff = Math.max(maxDiff, Math.abs(l[0] - r[0]), Math.abs(l[1] - r[1])); if (!e.ringsMatch(f)) ring = false;
    for (const [side, v] of [['L', l], ['R', r]]) { const [c, b] = worstOver(side, v[0], v[1]); if (c < worst) { worst = c; worstF = f; worstB = b; } }
  }
  return { dur, maxDiff, ring, worst, worstF, worstB };
}
const reacts = T.anims().filter(n => n.startsWith('react-'));
for (const a of reacts) {
  const dur = T.dur(a), get = (id, p) => T.track(a, id, p), e = eyes(a);
  const plx = get('7:56', 'scaleX'), ply = get('7:56', 'scaleY'), prx = get('7:66', 'scaleX'), pry = get('7:66', 'scaleY');
  const gl = get('19:1', 'opacity'), gr = get('19:2', 'opacity');
  if (!e.lens.lx || !e.lens.rx) { ok(false, `${a}: lens scale not keyed on both eyes`); continue; }
  const sc = scan(a, e);
  let maxPup = 0, peak = 0, peakF = 0, dirChanges = 0, lastDir = 0, glowDiff = 0, glowMax = 0;
  for (let f = 0; f <= dur; f++) {
    if (plx && prx) maxPup = Math.max(maxPup, Math.abs(plx(f) - prx(f)), Math.abs(ply(f) - pry(f))); else if (plx || prx) maxPup = Infinity;
    const v = e.L(f)[0]; if (v > peak) { peak = v; peakF = f; }
    if (f > 0) { const d = v - e.L(f - 1)[0], dir = Math.abs(d) < EPS ? 0 : Math.sign(d); if (dir && dir !== lastDir) { if (lastDir) dirChanges++; lastDir = dir; } }
    if (gl && gr) { glowDiff = Math.max(glowDiff, Math.abs(gl(f) - gr(f))); glowMax = Math.max(glowMax, gl(f)); }
  }
  const glowAtPeak = gl ? glowMax : null;
  const s1910 = [get('1:910', 'scaleX'), get('1:910', 'scaleY')], s771 = [get('7:71', 'scaleX'), get('7:71', 'scaleY')];
  const const11 = t => !t || [...Array(dur + 1).keys()].every(f => Math.abs(t(f) - 1.1) < EPS);
  const s0 = e.L(0), s1 = e.L(dur);
  console.log(`${a}: |L-R| eye ${sc.maxDiff.toFixed(6)}, rings follow ${sc.ring}, |L-R| pupil ${maxPup === Infinity ? 'one-eye' : maxPup.toFixed(6)}, peak ${peak.toFixed(4)} @${peakF}, ` +
    `min socket clearance ${sc.worst.toFixed(3)} @${sc.worstF} (blink ${sc.worstB}), direction changes ${dirChanges}, start ${s0[0].toFixed(4)} end ${s1[0].toFixed(4)}, glow ${gl ? gl(0) + '->' + glowAtPeak.toFixed(3) : 'unkeyed'}`);
  ok(sc.maxDiff < EPS && sc.ring, `${a}: A eyes differ by ${sc.maxDiff} (rings follow ${sc.ring})`);
  ok(maxPup < EPS, `${a}: B pupils differ by ${maxPup}`);
  ok(sc.worst >= 0, `${a}: C eye leaves the socket by ${(-sc.worst).toFixed(3)} at frame ${sc.worstF} (blink ${sc.worstB})`);
  ok(dirChanges === 0 && peak <= REST + 1e-4 && [e.slot.lx, e.slot.ly, e.slot.rx, e.slot.ry].every(t => !t || [...Array(dur + 1).keys()].every(f => Math.abs(Math.abs(t(f)) - SLOT) < EPS)), `${a}: D eye size swells (direction changes ${dirChanges}, peak ${peak})`);
  ok([s0, s1].every(v => Math.abs(v[0] - REST) < 1e-4 && Math.abs(v[1] - REST) < 1e-4), `${a}: E rest not restored (${s0}, ${s1})`);
  ok(s1910.every(const11) && s771.every(const11), `${a}: E socket group / visor clip scale moves`);
  ok(gl && gr && glowDiff < EPS && glowAtPeak > gl(0) + 0.1, `${a}: F glow not lifted symmetrically`);
}
// G: the Body states
for (const a of ['idle', 'celebrate', 'hype'].filter(n => T.anims().includes(n))) {
  const e = eyes(a), sc = scan(a, e);
  const slotRest = ['19:4', '19:5', '19:6', '19:7'].every(id => ['scaleX', 'scaleY'].every(p => { const t = T.track(a, id, p); return t && Math.abs(Math.abs(t(0)) - SLOT) < EPS; }));
  console.log(`${a}: |L-R| eye ${sc.maxDiff.toFixed(6)}, rings follow ${sc.ring}, slots at rest ${slotRest}, min socket clearance ${sc.worst.toFixed(3)} @${sc.worstF} (blink ${sc.worstB})`);
  ok(sc.maxDiff < EPS && sc.ring, `${a}: G eyes differ by ${sc.maxDiff.toFixed(4)} at some frame`);
  ok(slotRest, `${a}: G eye slots not keyed to rest`);
  ok(sc.worst >= 0, `${a}: G eye leaves the socket by ${(-sc.worst).toFixed(3)} at frame ${sc.worstF} (blink ${sc.worstB})`);
}
// H: moods x reactions (the app's streak-win / summary screens pass mood != 0 while a reaction plays)
for (const m of T.anims().filter(n => n.startsWith('mood-'))) {
  const g = (id, p) => T.track(m, id, p); const lens = { lx: g('7:50', 'scaleX'), ly: g('7:50', 'scaleY'), rx: g('7:60', 'scaleX'), ry: g('7:60', 'scaleY') };
  if (!lens.lx) continue;
  const md = T.dur(m), wink = m === 'mood-wink';
  let worst = Infinity, where = '', minLift = Infinity, liftAt = '';
  for (const a of reacts) {
    for (let mf = 0; mf <= md; mf += Math.max(1, md)) {   // mood frame 0 and its last frame
      const at = f => mf, lo = { lx: f => lens.lx(at(f)), ly: f => (lens.ly || lens.lx)(at(f)), rx: f => lens.rx(at(f)), ry: f => (lens.ry || lens.rx)(at(f)) };
      const e = eyes(a, lo), sc = scan(a, e); if (sc.worst < worst) { worst = sc.worst; where = `${a} @${sc.worstF} blink ${sc.worstB}`; }
      let pk = 0; for (let f = 0; f <= T.dur(a); f++) pk = Math.max(pk, e.L(f)[0] / lo.lx(f)); if (pk < minLift) { minLift = pk; liftAt = a; }
    }
  }
  console.log(`${m}${wink ? ' (one-eye mood, reported only)' : ''}: react on top of the mood x${minLift.toFixed(4)} (lowest: ${liftAt}), min socket clearance ${worst.toFixed(3)} (${where})`);
  if (wink) continue;
  ok(minLift <= 1.0001, `${m}: H eye swells on top of the mood (x${minLift.toFixed(4)} in ${liftAt})`);
  ok(worst >= 0, `${m}: H mood x swell leaves the socket by ${(-worst).toFixed(3)} (${where})`);
}
console.log(`eyeproof: ${checks - fails}/${checks} checks passed${fails ? ' -- FAIL' : ''}`);
process.exit(fails ? 1 : 0);
