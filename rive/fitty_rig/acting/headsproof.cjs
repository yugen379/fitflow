// headsproof.cjs [acting dir] [scene.rml] (2026-12-17): checks the head-turn keys heads.cjs wrote into acting/<r>.k, for any view
// table (the 25-step set, or sparse ~15-deg art with neighbour cross-fades). Per reaction, at every frame:
//   cover  something opaque is always there (the original head 16:20 or a view at opacity 1): never a see-through frame
//   two    at most two views show at once, and when two show, the one drawn first is at opacity 1
//   step   the angle he faces (opacity-weighted between two views) moves <= 2 steps (7.5 deg) a frame
// Exit 1 on any failure.
const fs = require('fs'), path = require('path');
const dir = process.argv[2] || __dirname, scene = fs.readFileSync(process.argv[3] || path.join(dir, '..', 'scene.rml'), 'utf8');
const views = [...scene.matchAll(/<Image [^>]*name="head_(s(\d\d)|y([-+]\d+)_p([-+]\d+))" id="([^"]+)"/g)]
  .map(m => ({ id: m[5], yaw: m[2] !== undefined ? +m[2] - 12 : +m[3] / 3.75, pitch: m[2] !== undefined ? 0 : +m[4], draw: m.index }));
let fails = 0;
for (const r of ['streak', 'badge', 'rank', 'chest', 'workout', 'streak2', 'badge2', 'chest2', 'rank2', 'workout2']) {
  const lines = fs.readFileSync(path.join(dir, `${r}.k`), 'utf8').split(/\r?\n/);
  const track = id => { const l = lines.find(x => x.startsWith(`${id} opacity `)); if (!l) return () => 0;
    const k = l.split(' ').slice(2).map(t => t.split(':').map(Number));
    return f => { if (f <= k[0][0]) return k[0][1]; for (let i = 1; i < k.length; i++) if (k[i][0] >= f) { const [f0, v0] = k[i - 1], [f1, v1] = k[i]; return f1 === f0 ? v1 : v0 + (v1 - v0) * (f - f0) / (f1 - f0); } return k[k.length - 1][1]; }; };
  const orig = track('16:20'), T = views.map(v => ({ v, o: track(v.id) }));
  let bad = [], maxStep = 0, at = 0, prevYaw = null, maxShown = 0;
  for (let f = 0; f <= 300; f++) {
    const on = T.filter(x => x.o(f) > 0.001).sort((a, b) => a.v.draw - b.v.draw);
    maxShown = Math.max(maxShown, on.length);
    if (Math.max(orig(f), ...on.map(x => x.o(f))) < 0.999) bad.push(`see-through @${f}`);
    if (on.length > 2) bad.push(`${on.length} views @${f}`);
    if (on.length === 2 && on[0].o(f) < 0.999) bad.push(`under view not opaque @${f}`);
    // the angle he faces: only when the original head is gone (during its cross-fade the front view is the one over it)
    let yaw = null; if (orig(f) < 0.001 && on.length) { const top = on[on.length - 1], w = on.length === 2 ? top.o(f) : 1; yaw = on.length === 2 ? on[0].v.yaw * (1 - w) + top.v.yaw * w : top.v.yaw; }
    if (yaw !== null && prevYaw !== null) { const d = Math.abs(yaw - prevYaw); if (d > maxStep) { maxStep = d; at = f; } }
    prevYaw = yaw;
  }
  if (maxStep > 2 + 1e-6) bad.push(`angle moves ${maxStep.toFixed(2)} steps (${(maxStep * 3.75).toFixed(1)} deg) at frame ${at}`);
  console.log(`${r}: views at once max ${maxShown}, largest angle step ${maxStep.toFixed(2)} (${(maxStep * 3.75).toFixed(1)} deg) @${at}${bad.length ? ' -- FAIL ' + [...new Set(bad)].slice(0, 3).join('; ') : ''}`);
  if (bad.length) fails++;
}
console.log(`headsproof: ${fails ? 'FAIL ' + fails : 'PASS'} (${views.length} views in the scene)`);
process.exit(fails ? 1 : 0);
