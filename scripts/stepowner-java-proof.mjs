/** Runs the app's real StepStore.java (with small stand-ins for the Android classes) through account switches. */
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REAL = 'android/app/src/main/java/com/fitflow/app/steps/StepStore.java';
const bin = (n) => (process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', n) : n);
const run = (edit) => {
  const dir = mkdtempSync(join(tmpdir(), 'stepowner-'));
  try {
    cpSync('scripts/stepstore-java', dir, { recursive: true });
    const at = join(dir, 'com/fitflow/app/steps');
    copyFileSync(REAL, join(at, 'StepStore.java'));
    const src = readFileSync(REAL, 'utf8').replace(/\r\n/g, '\n');
    const text = edit ? edit(src) : src;
    if (edit && text === src) throw new Error('the control changed nothing');
    writeFileSync(join(at, 'StepStore.java'), text);
    execFileSync(bin('javac'), ['-encoding', 'UTF-8', '-nowarn', '-d', join(dir, 'out'), '-sourcepath', dir, join(at, 'OwnerTest.java')], { stdio: 'pipe' });
    const out = execFileSync(bin('java'), ['-cp', join(dir, 'out'), 'com.fitflow.app.steps.OwnerTest'], { encoding: 'utf8', timeout: 60_000 });
    if (/ok=false/.test(out)) console.log('  note: within an hour of midnight the counter credits less; run again later if this fails');
    return out.split(/\r?\n/).filter((l) => l.includes('|')).map((l) => { const [name, ok, detail] = l.split('|'); return { name, ok: ok === '1', detail }; });
  } finally { rmSync(dir, { recursive: true, force: true }); }
};
let bad = 0, n = 0;
const check = (name, ok, detail = '') => { n += 1; if (!ok) bad += 1; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`); };
for (const r of run()) check(r.name, r.ok, r.detail);
const failsWith = (label, edit, name) => { const r = run(edit).find((x) => x.name.startsWith(name)); check(`CONTROL: ${label}`, r && !r.ok, 'the check still passes'); };
failsWith('without owners the next account sees the steps', (s) => s.replace('if (owner.equals(uid)) return false;', 'if (true) return false;'), 'another account starts at 0');
failsWith('without a new baseline the waiting steps go to the next account', (s) => s.replace('edit.apply();\n        resetBaseline();', 'edit.apply();'), 'steps still waiting');
failsWith('without the shared lock counts cross over', (s) => s.replace('public synchronized boolean setOwner', 'public boolean setOwner').replace('synchronized long applyRawReading(long rawValue, long elapsedMs', 'long applyRawReading(long rawValue, long elapsedMs'), '20,000 switches');
console.log(`\nResult: ${n - bad}/${n} checks passed`);
process.exit(bad ? 1 : 0);
