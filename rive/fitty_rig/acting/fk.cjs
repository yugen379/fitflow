// fk.cjs: forward kinematics of the built scene.rml for any node at any frame of any animation (job 3, 2026-12-17).
// Reads the node tree (parent chain by nesting), the static transforms and the animation's keys (timeline.cjs, real
// interpolators). Bones: a child Bone sits at the tip of its parent bone (x = parent length). Points come out in the Root
// frame by default, i.e. WITHOUT the camera push-in keyed on Root 1:1 (pass {camera:true} to include it).
//   const K = require('./fk.cjs')(scene); K.point('react-badge', 120, '8:12', 44) -> [x, y]   (44 = along the bone: its tip)
const fs = require('fs');
module.exports = file => {
  const S = fs.readFileSync(file, 'utf8'), T = require('./timeline.cjs')(file);
  const A = S.indexOf('<Artboard '), E = S.indexOf('<LinearAnimation ', A);
  const nodes = {}, byName = {}, stack = [];
  const re = /<(\/?)(\w+)([^>]*?)(\/?)>/g; re.lastIndex = A; let m, seq = 0;
  while ((m = re.exec(S)) && m.index < E) {
    const [, close, tag, attrs, self] = m;
    if (close) { stack.pop(); continue; }
    const g = (k, d) => { const x = attrs.match(new RegExp(`\\b${k}="([-0-9.e]+)"`)); return x ? +x[1] : d; };
    const id = (attrs.match(/ id="([^"]+)"/) || [])[1] || `#${seq++}`, name = (attrs.match(/ name="([^"]+)"/) || [])[1];
    const n = { id, name, tag, parent: stack.length ? stack[stack.length - 1] : null, x: g('x', 0), y: g('y', 0), rotation: g('rotation', 0),
      scaleX: g('scaleX', 1), scaleY: g('scaleY', 1), length: g('length', 0) };
    nodes[id] = n; if (name && !byName[name]) byName[name] = n;
    if (!self) stack.push(id);
  }
  const mul = (P, B) => [P[0] * B[0] + P[2] * B[1], P[1] * B[0] + P[3] * B[1], P[0] * B[2] + P[2] * B[3], P[1] * B[2] + P[3] * B[3], P[0] * B[4] + P[2] * B[5] + P[4], P[1] * B[4] + P[3] * B[5] + P[5]];
  const cache = {};
  const tr = (anim, id, p) => { const k = anim + '|' + id + '|' + p; if (!(k in cache)) cache[k] = id.startsWith('#') ? null : T.track(anim, id, p); return cache[k]; };
  const get = (anim, n, p, f) => { const t = tr(anim, n.id, p); return t ? t(f) : n[p]; };
  const node = k => nodes[k] || byName[k];
  // world matrix of node k at frame f
  const world = (anim, f, k, opt = {}) => {
    const chain = []; for (let n = node(k); n; n = n.parent ? nodes[n.parent] : null) { if (n.tag === 'Artboard') break; chain.unshift(n); }
    let M = [1, 0, 0, 1, 0, 0];
    for (const n of chain) {
      if (n.id === '1:1' && !opt.camera) { M = [1, 0, 0, 1, 240, 680]; continue; }   // Root at its rest place, no camera
      const par = n.parent ? nodes[n.parent] : null;
      const x = n.tag === 'Bone' && par ? par.length : get(anim, n, 'x', f), y = n.tag === 'Bone' ? 0 : get(anim, n, 'y', f);
      const r = get(anim, n, 'rotation', f), sx = get(anim, n, 'scaleX', f), sy = get(anim, n, 'scaleY', f), c = Math.cos(r), s = Math.sin(r);
      M = mul(M, [c * sx, s * sx, -s * sy, c * sy, x, y]);
    }
    return M;
  };
  const point = (anim, f, k, along = 0, opt) => { const M = world(anim, f, k, opt); return [M[0] * along + M[4], M[1] * along + M[5]]; };
  return { nodes, node, world, point, T };
};
