# Weekly leagues: rules and indexes to apply

Written by the leagues work; the parent applies it (agents do not edit `firestore.rules` or `firestore.indexes.json` directly).

## firestore.rules

Paste this block inside `match /databases/{database}/documents { ... }`, for example right after the Squads block (before `// Weekly AI Recaps`). Keep the two marker comments: `scripts/rules-leagues-test.mjs` uses them for its `CONTROL=open` run.

```
    // Weekly leagues (functions/src/leagues.ts). Every league document is
    // written by Cloud Functions (Admin SDK) only: league points are the XP a
    // user earned this week, and awardXp is the only thing that creates XP.
    // A member reads their own group and its standings (name, photo, points);
    // nobody reads another group, and /users stays owner-only.
    // league_cursor has no rule on purpose: the default deny keeps it server-only.
    function isLeagueMember(groupId) {
      return isSignedIn() &&
             exists(/databases/$(database)/documents/league_groups/$(groupId)/members/$(request.auth.uid));
    }

    match /league_groups/{groupId} {
      allow get: if isLeagueMember(groupId);
      allow list, create, update, delete: if false;

      match /members/{memberUid} {
        allow get, list: if isLeagueMember(groupId);
        allow create, update, delete: if false;
      }
    }

    match /league_status/{userId} {
      allow get: if isOwner(userId);
      allow list, create, update, delete: if false;
    }
    // end weekly leagues
```

The test also refuses `league_cursor` reads and writes; that comes from the catch-all deny at the top of the rules file (`match /{document=**}`), so nothing needs adding for it.

## firestore.indexes.json

**No new index.** Every league query is a single-field equality or a whole subcollection read:

- `league_groups` `where("week", "==", <monday>)` in the weekly rollover (single field; the database is Firestore Enterprise, so no `fieldOverrides` either).
- `league_groups/{gid}/members` read whole (at most 30 docs), in the app and in `settleGroup`. The app ranks on the device, so there is no `orderBy`.

## Tests to run once applied

- `npm run test:rules:leagues`: all checks pass.
- `CONTROL=open npm run test:rules:leagues`: every attack gets through (shows each check depends on this block).
- Run `test:rules:security`, `test:rules:squads` and `test:rules:privacy` too, to confirm nothing else changed.
