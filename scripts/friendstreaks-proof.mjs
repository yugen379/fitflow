// Friend streaks pure-logic proof — npm run proof:friendstreaks
//
// Proves functions/src/friendStreakCore.ts (pair ids, the shared-day count,
// the 5-day pause, time-zone day keys, invite/accept limits) and that the
// client copy src/lib/friendStreakUtils.ts is the same code.
//
// CONTROL checks run a naive implementation through the same cases; it MUST
// fail them, or the case does not discriminate (a check that cannot fail
// proves nothing).

import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = join(HERE, '../functions/src/friendStreakCore.ts');
const CLIENT_PATH = join(HERE, '../src/lib/friendStreakUtils.ts');
const load = async (p) => { const m = await import(pathToFileURL(p).href); return m.default && !m.pairIdOf ? m.default : m; };
const S = await load(SERVER_PATH);
const CL = await load(CLIENT_PATH);

const C = { g: '\x1b[32m', r: '\x1b[31m', b: '\x1b[1m', d: '\x1b[2m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) pass++; else fail++;
  console.log(`  ${ok ? C.g + 'PASS' : C.r + 'FAIL'}${C.x} ${name}${!ok && detail ? `  ${C.d}— ${detail}${C.x}` : ''}`);
};
const control = (name, naiveIsWrong) => check(`CONTROL ${name}`, naiveIsWrong, 'the naive version passed too, so this case does not discriminate');
const section = (t) => console.log(`\n${C.b}${t}${C.x}`);

console.log(`\n${C.b}── Friend streaks proof ──${C.x}`);

const A = 'alice_uid_0000000000000000001';
const B = 'bob_uid_00000000000000000002';
const active = () => S.startedState([A, B]);
const mark = (s, ...steps) => steps.reduce((st, [u, d]) => S.markActed(st, u, d).state, s);

// ── Client copy ──────────────────────────────────────────────────────────────
section('Client copy agrees with the server');
const bodyOf = (p) => { const s = readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); return s.slice(s.indexOf('*/\n') + 3); };
check('src/lib/friendStreakUtils.ts is byte-identical below its header', bodyOf(SERVER_PATH) === bodyOf(CLIENT_PATH));
check('server core has zero imports', !/^\s*import\s/m.test(readFileSync(SERVER_PATH, 'utf8')));
{
  let agree = true;
  const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05', '2026-12-09', '2026-12-10'];
  for (const d1 of days) for (const d2 of days) {
    const s1 = mark(S.startedState([A, B]), [A, d1], [B, d1], [A, d2]);
    const s2 = mark(CL.startedState([A, B]), [A, d1], [B, d1], [A, d2]);
    if (JSON.stringify(s1) !== JSON.stringify(s2)) agree = false;
    for (const today of days) {
      if (JSON.stringify(S.friendStreakView(s1, A, today)) !== JSON.stringify(CL.friendStreakView(s2, A, today))) agree = false;
    }
  }
  check('server and client give the same state and view on a 6x6x6 grid', agree);
}

// ── Pair ids ─────────────────────────────────────────────────────────────────
section('Pair ids');
check('pairId(a, b) === pairId(b, a)', S.pairIdOf(A, B) === S.pairIdOf(B, A));
check('pairId is the sorted uids joined by _', S.pairIdOf(B, A) === `${A}_${B}`);
check('no pair with yourself', S.pairIdOf(A, A) === null);
for (const bad of ['', null, undefined, 42, 'a/b', 'x'.repeat(129), 'has space']) {
  check(`no pair with a bad uid (${JSON.stringify(bad)?.slice(0, 20)})`, S.pairIdOf(A, bad) === null && S.pairIdOf(bad, A) === null);
}
check('uids with underscores keep their members (members come from membersOf, not split)',
  JSON.stringify(S.membersOf(B, A)) === JSON.stringify([A, B]) && S.pairIdOf(A, B).split('_').length > 2);
{
  let sym = true;
  for (let i = 0; i < 200; i++) {
    const x = Math.random().toString(36).slice(2), y = Math.random().toString(36).slice(2);
    if (x !== y && S.pairIdOf(x, y) !== S.pairIdOf(y, x)) sym = false;
  }
  check('symmetry holds for 200 random pairs', sym);
}

