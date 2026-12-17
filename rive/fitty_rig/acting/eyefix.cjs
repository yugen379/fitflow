// eyefix.cjs <reaction> (owner, 2026-12-16): "sometimes it gets bigger, sometimes smaller ... one is smaller, one is bigger.
// Fix his eyes." Runs LAST, after visor.cjs / drag.cjs, right before apply.sh.
//  - the eye socket (EyesAt 1:910) keeps its resting scale 1.1 (no boost swell); its x/y/opacity keys stay
//  - the visor clip 7:71 loses its scale keys (back to rest), keeps x/y so it still follows the eyes
//  - no one-eye lines (the winks): both eyes always match; the E shorthand keys both lenses from ONE line
// SWELL (owner, 2026-12-17: "eye lenses visibly bigger and brighter during reactions ... but it must fit in the eye socket"):
//  - both eyes rise from rest 1.06 to PEAK once, hold through the reaction's longest face-visible stretch, and come back to
//    1.06; same easing, same frames, same values for both eyes. The lenses (7:50 / 7:60, one `E eye` line) stay at 1.06; the
//    swell is the eye SLOTS' scale (19:4-19:7, see below), so it also shows while the app's mood keys the lenses
//  - PEAK is not a guess: acting/socketfit.cjs measures the lens outline (Rim included) against the socket opening (VisorClip
//    7:71) from scene.rml, and PEAK is the largest scale that keeps MARGIN units of clearance (rounded down) AND fits on top of
//    every mood's eye shape at every blink value of the Ambient loop
//  - brighter: the lens light thrown on the socket rim (GlowRing 19:1 / 19:2, screen blend) and on the face (FaceSpill 19:3)
//    lifts with the same curve; the lens colours are the Lens layer's (lens 0/1 tier switch), so they are left alone
//  - the window starts after frame 16 (the 250 ms idle->reaction blend) and avoids the head-turn spans where 1:910 fades out
const fs = require('fs');
const { fit } = require('./socketfit.cjs');
const r = process.argv[2], file = `${__dirname}/${r}.k`;
const dur = r === 'poke' ? 54 : 300;
const REST = 1.06, MARGIN = 0.1, RISE = r === 'poke' ? 8 : 12, FALL = r === 'poke' ? 12 : 18;
const GLOW = [0.4, 0.75], SPILL = [0.16, 0.3];   // rest -> peak opacity
// PEAK must also fit (clearance >= 0) on top of every mood's eye shape (the app may pass mood != 0 during a reaction; mood-wink, a
// one-eye mood the app never uses, is left out) and at every blink value the Ambient loop reaches (Eyes 1:11 scaleY)
const T = require('./timeline.cjs')(`${__dirname}/../scene.rml`);
const ab = T.track('ambient-blink-breath', '1:11', 'scaleY');
const B = ab ? [...new Set([...Array(T.dur('ambient-blink-breath') + 1).keys()].map(f => +(Math.round(ab(f) / 0.005) * 0.005).toFixed(3)))] : [1];
const SHAPES = [[REST, REST], ...T.anims().filter(n => n.startsWith('mood-') && n !== 'mood-wink').map(n => [T.track(n, '7:50', 'scaleX'), T.track(n, '7:50', 'scaleY')])
  .filter(([x]) => x).flatMap(([x, y]) => [0, 5, 10, 15].map(f => [x(f), (y || x)(f)]))]
  .filter((s, i, all) => all.findIndex(t => t[0].toFixed(4) === s[0].toFixed(4) && t[1].toFixed(4) === s[1].toFixed(4)) === i);
const fits = p => Math.min(fit(p, 1, 'L').clearance, fit(p, 1, 'R').clearance) >= MARGIN &&
  SHAPES.every(([x, y]) => B.every(b => ['L', 'R'].every(sd => fit(+(x * p / REST).toFixed(4), b, sd, +(y * p / REST).toFixed(4)).clearance >= 0)));
