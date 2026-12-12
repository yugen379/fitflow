// Check a built APK or AAB before anyone installs it.
//
//   node scripts/verify-android-artifact.mjs <file.apk|file.aab> [--play]
//
// Looks INSIDE the file for the things that have gone missing without a build
// error before:
//   - Firebase configuration (google-services.json was absent from a worktree,
//     gradle skipped it quietly, and v1.6.5/v1.6.6 shipped with no Google
//     sign-in and no push)
//   - the version baked into the web bundle matches package.json
//   - the launcher class is lowercase com.fitflow.app (the v1.2.0–v1.2.3 crash)
//   - with --play: no Stripe checkout in the bundle (Play payments policy)
//
// Needs `unzip` on PATH (Git Bash and the CI runners both have it).

import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
const file = process.argv[2];
const PLAY = process.argv.includes('--play');
if (!file || !existsSync(file)) { console.error('usage: verify-android-artifact.mjs <file.apk|file.aab> [--play]'); process.exit(2); }
const isAab = file.toLowerCase().endsWith('.aab');
const root = isAab ? 'base/' : '';

const unzip = (args) => spawnSync('unzip', args, { maxBuffer: 512 * 1024 * 1024 });
// No unzip on PATH (a fresh Windows laptop): read the zip's central directory
// with Node itself. Stored and deflated entries, which is all an APK/AAB uses.
const zipIndex = (() => {
  if (!unzip(['-v']).error) return null;
  const buf = readFileSync(file);
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) return new Map();
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const map = new Map();
  for (let i = 0; i < count && buf.readUInt32LE(p) === 0x02014b50; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    map.set(buf.toString('utf8', p + 46, p + 46 + nameLen), { method, size, local });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { buf, map };
})();
const zipEntry = (path) => {
  const e = zipIndex.map.get(path);
  if (!e) return Buffer.alloc(0);
  const { buf } = zipIndex;
  const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
  const raw = buf.subarray(start, start + e.size);
  return e.method === 0 ? Buffer.from(raw) : inflateRawSync(raw);
};
const entry = (path) => {
  if (zipIndex) return zipEntry(path);
  const r = unzip(['-p', file, path]); return r.status === 0 ? r.stdout : Buffer.alloc(0);
};
const listing = zipIndex ? [...zipIndex.map.keys()] : unzip(['-Z1', file]).stdout.toString().split(/\r?\n/).filter(Boolean);
if (!listing.length) { console.error('could not read the archive (is unzip on PATH?)'); process.exit(2); }

let pass = 0, fail = 0;
const check = (n, ok, d = '') => {
  if (ok) { pass++; console.log(`  ${C.g}PASS${C.x} ${n}`); }
  else { fail++; console.log(`  ${C.r}FAIL${C.x} ${n}${d ? `  ${C.d}— ${d}${C.x}` : ''}`); }
};

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
console.log(`\n${C.b}── Android artifact: ${file.split(/[\\/]/).pop()} ──${C.x}  ${C.d}(${(statSync(file).size / 1e6).toFixed(1)} MB, ${isAab ? 'AAB' : 'APK'}${PLAY ? ', Play build' : ''})${C.x}\n`);

// Resource names are stored as plain strings in both formats.
const res = entry(isAab ? 'base/resources.pb' : 'resources.arsc');
const hasRes = (name) => res.includes(Buffer.from(name, 'utf8')) || res.includes(Buffer.from(name, 'utf16le'));
check('Firebase app id is inside (google_app_id)', hasRes('google_app_id'), 'built without android/app/google-services.json');
check('push sender id is inside (gcm_defaultSenderId)', hasRes('gcm_defaultSenderId'));
check('Google sign-in client id is inside (default_web_client_id)', hasRes('default_web_client_id'));

// The web bundle: every JS file under assets/public/assets.
const jsFiles = listing.filter((p) => p.startsWith(`${root}assets/public/assets/`) && p.endsWith('.js'));
check('the web app is bundled inside', jsFiles.length > 5, `${jsFiles.length} JS files`);
const js = Buffer.concat(jsFiles.map(entry)).toString('latin1');
check(`web bundle carries version ${pkg.version}`, js.includes(pkg.version), 'the app would report a different version');
// A build with no Sentry key reports nothing: a tester's crash is never heard of.
// (v1.6.5–v1.6.7's first local builds had none; the key was only in GitHub's secrets.)
check('crash reporting is configured (Sentry key inside)', /https:\/\/[0-9a-f]{32}@[a-z0-9.-]*sentry\.io\/\d+/.test(js),
  'set VITE_SENTRY_DSN in .env before building');
check('the offline food list is bundled', listing.some((p) => /assets\/public\/assets\/common-foods-.*\.js$/.test(p)));

// Dex class names are plain strings too.
const dex = Buffer.concat(listing.filter((p) => /(^|\/)classes\d*\.dex$/.test(p)).map(entry));
check('launcher class is lowercase com/fitflow/app/MainActivity', dex.includes(Buffer.from('Lcom/fitflow/app/MainActivity;')) && !dex.includes(Buffer.from('Lcom/Fitflow/')));

if (PLAY) {
  check('Play build: no Stripe checkout endpoint in the bundle', !/createCheckoutSession|checkout\.stripe\.com/i.test(js), 'Play policy forbids external checkout in a store bundle');
} else {
  check('sideload build: Stripe checkout is present', /createCheckoutSession/i.test(js), 'the APK would say "Billing is being configured"');
}

console.log(`\n${C.b}Result: ${fail ? C.r : C.g}${pass}/${pass + fail}${C.x}${C.b} checks passed${C.x}\n`);
process.exit(fail ? 1 : 0);
