/**
 * Fitty's first drawing on his own thread is shared out over some frames (riveWorkerShim drawInParts). A rehearsal cut off by its time
 * limit must not keep the next canvas from finishing: that left him a still picture for good (owner's phone, 2027-01-02).
 * Runs the real shim with a stand-in canvas. `--old` puts the old line back: the check has to fail then.
 */
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
const DIR = 'src/components/fitty/celebrate/rive';
const old = process.argv.includes('--old');
class Ctx { constructor(c) { this.canvas = c; } fill() { this.canvas.real += 1; } stroke() {} drawImage() {} }
globalThis.OffscreenCanvasRenderingContext2D = Ctx;
let src = fs.readFileSync(path.join(DIR, 'riveWorkerShim.ts'), 'utf8');
if (old) {
  const now = 'if (s.at === parts) stopParts(canvas);';
  if (!src.includes(now)) throw new Error('the line this control changes is not there');
  src = src.replace(now, 'if (s.at === parts) { parted.delete(canvas); partedNow -= 1; }');
}
const out = await build({ stdin: { contents: src, resolveDir: path.resolve(DIR), loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'node' });
const { drawInParts, stopParts } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
const frame = (c, next) => { const x = new Ctx(c); for (let i = 0; i < 40; i += 1) x.fill(); return next(true); };
const wholeIn = (c, next, most = 30) => { for (let i = 1; i <= most; i += 1) if (frame(c, next)) return i; return 0; };
let bad = 0;
const check = (name, ok, more = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${more && `  (${more})`}`); if (!ok) bad += 1; };

const a = { real: 0 };
check('a canvas on its own is whole after its parts', wholeIn(a, drawInParts(a, 8)) > 0);
// the limit ends the rehearsal half way, and its last frames still come
const cut = { real: 0 }, later = drawInParts(cut, 8);
frame(cut, later); frame(cut, later); stopParts(cut);
const him = { real: 0 }, his = drawInParts(him, 3);
wholeIn(cut, later);
const n = wholeIn(him, his);
check('he is whole after a rehearsal that was cut off', n > 0, n ? `frame ${n}` : 'never, in 30 frames');
const before = him.real; frame(him, his);
check('everything of him is drawn afterwards', him.real - before === 40, `${him.real - before} of 40`);
process.exit(bad ? 1 : 0);
