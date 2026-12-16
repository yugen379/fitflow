// socketfit.cjs (2026-12-17, owner: "eye lenses visibly bigger and brighter during reactions ... but it must fit in the eye socket")
// Geometry check, read from scene.rml itself (no guessed numbers): how big can the lens (EyeL 7:50 / EyeR 7:60) get before its
// outer edge (path + half the Rim stroke) leaves the socket opening (the VisorClip path SocketL / SocketR of Visor 7:71)?
//  - both paths are rebuilt with Rive's rounded corners (StraightVertex radius), sampled densely
//  - lens points go EyeL local -> EyeLSlot (x,y,scale) -> Eyes 1:11 (identity at neutral gaze, optional scaleY for the Ambient
//    blink overshoot) -> EyesAt local; the Visor 7:71 has the same x/y/scale as EyesAt 1:910 (both keyed together), so its path
//    coordinates are EyesAt-local coordinates too
//  - clearance = smallest signed distance from a lens edge point to the socket outline (positive = inside)
// Usage: node acting/socketfit.cjs [scale] [eyesScaleY]   -> prints clearance; with no scale, prints the largest fitting scale.
// Exported: fit(scale, eyesScaleY, side) for proof scripts.
const fs = require('fs');
const S = fs.readFileSync(process.env.SOCKET_SCENE || `${__dirname}/../scene.rml`, 'utf8');   // SOCKET_SCENE: the scene a proof is reading
const num = (s, k, d = 0) => { const m = s.match(new RegExp(`\\b${k}="([-0-9.]+)"`)); return m ? +m[1] : d; };
const pathAfter = (anchor, name) => {
  const i = S.indexOf(anchor); if (i < 0) throw new Error('missing ' + anchor);
  const j = S.indexOf(`name="${name}"`, i); const end = S.indexOf('</PointsPath>', j);
  return [...S.slice(j, end).matchAll(/<StraightVertex ([^/]*)\/>/g)].map(m => ({ x: num(m[1], 'x'), y: num(m[1], 'y'), r: num(m[1], 'radius') }));
};
// Rive rounded corner: cut each corner at min(r, half of each adjacent edge), join with a cubic (circle constant 0.5519)
function outline(vs, n = 24) {
  const pts = [], C = 0.5519;
  for (let i = 0; i < vs.length; i++) {
    const p = vs[i], a = vs[(i - 1 + vs.length) % vs.length], b = vs[(i + 1) % vs.length];
    const da = Math.hypot(a.x - p.x, a.y - p.y), db = Math.hypot(b.x - p.x, b.y - p.y);
    const r = Math.min(p.r, da / 2, db / 2);
    if (r <= 0) { pts.push([p.x, p.y]); continue; }
    const ua = [(a.x - p.x) / da, (a.y - p.y) / da], ub = [(b.x - p.x) / db, (b.y - p.y) / db];
    const p0 = [p.x + ua[0] * r, p.y + ua[1] * r], p3 = [p.x + ub[0] * r, p.y + ub[1] * r];
    const c1 = [p0[0] - ua[0] * r * C, p0[1] - ua[1] * r * C], c2 = [p3[0] - ub[0] * r * C, p3[1] - ub[1] * r * C];
    for (let k = 0; k <= n; k++) { const t = k / n, u = 1 - t;
      pts.push([0, 1].map(d => u * u * u * p0[d] + 3 * u * u * t * c1[d] + 3 * u * t * t * c2[d] + t * t * t * p3[d])); }
  }
  // densify straight edges
  const out = [];
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), m = Math.max(1, Math.ceil(L / 0.2));
    for (let k = 0; k < m; k++) out.push([p[0] + (q[0] - p[0]) * k / m, p[1] + (q[1] - p[1]) * k / m]); }
  return out;
}
const inside = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j];
  if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
const dist = (p, poly) => { let d = Infinity; for (let i = 0; i < poly.length; i++) d = Math.min(d, segDist(p, poly[i], poly[(i + 1) % poly.length])); return d; };

const lensV = pathAfter('name="Lens" id="7:53"', 'Path');
const rim = num(S.slice(S.indexOf('name="Lens" id="7:53"')).match(/<Stroke [^>]*name="Rim"/)[0], 'thickness') / 2;
const slot = side => { const m = S.match(new RegExp(`<Node ([^>]*)name="Eye${side}Slot"`)); return { x: num(m[1], 'x'), y: num(m[1], 'y'), sx: num(m[1], 'scaleX', 1), sy: num(m[1], 'scaleY', 1) }; };
const eyes = (() => { const m = S.match(/<Node ([^>]*)name="Eyes" id="1:11"/); return { x: num(m[1], 'x'), y: num(m[1], 'y') }; })();   // Eyes 1:11 rest offset (its origin is the blink pivot)
const socketV = { L: pathAfter('name="Visor" id="7:71"', 'SocketL'), R: pathAfter('name="Visor" id="7:71"', 'SocketR') };
// lens outer edge in lens-local units: push each outline point outward by the half rim (normal from neighbours)
const lensOut = (() => { const o = outline(lensV); const cx = o.reduce((s, p) => s + p[0], 0) / o.length, cy = o.reduce((s, p) => s + p[1], 0) / o.length;
  return o.map((p, i) => { const a = o[(i - 1 + o.length) % o.length], b = o[(i + 1) % o.length]; let nx = b[1] - a[1], ny = -(b[0] - a[0]); const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
    if ((p[0] - cx) * nx + (p[1] - cy) * ny < 0) { nx = -nx; ny = -ny; } return [p[0] + nx * rim, p[1] + ny * rim]; }); })();
const sock = { L: outline(socketV.L), R: outline(socketV.R) };
function fit(scale, eyesScaleY = 1, side = 'L', scaleY = scale, gx = 0, gy = 0) {   // gx/gy: gaze offset of Eyes 1:11 from its rest
  const sl = slot(side), poly = sock[side]; let worst = Infinity, out = 0;
  for (const [x, y] of lensOut) {
    const ex = eyes.x + gx + sl.x + sl.sx * scale * x, ey = eyes.y + gy + (sl.y + sl.sy * scaleY * y) * eyesScaleY;   // EyeL scale, slot, then Eyes scaleY about its origin, then its offset
    const d = dist([ex, ey], poly) * (inside([ex, ey], poly) ? 1 : -1); if (d < 0) out++; worst = Math.min(worst, d);
  }
  return { clearance: +worst.toFixed(3), pointsOutside: out };
}
function maxScale(eyesScaleY = 1) { let lo = 0.5, hi = 2; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; (Math.min(fit(m, eyesScaleY, 'L').clearance, fit(m, eyesScaleY, 'R').clearance) >= 0 ? lo = m : hi = m); } return lo; }
module.exports = { fit, maxScale, rim, eyes };
if (require.main === module) {
  const s = process.argv[2] ? +process.argv[2] : null, ey = process.argv[3] ? +process.argv[3] : 1;
  if (s) for (const side of ['L', 'R']) console.log(`scale ${s} eyesScaleY ${ey} ${side}:`, JSON.stringify(fit(s, ey, side)));
  else console.log(`largest lens scale inside the socket (Rim half ${rim}): neutral ${maxScale(1).toFixed(4)}, during the Ambient blink overshoot (Eyes scaleY 1.08) ${maxScale(1.08).toFixed(4)}`);
}
