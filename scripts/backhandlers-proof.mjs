// Every full-screen overlay (fixed inset-0) must close on Android Back.
// Without a registered handler Back leaves the page and the overlay state
// survives in the kept-alive tab (seen on a device with Account info).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';

const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : p.endsWith('.tsx') ? [p] : [];
});
// Page-transition wrapper is the route itself, not an overlay.
const EXEMPT = ['SpatialPageTransition.tsx'];
const overlayLines = (s) => s.split('\n').filter((l) => /fixed inset-0|fixed inset-x-0/.test(l) && !/pointer-events-none/.test(l));
const covered = (s) => /useBackHandler\(/.test(s);

let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); };

let overlays = 0;
for (const f of walk('src')) {
  if (EXEMPT.some((e) => f.endsWith(e))) continue;
  const s = readFileSync(f, 'utf8');
  const n = overlayLines(s).length;
  if (!n) continue;
  overlays += n;
  ok(`${f.replaceAll(sep, '/')} (${n} overlay${n > 1 ? 's' : ''}) has a Back handler`, covered(s));
}
ok('found the overlays (guard against a broken scan)', overlays >= 20);

// CONTROL: the scanner must flag a file whose handler is removed.
const sample = readFileSync('src/pages/Profile.tsx', 'utf8');
ok('control: Profile with the handler passes', covered(sample));
ok('control: Profile WITHOUT the handler is flagged', !covered(sample.replace(/useBackHandler\(/g, 'noop(')));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
