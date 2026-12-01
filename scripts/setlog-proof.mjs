/**
 * proof:setlog — per-set strength logging and the plate calculator.
 *
 * Run: npm run proof:setlog
 */
import {
  cleanSet, seedSets, estimate1RM, workingSets, topSet, setVolume, summarizeSets, setsToSave, logVolume, platesFor, MAX_SETS,
} from '../src/lib/setLog.ts';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── Sets ────────────────────────────────────────────────────────────────────
const pyramid = [
  { weight: 20, reps: 10, warmup: true },
  { weight: 60, reps: 10 },
  { weight: 70, reps: 8, rpe: 8 },
  { weight: 80, reps: 6, rpe: 9.5 },
];
const sum = summarizeSets(pyramid);
ok('warm-up sets are not working sets', workingSets(pyramid).length === 3);
ok('summary counts working sets only', sum.sets === 3, String(sum.sets));
ok('top set = best estimated 1RM (80x6 = 96 beats 70x8 = 88.7)', sum.weight === 80 && sum.reps === 6, `${sum.weight}x${sum.reps}`);
ok('volume = working sets only (600+560+480)', sum.volume === 1640, String(sum.volume));
ok('CONTROL: counting the warm-up would give 1840', setVolume(pyramid.map((s) => ({ ...s, warmup: false }))) === 1840);
ok('Epley 1RM matches the old PR formula (100 x 5 = 116.7)', estimate1RM(100, 5) === 116.7);
ok('no reps or no weight = no 1RM', estimate1RM(100, 0) === 0 && estimate1RM(0, 10) === 0);
ok('ties go to the heavier set (100x1 vs 93.75x3 style)', topSet([{ weight: 90, reps: 3 }, { weight: 93, reps: 2 }]).weight === 93);
ok('all warm-ups -> empty summary, not a crash', eq(summarizeSets([{ weight: 20, reps: 5, warmup: true }]), { sets: 0, reps: 0, weight: 0, volume: 0, best1RM: 0 }));

// ── Cleaning ────────────────────────────────────────────────────────────────
ok('junk input is clamped, never NaN', eq(cleanSet({ weight: 'abc', reps: -4 }), { weight: 0, reps: 0 }));
ok('RPE outside 6-10 is dropped; inside is kept to half steps', cleanSet({ weight: 50, reps: 5, rpe: 11 }).rpe === undefined && cleanSet({ weight: 50, reps: 5, rpe: 8.3 }).rpe === 8.5);
ok('seedSets makes n rows, capped at MAX_SETS', seedSets(3, 60, 10).length === 3 && seedSets(99, 1, 1).length === MAX_SETS);

// ── What gets saved ─────────────────────────────────────────────────────────
const rows = [{ weight: 60, reps: 10, done: true }, { weight: 70, reps: 8 }, { weight: 80, reps: 6, done: true }];
ok('ticked sets are saved when any were ticked', setsToSave(rows).length === 2 && setsToSave(rows)[1].weight === 80);
ok('nothing ticked -> every row with reps is saved (old behaviour)', setsToSave(rows.map(({ done, ...r }) => r)).length === 3);
ok('the "done" flag is not stored', setsToSave(rows).every((s) => !('done' in s)));
ok('empty rows are not saved', setsToSave([{ weight: 60, reps: 0 }]).length === 0);

// ── Old documents still read the same ───────────────────────────────────────
ok('old log volume = sets x reps x weight', logVolume({ sets: 3, reps: 10, weight: 60 }) === 1800);
ok('per-set log volume uses the real sets', logVolume({ sets: 3, reps: 6, weight: 80, setLog: pyramid }) === 1640);
ok('missing fields read as 0, never NaN', logVolume({}) === 0 && logVolume(null) === 0);

