// eyefix.cjs <reaction> (owner, 2026-12-16): "sometimes it gets bigger, sometimes smaller ... one is smaller, one is bigger.
// Fix his eyes." Runs LAST, after visor.cjs / drag.cjs, right before apply.sh.
//  - the eye lenses keep his resting size the whole reaction (E eye 1.06); feelings come from lids and pupils only
//  - the eye socket (EyesAt 1:910) keeps its resting scale 1.1 (no boost swell); its x/y/opacity keys stay
//  - the visor clip 7:71 loses its scale keys (back to rest), keeps x/y so it still follows the eyes
//  - no one-eye lines (the winks): both eyes always match
const fs = require('fs');
const r = process.argv[2], file = `${__dirname}/${r}.k`;
const dur = r === 'poke' ? 54 : 300;
let L = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
L = L.filter(l => !/^(1:910 scale[XY]|7:71 scale[XY]|7:[56]\d scale[XY]) /.test(l));
L = L.map(l => l.startsWith('E eye ') ? `E eye 0:1.06 ${dur}:1.06` : l);
L.push(`1:910 scaleX 0:1.1 ${dur}:1.1`, `1:910 scaleY 0:1.1 ${dur}:1.1`);
const body = L.filter(l => !l.startsWith('#')), notes = L.filter(l => l.startsWith('#'));
fs.writeFileSync(file, [...body, ...notes].join('\n') + '\n');
console.log(r, 'eyes steady');
