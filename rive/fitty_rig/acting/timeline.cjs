// timeline.cjs: read a built scene.rml and sample any keyed property of any animation at any frame, through the real
// interpolators (CubicEaseInterpolator 9:x curves, linear, hold), the way the runtime plays it. Used by the proofs.
//   const T = require('./timeline.cjs')(path); T.anims() ; T.track('react-streak', '7:50', 'scaleX') -> f => value | null
const fs = require('fs');
module.exports = file => {
  const S = fs.readFileSync(file, 'utf8');
  const ease = {};
  for (const m of S.matchAll(/<CubicEaseInterpolator x1="([-0-9.]+)" y1="([-0-9.]+)" x2="([-0-9.]+)" y2="([-0-9.]+)" id="([^"]+)"/g)) ease[m[5]] = m.slice(1, 5).map(Number);
  const bez = (a, b, t) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  const cubic = ([x1, y1, x2, y2], p) => { let lo = 0, hi = 1; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; bez(x1, x2, m) < p ? lo = m : hi = m; } return bez(y1, y2, (lo + hi) / 2); };
  const anims = {};
  for (const m of S.matchAll(/<LinearAnimation ([^>]*?)(\/?)>/g)) {
    const name = m[1].match(/name="([^"]+)"/)[1];
    if (m[2]) { anims[name] = { dur: +(m[1].match(/duration="(\d+)"/) || [0, 0])[1], body: '' }; continue; }
    const end = S.indexOf('</LinearAnimation>', m.index);
    anims[name] = { dur: +(m[1].match(/duration="(\d+)"/) || [0, 0])[1], body: S.slice(m.index, end) };
  }
  const keys = (anim, id, prop) => {
    const a = anims[anim]; if (!a) throw new Error('no animation ' + anim);
    for (const k of a.body.matchAll(/<KeyedObject objectId="([^"]+)">([\s\S]*?)<\/KeyedObject>/g)) {
      if (k[1] !== id) continue;
      for (const p of k[2].matchAll(/<KeyedProperty property="(\w+)">([\s\S]*?)<\/KeyedProperty>/g)) {
        if (p[1] !== prop) continue;
        return [...p[2].matchAll(/<KeyFrameDouble ([^>]*?)\/?>/g)].map(x => ({ v: +x[1].match(/value="([^"]+)"/)[1], f: +x[1].match(/frame="([^"]+)"/)[1],
          type: (x[1].match(/interpolationType="([^"]+)"/) || [0, 'hold'])[1], ip: (x[1].match(/interpolatorId="([^"]+)"/) || [0, null])[1] }));
      }
    }
    return null;
  };
  const track = (anim, id, prop) => {
    const k = keys(anim, id, prop); if (!k) return null;
    return f => { if (f <= k[0].f) return k[0].v; for (let i = 1; i < k.length; i++) if (f <= k[i].f) { const a = k[i - 1], b = k[i], p = (f - a.f) / (b.f - a.f);
      if (a.type === 'linear') return a.v + (b.v - a.v) * p; if (a.type === 'cubic' && a.ip && ease[a.ip]) return a.v + (b.v - a.v) * cubic(ease[a.ip], p);
      return f === b.f ? b.v : a.v; } return k[k.length - 1].v; };
  };
  return { anims: () => Object.keys(anims), dur: a => anims[a].dur, keys, track };
};
