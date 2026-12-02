/**
 * proof:csv - the workout CSV export.
 * Run: npm run proof:csv
 */
import { workoutsToCsv, csvCell, CSV_COLUMNS } from '../src/lib/workoutCsv.ts';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); };

// A tiny CSV reader (RFC 4180) so the checks read the output the way Excel would.
const parse = (text) => {
  const rows = []; let row = [], cell = '', q = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\r') { /* skip */ }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  return rows;
};

const day = new Date(2026, 10, 22, 9, 30);               // 22 Nov 2026, local
const workouts = [
  { type: 'Strength', title: 'Push day', duration: 45, caloriesBurned: 300, timestamp: { toDate: () => day },
    exerciseLogs: [
      { name: 'Bench Press', setLog: [{ weight: 40, reps: 10, warmup: true }, { weight: 80, reps: 8, rpe: 8 }, { weight: 80, reps: 7, rpe: 9 }] },
      { name: 'Old exercise', sets: 3, reps: 12, weight: 20 },
    ] },
  { type: 'Running', duration: 30, caloriesBurned: 250, timestamp: day, distanceKm: 5.2, movingSeconds: 1500 },
  { type: 'Strength', title: '=HYPERLINK("http://evil","x")', duration: 10, timestamp: day,
    exerciseLogs: [{ name: 'Curl, "heavy"\nline2', setLog: [{ weight: 15, reps: 12 }] }] },
];
const csv = workoutsToCsv(workouts);
const rows = parse(csv);

ok('header has every column in order', rows[0].join(',') === CSV_COLUMNS.join(','));
ok('starts with a BOM and uses CRLF (opens cleanly in Excel)', csv.charCodeAt(0) === 0xFEFF && csv.includes('\r\n'));
ok('one row per set: 3 bench sets + 1 legacy + 1 run + 1 curl = 6 data rows', rows.length - 1 === 6, String(rows.length - 1));
const col = (n) => CSV_COLUMNS.indexOf(n);
const bench = rows.filter((r) => r[col('exercise')] === 'Bench Press');
ok('sets are numbered 1..3', bench.map((r) => r[col('set')]).join() === '1,2,3');
ok('warm-up is flagged, working sets are not', bench.map((r) => r[col('warmup')]).join() === 'yes,no,no');
ok('weight, reps and RPE are in their columns', bench[1][col('weight_kg')] === '80' && bench[1][col('reps')] === '8' && bench[1][col('rpe')] === '8');
ok('an unrated set has an empty RPE (not 0)', bench[0][col('rpe')] === '');
ok('date is the local calendar date', bench[0][col('date')] === '2026-11-22', bench[0][col('date')]);
const old = rows.find((r) => r[col('exercise')] === 'Old exercise');
ok('an old workout falls back to its summary row (3 x 12 @ 20)', old && old[col('set')] === '3' && old[col('reps')] === '12' && old[col('weight_kg')] === '20');
const run = rows.find((r) => r[col('type')] === 'Running');
ok('a GPS run carries distance and moving time', run && run[col('distance_km')] === '5.2' && run[col('moving_s')] === '1500');
const evil = rows.find((r) => r[col('workout')].includes('HYPERLINK'));
ok('a title starting with = is defused with an apostrophe', evil && evil[col('workout')].startsWith("'="));
const curl = rows.find((r) => r[col('exercise')].startsWith('Curl'));
ok('commas, quotes and newlines in a name survive a round trip', curl && curl[col('exercise')] === 'Curl, "heavy"\nline2');
ok('every row has exactly the header\'s column count', rows.every((r) => r.length === CSV_COLUMNS.length));
ok('an empty history is just the header', parse(workoutsToCsv([])).length === 1);

// CONTROLS: the naive version must fail the same checks.
const naive = (v) => String(v);
ok('CONTROL: without quoting, a comma in a name would shift columns', naive('Curl, "heavy"').split(',').length > 1 && csvCell('Curl, "heavy"').startsWith('"'));
ok('CONTROL: without the guard, "=" would be left to run as a formula', !naive('=1+1').startsWith("'") && csvCell('=1+1', true).startsWith("'"));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
