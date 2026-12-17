// Tested reminders proof — npm run proof:reminders
//
// Pure logic only, no emulator: functions/src/reminderCore.ts (experiments,
// deterministic assignment, z-test, winner rule) and the real decideNudge from
// functions/src/pushJobs.ts driven over simulated days, to show that the
// experiments change WHICH text and WHEN within the day, never how often.
//
// Every check here can fail: the expected numbers are worked out by hand
// (z-tests) or come from the code as it was before experiments (control arms).

process.env.GCLOUD_PROJECT ||= 'demo-fitflow'; // firebase-admin is imported (never called) by pushJobs

const CORE = await import('../functions/src/reminderCore.ts');
const PT = await import('../functions/src/pushText.ts');
const { decideNudge } = await import('../functions/src/pushJobs.ts');
const ENGU = await import('../src/services/engagementUtils.ts');
const FL = await import('../functions/src/fittyNudgeLines.ts');

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const check = (n, c, d = '') => {
  if (c) { pass++; console.log(`  ${C.g}PASS${C.x} ${n}`); }
  else { fail++; console.log(`  ${C.r}FAIL${C.x} ${n}${d ? ` ${C.d}— ${d}${C.x}` : ''}`); }
};
const section = (s) => console.log(`\n${C.b}${s}${C.x}`);
const near = (a, b, eps) => Math.abs(a - b) <= eps;

console.log(`\n${C.b}── Tested reminders proof ──${C.x}`);

// ── 1. The experiments themselves ────────────────────────────────────────────
section('1 · Experiments are well formed');
const { EXPERIMENTS, COPY, SEND_HOUR, COPY_EXPERIMENT, TIME_EXPERIMENT } = CORE;
check('experiment ids are unique', new Set(EXPERIMENTS.map((e) => e.id)).size === EXPERIMENTS.length);
check('every experiment has 2-3 arms, no duplicates',
  EXPERIMENTS.every((e) => e.arms.length >= 2 && e.arms.length <= 3 && new Set(e.arms).size === e.arms.length));
check('every nudge type has a copy experiment', ['streak_risk', 'meal_nudge', 'winback', 'workout_reminder'].every((t) => CORE.EXPERIMENT_BY_ID[COPY_EXPERIMENT[t]]?.kind === 'copy'));
check('timing experiments only where the job picks the hour (streak-risk, win-back)',
  Object.keys(TIME_EXPERIMENT).sort().join() === 'streak_risk,winback' && EXPERIMENTS.filter((e) => e.kind === 'time').length === 2);

const TIERS = [1, 3, 7, 14, 30];
const keysOf = (e) => e.arms.flatMap((arm) => (e.id === 'winback_copy_v1' && arm === 'a'
  ? TIERS.map((t) => CORE.copyKeysFor(e.id, arm, t))
  : [CORE.copyKeysFor(e.id, arm)]).flatMap((k) => [k.title, k.body]));
const missing = EXPERIMENTS.filter((e) => e.kind === 'copy').flatMap(keysOf).filter((k) => !PT.PUSH_TEXT[k]);
check('every copy key exists in pushText (all six languages are checked by proof:ailanguage)', missing.length === 0, missing.join());
check('arm "a" is the original text of each push', JSON.stringify(COPY.streak_copy_v1.a) === '{"title":"streak.title","body":"streak.body"}' &&
  JSON.stringify(COPY.meal_copy_v1.a) === '{"title":"meal.title","body":"meal.body"}' &&
  JSON.stringify(COPY.workout_copy_v1.a) === '{"title":"workout.title","body":"workout.body"}' &&
  JSON.stringify(CORE.copyKeysFor('winback_copy_v1', 'a', 7)) === '{"title":"winback.7.title","body":"winback.7.body"}');
// A variant may only use the placeholders its call fills.
const VARS = { streak_copy_v1: ['{n}'], meal_copy_v1: [], winback_copy_v1: [], workout_copy_v1: ['{time}'] };
const badPh = EXPERIMENTS.filter((e) => e.kind === 'copy').flatMap((e) => keysOf(e).flatMap((k) =>
  PT.PUSH_LANGS.flatMap((l) => (PT.PUSH_TEXT[k][l].match(/\{\w+\}/g) || []).filter((p) => !VARS[e.id].includes(p)).map((p) => `${k}.${l} ${p}`))));
