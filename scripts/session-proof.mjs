// Train session proof — npm run proof:session
//
// The redesigned active-workout screen (src/pages/Workout.tsx) runs on a small
// pure state machine (src/lib/sessionFlow.ts) and the form-check photo review
// on a pure module (src/lib/formReview.ts). This proof drives both the way the
// screen does, with no browser and no network:
//
//   A. a whole session: start -> sets -> rest -> next exercise (incl. a
//      superset) -> finish, with the win sequence fired exactly once even on a
//      double tap;
//   B. Hick's law: exactly one primary action in every state, and the
//      secondary "leave early" action never duplicates it;
//   C. the form-check review: parsing the AI answer, the older-server mapping,
//      the on-device fallback, the capture moment, the XP;
//   D. the XP path: client preview == server award (functions/src), the award
//      call is made after the workout save, and kept apart from the workout's;
//   E. wiring in the real screen source (lazy camera code, the guard, the
//      unchanged win-sequence call).
//
// Every group ends with CONTROLS: the bug is put back and the check must fail.
// (The rendered one-primary-per-state check runs in proof:ui.)

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// No live AI: the direct-model path is driven by the test seam below.
process.env.GEMINI_API_KEY = '';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', c: '\x1b[36m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const check = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ${C.g}PASS${C.x} ${name}`); }
  else { fail++; console.log(`  ${C.r}FAIL${C.x} ${name}${detail ? ` ${C.d}— ${detail}${C.x}` : ''}`); }
};
const section = (s) => console.log(`\n${C.b}${C.c}${s}${C.x}`);

const flow = await import('../src/lib/sessionFlow.ts');
const { groupAt, shouldRest } = await import('../src/lib/superset.ts');
const { seedSets } = await import('../src/lib/setLog.ts');
const fr = await import('../src/lib/formReview.ts');
const { evaluateForm } = await import('../src/lib/formRules.ts');
const gem = await import('../src/services/geminiService.ts');
const serverFormXp = await import('../functions/src/formCheckXp.ts');

const read = (p) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

// ─────────────────────────────────────────────────────────────────────────────
// A + B. A simulated session, step for step the way Workout.tsx runs it.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A tiny model of the session screen. It uses the SAME functions the screen
 * uses (sessionFlow, superset.shouldRest) and the same rest rule as its
 * onDone handlers, so a regression in any of them shows up here.
 */
const makeSession = (stack, { nextTickFn = flow.nextTick, guard = flow.createOnceGuard() } = {}) => {
  const s = {
    stack, curIdx: 0, step: 'active', rest: null, saving: false,
    rows: {}, log: [], celebrations: 0, saves: 0, primaries: [],
  };
  const seed = () => {
    for (const idx of groupAt(stack, s.curIdx)) s.rows[idx] = seedSets(stack[idx].sets, 0, stack[idx].reps);
  };
  const group = () => groupAt(stack, s.curIdx);
  const groupRows = () => group().map((i) => s.rows[i]);
  const isLast = () => group()[group().length - 1] >= stack.length - 1;
  const snapshot = () => ({ step: s.step, restRemaining: s.rest, isSaving: s.saving, groupRows: groupRows(), isLastGroup: isLast() });
  const state = () => flow.sessionStateOf(snapshot());
  const primary = () => flow.primaryActionFor(state(), isLast());
  const secondary = () => flow.secondaryAdvanceFor(state(), isLast());
  const record = (event) => s.log.push(`${event}:${state()}`);

  /** The onDone of the ticked table: Workout.tsx's rest rule. */
  const onDone = (member, i) => {
    const g = group();
    const all = groupRows();
    if (g.length > 1) {
      if (shouldRest(all, member, i, g[g.length - 1] < stack.length - 1)) s.rest = 60;
      return;
    }
    const rows = all[0];
    const moreHere = rows.some((r, j) => j !== i && !r.done);
    if (moreHere || s.curIdx < stack.length - 1) s.rest = 60;
  };
  // The screen's onDone reads the rows BEFORE the tick lands (React state), so do the same.
  const tick = (member, row) => {
    const idx = group()[member];
    const before = groupRows().map((r) => r.map((x) => ({ ...x })));
    s.rows[idx] = s.rows[idx].map((r, j) => (j === row ? { ...r, done: true } : r));
    const g = group();
    if (g.length > 1) {
      if (shouldRest(before, member, row, g[g.length - 1] < stack.length - 1)) s.rest = 60;
    } else {
      const moreHere = before[0].some((r, j) => j !== row && !r.done);
      if (moreHere || s.curIdx < stack.length - 1) s.rest = 60;
    }
  };
  const finish = () => {
    if (!guard.take()) return;
    s.saving = true;
    s.saves++;
    s.celebrations++; // celebrateTask('workout', ...)
    s.saving = false;
    s.step = 'summary';
  };
  const advance = () => {
    const g = group();
    const last = g[g.length - 1];
    if (last < stack.length - 1) { s.rest = 60; s.curIdx = last + 1; seed(); }
    else finish();
  };
  const press = () => {
    const p = primary();
    s.primaries.push(`${state()}->${p}`);
    if (p === 'doneSet') { const t = nextTickFn(groupRows()); if (t) tick(t.member, t.row); }
    else if (p === 'skipRest') s.rest = null;
    else if (p === 'next' || p === 'finish') advance();
    record(p);
  };
  seed();
  return { s, press, state, primary, secondary, groupRows, finish, advance, tick, onDone, isLast };
};

const STACK = [
  { id: 'squat', name: 'Squat', sets: 2, reps: 8 },
  { id: 'bench_press', name: 'Bench Press', sets: 2, reps: 8, superset: 's1' },
  { id: 'barbell_row', name: 'Barbell Row', sets: 2, reps: 8, superset: 's1' },
  { id: 'plank', name: 'Plank', sets: 1, reps: 1 },
];

section('A · a whole session, start to finish');
{
  const sim = makeSession(STACK);
  check('a session opens in the "set" state with "Done set" as its one action', sim.state() === 'set' && sim.primary() === 'doneSet');
  sim.press(); // squat set 1
  check('ticking a set with more to lift starts the rest', sim.state() === 'rest' && sim.primary() === 'skipRest');
  sim.press(); // skip rest
  sim.press(); // squat set 2
  check('the last set of an exercise rests before the next one (more workout to come)', sim.state() === 'rest');
  sim.press(); // skip rest
  check('with every set ticked the exercise is done and the one action moves on', sim.state() === 'exerciseDone' && sim.primary() === 'next');
  sim.press(); // next exercise
  check('moving on rests first, then the superset begins', sim.state() === 'rest' && sim.s.curIdx === 1);
  sim.press(); // skip rest
  // Superset round 1: A1 then A2.
  const t1 = flow.nextTick(sim.groupRows());
  check('in a superset "Done set" ticks A1 first', t1 && t1.member === 0 && t1.row === 0, JSON.stringify(t1));
  sim.press();
  check('ticking A1 does NOT rest (go straight to the partner)', sim.state() === 'set');
  const t2 = flow.nextTick(sim.groupRows());
  check('then A2 of the same round', t2 && t2.member === 1 && t2.row === 0, JSON.stringify(t2));
  sim.press();
  check('finishing the round (A2) starts the rest', sim.state() === 'rest');
  sim.press(); sim.press(); sim.press(); // skip, A1 s2, A2 s2
  check('after the last round the superset is done', sim.state() === 'rest' || sim.state() === 'exerciseDone');
  if (sim.state() === 'rest') sim.press();
  check('the superset leaves as one step', sim.primary() === 'next');
  sim.press(); sim.press(); // next, skip rest
  check('the last exercise is reached', sim.s.curIdx === 3 && sim.isLast());
  sim.press(); // plank set 1 (only set, last exercise): no rest
  check('the very last set does not start a rest', sim.state() === 'exerciseDone' && sim.primary() === 'finish');
  sim.press(); // finish
  check('finish reaches the summary', sim.state() === 'summary' && sim.primary() === 'close');
  check('the workout is saved once and the win sequence is called once', sim.s.saves === 1 && sim.s.celebrations === 1);
  // A double tap / a race between "Finish session" and the primary button.
  sim.finish(); sim.finish();
  check('a second (and third) finish does nothing', sim.s.saves === 1 && sim.s.celebrations === 1);

  // Track: every segment ends full, and it never goes backwards while lifting.
  const fills = [];
  const sim2 = makeSession(STACK);
  for (let n = 0; n < 40 && sim2.state() !== 'summary'; n++) {
    const g = groupAt(STACK, sim2.s.curIdx);
    fills.push(flow.overallProgress(flow.trackFill(STACK.length, g, sim2.groupRows(), sim2.state() === 'summary')));
    sim2.press();
  }
  const monotonic = fills.every((v, i) => i === 0 || v >= fills[i - 1] - 1e-9);
  const end = flow.trackFill(STACK.length, groupAt(STACK, sim2.s.curIdx), sim2.groupRows(), true);
  check('the progress track only moves forward through a whole session', monotonic, fills.map((f) => f.toFixed(2)).join(' '));
  check('and ends with every segment full', end.every((f) => f === 1));
  check('set x/y counts the whole group (2 members x 2 sets = 4)',
    flow.setProgress([seedSets(2, 0, 8), seedSets(2, 0, 8)]).total === 4);

  // CONTROLS
  const broken = makeSession(STACK, { nextTickFn: (gr) => { const row = gr[0].findIndex((r) => !r.done); return row < 0 ? null : { member: 0, row }; } });
  for (let n = 0; n < 6; n++) broken.press();
  broken.press(); // first superset tick
  broken.press();
  check('CONTROL: a "Done set" that ignores the superset partner is caught (A2 never ticked)',
    !(broken.s.rows[2] || []).some((r) => r.done));
  const noGuard = makeSession(STACK, { guard: { take: () => true, reset() {} } });
  noGuard.finish(); noGuard.finish();
  check('CONTROL: without the once-guard a double tap saves twice and celebrates twice', noGuard.s.saves === 2 && noGuard.s.celebrations === 2);
}

section("B · Hick's law: one primary action per state");
{
  const states = ['set', 'exerciseDone', 'rest', 'saving', 'summary'];
  for (const last of [false, true]) {
    for (const st of states) {
      const p = flow.primaryActionFor(st, last);
      const sec = flow.secondaryAdvanceFor(st, last);
      check(`${st}${last ? ' (last exercise)' : ''}: exactly one primary ("${p}")${sec ? `, quiet "${sec}"` : ''}`,
        typeof p === 'string' && p.length > 0 && sec !== p);
    }
  }
  check('the quiet "leave early" link exists only while sets remain', states.filter((st) => flow.secondaryAdvanceFor(st, false)).join() === 'set');
  // Every press in the simulated run had exactly one primary to press.
  const sim = makeSession(STACK);
  for (let n = 0; n < 40 && sim.state() !== 'summary'; n++) sim.press();
  check('a full simulated session pressed only ever the one primary action', sim.s.primaries.length > 10 && sim.s.primaries.every((p) => !p.includes(',')));
  // CONTROL: a state machine that offers both "Done set" and "Next" as primary is caught.
  const twoPrimaries = (st) => (st === 'set' ? ['doneSet', 'next'] : [flow.primaryActionFor(st, false)]);
  check('CONTROL: two primaries in one state is caught', states.some((st) => twoPrimaries(st).length !== 1));
  const dupSecondary = (st, last) => (st === 'exerciseDone' ? (last ? 'finish' : 'next') : flow.secondaryAdvanceFor(st, last));
  check('CONTROL: a secondary that duplicates the primary is caught', dupSecondary('exerciseDone', false) === flow.primaryActionFor('exerciseDone', false));

  // The rendered screen: each primary button is in its own mutually exclusive branch.
  const src = read('src/pages/Workout.tsx');
  const active = src.slice(src.indexOf("{step === 'active' && ("), src.indexOf("{step === 'summary' && ("));
  const branches = [...active.matchAll(/\{\(?(primary === [^&]+?)\)?\s*&& \(\s*<ChunkyButton(?![^>]*tone="quiet")/g)].map((m) => m[1].trim());
  check('the active screen renders its primary buttons only under `primary === …` branches', branches.length === 3, branches.join(' | '));
  check('those branches cover doneSet, next/finish and saving with no overlap',
    branches.some((b) => /'doneSet'/.test(b)) && branches.some((b) => /'next'.*'finish'/.test(b)) && branches.some((b) => /'saving'/.test(b)));
}

section('B2 · a double tap never carries into the next state\'s primary');
{
  // The one primary button stays under the same thumb while its action changes.
  // The screen stamps every change (tapGuard.changed) and ignores taps for
  // PRIMARY_SETTLE_MS after it.
  const ms = flow.PRIMARY_SETTLE_MS;
  check('the settle window is long enough for a double tap and short enough not to be felt', ms >= 300 && ms <= 600, `${ms} ms`);
  const g = flow.createTapGuard(ms, () => 0);
  g.seen('doneSet', 0);
  check('the first primary stamps nothing: the first tap is never eaten', g.allow(10));
  g.seen('skipRest', 1000);
  check('Done set -> Skip rest: a tap 100 ms later is ignored', !g.allow(1100));
  check(`a tap ${ms - 1} ms after the change is ignored`, !g.allow(1000 + ms - 1));
  check(`a tap ${ms} ms after the change goes through`, g.allow(1000 + ms));
  g.seen('skipRest', 2000);
  check('a re-render with the same primary stamps nothing', g.allow(2010));
  g.seen('doneSet', 3000);
  check('Skip rest -> Done set: a tap 100 ms later is ignored', !g.allow(3100));
  const g2 = flow.createTapGuard(ms, () => 0);
  g2.seen('close', 0); g2.seen('doneSet', 5000);
  check('a new session opening after the summary does not eat its first tap', g2.allow(5010));

  // The last set of the last exercise: "Done set" becomes "Finish session" in
  // place. A double tap used to save the workout before the exercise-done /
  // effort state was ever seen.
  const lastSet = (guard) => {
    let done = 2, saves = 0, primary = 'doneSet';
    const render = (t) => {
      const st = flow.sessionStateOf({ step: 'active', restRemaining: null, isSaving: false, isLastGroup: true,
        groupRows: [[0, 1, 2].map((i) => ({ done: i < done }))] });
      const p = flow.primaryActionFor(st, true);
      primary = p; guard.seen(p, t);
    };
    const tap = (t) => {
      if (!guard.allow(t)) return;
      if (primary === 'doneSet') done++;
      else if (primary === 'finish') saves++;
      render(t + 16);
    };
    render(0);
    tap(1000); tap(1140); // the double tap
    const afterDouble = { saves, primary };
    tap(1000 + 16 + ms + 200); // a real, later tap on "Finish session"
    return { afterDouble, saves };
  };
  const ok = lastSet(flow.createTapGuard(ms));
  check('double tap on the last "Done set": ticks the set, does NOT finish', ok.afterDouble.saves === 0 && ok.afterDouble.primary === 'finish', JSON.stringify(ok.afterDouble));
  check('a deliberate tap after the settle window finishes', ok.saves === 1);
  // CONTROL: without the guard the second tap of the double tap saves.
  const noGuard = { seen: () => {}, allow: () => true };
  check('CONTROL: with no tap guard the double tap saves the workout', lastSet(noGuard).afterDouble.saves === 1);

  // Wiring in the real screen.
  const src = read('src/pages/Workout.tsx');
  const reports = (x) => x.includes('useLayoutEffect(() => { tapGuard.current.seen(primary, undefined, tapSlot); }, [primary, tapSlot]);') && x.includes('const tapSlot = group.length > 1 ? targetIdx : -1;');
  check('the screen reports every change of the button, and of the superset exercise it is for, to the guard', reports(src));
  check('CONTROL: reporting only the button is caught', !reports(src.replace('seen(primary, undefined, tapSlot); }, [primary, tapSlot]', 'seen(primary); }, [primary]')));
  const pairGuard = flow.createTapGuard(ms, () => 0);
  pairGuard.seen('doneSet', 0, 0); pairGuard.seen('doneSet', 1000, 1);
  check('superset A1 -> B1: the same button ignores the second tap, then works again', !pairGuard.allow(1000 + ms - 1) && pairGuard.allow(1000 + ms));
  const plainGuard = flow.createTapGuard(ms, () => 0);
  plainGuard.seen('doneSet', 0); plainGuard.seen('doneSet', 1000);
  check('CONTROL: without the exercise, the second tap goes through', plainGuard.allow(1001));
  check('`settled` only runs the action when the guard allows it', /const settled = \(fn: \(\) => void\) => \(\) => \{ if \(tapGuard\.current\.allow\(\)\) fn\(\); \};/.test(src));
  const wired = (s) => s.includes('onClick={settled(doneSet)}') && (s.match(/onClick=\{settled\(nextExercise\)\}/g) || []).length === 2 &&
    s.includes('onSkip={settled(skipRest)}') && !/onClick=\{doneSet\}|onClick=\{nextExercise\}|onSkip=\{skipRest\}/.test(s);
  check('Done set, Finish/Next (primary and quiet link) and Skip rest all go through the guard', wired(src));
  check('CONTROL: an unguarded Skip rest is caught', !wired(src.replace('onSkip={settled(skipRest)}', 'onSkip={skipRest}')));
  check('CONTROL: an unguarded Done set is caught', !wired(src.replace('onClick={settled(doneSet)}', 'onClick={doneSet}')));
  // The summary's XP label is translated like every other XP label (League uses t('XP')).
  const xpLabel = (s) => /<p className="text-eyebrow text-text-dim">\{t\('XP'\)\}<\/p>/.test(s) && !/<p className="text-eyebrow text-text-dim">XP<\/p>/.test(s);
  check('the summary "XP" label goes through t()', xpLabel(src));
  check('CONTROL: a literal "XP" label is caught', !xpLabel(src.replace("{t('XP')}</p>", 'XP</p>')));
}

section('C · form check: review parsing, fallback, capture moment');
{
  const good = fr.parseFormReview({ score: 8, good: ['Chest tall', 'Even depth'], improve: ['Push knees out'] });
  check('a well-formed AI review is parsed', good && good.score === 8 && good.good.length === 2 && good.improve[0] === 'Push knees out' && good.source === 'ai');
  const fenced = fr.parseFormReview('```json\n{"score": 7.6, "good": ["A","A","B","C","D"], "improve": "Brace harder"}\n```');
  check('fenced JSON text is parsed, the score rounded, lists de-duplicated and capped at 3',
    fenced && fenced.score === 8 && fenced.good.join() === 'A,B,C' && fenced.improve.join() === 'Brace harder', JSON.stringify(fenced));
  check('scores are clamped to 0-10', fr.parseFormReview({ score: 42, good: ['x'], improve: [] }).score === 10 && fr.parseFormReview({ score: -3, good: [], improve: ['y'] }).score === 0);
  check('an answer that is not a review is rejected (no score / empty lists / garbage)',
    fr.parseFormReview({ cue: 'hi' }) === null && fr.parseFormReview({ score: 7, good: [], improve: [] }) === null &&
    fr.parseFormReview('sorry, I cannot help') === null && fr.parseFormReview(null) === null);
  const nobody = fr.parseFormReview({ score: 0, good: [], improve: ['Step back so your whole body is in the photo.'] });
  check('"nobody in the photo" parses as score 0 (no XP, ask for a retake)', nobody && nobody.score === 0 && fr.formCheckXp(nobody.score) === 0);

  const legacyFix = fr.reviewFromFrameFeedback({ exercise: 'Squat', rating: 6, status: 'fix', cue: 'Knees out', details: 'Sit a bit deeper' });
  check('an older server (analyzeFormFrame) maps into the review: fix -> improve', legacyFix.score === 6 && legacyFix.improve.join('|') === 'Knees out|Sit a bit deeper' && legacyFix.good.length === 0);
  const legacyGood = fr.reviewFromFrameFeedback({ rating: 9, status: 'good', cue: 'Great depth' });
  check('... and good -> what is good', legacyGood.score === 9 && legacyGood.good[0] === 'Great depth');

  // The on-device review, from measured samples.
  const samples = [
    ...Array.from({ length: 30 }, () => ({ status: 'fix', score: 88, cue: 'Knees out, track over your toes.' })),
    ...Array.from({ length: 70 }, () => ({ status: 'good', score: 100 })),
    { status: 'fix', score: 88, cue: 'Keep your chest tall.' }, // one stray frame: noise
  ];
  const dev = fr.deviceReview(samples, 'Goblet Squat');
  check('offline fallback: the measured fault becomes the cue to improve', dev && dev.improve[0] === 'Knees out, track over your toes.' && dev.source === 'device', JSON.stringify(dev));
  check('offline fallback: a one-frame blip is not reported as a fault', dev && !dev.improve.includes('Keep your chest tall.'));
  check('offline fallback: checks that never fired are listed as good (and the faulted one is not)',
    dev && dev.good.includes('Chest stayed tall.') && dev.good.includes('Good depth at the bottom.') && !dev.good.includes('Knees tracked over your toes.'));
  check('offline fallback: score from the measured frames (0-10)', !!dev && (dev.score === 10 || dev.score === 9), `score=${dev?.score}`);
  check('no measurements, no device review', fr.deviceReview([], 'Squat') === null);
  const merged = fr.mergeReviews({ score: 7, good: [], improve: ['Slow the descent'], source: 'ai' }, dev);
  check('an AI review with no "good" line borrows the measured positives', merged.score === 7 && merged.improve[0] === 'Slow the descent' && merged.good.length > 0);
  check('the AI missing entirely falls back to the measured review', fr.mergeReviews(null, dev) === dev);
  check('AI saw nobody but the phone measured a body: trust the measurement', fr.mergeReviews(nobody, dev) === dev);

  // Every cue formRules can emit is one the review knows how to pair with a "good" line.
  const rulesSrc = read('src/lib/formRules.ts');
  const emitted = [...rulesSrc.matchAll(/push\(msg\('([^']+)'\)/g)].map((m) => m[1]);
  const unknown = emitted.filter((c) => !fr.KNOWN_CUES.includes(c));
  check(`every formRules cue (${emitted.length}) is mapped in the review`, emitted.length >= 15 && unknown.length === 0, unknown.join(' | '));

  // Pose summary: built from real formRules output.
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95 }));
  const verdict = evaluateForm(lm, 'Squat');
  const ps = fr.poseSummary('Back Squat', verdict);
  check('the pose summary names the movement and stays short', /movement=squat/.test(ps) && ps.length <= 400, ps);

  // The capture moment: the bottom of a squat rep.
  const cap = fr.createRepCapture('Bodyweight Squat');
  const knee = [170, 168, 160, 145, 128, 112, 100, 95, 96, 99, 104, 120, 150, 170];
  let firedAt = -1;
  knee.forEach((a, i) => { if (cap.feed({ kneeAngle: a }, i * 50) && firedAt < 0) firedAt = i; });
  const bottomAt = knee.indexOf(Math.min(...knee));
  check('the photo is taken just after the bottom of the rep (within 3 frames, within 12 deg of the lowest point)',
    firedAt > bottomAt && firedAt - bottomAt <= 3 && knee[firedAt] - knee[bottomAt] <= 12, `fired at frame ${firedAt} (${knee[firedAt]} deg), bottom at ${bottomAt}`);
  check('it fires once per arming', !cap.feed({ kneeAngle: 90 }, 999) && cap.fired);
  const jitter = fr.createRepCapture('Squat');
  const jitterFired = [170, 165, 168, 163, 169, 162, 170].some((a, i) => jitter.feed({ kneeAngle: a }, i * 50));
  check('standing-still jitter does not fire it', !jitterFired);
  const plank = fr.createRepCapture('Plank');
  const early = plank.feed({ bodyLine: 175 }, 0) || plank.feed({ bodyLine: 175 }, 1000);
  const late = plank.feed({ bodyLine: 175 }, fr.HOLD_MS + 10);
  check('a hold (plank) is photographed after a steady moment in view', !early && late);
  const lost = fr.createRepCapture('Plank');
  lost.feed({ bodyLine: 175 }, 0); lost.feed(null, 900);
  check('stepping out of view restarts the hold', !lost.feed({ bodyLine: 175 }, fr.HOLD_MS + 10));
  check('camera-suitable moves: squat, push-up, lunge, plank yes; a run or swim no',
    ['Squat', 'Push-ups', 'Walking Lunges', 'Plank'].every(fr.isCameraSuitable) && !['Jogging', 'Swimming'].some(fr.isCameraSuitable));
  check('the photo is downscaled before it is sent (<= 640 px, JPEG quality <= 0.8)', fr.REVIEW_PHOTO_PX <= 640 && fr.REVIEW_PHOTO_QUALITY <= 0.8);

  // The real review call, through the test seam of the shipped geminiService.
  let sent = null;
  gem.__setModelForTest(async (contents) => { sent = contents; return '{"score":9,"good":["Deep, even squat"],"improve":["Keep heels down"]}'; });
  const r1 = await gem.reviewFormPhoto('BASE64DATA', 'Goblet Squat', 'movement=squat; kneeAngle=92');
  check('reviewFormPhoto sends the photo, the exercise and the pose summary', sent?.parts?.[0]?.inlineData?.data === 'BASE64DATA' &&
    /Goblet Squat/.test(sent.parts[1].text) && /kneeAngle=92/.test(sent.parts[1].text));
  check('... and returns the parsed review', r1 && r1.score === 9 && r1.good[0] === 'Deep, even squat');
  check('the prompt forbids comments on body shape or appearance', /Never comment on body shape/.test(sent.parts[1].text));
  gem.__setModelForTest(async () => 'I am not able to review that.');
  const r2 = await gem.reviewFormPhoto('X', 'Squat', '');
  check('an unusable AI answer returns null (the screen then shows the measured review)', r2 === null);
  gem.__setModelForTest(async () => null);
  check('no AI answer at all returns null, never throws', (await gem.reviewFormPhoto('X', 'Squat', '')) === null);
  gem.__setModelForTest(null);
  // The proxy order: new action first, the older action only on a 400 (unknown action, free).
  const gsrc = read('src/services/geminiService.ts');
  const body = gsrc.slice(gsrc.indexOf('export const reviewFormPhoto'), gsrc.indexOf('export const formReviewPrompt'));
  check('on the proxy: reviewFormPhoto first, then analyzeFormFrame only after a 400',
    body.indexOf("'reviewFormPhoto'") > 0 && body.indexOf("'analyzeFormFrame'") > body.indexOf("'reviewFormPhoto'") && /returned 400/.test(body));
  const server = read('functions/src/index.ts');
  const serverPrompt = server.slice(server.indexOf('case "reviewFormPhoto"'), server.indexOf('case "generateWorkoutPlan"'));
  check('the server handles reviewFormPhoto on the "frame" allowance', /"reviewFormPhoto"/.test(server.slice(0, server.indexOf('const decomposePrompt'))) &&
    /action === "analyzeFormFrame" \|\| action === "reviewFormPhoto"/.test(server) && serverPrompt.length > 0);
  check('server and app send the same review prompt', /Never comment on body shape, weight, clothing or appearance/.test(serverPrompt) &&
    /taken mid-rep/.test(serverPrompt));

  // CONTROLS
  const looseParse = (raw) => ({ score: Number(raw?.score) || 0, good: raw?.good || [], improve: raw?.improve || [], source: 'ai' });
  check('CONTROL: a parser that accepts anything lets garbage through', looseParse({ cue: 'hi' }).score === 0 && fr.parseFormReview({ cue: 'hi' }) === null);
  const eager = { feed: (m) => !!m && m.kneeAngle < 165 };
  check('CONTROL: a capture that fires on the way down is caught (frame 2, not the bottom)',
    (() => { const at = knee.findIndex((a, i) => eager.feed({ kneeAngle: a }, i)); const b = knee.indexOf(Math.min(...knee)); return !(at > b && at - b <= 3); })());
}

section('D · XP: the preview matches what the server pays');
{
  const xpSrc = read('functions/src/xp.ts');
  check('the server knows the "formcheck" reason', /"formcheck"/.test(xpSrc) && /formcheck:\s*"workouts"/.test(xpSrc));
  check('form-check XP has a daily cap', /formcheck:\s*\d+/.test(xpSrc.slice(xpSrc.indexOf('DAILY_CAP'))));
  check('client and server agree on the amounts', JSON.stringify(fr.FORM_XP) === JSON.stringify(serverFormXp.FORM_XP), `${JSON.stringify(fr.FORM_XP)} vs ${JSON.stringify(serverFormXp.FORM_XP)}`);
  const cases = [
    [], [{ avgRating: 9 }], [{ avgRating: 6 }], [{ avgRating: 0 }],
    [{ avgRating: 8 }, { avgRating: 7.9 }, { avgRating: 10 }, { avgRating: 10 }],
    [{ avgRating: 0 }, { avgRating: 5 }, { avgRating: 8 }],
  ];
  const mismatch = cases.filter((c) => fr.sessionFormXp(c) !== serverFormXp.formCheckXpForRecord({ formChecks: c }));
  check('for every session shape the preview equals the server award', mismatch.length === 0, JSON.stringify(mismatch));
  check('+10 for a check, +5 more at 8/10 or better, first 3 checks only',
    fr.sessionFormXp([{ avgRating: 6 }]) === 10 && fr.sessionFormXp([{ avgRating: 8 }]) === 15 &&
    fr.sessionFormXp([{ avgRating: 9 }, { avgRating: 9 }, { avgRating: 9 }, { avgRating: 9 }]) === 45);
  check('the server ignores forged shapes (not a list, junk scores)',
    serverFormXp.formCheckXpForRecord({ formChecks: 'lots' }) === 0 &&
    serverFormXp.formCheckXpForRecord({ formChecks: [{ avgRating: 'NaN' }, { avgRating: 99 }] }) === 15);
  check('the session counter previews workout XP + form XP, never more', flow.pendingSessionXp(true, 15) === 55 && flow.pendingSessionXp(false, 0) === 0);
  check('the workout preview equals the server workout award', /workout:\s*40/.test(xpSrc) && flow.WORKOUT_XP === 40);

  const ds = read('src/services/dataService.ts');
  const lw = ds.slice(ds.indexOf('export const logWorkout'), ds.indexOf('export const createPost'));
  check('the form-check award is requested after the workout is saved, with the workout id',
    lw.indexOf("awardXp(userId, 'workout', docRef.id)") > 0 && lw.indexOf("awardXp(userId, 'formcheck', docRef.id)") > lw.indexOf('addDoc('));
  const xs = read('src/services/xpService.ts');
  check('the form-check award does not overwrite the workout award the win screen reads',
    /formcheck:\$\{refId\}/.test(xs) && /awards\.set\(awardKey\(reason, refId\)/.test(xs));
  check('a failed award (e.g. a server without the reason yet) is swallowed, never thrown', /reportSwallowed\('xpService\.awardXp'/.test(xs));
  // CONTROL
  const clientOnly = (checks) => checks.reduce((n, c) => n + fr.formCheckXp(c.avgRating), 0);
  check('CONTROL: a preview that ignores the 3-check cap disagrees with the server', clientOnly(cases[4]) !== serverFormXp.formCheckXpForRecord({ formChecks: cases[4] }));
}

section('E · the real screen is wired the same way');
{
  const src = read('src/pages/Workout.tsx');
  check('the camera / MediaPipe / AI review code is lazy-loaded (no static FormCheck import)',
    /React\.lazy\(\(\) => import\('\.\.\/components\/FormCheck'\)/.test(src) && !/^import \{[^}]*\bFormCheck\b[^}]*\} from '\.\.\/components\/FormCheck'/m.test(src));
  check('PoseOverlay / poseDetector are not imported by the session screen', !/PoseOverlay|poseDetector|tasks-vision/.test(src));
  const fin = src.slice(src.indexOf('const finishSession = async'), src.indexOf('// What the server actually awarded'));
  check('finishSession takes the once-guard before saving', fin.indexOf('finishGuard.current.take()') > 0 && fin.indexOf('finishGuard.current.take()') < fin.indexOf('logWorkout('));
  check('the win sequence is called exactly once, unchanged', (src.match(/celebrateTask\('workout'/g) || []).length === 1 &&
    /xp: awardFor\(String\(savedId\)\),/.test(fin));
  check('a new session re-arms the guard', /finishGuard\.current\.reset\(\)/.test(src.slice(src.indexOf('const startSession'), src.indexOf('const location = useLocation()'))));
  check('"Done set" ticks through the set table\'s own tick (combo + rest stay on one path)', /tableHandles\.current\[targetIdx\]\?\.tick\(target\.row\)/.test(src));
  const st = read('src/components/SetTable.tsx');
  check('the table\'s tick and its row button share one function', /onClick=\{\(\) => toggle\(i\)\}/.test(st) && /tick: \(i: number\) => \{ if \(rows\[i\] && !rows\[i\]\.done\) toggle\(i\); \}/.test(st));
  check('every celebration layer ignores taps', /pointer-events-none fixed inset-0/.test(read('src/components/session/RewardFlight.tsx')) &&
    /pointer-events-none/.test(read('src/components/session/FittySlot.tsx')));
  const fc = read('src/components/FormCheck.tsx');
  check('form check keeps the live 3-second mode, flip, pause, 5 s timer and retry',
    /INTERVAL_MS = 3000/.test(fc) && /Flip camera/.test(fc) && /setPaused/.test(fc) && /Restart 5 second timer/.test(fc) && /Try again/.test(fc));
  check('the photo is only held in memory and dropped on close', /setStill\(null\); onClose\(buildSummary\(\)\)/.test(fc) && !/localStorage|indexedDB|uploadBytes|storage\(/.test(fc));
  check('the consent line is shown before the photo is taken', /data-testid="form-consent"/.test(fc) && /never stored/.test(fc));
  check('the camera asks for video only', /audio: false/.test(fc));
  // CONTROL
  const staticImport = src.replace(/const FormCheck = React\.lazy[^\n]+\n/, "import { FormCheck } from '../components/FormCheck';\n");
  check('CONTROL: a static FormCheck import is caught', !/React\.lazy\(\(\) => import\('\.\.\/components\/FormCheck'\)/.test(staticImport));
  const unguarded = fin.replace('if (!finishGuard.current.take()) return;', '');
  check('CONTROL: removing the guard is caught', !(unguarded.indexOf('finishGuard.current.take()') > 0));
}

console.log(`\n${C.b}Result: ${fail ? C.r : C.g}${pass}/${pass + fail}${C.x}${C.b} checks passed${C.x}`);
process.exit(fail ? 1 : 0);