// ── Counting ─────────────────────────────────────────────────────────────────
section('Shared days');
{
  const r1 = S.markActed(active(), A, '2026-12-10');
  check('only one acted: changed, but no shared day yet', r1.changed && !r1.bumped && r1.state.count === 0);
  const v = S.friendStreakView(r1.state, A, '2026-12-10');
  check('… and Alice sees "waiting for Bob"', v.today === 'waitingPartner');
  check('… and Bob sees "your turn"', S.friendStreakView(r1.state, B, '2026-12-10').today === 'waitingMe');
  const r2 = S.markActed(r1.state, B, '2026-12-10');
  check('both acted the same day: +1', r2.bumped && r2.state.count === 1 && r2.state.lastBothDay === '2026-12-10');
  check('… and both see "you both showed up"', S.friendStreakView(r2.state, A, '2026-12-10').today === 'both' && S.friendStreakView(r2.state, B, '2026-12-10').today === 'both');
  const r3 = S.markActed(r2.state, A, '2026-12-10');
  check('a second action the same day writes nothing', !r3.changed && r3.state.count === 1);
  const r4 = S.markActed(r2.state, B, '2026-12-10');
  check('… for either member', !r4.changed);
  check('markActed does not mutate its input', r1.state.count === 0 && JSON.stringify(r1.state.recentDays[B]) === '[]');
  const s3 = mark(r2.state, [A, '2026-12-11'], [B, '2026-12-11'], [B, '2026-12-12'], [A, '2026-12-12']);
  check('three consecutive shared days: 3 (either order)', s3.count === 3);
}
{
  const s = mark(active(), [A, '2026-12-01'], [B, '2026-12-02']);
  check('acting on different days never makes a shared day', s.count === 0 && s.lastBothDay === null);
}
{
  const p = { ...active(), status: 'pending' };
  check('a pending invite ignores marks', !S.markActed(p, A, '2026-12-10').changed);
  check('a stranger cannot mark a pair', !S.markActed(active(), 'carol', '2026-12-10').changed);
  check('a malformed day is ignored', !S.markActed(active(), A, '2026-13-40').changed && !S.markActed(active(), A, '10/12/2026').changed);
}
{
  // A late mark for an OLDER day never moves the streak backwards or double counts.
  const s = mark(active(), [A, '2026-12-10'], [B, '2026-12-10'], [A, '2026-12-11'], [B, '2026-12-11']);
  const late = S.markActed(s, A, '2026-12-09');
  check('a late mark for an older day does not change the count', late.state.count === 2 && late.state.lastBothDay === '2026-12-11');
}

// ── Missed days and the pause ────────────────────────────────────────────────
section('Missed days (5-day pause, then a gentle reset)');
const three = mark(active(), [A, '2026-12-01'], [B, '2026-12-01'], [A, '2026-12-02'], [B, '2026-12-02'], [A, '2026-12-03'], [B, '2026-12-03']);
check('setup: 3-day count', three.count === 3);
{
  const v = S.friendStreakView(three, A, '2026-12-04');
  check('the next day, before anyone acts: count shown, not paused', v.count === 3 && !v.paused && v.today === 'neither');
  const v1 = S.friendStreakView(three, A, '2026-12-05');
  check('one missed day: paused at 3, 5 days left (counting today)', v1.count === 3 && v1.paused && v1.daysLeft === 5, JSON.stringify(v1));
  const v5 = S.friendStreakView(three, A, '2026-12-09');
  check('five missed days: still 3, last day to keep it', v5.count === 3 && v5.paused && v5.daysLeft === 1, JSON.stringify(v5));
  const v6 = S.friendStreakView(three, A, '2026-12-10');
  check('six missed days: shows 0 (reset), friendship stays', v6.count === 0 && !v6.paused && three.status === 'active');
  const back = mark(three, [A, '2026-12-09'], [B, '2026-12-09']);
  check('both back inside the window: 3 + 1 = 4', back.count === 4);
  const late = mark(three, [A, '2026-12-10'], [B, '2026-12-10']);
  check('both back after the window: starts over at 1', late.count === 1);
  const one = mark(three, [A, '2026-12-05']);
  check('only one coming back keeps it paused, not reset', S.friendStreakView(one, A, '2026-12-05').count === 3);
  // Naive: any gap resets (no pause). Must fail the in-window case.
  const naiveBump = (s, day) => (S.dayOrdinal(day) - S.dayOrdinal(s.lastBothDay) === 1 ? s.count + 1 : 1);
  control('a no-pause reset loses the count the owner\'s pause rule keeps', naiveBump(three, '2026-12-09') !== back.count);
  check('the pause length matches the app (retentionUtils PAUSE_DAYS)',
    /export const PAUSE_DAYS = 5;/.test(readFileSync(join(HERE, '../src/services/retentionUtils.ts'), 'utf8')) && S.FRIEND_PAUSE_DAYS === 5);
}

