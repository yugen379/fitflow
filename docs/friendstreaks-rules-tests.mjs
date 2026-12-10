// Friend streak rules checks, in the style of scripts/rules-security-test.mjs.
//
// To wire in (after the rules block in docs/friendstreaks-rules-snippet.md is
// pasted into firestore.rules):
//   1. at the top of scripts/rules-security-test.mjs:
//        import { friendStreakRulesChecks } from '../docs/friendstreaks-rules-tests.mjs';
//   2. just before `await testEnv.cleanup();`:
//        await friendStreakRulesChecks({ testEnv, attack, fixed, works, guard, section, ALICE, BOB });
//
// Kinds (see that file's header):
//   FIXED  members can read their own pair: the current rules have no
//          friendStreaks match, so these fail there and pass after the snippet.
//   GUARD  every client write is refused. Default-deny refuses them today as
//          well, so they cannot discriminate in the control run (which skips
//          GUARDs) but must stay refused.
//   ATTACK an outsider reading a pair: refused today (default deny) AND after,
//          so these are GUARDs too, not ATTACKs, or the control run would flag
//          them as blind.
//   WORKS  the follow writer the feature depends on (rules unchanged).
//
// pairId is built from the sorted members and NEVER split on '_': these test
// uids contain underscores themselves.

import {
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, writeBatch,
  serverTimestamp,
} from 'firebase/firestore';

const pairIdOf = (a, b) => [a, b].sort().join('_');

export const friendStreakRulesChecks = async ({ testEnv, attack, fixed, works, guard, section, ALICE, BOB }) => {
  const CAROL = 'carol_uid_0000000000000000003';
  const DAVE = 'dave_uid_00000000000000000004';
  const PAIR = pairIdOf(ALICE, BOB);
  const PENDING = pairIdOf(ALICE, DAVE);
  const today = new Date().toISOString().slice(0, 10);

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const adb = ctx.firestore();
    await setDoc(doc(adb, 'friendStreaks', PAIR), {
      members: [ALICE, BOB].sort(), status: 'active', invitedBy: ALICE,
      cards: { [ALICE]: { name: 'Alice', photoURL: '' }, [BOB]: { name: 'Bob', photoURL: '' } },
      count: 3, lastBothDay: today, todayDone: { [ALICE]: today, [BOB]: today },
      recentDays: { [ALICE]: [today], [BOB]: [today] },
    });
    await setDoc(doc(adb, 'friendStreaks', PENDING), {
      members: [ALICE, DAVE].sort(), status: 'pending', invitedBy: DAVE,
      cards: {}, count: 0, lastBothDay: null, todayDone: {}, recentDays: {},
    });
    // Alice and Bob follow each other (a mutual follow): even then a client
    // cannot create or accept a pair itself.
    await setDoc(doc(adb, `users/${ALICE}/following`, BOB), { userId: BOB });
    await setDoc(doc(adb, `users/${BOB}/followers`, ALICE), { userId: ALICE });
    await setDoc(doc(adb, `users/${BOB}/following`, ALICE), { userId: ALICE });
    await setDoc(doc(adb, `users/${ALICE}/followers`, BOB), { userId: BOB });
  });

  const alice = testEnv.authenticatedContext(ALICE).firestore();
  const bob = testEnv.authenticatedContext(BOB).firestore();
  const carol = testEnv.authenticatedContext(CAROL).firestore();
  const anon = testEnv.unauthenticatedContext().firestore();
  const pairA = doc(alice, 'friendStreaks', PAIR);

  section('Friend streaks: who can read a pair');
  await fixed('a member can read their pair', getDoc(pairA));
  await fixed('the other member can read it too', getDoc(doc(bob, 'friendStreaks', PAIR)));
  await fixed('a member can list their pairs (members array-contains me)',
    getDocs(query(collection(alice, 'friendStreaks'), where('members', 'array-contains', ALICE))));
  await fixed('the invitee can see a pending invite', getDoc(doc(alice, 'friendStreaks', PENDING)));
  await guard('an outsider cannot read a pair', getDoc(doc(carol, 'friendStreaks', PAIR)));
  await guard('an outsider cannot list pairs that are not theirs',
    getDocs(query(collection(carol, 'friendStreaks'), where('members', 'array-contains', ALICE))));
  await guard('nobody can list the whole collection', getDocs(collection(carol, 'friendStreaks')));
  await guard('a signed-out client cannot read a pair', getDoc(doc(anon, 'friendStreaks', PAIR)));

  section('Friend streaks: no client writes (callables only)');
  await guard('a member cannot raise the count', updateDoc(pairA, { count: 999 }));
  await guard('a member cannot move lastBothDay', updateDoc(pairA, { lastBothDay: '2099-01-01' }));
  await guard('a member cannot mark a day done', updateDoc(pairA, { [`todayDone.${ALICE}`]: '2099-01-01' }));
  await guard('a member cannot rewrite recent days', updateDoc(pairA, { [`recentDays.${ALICE}`]: [today, '2099-01-01'] }));
  await guard('the invitee cannot accept by writing status',
    updateDoc(doc(alice, 'friendStreaks', PENDING), { status: 'active' }));
  await guard('a member cannot end a pair by deleting it', deleteDoc(pairA));
  await guard('a mutual follow still cannot create an invite directly',
    setDoc(doc(alice, 'friendStreaks', pairIdOf(ALICE, CAROL)), {
      members: [ALICE, CAROL].sort(), status: 'pending', invitedBy: ALICE, count: 0,
    }));
  await guard('nobody can create a pair for two other people',
    setDoc(doc(carol, 'friendStreaks', pairIdOf(BOB, DAVE)), {
      members: [BOB, DAVE].sort(), status: 'active', invitedBy: BOB, count: 50,
    }));
  await guard('an outsider cannot write into a pair', updateDoc(doc(carol, 'friendStreaks', PAIR), { count: 0 }));

  section('Follow edges (what Follow in Community writes)');
  const follow = (db, me, other) => {
    const b = writeBatch(db);
    b.set(doc(db, `users/${me}/following`, other), { userId: other, createdAt: serverTimestamp() });
    b.set(doc(db, `users/${other}/followers`, me), { userId: me, createdAt: serverTimestamp() });
    return b.commit();
  };
  await works('a user can follow someone (both edges in one batch)', follow(carol, CAROL, ALICE));
  await works('and unfollow them', (async () => {
    await deleteDoc(doc(carol, `users/${CAROL}/following`, ALICE));
    await deleteDoc(doc(carol, `users/${ALICE}/followers`, CAROL));
  })());
  await works('nobody can write a follow edge for someone else',
    (async () => {
      let refused = 0;
      try { await setDoc(doc(carol, `users/${BOB}/following`, ALICE), { userId: ALICE }); } catch { refused++; }
      try { await setDoc(doc(carol, `users/${ALICE}/followers`, BOB), { userId: BOB }); } catch { refused++; }
      if (refused !== 2) throw new Error(`only ${refused}/2 forged follow edges were refused`);
    })());
};
