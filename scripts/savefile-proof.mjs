/**
 * proof:savefile - "Export my data" must really hand the user a file in the app.
 *
 * Found on a phone: the export said "Data exported" but nothing was saved,
 * because Android's WebView ignores a download started from a blob: link.
 * Source guard with a control (the old code must NOT pass).
 *
 * Run: npm run proof:savefile
 */
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const settings = read('src/pages/Settings.tsx');
const helper = read('src/lib/saveFile.ts');
const pkg = JSON.parse(read('package.json'));

// The export path must not do its own blob download any more.
const exportFn = (s) => (s.match(/const exportData = async \(\) => \{[\s\S]*?\n  \};/) || [''])[0];
const usesBlobDownload = (s) => /createObjectURL/.test(s) && /\.download\s*=/.test(s);
ok('Settings export goes through saveTextFile', /saveTextFile\(/.test(exportFn(settings)));
ok('Settings export no longer does a bare blob download', !usesBlobDownload(exportFn(settings)));
ok('CONTROL: the old export code is caught by the blob-download check',
  usesBlobDownload('const url = URL.createObjectURL(blob); a.download = "x";'));

// The app path writes a real file and opens the Share sheet.
ok('native path writes the file with Filesystem', /Filesystem\.writeFile\(/.test(helper));
ok('native path opens the Share sheet with that file', /Share\.share\(\{[^}]*url:\s*written\.uri/.test(helper));
ok('a cancelled share sheet is not an error', /cancel/i.test(helper));
ok('plugins are pinned to exact versions', /^\d/.test(pkg.dependencies['@capacitor/share']) && /^\d/.test(pkg.dependencies['@capacitor/filesystem']));

// The CSV button must be wired all the way: button -> exporter -> csv + save.
const csvFn = (settings.match(/const exportWorkoutsCsv = async \(\) => \{[\s\S]*?\n  \};/) || [''])[0];
ok('the CSV row is a real button wired to exportWorkoutsCsv', /onClick=\{exportWorkoutsCsv\}[\s\S]{0,200}data-testid="export-csv"/.test(settings));
ok('exportWorkoutsCsv builds the CSV and hands it to saveTextFile', /workoutsToCsv\(/.test(csvFn) && /saveTextFile\(/.test(csvFn));
ok('CONTROL: a button with no handler would be caught', !/onClick=\{exportWorkoutsCsv\}/.test('<button data-testid="export-csv">'));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
