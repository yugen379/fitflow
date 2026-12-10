# Friend streaks: rules and index changes (not yet applied)

Paste into `firestore.rules`, inside `match /databases/{database}/documents`,
next to the Squads block (after `match /squads/{squadId} { ... }`).

```
    // Friend streaks (functions/src/friendStreaks.ts). SERVER-OWNED, like squads:
    // invite / accept / decline / end are callables, and the per-day marks,
    // count and lastBothDay are written only when the awardXp function has
    // checked a real action. Rules cannot count to 5, cannot stop two accepts
    // racing past 5, and cannot read the other user's blocks, so no client
    // writes at all. Members read their own pair; nobody else can.
    //
    // A get of a pair that does not exist is refused (resource is null). The
    // app never reads by id: it lists `members array-contains <me>`.
    match /friendStreaks/{pairId} {
      allow get, list: if isSignedIn() && request.auth.uid in resource.data.members;
      allow create, update, delete: if false;
    }
```

No other rule changes. The follow edges the feature relies on already have rules:

```
    match /users/{userId}/following/{followedUserId} {
      allow read: if isSignedIn();
      allow create, delete: if isOwner(userId) && userId != followedUserId;
    }
    match /users/{userId}/followers/{followerUserId} {
      allow read: if isSignedIn();
      allow write: if isOwner(followerUserId);
    }
```

`src/services/followService.ts` writes `{ userId, createdAt }` to both with a
batch `set` on docs that do not exist yet (a create). Re-following an existing
edge would be an update on `following`, which is refused; the UI only offers
Follow when the edge is absent.

## Indexes

None. Both the client (`watchFriendStreaks`) and the server (`mineQuery`) use
a single `members array-contains <uid>` filter with a limit and filter
`status` in code, so no composite index is needed. The database is Firestore
ENTERPRISE: do not add a `fieldOverrides` entry (it fails the deploy).

## Tests

`docs/friendstreaks-rules-tests.mjs` exports `friendStreakRulesChecks(...)`.
Wire it into `scripts/rules-security-test.mjs` with two lines (see the header
of that file). Reads are FIXED checks (the current rules have no
`friendStreaks` match, so they deny reads); client writes are GUARD checks
(denied by both the old default-deny and the new explicit deny, so the
control run must skip them).