check('no variant uses a placeholder its push does not fill', badPh.length === 0, badPh.join());
const SHAME = /don't lose|lost|fail|lazy|disappoint|gave up|broke/i;
const shamey = EXPERIMENTS.filter((e) => e.kind === 'copy').flatMap(keysOf).filter((k) => /\.(b|c)\./.test(k) && SHAME.test(PT.PUSH_TEXT[k].en));
check('new variants never shame a missed day (English wording scan)', shamey.length === 0, shamey.join());

const allHours = Object.values(SEND_HOUR).flatMap((m) => Object.values(m));
check('every timing arm is a daytime hour (08:00-21:59 local), never in quiet hours',
  allHours.length === 4 && allHours.every(CORE.allowedHour), allHours.join());
check('quiet-hours guard rejects night hours', [0, 3, 7, 22, 23, 7.5].every((h) => !CORE.allowedHour(h)) && CORE.allowedHour(8) && CORE.allowedHour(21));
check('control timing arms are the hours the jobs always used (client engagementUtils agrees)',
  SEND_HOUR.streak_time_v1[CORE.EXPERIMENT_BY_ID.streak_time_v1.arms[0]] === ENGU.STREAK_RISK_HOUR &&
  SEND_HOUR.winback_time_v1[CORE.EXPERIMENT_BY_ID.winback_time_v1.arms[0]] === 10);
check('the early arms are exactly 2 hours earlier', SEND_HOUR.streak_time_v1.h17 === 17 && SEND_HOUR.winback_time_v1.h8 === 8);

// ── 2. Assignment ────────────────────────────────────────────────────────────
section('2 · Deterministic assignment: stable and balanced');
const N = 10_000;
const uids = Array.from({ length: N }, (_, i) => (i % 2 ? `user_${i}` : `x${(i * 2654435761 >>> 0).toString(36)}Ab${i}`));
const stable = uids.every((u) => EXPERIMENTS.every((e) => CORE.assignArm(u, e.id).arm === CORE.assignArm(u, e.id).arm));
check('the same user always gets the same arm', stable);
check('hash is an unsigned 32-bit integer and differs per experiment',
  uids.slice(0, 200).every((u) => { const h = CORE.hash32(u); return Number.isInteger(h) && h >= 0 && h <= 0xffffffff; }) &&
  uids.slice(0, 200).some((u) => CORE.hash32(`${u}:meal_copy_v1`) % 2 !== CORE.hash32(`${u}:workout_copy_v1`) % 2));
let worst = 0;
for (const e of EXPERIMENTS) {
  const counts = Object.fromEntries(e.arms.map((a) => [a, 0]));
  for (const u of uids) counts[CORE.assignArm(u, e.id).arm]++;
  for (const a of e.arms) worst = Math.max(worst, Math.abs(counts[a] / N - 1 / e.arms.length));
}
check(`every arm within ±3 points of its share over ${N} users`, worst <= 0.03, `worst ${(worst * 100).toFixed(2)} points`);
// Independence: the copy split must not follow the timing split.
const cells = {};
for (const u of uids) {
  const k = `${CORE.assignArm(u, 'streak_copy_v1').arm}|${CORE.assignArm(u, 'streak_time_v1').arm}`;
  cells[k] = (cells[k] || 0) + 1;
}
const cellExpected = N / 6;
const cellWorst = Math.max(...Object.values(cells).map((c) => Math.abs(c - cellExpected) / cellExpected));
check('copy and timing arms are independent (each of 6 cells within 10% of N/6)', Object.keys(cells).length === 6 && cellWorst < 0.10, JSON.stringify(cells));
check('no uid (outside a scheduled run) → control arm', EXPERIMENTS.every((e) => CORE.assignArm(undefined, e.id).arm === e.arms[0]));
check('a declared winner pins everyone, and is flagged locked',
  uids.slice(0, 500).every((u) => { const a = CORE.assignArm(u, 'meal_copy_v1', { meal_copy_v1: 'b' }); return a.arm === 'b' && a.locked; }));