// ── Time zones ───────────────────────────────────────────────────────────────
section('Time zones (each member\'s own day key)');
{
  const t = Date.UTC(2026, 11, 10, 11, 30); // 11:30 UTC on 10 Dec
  check('UTC+14 is already on the 11th', S.localDayKey(t, 14) === '2026-12-11');
  check('UTC-10 is still on the 10th', S.localDayKey(t, -10) === '2026-12-10');
  check('UTC+8 (KL) is on the 10th at 19:30', S.localDayKey(t, 8) === '2026-12-10');
  check('a missing or absurd offset falls back to UTC', S.localDayKey(t, undefined) === '2026-12-10' && S.localDayKey(t, 99) === '2026-12-10');
  check('UTC+5.5 (India) is a half-hour zone', S.localDayKey(Date.UTC(2026, 11, 10, 18, 45), 5.5) === '2026-12-11');

  // Alice (UTC+14) acts on her 10th, then on her 11th, before Bob (UTC-10)
  // wakes up and acts on his 10th. Their shared day is the 10th.
  const s = mark(active(), [A, '2026-12-10'], [A, '2026-12-11'], [B, '2026-12-10']);
  check('far-apart zones: the earlier shared day still counts', s.count === 1 && s.lastBothDay === '2026-12-10');
  const s2 = mark(s, [B, '2026-12-11']);
  check('… and the next one makes 2', s2.count === 2);
  check('Bob (behind) sees Alice as done today', S.friendStreakView(s, B, '2026-12-10').today === 'both');

  // Naive: one key per member (latest day only). Alice's 10th is overwritten by her 11th.
  const naive = (() => {
    const last = {}; let count = 0;
    for (const [u, d] of [[A, '2026-12-10'], [A, '2026-12-11'], [B, '2026-12-10']]) {
      last[u] = d;
      const other = u === A ? B : A;
      if (last[other] === d) count++;
    }
    return count;
  })();
  control('a single latest-day key per member misses the shared day', naive !== s.count);
  // Bob (London) acts on his 10th; Alice (KL) skips her 10th and acts on her
  // 11th, which is still the 10th in London. The 10th will never count, so
  // Bob must not be told "you both showed up".
  const skew = mark(active(), [B, '2026-12-10'], [A, '2026-12-11']);
  const bobView = S.friendStreakView(skew, B, '2026-12-10');
  check('a partner already on tomorrow is not "done today" for a day that will not count',
    bobView.today === 'waitingPartner' && skew.count === 0, JSON.stringify(bobView));
  const aheadHeuristic = S.dayOrdinal(skew.todayDone[A]) > S.dayOrdinal('2026-12-10');
  control('"partner is a day ahead, so done" would show both on a day that does not count', aheadHeuristic && skew.count === 0);
  const kept = mark(active(), [A, '2026-12-01'], [A, '2026-12-02'], [A, '2026-12-03'], [A, '2026-12-04']);
  check(`only the newest ${S.RECENT_DAYS_KEPT} days are kept per member`, JSON.stringify(kept.recentDays[A]) === JSON.stringify(['2026-12-04', '2026-12-03', '2026-12-02']));
}

