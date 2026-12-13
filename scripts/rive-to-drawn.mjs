// Reads the three Rive scenes (rive/<name>/scene.rml) and writes the data the drawn
// celebration art plays from (src/components/fitty/celebrate/drawn/scenes/<name>.ts):
// the same shapes, paints, layer order and keyframes, so the drawn art is the Rive art.
// It only READS the .rml files (they are edited by hand or in the Rive Editor, never generated).
//
//   node scripts/rive-to-drawn.mjs
//
// Output per scene:
//   w, h        artboard size
//   objs        animated objects: their rest [x, y, rotation, scaleX, scaleY, opacity]
//   tree        paint-ordered nodes: live <div> layers (animated, clipped or holding images)
//               and static SVG leaves (everything that never moves on its own)
//   anims       name -> { dur (frames), loop, tracks: [obj, prop, keys] }
//               key = [frame, value]              linear to the next key
//                     [frame, value, 0]           hold
//                     [frame, value, x1,y1,x2,y2] cubic ease to the next key
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'src/components/fitty/celebrate/drawn/scenes');
const SCENES = [
  { dir: 'reward_chest', out: 'chest' },
  { dir: 'badge_crest', out: 'badge' },
  { dir: 'mascot_celebrate', out: 'mascot' },
];
/** Rive feather strength -> Gaussian standard deviation (measured against the Rive render). */
const FEATHER_STD = Number(process.env.FEATHER_STD ?? 0.5);
const PROPS = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'];
const BLEND = { 14: 'screen', 15: 'overlay', 16: 'darken', 17: 'lighten', 18: 'color-dodge', 19: 'color-burn', 20: 'hard-light', 21: 'soft-light', 22: 'difference', 23: 'exclusion', 24: 'multiply' };