check('a winner that is not an arm is ignored', CORE.assignArm('user_1', 'meal_copy_v1', { meal_copy_v1: 'zzz' }).arm === CORE.assignArm('user_1', 'meal_copy_v1').arm);
let threw = false; try { CORE.assignArm('u', 'nope_v1'); } catch { threw = true; }
check('an unknown experiment id throws instead of silently sending control', threw);

// ── 3. Statistics ────────────────────────────────────────────────────────────
section('3 · Two-proportion z-test');
check('Φ(1.96) ≈ 0.975 and Φ(0) = 0.5', near(CORE.normalCdf(1.96), 0.9750021, 1e-6) && near(CORE.normalCdf(0), 0.5, 1e-8));
// 60/200 vs 40/200: pooled 0.25, se = sqrt(.25*.75*(2/200)) = 0.0433013, z = 0.1/0.0433013 = 2.309401
const t1 = CORE.twoProportionZ(60, 200, 40, 200);
check('60/200 vs 40/200 → z 2.3094, p 0.0209', near(t1.z, 2.309401, 1e-4) && near(t1.p, 0.020921, 1e-4), JSON.stringify(t1));
// 300/1000 vs 250/1000: pooled 0.275, se = 0.0199687, z = 2.503915
const t2 = CORE.twoProportionZ(300, 1000, 250, 1000);
check('300/1000 vs 250/1000 → z 2.5039, p 0.0123', near(t2.z, 2.503915, 1e-4) && near(t2.p, 0.012282, 1e-4), JSON.stringify(t2));
const t3 = CORE.twoProportionZ(40, 200, 60, 200);
check('swapping the arms flips the sign, same p', near(t3.z, -t1.z, 1e-9) && near(t3.p, t1.p, 1e-9));
check('equal rates → z 0, p 1', CORE.twoProportionZ(50, 200, 50, 200).p === 1);
check('no data or no variance → never significant',
  CORE.twoProportionZ(0, 0, 5, 10).p === 1 && CORE.twoProportionZ(0, 200, 0, 200).p === 1 && CORE.twoProportionZ(200, 200, 200, 200).p === 1);

section('4 · Winner only with enough data and a clear result');
const W = CORE.chooseWinner;
check('199 sends in one arm → no winner, even with a huge gap',
  W({ a: { sent: 199, opened: 10 }, b: { sent: 5000, opened: 2500 } }).winner === null);
check('200+ each and a clear gap → the better arm wins', W({ a: { sent: 1000, opened: 250 }, b: { sent: 1000, opened: 300 } }).winner === 'b');
check('25% vs 30% on 200 each (p ≈ 0.26) → no winner', W({ a: { sent: 200, opened: 50 }, b: { sent: 200, opened: 60 } }).winner === null);
check('60/200 vs 40/200 (p 0.021 < 0.05) → winner a', W({ a: { sent: 200, opened: 60 }, b: { sent: 200, opened: 40 } }).winner === 'a');
check('3 arms: best must beat BOTH at Bonferroni p < 0.025 (p 0.021 vs one, ≈0.37 vs other) → none',
  W({ a: { sent: 200, opened: 60 }, b: { sent: 200, opened: 40 }, c: { sent: 200, opened: 52 } }).winner === null);
check('3 arms: clear best over both → wins', W({ a: { sent: 2000, opened: 400 }, b: { sent: 2000, opened: 520 }, c: { sent: 2000, opened: 410 } }).winner === 'b');
check('a decision reports its tests', W({ a: { sent: 1000, opened: 250 }, b: { sent: 1000, opened: 300 } }).tests.length === 1);
check('minimum is 200 sends per arm, alpha 0.05', CORE.MIN_SENDS_PER_ARM === 200 && CORE.ALPHA === 0.05);

// ── 5. Caps: experiments never add a send ────────────────────────────────────
section('5 · decideNudge with arms: same caps, no extra pushes');
const HOUR = 3_600_000, DAY = 86_400_000;
const START = Date.UTC(2026, 11, 1, 0, 0);
const TZS = [-8, -3.5, 0, 1, 5.5, 8, 9.5, 12.75];
const localOf = (t, tz) => new Date(t + tz * HOUR);
const dayKeyOf = (t, tz) => localOf(t, tz).toISOString().slice(0, 10);
let seed = 4242;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };

