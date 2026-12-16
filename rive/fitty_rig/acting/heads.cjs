// heads.cjs (goal item 2, 2026-12-16): real head turns. 25 head steps (18:10..18:34 = head_s00..s24: his right 45 deg ..
// front (s12) .. his left 45 deg; the owner's Gemini 7-view turnaround + RIFE in-betweens, tools/head_seq.cjs) are shown ONE
// per frame along a smooth path, like the 49 leg steps: a turn is a sweep through every in-between angle, never a jump.
// At rest he is the ORIGINAL head (16:20) with the live Eyes (faded through their group EyesAt 1:910: Eyes 1:11's opacity is overridden by another layer). Into a turn: step s12 (same front view, its own lit
// lenses) fades in OVER the original (which stays opaque until s12 is fully in, so no see-through frame), the live eyes fade
// out under it; then the steps sweep. Back: the reverse. The old single turned heads 16:21..16:24 are no longer used.
// Paths avoid the early close-up (frames 14-40), which needs the live eyes for the wide-eyed look at the star.
//   node acting/heads.cjs  (idempotent: rewrites every 16:2x / 18:xx / 1:11 opacity line)
const fs = require('fs');
const F = 'F';   // the original front head + live eyes
const PATH = {   // [frame, step|F]; screen-left = steps < 12, screen-right = steps > 12
  streak:  [[40, F], [47, 4], [64, 4], [72, F]],                        // star top-left: look at it
  badge:   [[42, F], [49, 20], [66, 20], [74, F]],                      // star top-right
  rank:    [[150, F], [158, 7], [172, 7], [184, 18], [198, 18], [208, F]],   // proud "everyone see this?" scan
  chest:   [[150, F], [157, 18], [176, 18], [184, F]],                  // glance at the loot spilling out
  workout: [[128, F], [135, 17], [168, 17], [176, F]],                  // eyes on the target between punches
  // variants (variants.cjs): a different look for the same moment
  streak2:  [[40, F], [45, 18], [52, 18], [60, 5], [74, 5], [82, F]],      // double take: wrong way first, then the star
  badge2:   [[42, F], [48, 6], [55, 6], [63, 20], [76, 20], [84, F]],     // double take
  chest2:   [[150, F], [157, 7], [178, 7], [186, F]],                     // glance the other way
  rank2:    [[150, F], [158, 17], [176, 17], [186, F]],                   // a look to his side mid-flex
  workout2: [[128, F], [135, 7], [168, 7], [176, F]],                     // the target on the other side
};
// X = cross-fade frames between the original head and s12 (2026-12-17, owner "very smooth": 4 -> 6 frames)
const END = 300, X = 6;
const ease = t => t * t * (3 - 2 * t);
// SMOOTH TURNS (2026-12-17): the sweep used to run during the cross-fades too, so the first step shown after the fade was
// already 4-7 angles away from s12 (a pop), and short sweeps skipped up to 6 angles a frame. Now the angle holds at s12
// while it cross-fades, the sweep runs between the fades, and every sweep is long enough that it never moves more than
// MAXSTEP angles (7.5 deg) in a frame. A sweep that is too short starts earlier (the look leads, out of the hold before it),
// or, with no room, ends later (and the rest of the path moves with it).
const MAXSTEP = 2, need = d => Math.max(8, Math.ceil(1.5 * Math.abs(d) / MAXSTEP) + 2);   // 8: the eased ends hold a step, so >= 6 frames visibly move
const sweeps = P0 => {
  const P = P0.map(p => [...p]), S = [];
  for (let i = 0; i + 1 < P.length; i++) {
    const [f0, a0] = P[i], [f1, a1] = P[i + 1], s0 = a0 === F ? 12 : a0, s1 = a1 === F ? 12 : a1;
    let sa = f0 + (a0 === F ? X : 0), sb = f1 - (a1 === F ? X : 0); const n = need(s1 - s0);
    if (sb - sa < n) {
      const floor = i > 0 ? S[i - 1].sb + 2 : 16;            // keep 2 frames of the hold before it (and clear the 250 ms blend)
      const early = Math.min(sb - sa < n ? n - (sb - sa) : 0, Math.max(0, sa - (a0 === F ? X : 0) - floor - (a0 === F ? 0 : 0)));
      sa -= early; if (a0 === F) P[i][0] -= early; else P[i][0] -= early;
      if (sb - sa < n) { const late = n - (sb - sa); sb += late; for (let j = i + 1; j < P.length; j++) P[j][0] += late; }
    }
    S.push({ sa, sb, s0, s1, f0: P[i][0], f1: P[i + 1][0] });
  }
  return { P, S };
};
for (const r of Object.keys(PATH)) {
  const file = `${__dirname}/${r}.k`;
  let L = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(l => l && !/^(16:2[0-4]|18:\d+|1:11|1:910|7:71) opacity /.test(l));
  const { S: SW } = sweeps(PATH[r]), step = new Array(END + 1).fill(null);   // null = original head
  for (const { sa, sb, s0, s1, f0, f1 } of SW) {
    for (let f = f0; f <= f1; f++) step[f] = f <= sa ? s0 : f >= sb ? s1 : Math.round(s0 + (s1 - s0) * ease((f - sa) / (sb - sa)));
  }
  const keys = {}; const add = (id, f, v) => ((keys[id] = keys[id] || []).push([f, v]));
  const runs = []; for (let f = 0; f <= END; f++) if (step[f] !== null && (f === 0 || step[f - 1] === null)) { let e = f; while (e + 1 <= END && step[e + 1] !== null) e++; runs.push([f, e]); }
  add('16:20', 0, 1); add('1:910', 0, 1); add('18:22', 0, 0);
  for (const [a, b] of runs) {
    add('1:910', a, 1); add('1:910', a + X - 1, 0); add('1:910', b - X + 1, 0); add('1:910', b, 1);
    add('16:20', a + X, 1); add('16:20', a + X + 1, 0); add('16:20', b - X - 1, 0); add('16:20', b - X, 1);
    add('18:22', a, 0); add('18:22', a + X, 1);   // s12 fades in over the opaque original
    add('18:22', b - X, 1); add('18:22', b, 0);
  }
  add('16:20', END, 1); add('1:910', END, 1);
  for (let s = 0; s <= 24; s++) {      // the sweep: one step visible per frame between the cross-fades
    const id = `18:${10 + s}`; if (s !== 12) add(id, 0, 0);
    for (const [a, b] of runs) {
      let prev = s === 12 ? 1 : 0;
      for (let f = a + X + 1; f <= b - X - 1; f++) {
        const v = step[f] === s ? 1 : 0;
        if (v !== prev) { add(id, f - 1, prev); add(id, f, v); prev = v; }
      }
      if (s !== 12 && prev === 1) { add(id, b - X - 1, 1); add(id, b - X, 0); }
      if (s === 12 && prev === 0) { add(id, b - X - 1, 0); add(id, b - X, 1); }
    }
    if (s !== 12) add(id, END, 0);
  }
  add('18:22', END, 0);
  const lines = Object.entries(keys).map(([id, ks]) => {
    const m = new Map(); for (const [f, v] of ks) m.set(f, v);
    return `${id} opacity ` + [...m.entries()].sort((p, q) => p[0] - q[0]).map(([f, v]) => `${f}:${v}`).join(' ');
  });
  { const e = lines.find(l => l.startsWith('1:910 opacity ')); lines.push(e.replace('1:910', '7:71')); }   // the visor's own dark socket recess
  for (const id of ['16:21', '16:22', '16:23', '16:24']) lines.push(`${id} opacity 0:0 ${END}:0`);
  const b = L.findIndex(l => l.startsWith('#')); L.splice(b < 0 ? L.length : b, 0, ...lines);
  fs.writeFileSync(file, L.join('\n') + '\n');
  console.log(r, runs.map(([a, b]) => `${a}-${b}`).join(','), 'steps used', [...new Set(step.filter(s => s !== null))].sort((p, q) => p - q).join(' '));
}
