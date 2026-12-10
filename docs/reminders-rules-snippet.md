# Tested reminders: rules and indexes to apply

Code: `functions/src/reminderCore.ts` (pure), `functions/src/reminderExperiments.ts`, `functions/src/pushJobs.ts`.
Proof: `npm run proof:reminders`.

## Firestore rules

**No rule change needed.** Both new collections are server-only and the default-deny
block at the top of `firestore.rules` already covers them:

- `pushLog/{logId}`: written by the send jobs (admin SDK); opens are recorded by the
  `recordPushOpen` callable, never by a client write.
- `experiments/{id}`: written by `aggregateReminderExperiments` (admin SDK).

If you want it explicit, this block is equivalent to what default-deny does now:

```
match /pushLog/{logId} { allow read, write: if false; }
match /experiments/{expId} { allow read, write: if false; }
```

## Indexes (add to `firestore.indexes.json`)

The database is Firestore ENTERPRISE: composite indexes only, no `fieldOverrides`.

```json
{ "collectionGroup": "pushLog", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "copyExpId", "order": "ASCENDING" }, { "fieldPath": "copyArm", "order": "ASCENDING" } ] },
{ "collectionGroup": "pushLog", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "copyExpId", "order": "ASCENDING" }, { "fieldPath": "copyArm", "order": "ASCENDING" }, { "fieldPath": "opened", "order": "ASCENDING" } ] },
{ "collectionGroup": "pushLog", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "copyExpId", "order": "ASCENDING" }, { "fieldPath": "copyArm", "order": "ASCENDING" }, { "fieldPath": "acted", "order": "ASCENDING" } ] },
{ "collectionGroup": "pushLog", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "copyExpId", "order": "ASCENDING" }, { "fieldPath": "copyArm", "order": "ASCENDING" }, { "fieldPath": "actedChecked", "order": "ASCENDING" } ] },
{ "collectionGroup": "pushLog", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "timeExpId", "order": "ASCENDING" }, { "fieldPath": "timeArm", "order": "ASCENDING" } ] },
{ "collectionGroup": "pushLog", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "timeExpId", "order": "ASCENDING" }, { "fieldPath": "timeArm", "order": "ASCENDING" }, { "fieldPath": "opened", "order": "ASCENDING" } ] },
{ "collectionGroup": "pushLog", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "timeExpId", "order": "ASCENDING" }, { "fieldPath": "timeArm", "order": "ASCENDING" }, { "fieldPath": "acted", "order": "ASCENDING" } ] },
{ "collectionGroup": "pushLog", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "timeExpId", "order": "ASCENDING" }, { "fieldPath": "timeArm", "order": "ASCENDING" }, { "fieldPath": "actedChecked", "order": "ASCENDING" } ] },
{ "collectionGroup": "pushLog", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "actedChecked", "order": "ASCENDING" }, { "fieldPath": "sentAtMs", "order": "ASCENDING" } ] },
{ "collectionGroup": "xp_awards", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "at", "order": "ASCENDING" } ] }
```

The last one (single field `at` on `users/{uid}/xp_awards`) is only needed if the
Enterprise database does not serve that range query without an index; a
single-field entry may be rejected by the CLI, in which case leave it out and
check the first `aggregateReminderExperiments` run's log.

## TTL (optional, console or gcloud)

Each `pushLog` doc has `expireAt` (send time + 120 days). Turn on a TTL policy for
collection group `pushLog`, field `expireAt`, so the log does not grow forever:

```
gcloud firestore fields ttls update expireAt --collection-group=pushLog --enable-ttl --database=<named database id>
```

## Admin report

`reminderExperimentsReport` (callable) needs the custom claim `admin: true` on the
caller. It is read-only unless called with `{ write: true }`.