/** Runs a user through `days` of half-hourly job runs; `active(dayIdx, hour)` says when they log. */
const simulate = (uid, tz, active, days = 12) => {
  const u = { fcmToken: 't', tzOffsetHours: tz, currentStreak: 6, lastActiveDay: dayKeyOf(START - DAY, tz), winbackLastTier: 0 };
  const sends = [];
  for (let t = START; t < START + days * DAY; t += 30 * 60_000) {
    const loc = localOf(t, tz);
    const dIdx = Math.floor((t - START) / DAY);
    if (loc.getUTCMinutes() === 0 && active(dIdx, loc.getUTCHours())) {
      const today = dayKeyOf(t, tz);
      if (u.lastActiveDay !== today) {
        const gap = Math.round((Date.parse(today) - Date.parse(u.lastActiveDay)) / DAY);
        u.currentStreak = gap === 1 ? u.currentStreak + 1 : 1;
        u.lastActiveDay = today;
        u.winbackLastTier = 0; // the client resets it on every active day
      }
    }
    const n = decideNudge(u, t, uid);
    if (n) {
      sends.push({ type: n.type, day: dayKeyOf(t, tz), hour: loc.getUTCHours(), exp: n.exp, title: n.title, lineId: n.data?.lineId });
      Object.assign(u, n.update);
    }
  }
  return sends;
};

const SIM_USERS = 400;
const simUids = Array.from({ length: SIM_USERS }, (_, i) => `sim_${i}_${rnd(1e6)}`);
const plans = simUids.map(() => { const off = new Set(Array.from({ length: 12 }, (_, d) => d).filter(() => rnd(3) === 0)); return off; });

// Script A: activity at 23:00 local on "on" days, so timing never races activity.
let equal = 0, capOk = true, hoursOk = true, kindsOk = true, tagsOk = true, total = 0;
const armsSeen = new Set();
for (let i = 0; i < SIM_USERS; i++) {
  const tz = TZS[i % TZS.length];
  const active = (d, h) => h === 23 && !plans[i].has(d);
  const withArms = simulate(simUids[i], tz, active);
  const control = simulate(undefined, tz, active);
  total += withArms.length;
  // Full local days only: the run starts and ends mid-day in some zones (09:30
  // at +9.5), where an 08:00 arm and a 10:00 control see different windows.
  const first = dayKeyOf(START, tz), last = dayKeyOf(START + 12 * DAY - 1, tz);
  const key = (s) => s.filter((x) => x.day !== first && x.day !== last).map((x) => `${x.day}|${x.type}`).sort().join();
  if (key(withArms) === key(control)) equal++;
  const perDay = {};
  for (const s of withArms) {
    // Since 2026-12-17: one engagement push per local day across all kinds.
    const k = s.day;
    perDay[k] = (perDay[k] || 0) + 1;
    if (!CORE.allowedHour(s.hour)) hoursOk = false;
    if (!['streak_risk', 'winback', 'meal_nudge'].includes(s.type)) kindsOk = false;
    // The copy experiments for these kinds ended when Fitty's lines replaced
    // their text: the push logs its line as the copy arm of fitty_lines_v1.
    if (!s.exp || s.exp.copy.experimentId !== 'fitty_lines_v1' || s.exp.copy.arm !== s.lineId || s.exp.dayKey !== s.day) tagsOk = false;
    if (s.exp?.time) armsSeen.add(`${s.exp.time.experimentId}:${s.exp.time.arm}`);
    if (s.exp) armsSeen.add(`${s.exp.copy.experimentId}:${s.exp.copy.arm}`);
  }
  if (Object.values(perDay).some((c) => c > 1)) capOk = false;
}
check(`same (user, day, type) pushes as before experiments, for all ${SIM_USERS} users × 12 days`, equal === SIM_USERS && total > 2000, `${equal}/${SIM_USERS} equal, ${total} pushes`);
check('at most one push per user per local day (all kinds together)', capOk);
check('every push lands in daytime hours', hoursOk);
check('no new kinds of push', kindsOk);
check('every scheduled push carries its tag (Fitty line as copy arm) and local day', tagsOk);
check('the simulation reached every timing arm, and many Fitty lines',
  ['streak_time_v1:h19', 'streak_time_v1:h17', 'winback_time_v1:h10', 'winback_time_v1:h8'].every((a) => armsSeen.has(a)) &&
    [...armsSeen].filter((a) => a.startsWith('fitty_lines_v1:')).length >= 16, [...armsSeen].sort().join());