// the answer depends only on the scene outside the react-* timelines (lens, sockets, moods, blink), the same for every reaction of
// a build, so it is cached in tmp/ under a hash of that text (each fit costs ~20 ms)
const sceneText = fs.readFileSync(`${__dirname}/../scene.rml`, 'utf8').replace(/<LinearAnimation [^>]*name="react-[\s\S]*?<\/LinearAnimation>/g, '');
const key = require('crypto').createHash('md5').update(sceneText + MARGIN + REST + fs.readFileSync(__filename) + fs.readFileSync(`${__dirname}/socketfit.cjs`)).digest('hex'), cf = `${__dirname}/../tmp/eyefix-peak.json`;
let PEAK = null; try { const c = JSON.parse(fs.readFileSync(cf, 'utf8')); if (c.key === key) PEAK = c.peak; } catch (e) { }
if (PEAK === null) {
  let lo = REST, hi = 1.2;   // 0.001 grid, binary search (fits is monotone in p over this range)
  while (+(hi - lo).toFixed(3) > 0.001) { const m = +((lo + hi) / 2).toFixed(3); if (m === lo || m === hi) break; fits(m) ? lo = m : hi = m; }
  PEAK = fits(hi) ? hi : lo;
  fs.mkdirSync(`${__dirname}/../tmp`, { recursive: true }); fs.writeFileSync(cf, JSON.stringify({ key, peak: PEAK }));
}
if (process.env.PEAK) PEAK = +process.env.PEAK;   // controls only (proof): never set in a build
let L = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
L = L.filter(l => !/^(1:910 scale[XY]|7:71 scale[XY]|7:[56]\d scale[XY]|19:[123] opacity|19:[4-7] scale[XY]|E eye|7:[56]4 opacity|19:3 (scaleY|y)|7:[56][12] opacity|19:2[12] thickness|19:2[34] end|19:3[0-4] (opacity|y)) /.test(l));
// the face-visible stretches (1:910 opacity 1) inside [18, end of the acting]
const op = L.find(l => l.startsWith('1:910 opacity '));
const vis = f => { if (!op) return true; const k = op.split(' ').slice(2).map(t => t.split(':').map(Number)); let v = k[0][1];
  for (let i = 0; i < k.length; i++) { if (k[i][0] > f) { const [f0, v0] = k[i - 1], [f1, v1] = k[i]; v = v0 + (v1 - v0) * (f - f0) / (f1 - f0); break; } v = k[i][1]; } return v >= 0.999; };
const lo = r === 'poke' ? 8 : 18, hi = r === 'poke' ? 48 : 236;
let best = [lo, lo], s = null;
for (let f = lo; f <= hi + 1; f++) { const ok = f <= hi && vis(f); if (ok && s === null) s = f; if (!ok && s !== null) { if (f - 1 - s > best[1] - best[0]) best = [s, f - 1]; s = null; } }
const [a, b] = [best[0], best[1] - 2];
const curve = (rest, peak) => `0:${rest} ${a}:${rest} ${a + RISE}:${peak} ${b - FALL}:${peak} ${b}:${rest} ${dur}:${rest}`;
// the swell rides on the eye SLOTS (19:4 EyeLSlot, 19:5 EyeRSlot mirrored, 19:6/19:7 the glow-ring slots), a multiplier K on top of
// the lens scale: the lens itself stays at REST here, so when the app passes a mood (the Eyes layer keys the lens) the swell still
// shows, on top of the mood's eye shape (lead 2026-12-17). Same product as before with mood 0: REST * K = PEAK.
// job 5 (lead 2026-12-17: "REMOVE the eyefix slot swell ... The owner's rule 'no eye-size swells' wins"): K = 1, the slots stay at rest;
// PEAK is still measured (socketfit) but only a control run (SWELL=1) applies it
const K = process.env.SWELL ? PEAK / REST : 1, sv = v => +(0.45 * v).toFixed(4);
L.push(`E eye 0:${REST} ${dur}:${REST}`);
for (const [id, sgn] of [['19:4', 1], ['19:5', -1], ['19:6', 1], ['19:7', -1]]) {
  L.push(`${id} scaleX ${curve(sgn * sv(1), sgn * sv(K))}`, `${id} scaleY ${curve(sv(1), sv(K))}`);
}
// LIGHT ACTING (job 4, lead: "eye emotion must read at 180 px ... use LIGHT"): '#flash <from> <to> <happy|wide>' notes in the .k
// (written by act3.cjs) flash the eye light on each emotion beat, on top of the swell: the socket glow rings (19:1/19:2) and the
// lens glow (7:54/7:64, both eyes the same keys) to full, and the face spill (19:3, the bloom on the plate around the eyes, inside
// the mask) to 0.8. Its shape carries the emotion: wide = a taller, rounder bloom; happy = a flatter bloom lifted above the bottom
// lid's arc, so the lit area's lower edge is the happy curve (wide: brighter only, see sy below). Ramps: 5 frames up, 8 down (smoothstep). Colours are untouched
// (the tier tint stays), so only opacity and the spill's shape move.
const FL = L.filter(l => l.startsWith('#flash ')).map(l => { const w = l.split(' '); return [+w[1], +w[2], w[3]]; });
if (!FL.length) L.push(`19:1 opacity ${curve(...GLOW)}`, `19:2 opacity ${curve(...GLOW)}`, `19:3 opacity ${curve(...SPILL)}`);
else {
  const ck = c => c.split(' ').map(t => t.split(':').map(Number)), at = (k, f) => { for (let i = 1; i < k.length; i++) if (f <= k[i][0]) return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * (f - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return k[k.length - 1][1]; };
  const g0 = ck(curve(...GLOW)), s0 = ck(curve(...SPILL)), sm = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  const amp = (f, kind) => Math.max(0, ...FL.filter(x => !kind || x[2] === kind).map(([a1, b1]) => f < a1 ? sm((f - (a1 - 5)) / 5) : f <= b1 ? 1 : sm(1 - (f - b1) / 8)));
  const fr = []; for (let f = 0; f <= dur; f += 2) fr.push(f); if (fr[fr.length - 1] !== dur) fr.push(dur);
  const ln = (id, p, fn) => `${id} ${p} ` + fr.map(f => `${f}:${+fn(f).toFixed(4)}`).join(' ');
  const gl = f => { const b = at(g0, f); return b + (1 - b) * amp(f); };
  // FaceSpill 19:3 sits beside EyesAt 1:910, not inside it: its flash fades with the live eyes (1:910 opacity, head turns) and
  // follows the eyes' height (1:910 y, the rank look-up), so the bloom never stays on the plate without its eyes
  const opk = op ? ck(op.split(' ').slice(2).join(' ').replace(/[!^v]/g, '')) : [[0, 1]], yl = L.find(l => l.startsWith('1:910 y ')), yk = yl ? ck(yl.split(' ').slice(2).join(' ').replace(/[!^v]/g, '')) : [[0, -28.6]];
  const fa = (f, kind) => amp(f, kind) * at(opk, f), ey = f => at(yk, f);
  // happy: the bloom flattens to 0.7 and lifts above the bottom lid's arc; wide: the same shape, only brighter (a taller wide bloom
  // reached past the visor's top edge when the rank look-up raises the eyes: eyelight.cjs MASK)
  const sy = f => 1.1 * (1 - 0.3 * fa(f, 'happy'));
  // the halo fades out as the eyes rise toward the helmet's top edge (the rank look-up raises them 6.4: no halo there, eyelight MASK)
  const rf = f => Math.max(0, Math.min(1, 1 - (-28.6 - ey(f)) / 3));
  L.push(ln('19:1', 'opacity', gl), ln('19:2', 'opacity', gl), ln('19:3', 'opacity', f => { const b = at(s0, f); return b + (0.8 - b) * fa(f); }),
    ln('7:54', 'opacity', f => 0.6 + 0.4 * amp(f)), ln('7:64', 'opacity', f => 0.6 + 0.4 * amp(f)),
    // the BLOOM on the plate (EyeBloom 19:30, outside the socket clip: the glow ring inside the clip cannot grow past the lens): a wide
    // beat lights a halo round each lens (WideHalo 19:31/19:32), a happy beat an arc over each lens top (HappyArc 19:33/19:34) with a
    // softer halo; both eyes the same keys (the R bloom is mirrored); the bloom rides the eye height (1:910 y) and hides with the eyes
    ...['19:31', '19:32'].map(id => ln(id, 'opacity', f => (amp(f, 'wide') + 0.3 * amp(f, 'happy')) * rf(f))), ...['19:33', '19:34'].map(id => ln(id, 'opacity', f => amp(f, 'happy'))),
    ln('19:30', 'y', ey), ...(op ? ['19:30 opacity ' + op.split(' ').slice(2).join(' ')] : []),
    ln('19:3', 'scaleY', sy), ln('19:3', 'y', f => ey(f) + 8.5 * (sy(f) - 1.1) - 2 * fa(f, 'happy')));   // the wide bloom grows about its own centre (the ellipses sit 8.5 above the shape origin), never up onto the brow
}
L.push(`1:910 scaleX 0:1.1 ${dur}:1.1`, `1:910 scaleY 0:1.1 ${dur}:1.1`);
// job 4 item 3: the app may pass a mood on the win screens (WinScreens.tsx: 2 happy, 6 determined, 8 proud); the moods (Eyes layer,
// over the Body layer) key the mood lids 7:51/7:52/7:61/7:62. The reaction acts with its own lids (19:11-19:14), and for its
// length fades the mood lids out (no mood keys their opacity), so its wide / happy / blink beats show whatever the mood
L.push(...['7:51', '7:52', '7:61', '7:62'].map(id => `${id} opacity 0:1 6:0 ${dur - 6}:0 ${dur}:1`));
const body = L.filter(l => !l.startsWith('#')), notes = L.filter(l => l.startsWith('#'));
fs.writeFileSync(file, [...body, ...notes].join('\n') + '\n');
console.log(r, `eyes: one swell ${REST} -> ${PEAK} -> ${REST}, frames ${a}-${a + RISE} up, ${b - FALL}-${b} down (socket clearance at peak ${fit(PEAK, 1, 'L').clearance})`);
