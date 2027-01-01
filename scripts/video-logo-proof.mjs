// No <video> may show Android's grey play logo, and no two animations may share a name (the later one silently replaces the first:
// Fitty's breathing was lost that way). The same checks run on the code before the fix, where they must fail.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const BEFORE = 'da67e42';
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 26 });
const files = git('ls-files', 'src', '--', '*.tsx').split('\n').filter((f) => f.endsWith('.tsx'));
const now = (f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const then = (f) => { try { return execFileSync('git', ['show', `${BEFORE}:${f}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };
const bare = (read) => files.flatMap((f) => [...read(f).matchAll(/<video\s[\s\S]*?\/>|<video\s[\s\S]*?<\/video>/g)].filter((m) => !/\bposter=/.test(m[0])).map(() => f));
const twice = (read) => { const n = [...read('src/index.css').matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]); return [...new Set(n.filter((x, i) => n.indexOf(x) !== i))]; };
const native = (read) => /getDefaultVideoPoster/.test(read('android/app/src/main/java/com/fitflow/app/MainActivity.java'));
const still = (read) => /poster=\{victoryPoster\}/.test(read('src/components/fitty/FittyVictoryStage.tsx'));
let bad = 0;
const check = (name, ok, more = '') => { if (!ok) bad += 1; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name} ${more}`); };
check('every video has a picture of ours before it starts', !bare(now).length, bare(now).join(', '));
check('control: the code before had videos without one', bare(then).length > 0, `(${bare(then).length})`);
check('the Android app has no play logo of its own', native(now));
check('control: the app before had it', !native(then));
check('the evolve video never waits as a still picture', !still(now));
check('control: before, it did', still(then));
check('no two animations share a name', !twice(now).length, twice(now).join(', '));
check('control: before, two did', twice(then).includes('ff-breathe'), `(${twice(then).join(', ')})`);
console.log(bad ? `${bad} failed` : '8/8 passed');
process.exit(bad ? 1 : 0);