// Script B: activity at random hours. Timing can now change which day-sends
// happen (a user active at 09:00 gets an 08:00 win-back but not a 10:00 one), so
// only the caps are asserted.
let capB = true, tierB = true, totalB = 0;
for (let i = 0; i < SIM_USERS; i++) {
  const tz = TZS[(i * 3) % TZS.length];
  const hours = Array.from({ length: 12 }, () => (rnd(4) === 0 ? -1 : 6 + rnd(17)));
  const sends = simulate(simUids[i], tz, (d, h) => hours[d] === h);
  totalB += sends.length;
  const perDay = {};
  for (const s of sends) { const k = s.day; perDay[k] = (perDay[k] || 0) + 1; }
  if (Object.values(perDay).some((c) => c > 1)) capB = false;
  // Comeback pushes speak one of Fitty's comeback lines, the one they log.
  for (const s of sends.filter((x) => x.type === 'winback')) {
    const line = FL.FITTY_LINES.winback.find((l) => l.id === s.lineId);
    if (!line || s.title !== line.title.en) tierB = false;
  }
}
check('random activity hours: still at most one push per local day', capB && totalB > 1000, `${totalB} pushes`);
check('comeback text is always the Fitty comeback line it logs', tierB);

// The streak-risk early arm fires at 17:00, the control at 19:00, nothing earlier.
const early = simUids.find((u) => CORE.assignArm(u, 'streak_time_v1').arm === 'h17');
const late = simUids.find((u) => CORE.assignArm(u, 'streak_time_v1').arm === 'h19');
const firstStreakHour = (uid) => simulate(uid, 0, () => false, 1).find((s) => s.type === 'streak_risk')?.hour;
check('streak-risk: early arm at 17:00, control at 19:00', firstStreakHour(early) === 17 && firstStreakHour(late) === 19,
  `${firstStreakHour(early)} / ${firstStreakHour(late)}`);
const wbEarly = simUids.find((u) => CORE.assignArm(u, 'winback_time_v1').arm === 'h8');
const wbLate = simUids.find((u) => CORE.assignArm(u, 'winback_time_v1').arm === 'h10');
const firstWbHour = (uid) => simulate(uid, 0, () => false, 2).find((s) => s.type === 'winback')?.hour;
check('win-back: early arm at 08:00, control at 10:00', firstWbHour(wbEarly) === 8 && firstWbHour(wbLate) === 10,
  `${firstWbHour(wbEarly)} / ${firstWbHour(wbLate)}`);

// Fitty's line, in the user's language (fittyNudgeLines.ts; proof:nudges covers the bank).
const NOW = Date.UTC(2026, 11, 3, 20, 0);
const yKey = new Date(NOW - DAY).toISOString().slice(0, 10);
const sUser = (language) => ({ fcmToken: 't', currentStreak: 5, lastActiveDay: yKey, tzOffsetHours: 0, language });
const sEs = decideNudge(sUser('es'), NOW, simUids[0]);
const esLine = FL.LINE_BY_ID[sEs?.data?.lineId];
check('streak push in Spanish: Fitty\'s line, {n} filled', !!esLine && sEs.title === esLine.title.es.replace('{n}', '5') &&
  sEs.body === esLine.body.es.replace('{n}', '5'), JSON.stringify(sEs));
check('no uid: no experiment tag on the push (nothing to log)', decideNudge(sUser('en'), NOW).exp === undefined);
// A timing winner pins everyone: an h19 user gets the streak push at 17:00 once h17 wins.
const AT17 = Date.UTC(2026, 11, 3, 17, 0);
check('a timing winner overrides the user\'s own arm', decideNudge(sUser('en'), AT17, late) === null &&
  decideNudge(sUser('en'), AT17, late, { streak_time_v1: 'h17' })?.type === 'streak_risk');

console.log(`\n${fail ? C.r : C.g}${pass}/${pass + fail} passed${C.x}\n`);
process.exit(fail ? 1 : 0);