// ── Invites and limits ───────────────────────────────────────────────────────
section('Invite and accept checks');
const ok = { inviter: A, invitee: B, inviterFollowsInvitee: true, inviteeFollowsInviter: true, blocked: false, inviterUsed: 0, inviteeActive: 0, pairExists: false };
check('mutual follow, no limits: invite allowed', S.canInvite(ok).ok);
check('one-way follow: refused (not-mutual)', S.canInvite({ ...ok, inviteeFollowsInviter: false }).reason === 'not-mutual');
check('the other way round: refused', S.canInvite({ ...ok, inviterFollowsInvitee: false }).reason === 'not-mutual');
check('blocked either way: refused', S.canInvite({ ...ok, blocked: true }).reason === 'blocked');
check('yourself: refused', S.canInvite({ ...ok, invitee: A }).reason === 'bad-request');
check('a pair that already exists: refused', S.canInvite({ ...ok, pairExists: true }).reason === 'exists');
check('max is 5', S.FRIEND_STREAK_MAX === 5);
check('4 used: a 5th is allowed', S.canInvite({ ...ok, inviterUsed: 4 }).ok);
check('5 used: a 6th is refused (limit-me)', S.canInvite({ ...ok, inviterUsed: 5 }).reason === 'limit-me');
check('friend at 5 active: refused (limit-them)', S.canInvite({ ...ok, inviteeActive: 5 }).reason === 'limit-them');
const acc = { actor: B, status: 'pending', invitedBy: A, members: [A, B], mutual: true, blocked: false, actorActive: 0, inviterActive: 0 };
check('the invitee can accept', S.canAccept(acc).ok);
check('the inviter cannot accept their own invite', S.canAccept({ ...acc, actor: A }).reason === 'not-invitee');
check('an outsider cannot accept', S.canAccept({ ...acc, actor: 'carol' }).reason === 'not-invitee');
check('an already active pair cannot be accepted again', S.canAccept({ ...acc, status: 'active' }).reason === 'not-pending');
check('unfollowed since the invite: refused', S.canAccept({ ...acc, mutual: false }).reason === 'not-mutual');
check('blocked since the invite: refused', S.canAccept({ ...acc, blocked: true }).reason === 'blocked');
check('accepting a 6th: refused', S.canAccept({ ...acc, actorActive: 5 }).reason === 'limit-me');
check('inviter filled up meanwhile: refused', S.canAccept({ ...acc, inviterActive: 5 }).reason === 'limit-them');
check('accepting with 4 active is allowed', S.canAccept({ ...acc, actorActive: 4, inviterActive: 4 }).ok);

// ── Stored docs are read defensively ─────────────────────────────────────────
section('Reading stored docs');
check('a doc with one member is rejected', S.normalizeState({ members: [A] }) === null);
check('a doc with the same uid twice is rejected', S.normalizeState({ members: [A, A] }) === null);
{
  const n = S.normalizeState({ members: [A, B], status: 'active', count: -4, lastBothDay: 'junk', todayDone: { [A]: 'x' }, recentDays: { [A]: ['2026-12-01', 'bad'] } });
  check('junk fields are cleaned (count 0, no lastBothDay, bad days dropped)',
    n && n.count === 0 && n.lastBothDay === null && !n.todayDone[A] && JSON.stringify(n.recentDays[A]) === '["2026-12-01"]');
  check('an unknown status reads as pending (counts nothing)', S.normalizeState({ members: [A, B], status: 'hacked' }).status === 'pending');
}

console.log('');
const total = pass + fail;
console.log(`${C.b}Result: ${fail ? C.r : C.g}${pass}/${total}${C.x}${C.b} checks passed${C.x}`);
if (fail) { console.log(`${C.r}${C.b}${fail} FAILED${C.x}\n`); process.exit(1); }
console.log(`${C.g}${C.b}100% success, zero errors${C.x}\n`);
