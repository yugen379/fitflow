// Weekly leagues pure-logic proof — npm run proof:leagues
//
// Proves functions/src/leagueCore.ts (UTC Monday week, ranking with ties,
// promotion / demotion zones incl. the 10-11 member overlap, Apex / Bronze
// caps, inactive members, group seats) and that the app's copy in
// src/lib/leagueUtils.ts agrees with it.
//
// Controls, because a check that cannot fail proves nothing:
//   CONTROL  a naive implementation is run through the same cases and MUST fail.
//   MUTANT   the proof re-runs itself against a copy of leagueCore with the
//            demotion guard removed; that child run MUST exit non-zero.

import { spawnSync } from 'node:child_process';
import { writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const CORE = process.env.LEAGUE_CORE_PATH || join(HERE, '../functions/src/leagueCore.ts');
const IS_MUTANT = !!process.env.LEAGUE_CORE_PATH;
const coreMod = await import(pathToFileURL(CORE).href);
const L = coreMod.default && !coreMod.settle ? coreMod.default : coreMod;
const appMod = await import(pathToFileURL(join(HERE, '../src/lib/leagueUtils.ts')).href);
const A = appMod.default && !appMod.rankRows ? appMod.default : appMod;

const C = { g: '\x1b[32m', r: '\x1b[31m', b: '\x1b[1m', d: '\x1b[2m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) pass++; else fail++;
  if (!IS_MUTANT || !ok) console.log(`  ${ok ? C.g + 'PASS' : C.r + 'FAIL'}${C.x} ${name}${!ok && detail ? `  ${C.d}— ${detail}${C.x}` : ''}`);
};
const control = (name, naiveIsWrong) => check(`CONTROL ${name}`, naiveIsWrong, 'the naive version passed too, so this case does not discriminate');
const section = (t) => { if (!IS_MUTANT) console.log(`\n${C.b}${t}${C.x}`); };
const ms = (iso) => Date.parse(iso);

if (!IS_MUTANT) console.log(`\n${C.b}── Weekly leagues proof ──${C.x}`);

// ── Divisions ────────────────────────────────────────────────────────────────
section('Divisions');
check('five divisions, Bronze to Apex', L.DIVISIONS.join() === 'bronze,silver,gold,sapphire,apex');
check('up: Bronze→Silver, Sapphire→Apex, Apex stays Apex', L.divisionUp('bronze') === 'silver' && L.divisionUp('sapphire') === 'apex' && L.divisionUp('apex') === 'apex');
check('down: Apex→Sapphire, Silver→Bronze, Bronze stays Bronze', L.divisionDown('apex') === 'sapphire' && L.divisionDown('silver') === 'bronze' && L.divisionDown('bronze') === 'bronze');
check('isDivision whitelist', L.isDivision('gold') && !L.isDivision('diamond') && !L.isDivision(undefined) && !L.isDivision('Gold'));

// ── Weeks ────────────────────────────────────────────────────────────────────
section('Week key: Monday 00:00 UTC');
const weekCases = [
  ['2026-12-13T23:59:59.999Z', '2026-12-07', 'Sunday 23:59:59.999 is still last week'],
  ['2026-12-14T00:00:00.000Z', '2026-12-14', 'Monday 00:00 starts the new week'],
  ['2026-12-16T12:00:00.000Z', '2026-12-14', 'Wednesday'],
  ['2026-12-31T23:00:00.000Z', '2026-12-28', 'year end: Thursday'],
  ['2027-01-03T23:59:59.999Z', '2026-12-28', 'year end: Sunday of the straddling week'],
  ['2027-01-04T00:00:00.000Z', '2027-01-04', 'new year: first Monday'],
  ['2028-02-29T12:00:00.000Z', '2028-02-28', 'leap day'],
];
for (const [iso, want, why] of weekCases) check(`${why} → ${want}`, L.leagueWeekKey(ms(iso)) === want, `got ${L.leagueWeekKey(ms(iso))}`);
const naiveSundayWeek = (t) => { const d = new Date(t); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.toISOString().slice(0, 10); };
control('a Sunday-start week gets the Sunday/Monday boundary wrong', weekCases.filter(([iso, want]) => naiveSundayWeek(ms(iso)) !== want).length >= 3);
check('addWeeks across the year', L.addWeeks('2026-12-28', 1) === '2027-01-04' && L.addWeeks('2027-01-04', -1) === '2026-12-28');
check('isLeagueWeekKey: Monday yes, Tuesday no, junk no', L.isLeagueWeekKey('2026-12-14') && !L.isLeagueWeekKey('2026-12-15') && !L.isLeagueWeekKey('2026-02-30') && !L.isLeagueWeekKey(null));
check('days left: Monday 00:00 → 7, Sunday noon → 1, after the end → 0',
  L.daysLeft(ms('2026-12-14T00:00:00Z'), '2026-12-14') === 7 && L.daysLeft(ms('2026-12-20T12:00:00Z'), '2026-12-14') === 1 && L.daysLeft(ms('2026-12-22T00:00:00Z'), '2026-12-14') === 0);
{
  let seed = 11, bad = [];
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 3000; i++) {
    const t = Date.UTC(2024, 0, 1) + Math.floor(rnd() * 5 * 365 * 86400000);
    const k = L.leagueWeekKey(t);
    if (!(L.isLeagueWeekKey(k) && L.weekStartMs(k) <= t && t < L.weekEndMs(k))) bad.push(new Date(t).toISOString());
  }
  check('fuzz: 3,000 instants each lie in [their Monday, next Monday)', bad.length === 0, bad.slice(0, 3).join(' | '));
}

