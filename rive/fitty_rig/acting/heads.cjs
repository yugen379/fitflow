// Head acting: which drawn head Fitty wears, when (owner Gemini art: front 16:20, turned to his right 16:21 =
// faces screen-left, turned to his left 16:22 = faces screen-right, looking up 16:23, looking down 16:24).
// Each window cross-fades over ~10 frames: the new head fades in underneath first, then the front head and
// its live eyes (1:11) fade out over it; reverse on the way back. Windows stay clear of the 15-frame
// idle->reaction blend. Rewrites only the head opacity lines of each acting/<reaction>.k (adds them if missing).
//   node acting/heads.cjs
const fs = require('fs');
const PLAN = {
  // 2026-12-16 round 5 tried more windows (streak up+aside, workout up, chest down+up, badge/rank turn to the
  // point): at phone size the turned heads read as front-facing, their lenses are dimmer than the live eyes,
  // and mid-swap frames showed a see-through head. Back to the earlier single windows until that is solved.
  streak:  [],
  workout: [],
  chest:   [['16:24', 22, 104]],
  badge:   [['16:23', 22, 60]],
  rank:    [['16:23', 22, 120]],
};
const line = (id, pts) => { const m = new Map(); for (const [f, v] of pts) m.set(Math.max(0, Math.min(240, f)), v); m.set(0, m.get(0) ?? pts[0][1]); m.set(240, m.get(240) ?? pts[pts.length - 1][1]);
  return `${id} opacity ` + [...m].sort((a, b) => a[0] - b[0]).map(([f, v]) => `${f}:${v}`).join(' '); };
for (const [r, wins] of Object.entries(PLAN)) {
  const F = `${__dirname}/${r}.k`; let L = fs.readFileSync(F, 'utf8').split(/\r?\n/);
  for (let i = 1; i < wins.length; i++) if (wins[i][1] - wins[i - 1][2] < 24) throw new Error(`${r}: windows too close`);
  const out = {};
  const ids = [...new Set(wins.map(w => w[0]))];
  for (const id of ids) { const p = [[0, 0]]; for (const [h, a, b] of wins) if (h === id) p.push([a - 6, 0], [a, 1], [b + 2, 1], [b + 10, 0]); p.push([240, 0]); out[id] = line(id, p); }
  const old = id => { const p = [[0, 1]]; for (const [, a, b] of wins) p.push([a - 2, 1], [a + 6, 0], [b - 6, 0], [b + 2, 1]); p.push([240, 1]); return line(id, p); };
  out['16:20'] = old('16:20'); out['1:11'] = old('1:11');
  // heads from an earlier plan that this one no longer uses stay hidden
  for (const id of ['16:21', '16:22', '16:23', '16:24']) if (!out[id] && L.some(l => l.startsWith(id + ' opacity '))) out[id] = `${id} opacity 0:0 240:0`;
  const seen = new Set();
  L = L.map(l => { const id = Object.keys(out).find(k => l.startsWith(k + ' opacity ')); if (!id) return l; seen.add(id); return out[id]; });
  const add = Object.keys(out).filter(k => !seen.has(k)).map(k => out[k]);
  const at = L.findIndex(l => l.startsWith('#base')); L.splice(at < 0 ? L.length : at, 0, ...add);
  fs.writeFileSync(F, L.join('\n')); console.log(r, wins.map(w => w.join('@')).join(' '), add.length ? `(+${add.length} lines)` : '');
}