// ── Plate calculator ────────────────────────────────────────────────────────
const p100 = platesFor(100, 'kg');
ok('100 kg = 20 kg bar + 25+15 per side', eq(p100.perSide, [25, 15]) && p100.loaded === 100 && p100.shortBy === 0, p100.perSide.join('+'));
ok('225 lb = 45 lb bar + two 45s per side', eq(platesFor(225, 'lb').perSide, [45, 45]), platesFor(225, 'lb').perSide.join('+'));
ok('205 lb = 45 + 35 per side', eq(platesFor(205, 'lb').perSide, [45, 35]), platesFor(205, 'lb').perSide.join('+'));
ok('315 lb = three 45s per side', eq(platesFor(315, 'lb').perSide, [45, 45, 45]));
ok('62.5 kg = 20 + 1.25 per side', eq(platesFor(62.5, 'kg').perSide, [20, 1.25]), platesFor(62.5, 'kg').perSide.join('+'));
ok('the empty bar needs no plates', platesFor(20, 'kg').perSide.length === 0 && !platesFor(20, 'kg').belowBar);
ok('lighter than the bar is flagged, not negative plates', platesFor(15, 'kg').belowBar && platesFor(15, 'kg').perSide.length === 0);
const odd = platesFor(101, 'kg');
ok('a weight the plates cannot make says how far short', odd.loaded === 100 && odd.shortBy === 1, `${odd.loaded} short ${odd.shortBy}`);
ok('every answer adds back up: bar + 2 x side = loaded', [47.5, 102.5, 140, 187.5, 250].every((t) => {
  const r = platesFor(t, 'kg'); return r.bar + 2 * r.perSide.reduce((a, b) => a + b, 0) === r.loaded && r.loaded <= t;
}));
ok('CONTROL: a wrong answer would fail the sum check', !(20 + 2 * (25 + 20) === 100));

// ── Progress per exercise ───────────────────────────────────────────────────
const { exerciseProgress } = await import('../src/lib/setLog.ts');
const day = (d) => ({ toMillis: () => Date.UTC(2026, 10, d) });
const hist = [
  { timestamp: day(20), exerciseLogs: [{ exerciseId: 'bench', name: 'Bench Press', sets: 3, reps: 8, weight: 60 }] },          // old shape
  { timestamp: day(10), exerciseLogs: [{ exerciseId: 'squat', name: 'Squat', sets: 3, reps: 5, weight: 100 }] },               // other lift
  { timestamp: day(25), exerciseLogs: [{ exerciseId: 'bench', name: 'Bench Press', setLog: [
    { weight: 100, reps: 1, warmup: true }, { weight: 70, reps: 6 }, { weight: 65, reps: 8 }] }] },                            // warm-up heavier than work
  { timestamp: day(28), exerciseLogs: [{ exerciseId: 'ai-gen-123', name: 'bench press', sets: 3, reps: 5, weight: 72.5 }] },  // AI id, same name
  { timestamp: 'bad', exerciseLogs: [{ exerciseId: 'bench', sets: 1, reps: 1, weight: 500 }] },                               // junk date
];
const pts = exerciseProgress(hist, 'bench', 'Bench Press');
ok('one point per session with this lift, oldest first', pts.length === 3 && pts[0].at < pts[1].at && pts[1].at < pts[2].at, String(pts.length));
ok('old single-entry logs still chart (60 x 8)', pts[0].weight === 60 && pts[0].reps === 8);
ok('a heavy warm-up never becomes the point (70 x 6, not 100 x 1)', pts[1].weight === 70 && pts[1].reps === 6, `${pts[1].weight}x${pts[1].reps}`);
ok('matched by name when an AI plan gave its own id', pts[2].weight === 72.5);
ok('other lifts and junk dates are ignored', !pts.some((p) => p.weight === 100 || p.weight === 500));
ok('points carry the estimated 1RM', pts[0].e1rm === estimate1RM(60, 8));
ok('no sessions -> empty, not a crash', exerciseProgress([], 'bench').length === 0 && exerciseProgress([{}], 'bench').length === 0);

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