// ── a small XML reader (the .rml files are plain, well-formed XML) ──
const parse = (src) => {
  const root = { tag: '#root', a: {}, c: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<(\/?)([A-Za-z0-9]+)((?:\s+[\w:]+="[^"]*")*)\s*(\/?)>/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[0].startsWith('<!--')) continue;
    const [, close, tag, attrs, self] = m;
    if (close) { stack.pop(); continue; }
    const a = {};
    for (const am of attrs.matchAll(/([\w:]+)="([^"]*)"/g)) a[am[1]] = am[2];
    const el = { tag, a, c: [] };
    stack[stack.length - 1].c.push(el);
    if (!self) stack.push(el);
  }
  return root;
};
const num = (v, d = 0) => (v === undefined ? d : Number(v));
const r3 = (n) => { const v = Math.round(n * 1000) / 1000; return Object.is(v, -0) ? 0 : v; };
const r5 = (n) => { const v = Math.round(n * 100000) / 100000; return Object.is(v, -0) ? 0 : v; };

// ── matrices [a, b, c, d, e, f] ──
const ID = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const inv = (m) => { const d = m[0] * m[3] - m[1] * m[2]; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const pt = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const trs = (el) => {
  const x = num(el.a.x), y = num(el.a.y), r = num(el.a.rotation), sx = num(el.a.scaleX, 1), sy = num(el.a.scaleY, 1);
  const c = Math.cos(r), s = Math.sin(r);
  return [c * sx, s * sx, -s * sy, c * sy, x, y];
};

// ── geometry: every path becomes commands [['M',p],['L',p],['C',p1,p2,p],['Z']] ──
const KAPPA = 0.5522847498;
const ellipse = (el) => {
  const w = num(el.a.width) / 2, h = num(el.a.height) / 2;
  const ox = (0.5 - num(el.a.originX, 0.5)) * w * 2, oy = (0.5 - num(el.a.originY, 0.5)) * h * 2;
  const P = (x, y) => [ox + x, oy + y];
  return [['M', P(0, -h)], ['C', P(w * KAPPA, -h), P(w, -h * KAPPA), P(w, 0)], ['C', P(w, h * KAPPA), P(w * KAPPA, h), P(0, h)],
    ['C', P(-w * KAPPA, h), P(-w, h * KAPPA), P(-w, 0)], ['C', P(-w, -h * KAPPA), P(-w * KAPPA, -h), P(0, -h)], ['Z']];
};
const rectangle = (el) => {
  const w = num(el.a.width), h = num(el.a.height);
  const x0 = -num(el.a.originX, 0.5) * w, y0 = -num(el.a.originY, 0.5) * h;
  const r = Math.min(num(el.a.cornerRadiusTL), w / 2, h / 2);
  const verts = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]].map(([x, y]) => ({ k: 's', x, y, radius: r }));
  return points(verts, true);
};
const star = (el) => {
  const w = num(el.a.width) / 2, h = num(el.a.height) / 2, n = num(el.a.points, 5), inner = num(el.a.innerRadius, 0.5);
  const ox = (0.5 - num(el.a.originX, 0.5)) * w * 2, oy = (0.5 - num(el.a.originY, 0.5)) * h * 2;
  const verts = [];
  for (let i = 0; i < n * 2; i += 1) {
    const ang = -Math.PI / 2 + (i * Math.PI) / n, k = i % 2 ? inner : 1;
    verts.push({ k: 's', x: ox + Math.cos(ang) * w * k, y: oy + Math.sin(ang) * h * k, radius: 0 });
  }
  return points(verts, true);
};
const vertsOf = (el) => el.c.map((v) => {
  const x = num(v.a.x), y = num(v.a.y);
  if (v.tag === 'StraightVertex') return { k: 's', x, y, radius: num(v.a.radius) };
  if (v.tag === 'CubicDetachedVertex') {
    const inD = num(v.a.inDistance), outD = num(v.a.outDistance);
    return { k: 'c', x, y, in: [x + Math.cos(num(v.a.inRotation)) * inD, y + Math.sin(num(v.a.inRotation)) * inD], out: [x + Math.cos(num(v.a.outRotation)) * outD, y + Math.sin(num(v.a.outRotation)) * outD] };
  }
  if (v.tag === 'CubicMirroredVertex') {
    const d = num(v.a.distance), rot = num(v.a.rotation);
    return { k: 'c', x, y, out: [x + Math.cos(rot) * d, y + Math.sin(rot) * d], in: [x - Math.cos(rot) * d, y - Math.sin(rot) * d] };
  }
  throw new Error('vertex type ' + v.tag);
});
/** Rive's rounded-corner rule for a straight vertex with a radius. */
const idealDistance = (toPrev, toNext, radius) => {
  const angle = Math.abs(Math.atan2(toPrev[0] * toNext[1] - toPrev[1] * toNext[0], toPrev[0] * toNext[0] + toPrev[1] * toNext[1]));
  return Math.min(radius, (4 / 3) * Math.tan(Math.PI / (2 * ((2 * Math.PI) / angle))) * radius * (angle < Math.PI / 2 ? 1 + Math.cos(angle) : 2 - Math.sin(angle)));
};
const points = (verts, closed) => {
  const n = verts.length;
  if (n < 2) return [];
  // each vertex -> entry point, exit point, and (rounded corner) its own cubic
  const seg = verts.map((v, i) => {
    if (v.k === 'c') return { at: [v.x, v.y], in: v.in, out: v.out, start: [v.x, v.y], end: [v.x, v.y] };
    const lone = !closed && (i === 0 || i === n - 1);
    if (v.radius > 0 && !lone) {
      const prev = verts[(i - 1 + n) % n], next = verts[(i + 1) % n];
      const pp = prev.k === 'c' ? prev.out : [prev.x, prev.y], np = next.k === 'c' ? next.in : [next.x, next.y];
      let tp = [pp[0] - v.x, pp[1] - v.y]; const lp = Math.hypot(...tp); tp = [tp[0] / lp, tp[1] / lp];
      let tn = [np[0] - v.x, np[1] - v.y]; const ln = Math.hypot(...tn); tn = [tn[0] / ln, tn[1] / ln];
      const rr = Math.min(lp / 2, ln / 2, v.radius);
      const idl = idealDistance(tp, tn, rr);
      const start = [v.x + tp[0] * rr, v.y + tp[1] * rr], end = [v.x + tn[0] * rr, v.y + tn[1] * rr];
      return { start, end, in: start, out: end, corner: [[v.x + tp[0] * (rr - idl), v.y + tp[1] * (rr - idl)], [v.x + tn[0] * (rr - idl), v.y + tn[1] * (rr - idl)], end] };
    }
    return { start: [v.x, v.y], end: [v.x, v.y], in: [v.x, v.y], out: [v.x, v.y] };
  });
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  const cmds = [['M', seg[0].start]];
  if (seg[0].corner) cmds.push(['C', ...seg[0].corner]);
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i += 1) {
    const a = seg[i], b = seg[(i + 1) % n];
    if (same(a.out, a.end) && same(b.in, b.start)) cmds.push(['L', b.start]);
    else cmds.push(['C', a.out, b.in, b.start]);
    if (b.corner && (i + 1) % n !== 0) cmds.push(['C', ...b.corner]);
  }
  if (closed) cmds.push(['Z']);
  return cmds;
};
const pathCmds = (el) => (el.tag === 'Ellipse' ? ellipse(el) : el.tag === 'Rectangle' ? rectangle(el) : el.tag === 'Star' ? star(el) : points(vertsOf(el), el.a.isClosed === 'true'));
const PATH_TAGS = new Set(['PointsPath', 'Ellipse', 'Rectangle', 'Star']);
const dOf = (cmds, m = ID) => cmds.map((c) => c[0] + c.slice(1).map((p) => { const q = pt(m, p); return `${r3(q[0])} ${r3(q[1])}`; }).join(' ')).join('');
const boxOf = (cmds, m = ID) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of cmds) for (const p of c.slice(1)) { const q = pt(m, p); x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
  return [x0, y0, x1, y1];
};

