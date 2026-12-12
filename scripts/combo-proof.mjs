// Streak combo + full-day bonus pure-logic proof — npm run proof:combo
//
// Proves functions/src/comboCore.ts (owner rules 2026-12-12: x5 from a 5-day
// streak, x10 on a full day, paid once as a top-up) and that the server's copy
// of the calorie target and step goal agrees with the app's
// (src/lib/nutritionTargets.ts computeDailyTargets, src/services/missionUtils.ts).
//
// Controls, because a check that cannot fail proves nothing:
//   MUTANT  the proof re-runs itself against copies of comboCore with one rule
//           broken each; every child run MUST exit non-zero.

import { spawnSync } from 'node:child_process';
import { writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const CORE = process.env.COMBO_CORE_PATH || join(HERE, '../functions/src/comboCore.ts');
const IS_MUTANT = !!process.env.COMBO_CORE_PATH;
const mod = await import(pathToFileURL(CORE).href);
const K = mod.default && !mod.multiplierFor ? mod.default : mod;

const C = { g: '\x1b[32m', r: '\x1b[31m', b: '\x1b[1m', d: '\x1b[2m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) pass++; else fail++;
  if (!IS_MUTANT || !ok) console.log(`  ${ok ? C.g + 'PASS' : C.r + 'FAIL'}${C.x} ${name}${!ok && detail ? `  ${C.d}— ${detail}${C.x}` : ''}`);
};
const section = (t) => { if (!IS_MUTANT) console.log(`\n${C.b}${t}${C.x}`); };
if (!IS_MUTANT) console.log(`\n${C.b}── Streak combo + full-day proof ──${C.x}`);

// ── Multiplier ───────────────────────────────────────────────────────────────
section('Multiplier');
const T = [true, true, true, true];
check('x1 with no streak', K.multiplierFor(false, [false, false, false, false]) === 1);
check('x1 on day 4 of a streak (3 days before today)', K.multiplierFor(false, [true, true, true, false]) === 1);
check('x1 when a day in the middle is missing', K.multiplierFor(false, [true, false, true, true]) === 1);
check('x5 on day 5 (four days before today all acted)', K.multiplierFor(false, T) === 5);
check('x10 on a full day, streak or not', K.multiplierFor(true, [false, false, false, false]) === 10 && K.multiplierFor(true, T) === 10);
check('x1 when the window is short (bad input)', K.multiplierFor(false, [true, true]) === 1);

// ── Combo window ─────────────────────────────────────────────────────────────
section('Combo window (the 4 days before today)');
check('window is the 4 previous days, newest first', K.comboWindow('2026-12-12').join() === '2026-12-11,2026-12-10,2026-12-09,2026-12-08');
check('window crosses a month', K.comboWindow('2026-03-02').join() === '2026-03-01,2026-02-28,2026-02-27,2026-02-26');
check('window crosses a year', K.comboWindow('2027-01-02').join() === '2027-01-01,2026-12-31,2026-12-30,2026-12-29');

// ── Full-day bonus ───────────────────────────────────────────────────────────
section('Full-day top-up');
check('x1 day: 165 base, 165 paid -> top-up 1,485 (total 1,650)', K.fullDayBonus(165, 165) === 1485);
check('x5 day: 165 base, 825 paid -> top-up 825 (total 1,650)', K.fullDayBonus(165, 825) === 825);
check('already x10: top-up 0', K.fullDayBonus(165, 1650) === 0);
check('never negative', K.fullDayBonus(10, 9999) === 0);
check('garbage in -> 0', K.fullDayBonus(NaN, -5) === 0 && K.fullDayBonus('x', undefined) === 0);
// Ten random days: whatever was paid, base + top-up lands on exactly base x 10.
let lands = true;
for (let i = 0; i < 2000; i++) {
  const base = Math.floor(Math.random() * 900);
  const mult = Math.random() < 0.5 ? 1 : 5;
  const paid = base * mult;
  if (paid + K.fullDayBonus(base, paid) !== base * 10) lands = false;
}
check('2,000 random days: paid + top-up == base x 10', lands);

// ── Calories and steps ───────────────────────────────────────────────────────
section('Calorie row (85-115% of target) and step goal');
check('2,000 of 2,000 kcal is on target', K.caloriesOnTarget(2000, 2000));
check('1,700 of 2,000 (85%) is on target', K.caloriesOnTarget(1700, 2000));
check('1,699 of 2,000 is under', !K.caloriesOnTarget(1699, 2000));
check('2,300 of 2,000 (115%) is on target', K.caloriesOnTarget(2300, 2000));
check('2,301 of 2,000 is over', !K.caloriesOnTarget(2301, 2000));
check('target 0 is never on target', !K.caloriesOnTarget(0, 0));
check('full day needs all three', K.missingForFullDay({ workouts: 1, consumed: 2000, target: 2000, steps: 10000 }).length === 0);
check('no workout -> missing workout', K.missingForFullDay({ workouts: 0, consumed: 2000, target: 2000, steps: 10000 }).join() === 'workout');
check('a personal 6,000 goal: 6,000 steps is a full day', K.missingForFullDay({ workouts: 1, consumed: 2000, target: 2000, steps: 6000, stepGoal: 6000 }).length === 0);
check('a personal 12,000 goal: 10,000 steps is not', K.missingForFullDay({ workouts: 1, consumed: 2000, target: 2000, steps: 10000, stepGoal: 12000 }).join() === 'steps');
check('a forged goal of 1 step is lifted to 1,000', K.clampStepGoal(1) === 1000 && K.clampStepGoal("x") === 10000);
check('calories over target count, like the mission', K.missingForFullDay({ workouts: 1, consumed: 2600, target: 2000, steps: 10000 }).length === 0);
check('calories under 85% do not', K.missingForFullDay({ workouts: 1, consumed: 1600, target: 2000, steps: 10000 }).join() === 'calories');
check('9,999 steps -> missing steps', K.missingForFullDay({ workouts: 1, consumed: 2000, target: 2000, steps: 9999 }).join() === 'steps');
check('target: goal default (fat loss 1,800)', K.calorieTargetFor({ goal: 'fat_loss' }, 1) === 1800);
check('target: the user’s own number wins', K.calorieTargetFor({ goal: 'fat_loss', macroTargets: { calorieTarget: 2100 } }, 1) === 2100);
check('target: grams mode derives it (150p 200c 60f = 1,940)', K.calorieTargetFor({ macroTargets: { mode: 'grams', proteinG: 150, carbsG: 200, fatsG: 60 } }, 1) === 1940);
check('target: a workout-day override wins on that weekday', K.calorieTargetFor({ goal: 'general', dayTargets: { enabled: true, schedule: { 1: 'workout' }, workout: { calories: 2600 } } }, 1) === 2600);
check('target: the override is off on other weekdays', K.calorieTargetFor({ goal: 'general', dayTargets: { enabled: true, schedule: { 1: 'workout' }, workout: { calories: 2600 } } }, 2) === 2200);
check('local day start for UTC+8', K.localDayStartMs('2026-12-12', 8) === Date.parse('2026-12-11T16:00:00Z'));

// ── Agreement with the app ───────────────────────────────────────────────────
if (!IS_MUTANT) {
  section('Server copy agrees with the app');
  const nt = await import(pathToFileURL(join(HERE, '../src/lib/nutritionTargets.ts')).href);
  const N = nt.default && !nt.computeDailyTargets ? nt.default : nt;
  const mu = await import(pathToFileURL(join(HERE, '../src/services/missionUtils.ts')).href);
  const M = mu.default && !mu.STEPS_GOAL ? mu.default : mu;
  check('STEPS_GOAL matches missionUtils', K.STEPS_GOAL === M.STEPS_GOAL, `${K.STEPS_GOAL} vs ${M.STEPS_GOAL}`);
  const goals = [undefined, 'fat_loss', 'muscle_gain', 'general', 'maintain'];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  let agree = 0, first = '';
  const N_CASES = 5000;
  for (let i = 0; i < N_CASES; i++) {
    const p = { goal: pick(goals), weight: 50 + Math.random() * 60 };
    const r = Math.random();
    if (r < 0.3) p.macroTargets = { mode: 'percent', calorieTarget: pick([undefined, 0, -5, 1500, 2100.6, 3200, NaN]) };
    else if (r < 0.55) p.macroTargets = { mode: 'grams', proteinG: Math.random() * 250, carbsG: Math.random() * 350, fatsG: Math.random() * 120, calorieTarget: pick([undefined, 1900]) };
    else if (r < 0.65) p.macroTargets = { mode: 'grams', proteinG: 0, carbsG: 0, fatsG: 0 };
    if (Math.random() < 0.4) {
      const sched = {};
      for (let d = 0; d < 7; d++) sched[String(d)] = pick(['workout', 'rest', 'base', undefined]);
      p.dayTargets = { enabled: Math.random() < 0.8, schedule: sched, workout: { calories: pick([undefined, 0, 2600]) }, rest: { calories: pick([undefined, 1700]) } };
    }
    const date = new Date(2026, 11, 6 + Math.floor(Math.random() * 7), 12);
    const app = N.computeDailyTargets(p, date).calories;
    const srv = K.calorieTargetFor(p, date.getDay());
    if (app === srv) agree++; else if (!first) first = `${JSON.stringify(p)} weekday ${date.getDay()}: app ${app} vs server ${srv}`;
  }
  check(`calorie target agrees on ${N_CASES.toLocaleString()} random profiles`, agree === N_CASES, `${agree}/${N_CASES}; first: ${first}`);
}

// ── Mutants: each broken rule MUST make this proof fail ──────────────────────
if (!IS_MUTANT) {
  section('Mutants (each must be caught)');
  const src = readFileSync(CORE, 'utf8');
  const MUTANTS = [
    ['x5 from a 4-day streak (window of 3)', 'Array.from({ length: COMBO_STREAK_DAYS - 1 }', 'Array.from({ length: COMBO_STREAK_DAYS - 2 }'],
    ['any acted day gives x5 (some instead of every)', 'actedBefore.every(Boolean)', 'actedBefore.some(Boolean)'],
    ['top-up ignores what was already paid', 'clean(baseToday) * FULL_DAY_MULT - clean(paidToday)', 'clean(baseToday) * FULL_DAY_MULT'],
    ['calorie band 80% instead of 85%', 'consumed >= target * 0.85', 'consumed >= target * 0.80'],
    ['day-by-day override ignored', 'if (typeof c === "number" && c > 0) calories = roundCal(c);', ''],
  ];
  for (const [name, from, to] of MUTANTS) {
    if (!src.includes(from)) { check(`MUTANT ${name}`, false, 'mutation site not found'); continue; }
    const path = join(HERE, `../functions/src/.comboCore.mutant.${process.pid}.ts`);
    writeFileSync(path, src.replace(from, to));
    const r = spawnSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url)], {
      env: { ...process.env, COMBO_CORE_PATH: path }, encoding: 'utf8',
    });
    unlinkSync(path);
    check(`MUTANT caught: ${name}`, r.status !== 0, 'the broken rule passed every check');
  }
}

if (!IS_MUTANT) console.log(`\n${fail ? C.r : C.g}${C.b}${pass}/${pass + fail} passed${C.x}\n`);
process.exit(fail ? 1 : 0);
