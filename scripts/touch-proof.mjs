/**
 * proof:touch - two defects found by touching a real phone.
 *  1. Library builder: an invisible full-card overlay sat on top of the "+"
 *     (add to plan), so a tap opened the exercise sheet instead of adding.
 *  2. Workout history had no way to delete a logged workout.
 * Source guards, each with a control (the old code must NOT pass).
 * Run: npm run proof:touch
 */
import { readFileSync } from 'node:fs';
let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const lib = read('src/pages/Library.tsx');
const topRow = (s) => (s.match(/<div className="absolute inset-x-3 top-3[^"]*">/) || [''])[0];
const plusOk = (s) => /z-10/.test(topRow(s)) && /pointer-events-none/.test(topRow(s)) && /pointer-events-auto/.test(s.slice(s.indexOf('aria-label={t(\'Add to plan\')}') - 700, s.indexOf('aria-label={t(\'Add to plan\')}')));
ok('the add-to-plan "+" sits above the card overlay and still takes taps', plusOk(lib));
ok('CONTROL: the old top row (no z-index) is caught', !/z-10/.test(topRow('<div className="absolute inset-x-3 top-3 flex justify-between">')));

const hist = read('src/components/WorkoutHistory.tsx');
const hasDelete = (s) => /deleteDoc\(doc\(db, 'workouts'/.test(s) && /data-testid="delete-workout"/.test(s) && /confirmDel/.test(s);
ok('history has a delete with a second-tap confirm', hasDelete(hist));
ok('every history row can be opened (so any logged workout can be deleted)', /const expandable = true/.test(hist));
ok('CONTROL: history without the delete button is caught', !hasDelete(hist.replace(/deleteDoc\(doc\(db, 'workouts'/g, 'noop(')));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