// ── Ranking ──────────────────────────────────────────────────────────────────
section('Ranking and tie-breaks');
{
  const r = L.rankGroup([
    { uid: 'a', points: 100, reachedAt: 50 }, { uid: 'b', points: 200, reachedAt: 90 },
    { uid: 'c', points: 100, reachedAt: 10 }, { uid: 'd', points: 0, reachedAt: 1 },
    { uid: 'e', points: 100, reachedAt: 10 }, { uid: 'f', points: NaN, reachedAt: 1 },
  ]);
  const got = r.map((x) => `${x.uid}${x.rank}`).join(' ');
  check('more points first; equal points: earlier reachedAt first; then uid; 0 points unranked', got === 'b1 c2 e3 a4 d0 f0', got);
  check('ranks are unique among active members', new Set(r.filter((x) => x.active).map((x) => x.rank)).size === 4);
  const naive = [...r].filter((x) => x.active).sort((x, y) => y.points - x.points || x.uid.localeCompare(y.uid)).map((x) => x.uid).join();
  control('ignoring "reached it first" orders the tie differently', naive !== 'b,c,e,a');
  check('negative / fractional points are cleaned', L.rankGroup([{ uid: 'x', points: -5, reachedAt: 1 }, { uid: 'y', points: 9.7, reachedAt: 1 }]).map((x) => `${x.uid}${x.points}${x.active ? 'A' : 'I'}`).join() === 'y9A,x0I');
  check('input is not mutated', (() => { const inp = [{ uid: 'z', points: 1, reachedAt: 1 }, { uid: 'y', points: 2, reachedAt: 1 }]; L.rankGroup(inp); return inp[0].uid === 'z'; })());
  check('empty group', L.rankGroup([]).length === 0);
}

// ── Zones ────────────────────────────────────────────────────────────────────
section('Promotion and demotion zones');
const zones = (n) => Array.from({ length: n }, (_, i) => L.zoneFor(i + 1, n)[0]).join('');
const zoneCases = [
  [1, 'p'], [7, 'ppppppp'], [9, 'pppppppss'],
  [10, 'pppppppddd'],          // overlap: top 7 win, only 8-10 drop
  [11, 'pppppppdddd'],         // demote ranks > max(7, 11 - 5) = 7
  [12, 'pppppppddddd'],
  [30, 'ppppppp' + 's'.repeat(18) + 'ddddd'],
];
for (const [n, want] of zoneCases) check(`${n} active → ${want}`, zones(n) === want, zones(n));
check('rank 0 / out of range is safe', L.zoneFor(0, 12) === 'safe' && L.zoneFor(13, 12) === 'safe');
const naiveZone = (rank, n) => (rank <= 7 ? 'p' : rank > n - 5 ? 'd' : 's');
control('a guard-less "bottom 5" demotes in a group of 9', Array.from({ length: 9 }, (_, i) => naiveZone(i + 1, 9)).join('') !== 'pppppppss');

