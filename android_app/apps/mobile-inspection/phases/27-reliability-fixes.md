# Phase 27: High-Risk Reliability Fixes

**Goal:** Fix the bugs and crash/error-handling gaps that won't show up in unit
tests but will bite in production. Track 1.5 of the consolidated review.

**Source of record:** `CLAUDE-REPORT.md` (Track 1.5). Task IDs (T7–T11) match it.

**Log:** `logs/27-reliability-fixes.md`

---

## Tasks

### T7 — Gate the DB before screens query it

`app/_layout.tsx:36-37` calls `initializeDatabase()` inside an effect, but screens
query synchronously on focus (`app/index.tsx:23-32`,
`app/session/[sessionId].tsx:137-153`). A cold launch can hit a query before tables
exist ("no such table").

**Do:** initialize the DB before rendering the router (or gate on an `isDbReady`
flag); add a cold-start render test against a fresh DB.

### T8 — Backend auth *(downgraded — NOT an App Store blocker)*

API auth is **not required for App Store approval** — Apple needs HTTPS (satisfied),
accurate privacy labels, and permission strings. Genuine security debt to address
post-MVP, but it does not gate submission.

Vehicle photos + plate/identifier + location go to a public Cloud Run URL with no
auth (`services/api.ts:114`, `services/sync.ts:153`,
`docs/API_CONTRACT.md:289-291`).

**Do (post-MVP):** add a token/signing or confirm the backend rejects unauthorized
traffic. **For submission now:** ensure the privacy labels disclose the data
transmission and stop logging sensitive identifiers.

### T9 — Soft delete never propagates *(confirmed bug)*

Intent: a soft delete propagates to the cloud (the payload already carries
`deleted_at`). It doesn't — so this is a bug.

`softDeleteSession` (`db/queries.ts:99-108`) sets `deletedAt` + `updatedAt`, but
`getDirtyCompleteSessions` (`db/queries.ts:472-499`) filters `AND s.deleted_at IS
NULL`, removing the just-deleted session from the sync queue. The `deleted_at`
field in `buildSyncPayload` (`services/sync.ts:62,99`) is never transmitted; the
cloud keeps the last pre-delete snapshot.

**Do:**
- Relax the dirty query so a **complete, deleted, dirty** session is still selected
  (drop the `s.deleted_at IS NULL` clause while keeping `is_complete = 1`).
  `softDeleteSession` already bumps `updated_at`, so it re-qualifies as dirty and
  ships once with `deleted_at` set.
- `getPhotosForSync` already returns soft-deleted photos, so the payload stays
  non-null. Add a sync test: delete a synced session → next `syncAllDirty` sends
  `deleted_at`.
- Incomplete deleted sessions stay excluded (never synced → nothing to delete
  remotely), which is correct.

### T10 — "Inspected" / report status logic disagrees across screens

- Session detail counts `scored` **or** `unprocessable` as inspected
  (`app/session/[sessionId].tsx:104-113`).
- Complete-session counts **only** `scored && score` (`complete-session.tsx:103-106`)
  and labels everything else — `unprocessable`, `retake`, `unavailable`, `failed` —
  as **"NOT INSPECTED"** (`complete-session.tsx:241-261`).

A wheel can read "inspected" on one screen and "NOT INSPECTED" on the report.

**Do:** centralize a single `isInspected(photo)` + display-status helper, reuse it
across the affected screens, and show `unprocessable`/`retake`/`unavailable`/
`failed` honestly in the report instead of one "NOT INSPECTED" bucket.

### T11 — Retry + fire-and-forget gaps in the upload path

- `services/api.ts:116-138`: `backOff` wraps only `fetch()`. A resolved non-2xx
  (500/503) is treated as success and **not retried** — the `response.ok` check runs
  after backoff. Docs claim "retries up to 3 attempts" (`API_CONTRACT.md:155`).
- `processPhoto` is fire-and-forget with no `.catch` at `app/capture.tsx:194` and
  `app/photo/[photoId].tsx:87`. Its `try` starts at `api.ts:262`, but
  `getPhotoById`/`getSessionById`/`updatePhotoStatus` (`api.ts:243-260`) run before
  it — a DB throw there is an unhandled rejection.
- `API_BASE_URL` is hardcoded with a stale `// TODO: Configure from environment`
  (`api.ts:32-34`).

**Do:** retry transient HTTP statuses inside the backoff callback; wrap all of
`processPhoto` in try/catch (or attach `.catch` at call sites); move the base URL
to `EXPO_PUBLIC_API_BASE_URL`. Add tests for 500/503 retry, missing metadata
header, and network failure.

---

## Verification (per change)

```bash
npm test
npm run lint
npx tsc --noEmit
```
