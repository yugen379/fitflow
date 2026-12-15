// Soft joints: gives the arm and leg pictures a skinned Mesh so the elbow and knee
// bend smoothly (one continuous limb) instead of hinging like a paper doll.
// It PATCHES only the named <Image .../> lines of scene.rml (ids and edits kept);
// run it once per change: node tools/soft_joints.cjs [--dry]
const fs = require('fs');
const path = require('path');
const sharp = require(process.env.SHARP || 'C:/Users/Yugentiran/Desktop/fitflow/fitflow_FINAL/fitflow_scale/node_modules/sharp');

const FILE = path.join(__dirname, '..', 'scene.rml');
const BLEND = 22;          // half-width of the soft zone around the joint, artboard px
const NX = 6, NY = 12;     // mesh grid (across, along the limb)

// 2D affine [xx, xy, yx, yy, tx, ty]: x' = xx*x + yx*y + tx, y' = xy*x + yy*y + ty
const mul = (a, b) => [a[0]*b[0] + a[2]*b[1], a[1]*b[0] + a[3]*b[1], a[0]*b[2] + a[2]*b[3], a[1]*b[2] + a[3]*b[3], a[0]*b[4] + a[2]*b[5] + a[4], a[1]*b[4] + a[3]*b[5] + a[5]];
const T = (x, y) => [1, 0, 0, 1, x, y];
const R = r => [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
const S = s => [s, 0, 0, s, 0, 0];
const apply = (m, x, y) => [m[0]*x + m[2]*y + m[4], m[1]*x + m[3]*y + m[5]];
const f = v => +v.toFixed(5);
const mat = m => `xx="${f(m[0])}" xy="${f(m[1])}" yx="${f(m[2])}" yy="${f(m[3])}" tx="${f(m[4])}" ty="${f(m[5])}"`;
const varuint = n => { const o = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };

// Bones in the Hips node's space (the common parent of spine, arms and legs).
const P = {}; P.Pelvis = mul(T(210, 227), R(-Math.PI / 2)); P.Spine = mul(P.Pelvis, T(38, 0)); P.Chest = mul(P.Spine, T(40, 0));
P.UpperR = mul(P.Chest, mul(T(35, 46.9), R(2.6516))); P.ForeR = mul(P.UpperR, mul(T(67.3, 0), R(-0.0205))); P.HandR = mul(P.ForeR, mul(T(56.4, 0), R(0.0923)));
P.UpperL = mul(P.Chest, mul(T(35, -46.9), R(3.6315))); P.ForeL = mul(P.UpperL, mul(T(67.3, 0), R(0.0205))); P.HandL = mul(P.ForeL, mul(T(56.4, 0), R(-0.0923)));
P.ThighR = mul(T(235, 227), R(1.4382)); P.ShinR = mul(P.ThighR, mul(T(98.85, 0), R(0.0511)));
P.ThighL = mul(T(185, 227), R(1.7033)); P.ShinL = mul(P.ThighL, mul(T(98.85, 0), R(-0.0511)));
const ID = { Pelvis: '8:1', Spine: '8:2', Chest: '8:3', UpperR: '8:10', ForeR: '8:11', HandR: '8:12', UpperL: '8:20', ForeL: '8:21', HandL: '8:22', ThighR: '8:30', ShinR: '8:31', ThighL: '8:40', ShinL: '8:41' };
// chain: bones in order; blend[k] = soft-zone half-width at the joint where bone k starts (k >= 1)
const CHAINS = [
  { bones: ['Pelvis', 'Spine', 'Chest'], blend: [0, 26, 26], pics: { torso: 'Chest', glow_torso: 'Chest', pelvis: 'Pelvis', glow_pelvis: 'Pelvis' } },
  { bones: ['Chest', 'UpperR', 'ForeR', 'HandR'], blend: [0, 10, 22, 10], pics: { upper_r: 'UpperR', glow_upper_r: 'UpperR', fore_r: 'ForeR' } },
  { bones: ['Chest', 'UpperL', 'ForeL', 'HandL'], blend: [0, 10, 22, 10], pics: { upper_l: 'UpperL', glow_upper_l: 'UpperL', fore_l: 'ForeL' } },
  { bones: ['Pelvis', 'ThighR', 'ShinR'], blend: [0, 10, 24], pics: { thigh_r: 'ThighR', shin_r: 'ShinR', glow_shin_r: 'ShinR' } },
  { bones: ['Pelvis', 'ThighL', 'ShinL'], blend: [0, 10, 24], pics: { thigh_l: 'ThighL', shin_l: 'ShinL', glow_shin_l: 'ShinL' } },
];
const smooth = x => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

(async () => {
  const lines = fs.readFileSync(FILE, 'utf8').split(/\r?\n/);
  let nextId = 1, changed = 0;
  for (const C of CHAINS) {
    const Ms = C.bones.map(b => P[b]);
    for (const [name, under] of Object.entries(C.pics)) {
      const i = lines.findIndex(l => /<Image /.test(l) && l.includes(`name="${name}"`));
      if (i < 0) throw new Error('no image ' + name);
      const line = lines[i];
      if (!/\/>\s*(<!--.*-->)?\s*$/.test(line)) { console.log('skip (already meshed)', name); continue; }
      const at = k => { const m = line.match(new RegExp(' ' + k + '="([^"]*)"')); return m ? +m[1] : null; };
      const meta = await sharp(path.join(__dirname, '..', 'art', name + '.webp')).metadata();
      const W = meta.width, H = meta.height, ox = at('originX') ?? 0.5, oy = at('originY') ?? 0.5;
      const M = mul(P[under], mul(T(at('x') ?? 0, at('y') ?? 0), mul(R(at('rotation') ?? 0), S(at('scaleX') ?? 1))));
      const verts = [];
      for (let r = 0; r <= NY; r++) for (let c = 0; c <= NX; c++) {
        const u = c / NX, v = r / NY, lx = u * W - ox * W, ly = v * H - oy * H, q = apply(M, lx, ly);
        const w = []; let carry = 1;
        for (let k = 1; k < Ms.length; k++) {
          const J = apply(Ms[k], 0, 0), d = [Ms[k][0], Ms[k][1]], s = (q[0] - J[0]) * d[0] + (q[1] - J[1]) * d[1];
          const t = smooth((s + C.blend[k]) / (2 * C.blend[k])); w.push(carry * (1 - t)); carry *= t;
        }
        w.push(carry);
        verts.push({ lx, ly, u, v, w });
      }
      const tri = [];
      for (let r = 0; r < NY; r++) for (let c = 0; c < NX; c++) { const k = r * (NX + 1) + c; tri.push(k, k + 1, k + NX + 2, k, k + NX + 2, k + NX + 1); }
      const bytes = Buffer.from(tri.flatMap(varuint)).toString('base64');
      const pad = line.match(/^\s*/)[0] + '    ';
      const vx = verts.map((q, n) => {
        let inf = q.w.map((x, k) => [k, x]).filter(e => e[1] > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4);
        const sum = inf.reduce((a, e) => a + e[1], 0); let b = inf.map(e => Math.round(255 * e[1] / sum)); b[0] += 255 - b.reduce((a, x) => a + x, 0);
        let val = 0, idx = 0; inf.forEach((e, j) => { val += b[j] * 2 ** (8 * j); idx += (e[0] + 1) * 2 ** (8 * j); });
        return `${pad}    <MeshVertex x="${f(q.lx)}" y="${f(q.ly)}" u="${f(q.u)}" v="${f(q.v)}" name="v${n}"><Weight values="${val}" indices="${idx}"/></MeshVertex>`;
      });
      const mesh = [`${pad}<Mesh triangleIndexBytes="${bytes}" name="soft_${name}" id="17:${nextId++}">`, ...vx,
        `${pad}    <Skin ${mat(M)} name="skin_${name}">`, ...C.bones.map(b => `${pad}        <Tendon boneId="${ID[b]}" ${mat(P[b])} name="${b}"/>`), `${pad}    </Skin>`, `${pad}</Mesh>`];
      const m = line.match(/^(.*?)\s*\/>(\s*<!--.*-->)?\s*$/);
      lines[i] = m[1] + '>' + (m[2] || '') + '\n' + mesh.join('\n') + '\n' + line.match(/^\s*/)[0] + '</Image>';
      changed++;
    }
  }
  if (process.argv.includes('--dry')) { console.log('dry run, would mesh', changed); return; }
  fs.writeFileSync(FILE, lines.join('\n'));
  console.log('meshed', changed, 'pictures');
})().catch(e => { console.error(e.message); process.exit(1); });