const color = (argb) => {
  const a = parseInt(argb.slice(0, 2), 16) / 255;
  return { hex: '#' + argb.slice(2), a };
};

const convert = ({ dir, out }) => {
  const doc = parse(readFileSync(resolve(ROOT, 'rive', dir, 'scene.rml'), 'utf8'));
  const rive = doc.c[0];
  const artboard = rive.c.find((e) => e.tag === 'Artboard');
  const assets = Object.fromEntries(rive.c.filter((e) => e.tag === 'ImageAsset').map((e) => [e.a.id, e.a]));
  const warn = (msg) => console.warn(`  [${out}] ${msg}`);

  // ── animations and the objects they key ──
  const keyed = new Map(); // rml id -> obj index
  const anims = {};
  const animIds = {};
  for (const an of artboard.c.filter((e) => e.tag === 'LinearAnimation')) {
    if (num(an.a.fps, 60) !== 60) warn(`animation ${an.a.name} is not 60 fps`);
    const tracks = [];
    for (const ko of an.c.filter((e) => e.tag === 'KeyedObject')) {
      if (!keyed.has(ko.a.objectId)) keyed.set(ko.a.objectId, keyed.size);
      for (const kp of ko.c) {
        const prop = PROPS.indexOf(kp.a.property);
        if (prop < 0) throw new Error(`unsupported keyed property ${kp.a.property}`);
        const keys = kp.c.map((kf, i) => {
          const base = [num(kf.a.frame), r5(num(kf.a.value))];
          const type = kf.a.interpolationType;
          if (type === 'hold') return [...base, 0];
          if (type === 'cubic') { const ci = kf.c[0]; return [...base, num(ci.a.x1), num(ci.a.y1), num(ci.a.x2), num(ci.a.y2)]; }
          if (type === undefined && i < kp.c.length - 1) warn(`${an.a.name}: a key without interpolationType before the last one (treated as linear)`);
          return base;
        });
        tracks.push([keyed.get(ko.a.objectId), prop, keys]);
      }
    }
    anims[an.a.name] = { dur: num(an.a.duration), loop: an.a.loopValue === 'loop', tracks };
    animIds[an.a.id] = an.a.name;
  }

  // ── the tree ──
  const byId = new Map();
  const parentOf = new Map();
  const walk = (el, parent) => { if (el.a.id) byId.set(el.a.id, el); parentOf.set(el, parent); el.c.forEach((c) => walk(c, el)); };
  walk(artboard, null);
  const DRAW = new Set(['Node', 'Shape', 'Image']);
  const hasImage = (el) => el.tag === 'Image' || el.c.some(hasImage);
  const clipOf = (el) => el.c.find((c) => c.tag === 'ClippingShape');
  // Rive multiplies a layer's opacity into each shape under it (it is not a group fade).
  // Where an animation holds a layer partly see-through, every shape under it is its own
  // leaf, so shapes that overlap show through each other as they do in Rive.
  const partFade = new Set();
  for (const an of artboard.c.filter((e) => e.tag === 'LinearAnimation')) for (const ko of an.c) for (const kp of ko.c) {
    if (kp.a.property === 'opacity' && kp.c.some((kf) => num(kf.a.value) > 0.001 && num(kf.a.value) < 0.999)) partFade.add(ko.a.objectId);
  }
  const split = (el) => { for (let e = el; e && e !== artboard; e = parentOf.get(e)) if (e.tag === 'Node' && e.a.id && partFade.has(e.a.id)) return true; return false; };
  const live = (el) => el.tag === 'Image' || (el.tag === 'Node' && split(el)) || (el.a.id && keyed.has(el.a.id)) || (el.tag === 'Node' && (!!clipOf(el) || el.c.filter((c) => DRAW.has(c.tag)).some(live)));
  const worldOf = (el) => { let m = ID; for (let e = el; e && e !== artboard; e = parentOf.get(e)) if (DRAW.has(e.tag)) m = mul(trs(e), m); return m; };

  let gid = 0;
  const objs = [];
  const shapeSvg = (shape, m, opacity, box) => {
    const cmds = shape.c.filter((c) => PATH_TAGS.has(c.tag)).flatMap(pathCmds);
    if (!cmds.length) return '';
    const local = boxOf(cmds);
    const d = dOf(cmds);
    let defs = '', body = '';
    // paints stack bottom-up inside a shape: the first one listed is painted first
    for (const paint of shape.c.filter((c) => c.tag === 'Fill' || c.tag === 'Stroke')) {
      const isFill = paint.tag === 'Fill';
      const feather = paint.c.find((c) => c.tag === 'Feather');
      const solid = paint.c.find((c) => c.tag === 'SolidColor');
      const grad = paint.c.find((c) => c.tag === 'LinearGradient' || c.tag === 'RadialGradient');
      let ref, alpha = opacity;
      if (grad) {
        const id = `ID_g${gid += 1}`;
        const stops = grad.c.map((s) => { const c = color(s.a.colorValue); return `<stop offset="${r3(num(s.a.position))}" stop-color="${c.hex}"${c.a < 1 ? ` stop-opacity="${r3(c.a)}"` : ''}/>`; }).join('');
        const sx = num(grad.a.startX), sy = num(grad.a.startY), ex = num(grad.a.endX), ey = num(grad.a.endY);
        defs += grad.tag === 'LinearGradient'
          ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${r3(sx)}" y1="${r3(sy)}" x2="${r3(ex)}" y2="${r3(ey)}">${stops}</linearGradient>`
          : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${r3(sx)}" cy="${r3(sy)}" r="${r3(Math.hypot(ex - sx, ey - sy))}">${stops}</radialGradient>`;
        ref = `url(#${id})`;
      } else if (solid) {
        const c = color(solid.a.colorValue);
        ref = c.hex; alpha *= c.a;
      } else continue;
      const thick = isFill ? 0 : num(paint.a.thickness, 1);
      let pad = isFill ? 0 : thick * 2;
      let filter = '';
      if (feather) {
        const std = num(feather.a.strength) * FEATHER_STD;
        const fp = std * 3.2 + 1;
        const id = `ID_f${gid += 1}`;
        defs += `<filter id="${id}" filterUnits="userSpaceOnUse" x="${r3(local[0] - pad - fp)}" y="${r3(local[1] - pad - fp)}" width="${r3(local[2] - local[0] + 2 * (pad + fp))}" height="${r3(local[3] - local[1] + 2 * (pad + fp))}"><feGaussianBlur stdDeviation="${r3(std)}"/></filter>`;
        filter = ` filter="url(#${id})"`;
        pad += fp;
      }
      const op = alpha < 0.999 ? ` ${isFill ? 'fill' : 'stroke'}-opacity="${r3(alpha)}"` : '';
      if (isFill) body += `<path d="${d}" fill="${ref}"${paint.a.fillRule === 'evenOdd' ? ' fill-rule="evenodd"' : ''}${op}${filter}/>`;
      else {
        const dash = paint.c.find((c) => c.tag === 'DashPath');
        body += `<path d="${d}" fill="none" stroke="${ref}" stroke-width="${thick}"${paint.a.cap ? ` stroke-linecap="${paint.a.cap}"` : ''}${paint.a.join ? ` stroke-linejoin="${paint.a.join}"` : ''}${dash ? ` stroke-dasharray="${dash.c.map((x) => num(x.a.length)).join(' ')}"` : ''}${op}${filter}/>`;
      }
      for (const corner of [[local[0] - pad, local[1] - pad], [local[2] + pad, local[1] - pad], [local[2] + pad, local[3] + pad], [local[0] - pad, local[3] + pad]]) {
        const q = pt(m, corner);
        box[0] = Math.min(box[0], q[0]); box[1] = Math.min(box[1], q[1]); box[2] = Math.max(box[2], q[0]); box[3] = Math.max(box[3], q[1]);
      }
    }
    return body ? defs + body : '';
  };
  const gT = (el) => {
    const x = num(el.a.x), y = num(el.a.y), r = num(el.a.rotation), sx = num(el.a.scaleX, 1), sy = num(el.a.scaleY, 1);
    const parts = [];
    if (x || y) parts.push(`translate(${r3(x)} ${r3(y)})`);
    if (r) parts.push(`rotate(${r5((r * 180) / Math.PI)})`);
    if (sx !== 1 || sy !== 1) parts.push(`scale(${sx} ${sy})`);
    return parts.join(' ');
  };
  /** Static subtree -> SVG markup (opacity is baked into each paint, as Rive multiplies it down). */
  const staticSvg = (el, m, opacity, box) => {
    const mm = mul(m, trs(el));
    const op = opacity * num(el.a.opacity, 1);
    if (el.a.blendModeValue) warn(`blend mode on a static shape (${el.a.name}) is not drawn`);
    let inner;
    if (el.tag === 'Shape') inner = shapeSvg(el, mm, op, box);
    else inner = [...el.c.filter((c) => DRAW.has(c.tag))].reverse().map((c) => staticSvg(c, mm, op, box)).join('');
    if (!inner) return '';
    const t = gT(el);
    return t ? `<g transform="${t}">${inner}</g>` : inner;
  };
  const leaf = (svg, box) => {
    const x = Math.floor(box[0]) - 1, y = Math.floor(box[1]) - 1;
    return { s: svg, b: [x, y, Math.ceil(box[2]) + 1 - x, Math.ceil(box[3]) + 1 - y] };
  };
  const newBox = () => [Infinity, Infinity, -Infinity, -Infinity];
  /** Children of a live node, in paint order (bottom first), static runs merged into one leaf. */
  const children = (el) => {
    const out = [];
    let run = '', box = newBox();
    const flush = () => { if (run) out.push(leaf(run, box)); run = ''; box = newBox(); };
    for (const c of [...el.c.filter((k) => DRAW.has(k.tag))].reverse()) {
      if (live(c)) { flush(); out.push(liveNode(c)); } else { run += staticSvg(c, ID, 1, box); if (split(el)) flush(); }
    }
    flush();
    return out;
  };
  // Rive clips in the SOURCE shape's space. A clipped node that moves (or sits under moving
  // nodes) therefore gets its clip on a still wrapper around the top of its chain.
  const clipWrap = new Map();
  const clipPath = (clip, space) => {
    const shapes = [];
    const collect = (e) => { if (e.tag === 'Shape') shapes.push(e); else e.c.forEach(collect); };
    collect(byId.get(clip.a.sourceId));
    return shapes.map((sh) => dOf(sh.c.filter((c) => PATH_TAGS.has(c.tag)).flatMap(pathCmds), mul(inv(space), worldOf(sh)))).join('');
  };
  /** The clipped node at or below `el`, down a chain of only children. */
  const clippedBelow = (el) => {
    for (let e = el; e && e.tag === 'Node';) {
      if (clipOf(e)) return e;
      const kids = e.c.filter((c) => DRAW.has(c.tag));
      if (kids.length !== 1) return null;
      e = kids[0];
    }
    return null;
  };
  const isKeyed = (e) => !!e.a.id && keyed.has(e.a.id);
  const liveNode = (el) => {
    const deep = clippedBelow(el);
    if (deep && !clipWrap.has(deep)) {
      const parent = parentOf.get(el);
      let moving = false;
      for (let e = deep; e !== parent; e = parentOf.get(e)) if (isKeyed(e)) moving = true;
      clipWrap.set(deep, moving);
      if (moving) {
        const src = byId.get(clipOf(deep).a.sourceId);
        let under = false;
        for (let e = src; e; e = parentOf.get(e)) { if (e === parent) under = true; else if (!under && isKeyed(e)) warn(`clip on ${deep.a.name}: its source is animated`); }
        if (!under) warn(`clip on ${deep.a.name}: its source is not under ${parent.a.name}`);
        return { n: 'Clip', t: [0, 0, 0, 1, 1, 1], clip: clipPath(clipOf(deep), parent === artboard ? ID : worldOf(parent)), c: [liveNode(el)] };
      }
    }
    const rest = [num(el.a.x), num(el.a.y), num(el.a.rotation), num(el.a.scaleX, 1), num(el.a.scaleY, 1), num(el.a.opacity, 1)];
    const n = { n: el.a.name, t: rest.map(r5) };
    if (el.a.id && keyed.has(el.a.id)) { n.o = keyed.get(el.a.id); objs[n.o] = n.t; }
    if (el.a.blendModeValue) n.blend = BLEND[el.a.blendModeValue] ?? (warn(`blend mode ${el.a.blendModeValue}`), undefined);
    if (el.tag === 'Image') {
      if (num(el.a.originX, 0.5) !== 0 || num(el.a.originY, 0.5) !== 0) warn(`image ${el.a.name}: origin is not 0,0`);
      n.img = assets[el.a.assetId].file.replace(/^.*\/src\/assets\//, '');
      return n;
    }
    if (el.tag === 'Shape') {
      const box = newBox();
      const svg = shapeSvg(el, ID, 1, box);
      n.c = svg ? [leaf(svg, box)] : [];
      return n;
    }
    const clip = clipOf(el);
    if (clip && clipWrap.get(el) !== true) n.clip = clipPath(clip, worldOf(el));
    n.c = children(el);
    return n;
  };
  if (artboard.c.some((c) => c.tag === 'Fill')) warn('the artboard has a background fill (not drawn)');
  const tree = children(artboard);
  for (const [id, i] of keyed) if (!objs[i]) { warn(`keyed object ${id} is not in the tree`); objs[i] = [0, 0, 0, 1, 1, 1]; }

  const count = (list) => list.reduce((a, n) => a + (n.s ? 0 : 1 + count(n.c ?? [])), 0);
  const leaves = (list) => list.reduce((a, n) => a + (n.s ? 1 : leaves(n.c ?? [])), 0);
  const ts = `// GENERATED by scripts/rive-to-drawn.mjs from rive/${dir}/scene.rml. Do not edit by hand:\n// change the scene, then run the script again.\n// The colours are the owner's Rive art, copied as they are. avoid-ai-design-ignore-file: SD8\nimport type { DrawnScene } from '../types';\n\nexport const ${out}: DrawnScene = ${JSON.stringify({ name: dir, w: num(artboard.a.width), h: num(artboard.a.height), objs, tree, anims })};\n`;
  mkdirSync(OUT, { recursive: true });
  writeFileSync(resolve(OUT, `${out}.ts`), ts);
  console.log(`${out}: ${num(artboard.a.width)}x${num(artboard.a.height)}, ${keyed.size} animated objects, ${count(tree)} layers, ${leaves(tree)} svg leaves, ${Object.keys(anims).length} animations, ${(ts.length / 1024).toFixed(1)} KB`);
};

// node scripts/rive-to-drawn.mjs [dir ...]: only the named scenes (all three when none is named)
const only = process.argv.slice(2);
SCENES.filter((s) => !only.length || only.includes(s.dir)).forEach(convert);
