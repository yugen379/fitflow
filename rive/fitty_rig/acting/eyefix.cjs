// eyefix.cjs <reaction> (owner, 2026-12-16): "sometimes it gets bigger, sometimes smaller ... one is smaller, one is bigger.
// Fix his eyes." Runs LAST, after visor.cjs / drag.cjs, right before apply.sh.
//  - the eye socket (EyesAt 1:910) keeps its resting scale 1.1 (no boost swell); its x/y/opacity keys stay
//  - the visor clip 7:71 loses its scale keys (back to rest), keeps x/y so it still follows the eyes
//  - no one-eye lines (the winks): both eyes always match; the E shorthand keys both lenses from ONE line
// SWELL (owner, 2026-12-17: "eye lenses visibly bigger and brighter during reactions ... but it must fit in the eye socket"):
//  - both lenses (7:50 / 7:60, through the one `E eye` line) rise from rest 1.06 to PEAK once, hold through the reaction's
//    longest face-visible stretch, and come back to 1.06; same easing, same frames, same values for both eyes
//  - PEAK is not a guess: acting/socketfit.cjs measures the lens outline (Rim included) against the socket opening (VisorClip
//    7:71) from scene.rml, and PEAK is the largest scale that keeps MARGIN units of clearance (rounded down)
//  - brighter: the lens light thrown on the socket rim (GlowRing 19:1 / 19:2, screen blend) and on the face (FaceSpill 19:3)
//    lifts with the same curve; the lens colours are the Lens layer's (lens 0/1 tier switch), so they are left alone
//  - the window starts after frame 16 (the 250 ms idle->reaction blend) and avoids the head-turn spans where 1:910 fades out
const fs = require('fs');
const { fit } = require('./socketfit.cjs');
const r = process.argv[2], file = `${__dirname}/${r}.k`;
const dur = r === 'poke' ? 54 : 300;
const REST = 1.06, MARGIN = 0.1, RISE = r === 'poke' ? 8 : 12, FALL = r === 'poke' ? 12 : 18;
const GLOW = [0.4, 0.75], SPILL = [0.16, 0.3];   // rest -> peak opacity
let PEAK = REST; while (Math.min(fit(PEAK + 0.001, 1, 'L').clearance, fit(PEAK + 0.001, 1, 'R').clearance) >= MARGIN) PEAK = +(PEAK + 0.001).toFixed(3);
if (process.env.PEAK) PEAK = +process.env.PEAK;   // controls only (proof): never set in a build
let L = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
L = L.filter(l => !/^(1:910 scale[XY]|7:71 scale[XY]|7:[56]\d scale[XY]|19:[123] opacity|E eye) /.test(l));
// the face-visible stretches (1:910 opacity 1) inside [18, end of the acting]
const op = L.find(l => l.startsWith('1:910 opacity '));
const vis = f => { if (!op) return true; const k = op.split(' ').slice(2).map(t => t.split(':').map(Number)); let v = k[0][1];
  for (let i = 0; i < k.length; i++) { if (k[i][0] > f) { const [f0, v0] = k[i - 1], [f1, v1] = k[i]; v = v0 + (v1 - v0) * (f - f0) / (f1 - f0); break; } v = k[i][1]; } return v >= 0.999; };
const lo = r === 'poke' ? 8 : 18, hi = r === 'poke' ? 48 : 236;
let best = [lo, lo], s = null;
for (let f = lo; f <= hi + 1; f++) { const ok = f <= hi && vis(f); if (ok && s === null) s = f; if (!ok && s !== null) { if (f - 1 - s > best[1] - best[0]) best = [s, f - 1]; s = null; } }
const [a, b] = [best[0], best[1] - 2];
const curve = (rest, peak) => `0:${rest} ${a}:${rest} ${a + RISE}:${peak} ${b - FALL}:${peak} ${b}:${rest} ${dur}:${rest}`;
L.push(`E eye ${curve(REST, PEAK)}`);
L.push(`19:1 opacity ${curve(...GLOW)}`, `19:2 opacity ${curve(...GLOW)}`, `19:3 opacity ${curve(...SPILL)}`);
L.push(`1:910 scaleX 0:1.1 ${dur}:1.1`, `1:910 scaleY 0:1.1 ${dur}:1.1`);
const body = L.filter(l => !l.startsWith('#')), notes = L.filter(l => l.startsWith('#'));
fs.writeFileSync(file, [...body, ...notes].join('\n') + '\n');
console.log(r, `eyes: one swell ${REST} -> ${PEAK} -> ${REST}, frames ${a}-${a + RISE} up, ${b - FALL}-${b} down (socket clearance at peak ${fit(PEAK, 1, 'L').clearance})`);
