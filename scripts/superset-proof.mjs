/**
 * proof:superset - superset grouping, labels, rest rule and link toggling.
 * Run: npm run proof:superset
 */
import { groupAt, supersetLabel, roundComplete, shouldRest, toggleLink, isLinkedToNext, normalise } from '../src/lib/superset.ts';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); };
const ex = (name, superset) => (superset ? { name, superset } : { name });
const set = (done) => ({ weight: 50, reps: 10, done });

// Grouping
const s = [ex('Bench', 's1'), ex('Row', 's1'), ex('Squat'), ex('Curl', 's2'), ex('Pushdown', 's2'), ex('Face pull', 's2')];
ok('an unlinked exercise is its own group', groupAt(s, 2).join() === '2');
ok('a pair groups together from either end', groupAt(s, 0).join() === '0,1' && groupAt(s, 1).join() === '0,1');
ok('a triple groups together', groupAt(s, 4).join() === '3,4,5');
ok('the same id on NON-adjacent exercises does not group', groupAt([ex('A', 'x'), ex('B'), ex('C', 'x')], 0).join() === '0');
ok('labels run A1 A2, then B1 B2 B3, none for a single', ['A1', 'A2', '', 'B1', 'B2', 'B3'].every((l, i) => supersetLabel(s, i) === l),
  [0, 1, 2, 3, 4, 5].map((i) => supersetLabel(s, i)).join(','));

// Rest rule: A1 (member 0) and B1 (member 1), 3 sets each.
const fresh = () => [[set(false), set(false), set(false)], [set(false), set(false), set(false)]];
let g = fresh(); g[0][0].done = true;
ok('after A set 1 alone the round is not complete -> no rest, go to B', !roundComplete(g, 0, 0) && !shouldRest(g, 0, 0, true));
g[1][0].done = true;
ok('after B set 1 the round is complete -> rest', roundComplete(g, 1, 0) && shouldRest(g, 1, 0, true));
ok('ticking the LAST member first does not rest either (order does not matter)', (() => { const h = fresh(); h[1][0].done = true; return !shouldRest(h, 1, 0, true); })());
ok('a partner with fewer sets does not block the round', (() => { const h = [[set(false), set(false), set(false)], [set(false)]]; h[1][0].done = true; h[0][1].done = true; return roundComplete(h, 0, 1); })());
// last round of the last exercise: nothing left -> no rest
const done = [[set(true), set(true), set(true)], [set(true), set(true), set(false)]];
done[1][2].done = true;
ok('the very last set of the session starts no rest', !shouldRest(done, 1, 2, false));
ok('the last round still rests when a next exercise follows', shouldRest(done, 1, 2, true));
ok('a warm-up set in the table counts like any other tick', (() => { const h = [[{ ...set(true), warmup: true }, set(false)], [set(true), set(false)]]; return roundComplete(h, 1, 0); })());

// Linking
let l = [ex('A'), ex('B'), ex('C'), ex('D')];
l = toggleLink(l, 0);
ok('linking 0-1 makes a pair', isLinkedToNext(l, 0) && !isLinkedToNext(l, 1));
l = toggleLink(l, 1);
ok('linking 1-2 extends it to a triple', groupAt(l, 0).join() === '0,1,2');
l = toggleLink(l, 1);
ok('unlinking 1-2 splits the triple and leaves a pair + a single', groupAt(l, 0).join() === '0,1' && groupAt(l, 2).join() === '2' && !('superset' in l[2]), JSON.stringify(l.map((e) => e.superset ?? '-')));
l = toggleLink(l, 0);
ok('unlinking the last pair clears every id (no stray keys)', l.every((e) => !('superset' in e)), JSON.stringify(l));
const merged = toggleLink(toggleLink(toggleLink([ex('A'), ex('B'), ex('C'), ex('D')], 0), 2), 1);
ok('linking two pairs together merges them into one group of four', groupAt(merged, 0).join() === '0,1,2,3');
ok('toggling past the end does nothing', toggleLink([ex('A')], 0).length === 1 && !('superset' in toggleLink([ex('A')], 0)[0]));
ok('normalise drops a lone id', !('superset' in normalise([ex('A', 'z'), ex('B')])[0]));
ok('no undefined values are ever produced (Firestore rejects them)', JSON.stringify(Object.values(l.flatMap((e) => Object.values(e)))).indexOf('null') === -1 && l.every((e) => Object.values(e).every((v) => v !== undefined)));

// CONTROLS
ok('CONTROL: without the round rule, ticking A1 would rest before B1 (the bug a superset exists to avoid)',
  (() => { const h = fresh(); h[0][0].done = true; const naive = h[0].some((r, j) => j !== 0 && !r.done); return naive === true && shouldRest(h, 0, 0, true) === false; })());
ok('CONTROL: grouping non-adjacent ids would wrongly join A and C', (() => { const L = [ex('A', 'x'), ex('B'), ex('C', 'x')]; return L.filter((e) => e.superset === 'x').length === 2 && groupAt(L, 0).length === 1; })());

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