// ── Settling ─────────────────────────────────────────────────────────────────
section('Settling a week');
const group = (n, extra = []) => [
  ...Array.from({ length: n }, (_, i) => ({ uid: `u${String(i + 1).padStart(2, '0')}`, points: 1000 - i * 10, reachedAt: i })),
  ...extra,
];
{
  const { activeCount, results } = L.settle('gold', group(30, [{ uid: 'zz_idle', points: 0, reachedAt: 0 }]));
  const by = Object.fromEntries(results.map((r) => [r.uid, r]));
  check('30 active + 1 idle: activeCount is 30', activeCount === 30);
  check('ranks 1-7 promoted to Sapphire', [1, 2, 3, 4, 5, 6, 7].every((i) => by[`u0${i}`].outcome === 'promoted' && by[`u0${i}`].newDivision === 'sapphire'));
  check('rank 8 and rank 25 stay Gold', by.u08.outcome === 'stayed' && by.u25.outcome === 'stayed' && by.u25.newDivision === 'gold');
  check('ranks 26-30 demoted to Silver', [26, 27, 28, 29, 30].every((i) => by[`u${i}`].outcome === 'demoted' && by[`u${i}`].newDivision === 'silver'));
  check('a 0-point member is inactive: no rank, division unchanged', by.zz_idle.outcome === 'inactive' && by.zz_idle.rank === 0 && by.zz_idle.newDivision === 'gold');
  check('exactly 7 promoted, 5 demoted', results.filter((r) => r.outcome === 'promoted').length === 7 && results.filter((r) => r.outcome === 'demoted').length === 5);
}
{
  const apex = L.settle('apex', group(12)).results;
  check('Apex top 7 "stay" (nothing above Apex)', apex.filter((r) => r.rank <= 7).every((r) => r.outcome === 'stayed' && r.newDivision === 'apex'));
  check('Apex bottom 5 drop to Sapphire', apex.filter((r) => r.rank >= 8).every((r) => r.outcome === 'demoted' && r.newDivision === 'sapphire'));
  const bronze = L.settle('bronze', group(12)).results;
  check('Bronze bottom 5 "stay" (nothing below Bronze)', bronze.filter((r) => r.rank >= 8).every((r) => r.outcome === 'stayed' && r.newDivision === 'bronze'));
  const small = L.settle('silver', group(9, Array.from({ length: 5 }, (_, i) => ({ uid: `idle${i}`, points: 0, reachedAt: 0 })))).results;
  check('9 active + 5 idle (14 members): nobody demoted, idle do not count toward 10', small.every((r) => r.outcome !== 'demoted') && small.filter((r) => r.outcome === 'inactive').length === 5);
  const solo = L.settle('bronze', group(1)).results;
  check('a group of one: the one member promotes', solo.length === 1 && solo[0].outcome === 'promoted' && solo[0].newDivision === 'silver');
}

// ── Seats ────────────────────────────────────────────────────────────────────
section('Group seats (30 per group)');
{
  let cur, seats = [];
  for (let i = 0; i < 95; i++) { const s = L.nextSlot(cur); seats.push(s); cur = { index: s.index, count: s.count }; }
  const sizes = {}; for (const s of seats) sizes[s.index] = (sizes[s.index] || 0) + 1;
  check('95 arrivals fill groups 30, 30, 30, 5', JSON.stringify(sizes) === '{"0":30,"1":30,"2":30,"3":5}', JSON.stringify(sizes));
  check('exactly one "new group" per group', seats.filter((s) => s.isNew).length === 4);
  check('a missing or tampered cursor starts at group 0', L.nextSlot(undefined).index === 0 && L.nextSlot({ index: -3, count: 'x' }).index === 0 && L.nextSlot('junk').isNew);
  check('group id', L.groupIdFor('2026-12-14', 'gold', 2) === '2026-12-14_gold_2');
  check('league points: whole, positive, bounded', L.leaguePointsFor(40) === 40 && L.leaguePointsFor(-5) === 0 && L.leaguePointsFor('x') === 0 && L.leaguePointsFor(1e9) === 10000 && L.leaguePointsFor(12.9) === 12);
}

