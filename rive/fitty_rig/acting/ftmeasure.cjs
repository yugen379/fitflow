// ftmeasure.cjs [scene.rml] [--before old.rml] [--min N] : measure follow-through in BUILT react-* timelines (real
// interpolators, timeline.cjs).
//  LAG    frames by which a follower trails its driver = the shift that best lines up their frame-to-frame velocities
//         (cross-correlation, -14..14 frames; '-' when the best match correlates under 0.5). Pairs: upper arm 8:10 -> forearm 8:11 (and L 8:20 -> 8:21), body root 1:2 rotation
//         -> spine 8:2 -> chest 8:3, body 1:2 x -> near shards 1:61 / far shards 1:60 (world x = body x + shard offset),
//         body 1:2 y -> shards y.
//  SETTLE after the body's last big sideways stop, does the far shard cloud swing past rest (overshoot: its offset changes sign),
//         by how much, and how many frames until it stays within 0.5 units of rest.
// Gate (--min N, with --before): every forearm and chest lag grew by >= N frames against the old build, and every far shard
// cloud that has a sideways stop swings past rest by >= 0.3 units. Spine vs root is reported only. Control: the old build
// against itself must FAIL.
const path = require('path');
const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const MIN = opt('--min') !== null ? +opt('--min') : null, BEFORE = opt('--before');
const file = args.find((a, i) => a.endsWith('.rml') && args[i - 1] !== '--before') || path.join(__dirname, '..', 'scene.rml');
const lagOf = (d, g, dur) => {
  const vd = [], vg = []; for (let f = 1; f <= dur; f++) { vd.push(d(f) - d(f - 1)); vg.push(g(f) - g(f - 1)); }
  if (vd.every(v => Math.abs(v) < 1e-9) || vg.every(v => Math.abs(v) < 1e-9)) return null;
  let best = 0, bs = -Infinity;
  for (let s = -14; s <= 14; s++) { let c = 0, na = 0, nb = 0; for (let i = 0; i < vd.length; i++) { const j = i + s; if (j < 0 || j >= vg.length) continue; c += vd[i] * vg[j]; na += vd[i] * vd[i]; nb += vg[j] * vg[j]; }
    const n = c / Math.sqrt(na * nb || 1); if (n > bs) { bs = n; best = s; } }
  return bs < 0.5 ? null : best;   // no clear match (e.g. a driver that hardly moves): not measurable
};
function measure(f0) {
  const T = require('./timeline.cjs')(f0), rows = {};
  for (const a of T.anims().filter(n => n.startsWith('react-'))) {
    const dur = T.dur(a), t = (id, p) => T.track(a, id, p);
    const zero = () => 0, plus = (A, B) => f => A(f) + B(f);
    const bx = t('1:2', 'x') || zero, by = t('1:2', 'y') || zero;
    const pairs = {
      'fore R': [t('8:10', 'rotation'), t('8:11', 'rotation')], 'fore L': [t('8:20', 'rotation'), t('8:21', 'rotation')],
      spine: [t('1:2', 'rotation'), t('8:2', 'rotation')], chest: [t('8:2', 'rotation'), t('8:3', 'rotation')],
      'near x': [bx, plus(bx, t('1:61', 'x') || zero)], 'far x': [bx, plus(bx, t('1:60', 'x') || zero)],
      'near y': [by, plus(by, t('1:61', 'y') || zero)], 'far y': [by, plus(by, t('1:60', 'y') || zero)],
    };
    const row = {};
    for (const [k, [d, g]] of Object.entries(pairs)) row[k] = d && g ? lagOf(d, g, dur) : null;
    const off = t('1:60', 'x') || zero; let stop = -1, peakV = 0;
    for (let f = 1; f <= dur; f++) peakV = Math.max(peakV, Math.abs(bx(f) - bx(f - 1)));
    for (let f = dur; f > 1; f--) if (Math.abs(bx(f) - bx(f - 1)) > 0.2 * peakV) { stop = f; break; }
    if (stop > 0 && peakV > 0.05) {
      const s0 = Math.sign(off(stop)); let over = 0, settle = null;
      for (let f = stop; f <= Math.min(dur, stop + 60); f++) { if (Math.sign(off(f)) === -s0 && Math.abs(off(f)) > Math.abs(over)) over = off(f);
        if (settle === null && f > stop && [...Array(10).keys()].every(i => f + i > dur || Math.abs(off(f + i)) < 0.5)) settle = f - stop; }
      row.overshoot = +over.toFixed(2); row.settle = settle === null ? '>60' : settle; row.stop = stop;
    }
    rows[a] = row;
  }
  return rows;
}
const now = measure(file), old = BEFORE ? measure(BEFORE) : null;
let bad = 0;
for (const [a, r] of Object.entries(now)) {
  const o = old && old[a];
  console.log(a.padEnd(15), ['fore R', 'fore L', 'spine', 'chest', 'near x', 'far x', 'near y', 'far y'].map(k => `${k} ${o ? (o[k] ?? '-') + '>' : ''}${r[k] ?? '-'}`).join(' | '),
    r.stop ? `| far-shard stop@${r.stop} overshoot ${o ? o.overshoot + '>' : ''}${r.overshoot} settled ${o ? '+' + o.settle + '>' : ''}+${r.settle}` : '| no sideways stop');
  if (MIN === null) continue;
  for (const k of ['fore R', 'fore L', 'chest']) {
    if (r[k] === null) continue;
    const grew = o ? r[k] - (o[k] ?? 0) : r[k];
    if (grew < MIN) { bad++; console.log(`  FAIL ${a} ${k}: lag ${o ? 'grew by ' : ''}${grew} < ${MIN}`); }
  }
  if (r.stop && Math.abs(r.overshoot) < 0.3) { bad++; console.log(`  FAIL ${a}: far shards stop dead after the body stops (overshoot ${r.overshoot})`); }
}
if (MIN !== null) { console.log(`ftmeasure: ${bad ? 'FAIL ' + bad : 'PASS'} (forearm/chest lag ${old ? 'grew' : ''} >= ${MIN} frames, far shards overshoot >= 0.3 then settle)`); process.exit(bad ? 1 : 0); }
