// Friends rules checks (step6-A, 2026-12-17), in the style of
// scripts/rules-friendstreaks-checks.mjs. Wired into
// scripts/rules-security-test.mjs (npm run test:rules:security).
//
// Kinds (see rules-security-test.mjs):
//   FIXED  the app needs it and the PREVIOUS rules refused it (new collections,
//          the share switch, re-following over a stale edge)
//   ATTACK the previous rules ALLOWED it and must not (reading someone else's
//          follow lists, forged edge shapes)
//   GUARD  must be refused, and the previous rules refused it too (default
//          deny), so the control run cannot use it
//   WORKS  must keep working
//
// The story the checks walk: Ann and Ben follow each other (friends). Cal
// follows Ann one way (not a friend). Dot and Ann follow each other but Ann
// blocked Dot. Eve and Ann follow each other but Eve keeps her streak private.

import {
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, collectionGroup, writeBatch, serverTimestamp,
} from 'firebase/firestore';

export const friendsRulesChecks = async ({ testEnv, attack, fixed, works, guard, section }) => {
  const ANN = 'ann_uid_000000000000000000011';
  const BEN = 'ben_uid_000000000000000000012';
  const CAL = 'cal_uid_000000000000000000013';
  const DOT = 'dot_uid_000000000000000000014';
  const EVE = 'eve_uid_000000000000000000015';
  const today = new Date().toISOString().slice(0, 10);

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const adb = ctx.firestore();
    const edge = async (from, to) => {
      await setDoc(doc(adb, `users/${from}/following`, to), { userId: to });
      await setDoc(doc(adb, `users/${to}/followers`, from), { userId: from });
    };
    for (const [uid, name] of [[ANN, 'Ann'], [BEN, 'Ben'], [CAL, 'Cal'], [DOT, 'Dot'], [EVE, 'Eve']]) {
      await setDoc(doc(adb, 'users', uid), {
        uid, displayName: name, photoURL: '', subscriptionType: 'free', points: 0, level: 1, badges: [], streak: 4,
      });
    }
    await edge(ANN, BEN); await edge(BEN, ANN);
    await edge(CAL, ANN);
    await edge(ANN, DOT); await edge(DOT, ANN);
    await setDoc(doc(adb, `users/${ANN}/blocks`, DOT), { blockedAt: 1 });
    await edge(ANN, EVE); await edge(EVE, ANN);
    await setDoc(doc(adb, `users/${ANN}/friend_status`, 'current'), { share: true, streak: 12, day: today, missionDone: 2, missionTotal: 3, code: 'ANNKEY22' });
    await setDoc(doc(adb, `users/${BEN}/friend_status`, 'current'), { share: true, streak: 3, day: today });
    await setDoc(doc(adb, `users/${EVE}/friend_status`, 'current'), { share: false });
    await setDoc(doc(adb, `users/${DOT}/friend_status`, 'current'), { share: true, streak: 7, day: today });
    await setDoc(doc(adb, 'friend_codes', 'BENKEY33'), { uid: BEN });
  });

  const ann = testEnv.authenticatedContext(ANN).firestore();
  const ben = testEnv.authenticatedContext(BEN).firestore();
  const cal = testEnv.authenticatedContext(CAL).firestore();
  const dot = testEnv.authenticatedContext(DOT).firestore();
  const anon = testEnv.unauthenticatedContext().firestore();
  const status = (db, uid) => doc(db, `users/${uid}/friend_status`, 'current');
  const ts = () => serverTimestamp();

  section('Friends: who can see a friend\'s streak and mission');
  await fixed('a friend (mutual follow) reads my shared streak', getDoc(status(ben, ANN)));
  await fixed('and I read theirs', getDoc(status(ann, BEN)));
  await guard('someone who follows me but I do not follow back cannot read it', getDoc(status(cal, ANN)));
  await guard('a blocked friend cannot read it (I blocked them)', getDoc(status(dot, ANN)));
  await guard('and I cannot read theirs either while the block stands', getDoc(status(ann, DOT)));
  await guard('a friend who keeps it private cannot be read', getDoc(status(ann, EVE)));
  await guard('a signed-out client cannot read it', getDoc(status(anon, ANN)));
  await guard('nobody can list friend statuses across users', getDocs(collectionGroup(cal, 'friend_status')));
  await guard('a missing status doc is refused, not leaked as empty', getDoc(status(ben, CAL)));

  section('Friends: follow lists are private');
  await attack('a stranger cannot read who I follow', getDocs(collection(cal, `users/${BEN}/following`)));
  await attack('a stranger cannot read who follows me', getDocs(collection(cal, `users/${BEN}/followers`)));
  await attack('even a friend cannot read my follow lists', getDoc(doc(ben, `users/${ANN}/following`, EVE)));
  await works('I can read my own lists', (async () => {
    await getDocs(collection(ann, `users/${ANN}/following`));
    await getDocs(collection(ann, `users/${ANN}/followers`));
  })());

  section('Friends: nobody edits someone else\'s list');
  await guard('I cannot add myself to someone else\'s following list',
    setDoc(doc(cal, `users/${BEN}/following`, CAL), { userId: CAL, createdAt: ts() }));
  await guard('I cannot put someone else into a followers list',
    setDoc(doc(cal, `users/${BEN}/followers`, DOT), { userId: DOT, createdAt: ts() }));
  await guard('I cannot remove someone else\'s follower', deleteDoc(doc(cal, `users/${ANN}/followers`, BEN)));
  await attack('my followers edge must carry MY uid, not another',
    setDoc(doc(cal, `users/${BEN}/followers`, CAL), { userId: BEN, createdAt: ts() }));
  await attack('a following edge must name the person it is about',
    setDoc(doc(cal, `users/${CAL}/following`, BEN), { userId: DOT, createdAt: ts() }));
  await attack('an edge carries nothing else (no planted fields)',
    setDoc(doc(cal, `users/${BEN}/followers`, CAL), { userId: CAL, createdAt: ts(), friend: true }));
  await attack('an edge cannot be back-dated',
    setDoc(doc(cal, `users/${CAL}/following`, EVE), { userId: EVE, createdAt: new Date('2020-01-01') }));
  await guard('I cannot follow myself', setDoc(doc(cal, `users/${CAL}/following`, CAL), { userId: CAL, createdAt: ts() }));

  section('Friends: the app\'s own follow flow');
  const follow = (db, me, other) => {
    const b = writeBatch(db);
    b.set(doc(db, `users/${me}/following`, other), { userId: other, createdAt: ts() });
    b.set(doc(db, `users/${other}/followers`, me), { userId: me, createdAt: ts() });
    return b.commit();
  };
  await fixed('following again over a stale edge works (set = update)', follow(cal, CAL, ANN));
  await works('Ann follows Cal back (both edges, one batch)', follow(ann, ANN, CAL));
  await fixed('now mutual, Cal can read Ann\'s streak', getDoc(status(cal, ANN)));
  await works('Ann unfollows Cal', (async () => {
    await deleteDoc(doc(ann, `users/${ANN}/following`, CAL));
    await deleteDoc(doc(ann, `users/${CAL}/followers`, ANN));
  })());
  await guard('after the unfollow Cal cannot read it any more', getDoc(status(cal, ANN)));

  section('Friends: my status doc');
  const mine = status(ann, ANN);
  await fixed('I publish my streak and today\'s mission',
    setDoc(mine, { share: true, streak: 13, day: today, missionDone: 3, missionTotal: 3, code: 'ANNKEY22', updatedAt: ts() }));
  await fixed('I publish a streak without a mission (Friends screen, before Home ran)',
    setDoc(mine, { share: true, streak: 13, day: today, updatedAt: ts() }));
  await fixed('sharing off with no numbers', setDoc(mine, { share: false, code: 'ANNKEY22', updatedAt: ts() }));
  await guard('sharing off cannot still carry a streak', setDoc(mine, { share: false, streak: 13, updatedAt: ts() }));
  await guard('sharing on needs a streak and a day', setDoc(mine, { share: true, updatedAt: ts() }));
  await guard('a non-integer streak is refused', setDoc(mine, { share: true, streak: 'lots', day: today, updatedAt: ts() }));
  await guard('more tasks done than exist is refused',
    setDoc(mine, { share: true, streak: 1, day: today, missionDone: 4, missionTotal: 3, updatedAt: ts() }));
  await guard('a done count without a total is refused', setDoc(mine, { share: true, streak: 1, day: today, missionDone: 1, updatedAt: ts() }));
  await guard('an unknown field is refused', setDoc(mine, { share: true, streak: 1, day: today, weight: 80, updatedAt: ts() }));
  await guard('a bad code is refused', setDoc(mine, { share: false, code: 'ann-0001', updatedAt: ts() }));
  await guard('a client clock is refused (updatedAt is the server\'s)', setDoc(mine, { share: false, updatedAt: new Date() }));
  await guard('only the one doc id "current"', setDoc(doc(ann, `users/${ANN}/friend_status`, 'other'), { share: false, updatedAt: ts() }));
  await guard('nobody writes another person\'s status', setDoc(status(cal, ANN), { share: true, streak: 999, day: today, updatedAt: ts() }));
  await guard('nobody deletes another person\'s status', deleteDoc(status(cal, BEN)));

  section('Friends: friend codes');
  await fixed('the app\'s first-code batch (code + status in one write)', (async () => {
    const b = writeBatch(cal);
    b.set(doc(cal, 'friend_codes', 'CALKEY44'), { uid: CAL, createdAt: ts() });
    b.set(status(cal, CAL), { share: true, streak: 4, day: today, code: 'CALKEY44', updatedAt: ts() });
    await b.commit();
  })());
  await fixed('anyone signed in can look a code up by id', getDoc(doc(dot, 'friend_codes', 'BENKEY33')));
  await guard('codes cannot be listed (no harvesting)', getDocs(collection(dot, 'friend_codes')));
  await guard('a signed-out client cannot look a code up', getDoc(doc(anon, 'friend_codes', 'BENKEY33')));
  await guard('nobody creates a code that points at someone else',
    setDoc(doc(cal, 'friend_codes', 'FAKEBEN2'), { uid: BEN, createdAt: ts() }));
  await guard('nobody takes over a code', setDoc(doc(cal, 'friend_codes', 'BENKEY33'), { uid: CAL, createdAt: ts() }));
  await guard('nobody deletes someone else\'s code', deleteDoc(doc(cal, 'friend_codes', 'BENKEY33')));
  await guard('a code with look-alike characters is refused (O, 0, I, 1)',
    setDoc(doc(cal, 'friend_codes', 'CAL0O1I2'), { uid: CAL, createdAt: ts() }));
  await guard('a code carries nothing but the uid', setDoc(doc(cal, 'friend_codes', 'CALKEY55'), { uid: CAL, createdAt: ts(), admin: true }));
  await fixed('I can delete my own code', deleteDoc(doc(cal, 'friend_codes', 'CALKEY44')));

  section('Friends: the "show my streak" switch (users/{uid}.shareStreak)');
  await fixed('I can turn it off', updateDoc(doc(ann, 'users', ANN), { shareStreak: false, updatedAt: ts() }));
  await fixed('and on again', updateDoc(doc(ann, 'users', ANN), { shareStreak: true }));
  await guard('only a bool', updateDoc(doc(ann, 'users', ANN), { shareStreak: 'friends only' }));
  await guard('the switch cannot smuggle in a paid plan', updateDoc(doc(ann, 'users', ANN), { shareStreak: true, plan: 'yearly' }));
  await guard('nobody flips it for someone else', updateDoc(doc(cal, 'users', BEN), { shareStreak: false }));
};
