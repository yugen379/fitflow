// eyeproof.cjs [scene.rml] (owner 2026-12-17: lenses "visibly bigger and brighter during reactions ... but it must fit in the eye
// socket"; and never again "one thing is smaller, one thing is bigger"). Reads the BUILT scene and samples every react-*
// timeline at every frame through the real interpolators (timeline.cjs). Per reaction it asserts:
//   A  left lens == right lens (7:50 vs 7:60, scaleX and scaleY) at every frame
//   B  left pupil == right pupil (7:56 vs 7:66) at every frame
//   C  the lens fits the socket opening at every frame: socketfit clearance >= 0 for the sampled scaleX/scaleY
//   D  ONE smooth swell: the lens scale rises once and falls once (no jitter), peak above rest
//   E  rest restored: first and last frame at the rest scale 1.06; the socket group 1:910 at 1.1 and the visor clip 7:71
//      never scaled (unkeyed or 1.1)
//   F  brighter at the peak: socket glow 19:1 == 19:2 at every frame and above its rest while the lens is swollen
// Exit 1 on any failure.
const path = require('path');
const file = process.argv[2] || path.join(__dirname, '..', 'scene.rml');
const T = require('./timeline.cjs')(file);
const { fit } = require('./socketfit.cjs');
const REST = 1.06, EPS = 1e-6;
let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  FAIL ' + msg); } };
for (const a of T.anims().filter(n => n.startsWith('react-'))) {
  const dur = T.dur(a), get = (id, p) => T.track(a, id, p);
  const lx = get('7:50', 'scaleX'), ly = get('7:50', 'scaleY'), rx = get('7:60', 'scaleX'), ry = get('7:60', 'scaleY');
  const plx = get('7:56', 'scaleX'), ply = get('7:56', 'scaleY'), prx = get('7:66', 'scaleX'), pry = get('7:66', 'scaleY');
  const gl = get('19:1', 'opacity'), gr = get('19:2', 'opacity');
  if (!lx || !ly || !rx || !ry) { ok(false, `${a}: lens scale not keyed on both eyes`); continue; }
  let maxDiff = 0, maxPup = 0, worst = Infinity, worstF = 0, peak = 0, peakF = 0, dirChanges = 0, lastDir = 0, glowDiff = 0, glowAtPeak = null;
  for (let f = 0; f <= dur; f++) {
    maxDiff = Math.max(maxDiff, Math.abs(lx(f) - rx(f)), Math.abs(ly(f) - ry(f)));
    if (plx && prx) maxPup = Math.max(maxPup, Math.abs(plx(f) - prx(f)), Math.abs(ply(f) - pry(f)));
    else if (plx || prx) maxPup = Infinity;
    for (const side of ['L', 'R']) { const c = fit(side === 'L' ? lx(f) : rx(f), 1, side, side === 'L' ? ly(f) : ry(f)).clearance; if (c < worst) { worst = c; worstF = f; } }
    if (lx(f) > peak) { peak = lx(f); peakF = f; }
    if (f > 0) { const d = lx(f) - lx(f - 1), dir = Math.abs(d) < EPS ? 0 : Math.sign(d); if (dir && dir !== lastDir) { if (lastDir) dirChanges++; lastDir = dir; } }
    if (gl && gr) glowDiff = Math.max(glowDiff, Math.abs(gl(f) - gr(f)));
  }
  if (gl) glowAtPeak = gl(peakF);
  const s1910 = [get('1:910', 'scaleX'), get('1:910', 'scaleY')], s771 = [get('7:71', 'scaleX'), get('7:71', 'scaleY')];
  const const11 = t => !t || [...Array(dur + 1).keys()].every(f => Math.abs(t(f) - 1.1) < EPS);
  console.log(`${a}: |L-R| lens ${maxDiff.toFixed(6)}, |L-R| pupil ${maxPup === Infinity ? 'one-eye' : maxPup.toFixed(6)}, peak ${peak.toFixed(4)} @${peakF}, ` +
    `min socket clearance ${worst.toFixed(3)} @${worstF}, direction changes ${dirChanges}, start ${lx(0)} end ${lx(dur)}, glow ${gl ? gl(0) + '->' + glowAtPeak.toFixed(3) : 'unkeyed'}`);
  ok(maxDiff < EPS, `${a}: A lenses differ by ${maxDiff}`);
  ok(maxPup < EPS, `${a}: B pupils differ by ${maxPup}`);
  ok(worst >= 0, `${a}: C lens leaves the socket by ${(-worst).toFixed(3)} at frame ${worstF}`);
  ok(dirChanges === 1 && peak > REST + 0.01, `${a}: D not one swell (direction changes ${dirChanges}, peak ${peak})`);
  ok(Math.abs(lx(0) - REST) < EPS && Math.abs(lx(dur) - REST) < EPS && Math.abs(ly(0) - REST) < EPS && Math.abs(ly(dur) - REST) < EPS, `${a}: E rest not restored (${lx(0)}, ${lx(dur)})`);
  ok(s1910.every(const11) && s771.every(const11), `${a}: E socket group / visor clip scale moves`);
  ok(gl && gr && glowDiff < EPS && glowAtPeak > gl(0) + 0.1, `${a}: F glow not lifted symmetrically`);
}
console.log(`eyeproof: ${checks - fails}/${checks} checks passed${fails ? ' -- FAIL' : ''}`);
process.exit(fails ? 1 : 0);