// ── App copy agrees ──────────────────────────────────────────────────────────
section('App (src/lib/leagueUtils.ts) agrees with the server');
check('same divisions and limits', A.DIVISIONS.join() === L.DIVISIONS.join() && A.GROUP_SIZE === L.GROUP_SIZE &&
  A.PROMOTE_COUNT === L.PROMOTE_COUNT && A.DEMOTE_COUNT === L.DEMOTE_COUNT && A.DEMOTE_MIN_ACTIVE === L.DEMOTE_MIN_ACTIVE);
check('identical zones for every rank in groups of 0..35', Array.from({ length: 36 }, (_, n) => Array.from({ length: n + 2 }, (_, r) => A.zoneFor(r, n) === L.zoneFor(r, n)).every(Boolean)).every(Boolean));
check('identical week keys and days left', weekCases.every(([iso]) => A.leagueWeekKey(ms(iso)) === L.leagueWeekKey(ms(iso)) && A.daysLeft(ms(iso), L.leagueWeekKey(ms(iso))) === L.daysLeft(ms(iso), L.leagueWeekKey(ms(iso)))));
{
  let seed = 5;
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  let same = true;
  for (let k = 0; k < 200 && same; k++) {
    const g = Array.from({ length: 1 + rnd(30) }, (_, i) => ({ uid: `m${rnd(1000)}_${i}`, name: 'x', photoURL: '', points: rnd(4) === 0 ? 0 : rnd(50) * 10, reachedAt: rnd(5) }));
    same = A.rankRows(g).map((r) => `${r.uid}:${r.rank}`).join() === L.rankGroup(g).map((r) => `${r.uid}:${r.rank}`).join();
  }
  check('identical ranking on 200 random groups (ties included)', same);
}
check('every division has a name and a colour', A.DIVISIONS.every((d) => A.DIVISION_NAME[d] && A.DIVISION_COLOR[d]));

// ── Mutation check ───────────────────────────────────────────────────────────
if (!IS_MUTANT) {
  section('Mutation: drop the 10-member demotion guard, the proof must fail');
  const src = readFileSync(CORE, 'utf8');
  const needle = 'activeCount >= DEMOTE_MIN_ACTIVE && ';
  check('mutation target found in leagueCore.ts', src.includes(needle));
  const mutantPath = join(HERE, '../functions/src/.leagueCore.mutant.ts');
  try {
    writeFileSync(mutantPath, src.replace(needle, '/* MUTANT */ '));
    const child = spawnSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url)], {
      env: { ...process.env, LEAGUE_CORE_PATH: mutantPath }, encoding: 'utf8',
    });
    const failed = (child.stdout.match(/FAIL/g) || []).length;
    check(`the guard-less mutant FAILS the proof (exit ${child.status}, ${failed} failing checks)`, child.status !== 0 && failed > 0,
      (child.stderr || '').slice(0, 200));
  } finally {
    try { unlinkSync(mutantPath); } catch { /* gone */ }
  }
  check('the real leagueCore.ts is untouched', readFileSync(CORE, 'utf8') === src);
}

console.log(`\n${C.b}Result: ${fail === 0 ? C.g : C.r}${pass}/${pass + fail}${C.x}${C.b} checks passed${C.x}`);
if (fail === 0) { if (!IS_MUTANT) console.log(`${C.g}${C.b}100% success, zero errors${C.x}\n`); }
else process.exit(1);
