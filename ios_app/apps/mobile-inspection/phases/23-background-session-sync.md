# Phase 23: Background Session Sync

**Goal:** Replace the unreliable `uploadMetadata()` call with a one-way background sync that pushes all session data (sessions, photos metadata, wheel measurements) to a single `/metadata` cloud endpoint for analytics.

**Log:** `logs/23-background-session-sync.md`

---

## Background

The app currently makes two separate API calls: `/process` for photo scoring (reliable — users need the score) and `/measurement` for metadata upload (unreliable — users skip it). The metadata call is fire-and-forget with no persistent retry. If the user navigates away or the app closes, the data is lost.

This phase replaces `uploadMetadata()` with a background sync service. The device SQLite is always source of truth; the cloud DB is a read-only aggregate for analytics across all devices. No user-shared data — each device pushes independently.

---

## Design Decisions

- **Only sync complete sessions.** A new `is_complete` column on `sessions` tracks whether the user has finished the inspection. A session is marked complete when the user navigates to the complete-session screen. The sync service only considers complete sessions — this avoids constantly uploading in-flight sessions that are still being updated.
- **Dirty tracking via existing timestamps.** A complete session is dirty when the latest `updated_at` (or `created_at`) across `sessions`, `photos`, and `wheel_metadata` exceeds `sessions.last_synced_at`, or `last_synced_at IS NULL`. No need to wire `touchSession()` into every mutation — the child tables' own timestamps are sufficient.
- **Photos are append-only.** Photos have no `updated_at` — new photos insert a fresh row (soft-deleting the old one). The dirty check uses `photos.created_at` rather than an `updated_at` column.
- **Session is the sync unit.** Sync sends the full session snapshot (session + photos + wheel_metadata); server UPSERTs everything.
- **Device ID via `react-native-device-info`.** Use `DeviceInfo.getUniqueId()` — no custom table needed.
- **Location captured at session creation.** Use `expo-location` to get device coordinates when a session is created and store them in the `sessions` table. This captures where the inspection happened, not where the user is when they eventually save/sync.
- **Background sync via `expo-background-task`.** Registered background task runs sync even when the app is closed, ensuring completed sessions eventually upload without requiring the user to keep the app open.
- **Metadata only.** No images — the scoring API already receives them.
- **Per-session, all-or-nothing.** Each session is an independent POST. Success → mark synced. Failure → retry next cycle.

---

## Data Model

### Schema Changes

#### `sessions` — add columns
```sql
is_complete     INTEGER          -- 0 or 1, default 0
last_synced_at  INTEGER          -- nullable, Unix ms
latitude        REAL             -- nullable, device location at session creation
longitude       REAL             -- nullable, device location at session creation
geo_hash        TEXT             -- nullable, geohash precision 6 (~1.2km) for location aggregation
```

### Dirty Check Logic

A session is eligible for sync when it is complete AND dirty:
```sql
SELECT DISTINCT s.* FROM sessions s
LEFT JOIN photos p ON p.session_id = s.id
LEFT JOIN wheel_metadata wm ON wm.session_id = s.id
WHERE s.is_complete = 1
  AND (
    s.last_synced_at IS NULL
    OR s.updated_at > s.last_synced_at
    OR p.created_at > s.last_synced_at
    OR wm.updated_at > s.last_synced_at
  )
```

### Sync Payload

```json
{
  "device_id": "android-unique-id",
  "synced_at": 1711500000000,
  "session": {
    "id": "session-uuid",
    "license_plate": "ABC123",
    "created_at": 1711400000000,
    "updated_at": 1711450000000,
    "latitude": 41.8781,
    "longitude": -87.6298,
    "geo_hash": "dp3wjz",
    "deleted_at": null
  },
  "photos": [
    {
      "id": "photo-uuid",
      "wheel_location": "driver_front",
      "status": "scored",
      "score": 3,
      "reason": "Brakes do not need replacement.",
      "retake_attempts": 0,
      "created_at": 1711400500000,
      "deleted_at": null
    }
  ],
  "wheel_metadata": [
    {
      "wheel_location": "driver_front",
      "brake_lining_mm": 4.5,
      "created_at": 1711401000000,
      "updated_at": 1711401000000
    }
  ]
}
```

Excluded from payload: `local_uri`, `processed_uri`, `error` (device-local/debug only).

---

## Tasks

### Task 1: Install Dependencies

- [ ] `npx expo install expo-location expo-background-task`
- [ ] `npm install react-native-device-info ngeohash`
- [ ] `npm install -D @types/ngeohash`
- [ ] Add plugins to `app.json` if needed (`expo-location`, `expo-background-task`)

### Task 2: DB Schema

- [ ] Add `isComplete: integer("is_complete").default(0)` to sessions table in `db/schema.ts`
- [ ] Add `lastSyncedAt: integer("last_synced_at")` to sessions table in `db/schema.ts`
- [ ] Add `latitude: real("latitude")` to sessions table in `db/schema.ts`
- [ ] Add `longitude: real("longitude")` to sessions table in `db/schema.ts`
- [ ] Add `geoHash: text("geo_hash")` to sessions table in `db/schema.ts`
- [ ] Add migration in `db/index.ts`: `ALTER TABLE sessions ADD COLUMN is_complete INTEGER DEFAULT 0;` (try/catch)
- [ ] Add migration in `db/index.ts`: `ALTER TABLE sessions ADD COLUMN last_synced_at INTEGER;` (try/catch)
- [ ] Add migration in `db/index.ts`: `ALTER TABLE sessions ADD COLUMN latitude REAL;` (try/catch)
- [ ] Add migration in `db/index.ts`: `ALTER TABLE sessions ADD COLUMN longitude REAL;` (try/catch)
- [ ] Add migration in `db/index.ts`: `ALTER TABLE sessions ADD COLUMN geo_hash TEXT;` (try/catch)

### Task 3: Capture Location at Session Creation

- [ ] `app/create-session.tsx`: Request location permission on mount (or use last known)
- [ ] `app/create-session.tsx`: In `handleCreate()`, get current position via `expo-location`
- [ ] Compute `geoHash` via `ngeohash.encode(lat, lng, 6)` when location is available
- [ ] Pass `latitude`, `longitude`, and `geoHash` to `createSession()`
- [ ] Handle gracefully if location unavailable (set to null, don't block session creation)

### Task 4: Mark Session Complete

- [ ] Add `markSessionComplete(id: string)` to `db/queries.ts` — sets `is_complete = 1` and `updated_at = Date.now()`
- [ ] `app/session/complete-session.tsx`: Call `markSessionComplete(sessionId)` in `loadData` callback (on first navigation to this screen via `useFocusEffect`)

### Task 5: Sync Queries

Add to `db/queries.ts`:

- [ ] `getDirtyCompleteSessions(): Session[]` — returns complete sessions where the latest timestamp across session/photos/wheel_metadata exceeds `last_synced_at` (or `last_synced_at IS NULL`)
- [ ] `getPhotosForSync(sessionId: string)` — returns all photos for session including soft-deleted
- [ ] `markSessionSynced(id: string, syncedAt: number)` — sets `last_synced_at`

### Task 6: Sync Service

New file: `services/sync.ts`

- [ ] `buildSyncPayload(session, deviceId): SyncPayload` — queries photos + wheel_metadata, assembles JSON, strips local-only fields
- [ ] `syncSession(session, deviceId): Promise<boolean>` — POST to `${API_BASE_URL}/metadata` with `backOff` (3 attempts), calls `markSessionSynced` on success
- [ ] `syncAllDirty(): Promise<void>` — gets device ID via `DeviceInfo.getUniqueId()`, gets dirty complete sessions, iterates and calls `syncSession` for each. Fire-and-forget, logs results
- [ ] Concurrency guard: `let isSyncing = false` to prevent overlapping runs
- [ ] Type definitions: `SyncPayload`, `SyncPhotoPayload`, `SyncWheelMetadataPayload`

### Task 7: Background Task Registration

- [ ] Register an `expo-background-task` that calls `syncAllDirty()`
- [ ] `app/_layout.tsx`: Register/define the background task on app startup (after `initializeDatabase()`)
- [ ] Also call `syncAllDirty()` fire-and-forget on app startup for immediate catch-up

### Task 8: Wire Up Foreground Triggers

- [ ] `app/session/complete-session.tsx`: In `executePendingAction()`, call `syncAllDirty()` fire-and-forget before navigating (immediate sync attempt on session completion)
- [ ] `app/session/metadata.tsx`: Remove `uploadMetadata` import and both call sites
- [ ] `app/session/metadata.tsx`: Call `syncAllDirty()` fire-and-forget after saving (metadata update makes session dirty again)

### Task 9: Cleanup

- [ ] `services/api.ts`: Remove `uploadMetadata()` function and `MeasurementPayload` interface

### Task 10: Tests

New file: `__tests__/sync.test.ts`

- [ ] `getDirtyCompleteSessions` returns only complete + dirty sessions (excludes incomplete, excludes up-to-date)
- [ ] `getDirtyCompleteSessions` detects dirty via new photo `created_at`, stale wheel_metadata `updated_at`, session `updated_at`
- [ ] `markSessionSynced` updates correctly
- [ ] `markSessionComplete` sets `is_complete = 1`
- [ ] `buildSyncPayload` assembles correct structure (excludes `local_uri`, `processed_uri`, `error`; includes `latitude`, `longitude`)
- [ ] `syncAllDirty` skips when no dirty sessions
- [ ] Concurrency guard prevents double-runs
- [ ] Mock fetch for `syncSession` tests

### Task 11: Documentation

- [ ] Update `STATUS.md` with Phase 23
- [ ] Update `docs/ARCHITECTURE.md` with sync design
- [ ] Create `logs/23-background-session-sync.md`

---

## Files Created/Modified

| File | Action |
|------|--------|
| `db/schema.ts` | Add `isComplete`, `lastSyncedAt`, `latitude`, `longitude`, `geoHash` to sessions |
| `db/index.ts` | Add migrations for new columns |
| `db/queries.ts` | Add `markSessionComplete`, `getDirtyCompleteSessions`, `getPhotosForSync`, `markSessionSynced` |
| `services/sync.ts` | **New** — core sync engine + background task registration |
| `services/api.ts` | Remove `uploadMetadata`, `MeasurementPayload` |
| `app/_layout.tsx` | Register background task, call `syncAllDirty()` on startup |
| `app/create-session.tsx` | Capture location at session creation |
| `app/session/complete-session.tsx` | Mark session complete on navigation, trigger sync |
| `app/session/metadata.tsx` | Remove `uploadMetadata` calls, trigger sync after save |
| `__tests__/sync.test.ts` | **New** — sync tests |
| `docs/ARCHITECTURE.md` | Update with sync design |
| `STATUS.md` | Add Phase 23 |
| `package.json` | Add `react-native-device-info`, `expo-location`, `expo-background-task`, `ngeohash` |
| `app.json` | Add plugins if needed |

---

## Verification

```bash
npm test
npm run lint

# Build and install
npx expo prebuild --clean
cd android && ./gradlew assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```

Manual:
- Create a session → verify location is captured (check DB or logs)
- Verify session has `is_complete = 0` while in progress
- Navigate to complete-session screen → verify `is_complete = 1`
- Complete session → check logs for `[sync]` messages
- Verify `/metadata` endpoint receives correct payload structure (including `device_id`, `latitude`, `longitude`)
- Verify in-flight sessions are NOT synced (create session, take photo, don't complete — confirm no sync attempt)
- Kill app after completing a session with network off → re-enable network → verify background task syncs
- Complete session without entering metadata → verify session syncs (photos + session data)
- Enter metadata after completion, save → verify next sync picks up the updated wheel_metadata
- Take a new photo for a wheel that already has one → verify new `created_at` makes session dirty again

---

## Risks

- **Many dirty sessions**: Sequential POSTs could be slow. Acceptable for tablet shift usage; batch endpoint is a future optimization.
- **Location permission denied**: Session creation must not be blocked — location fields are nullable.
- **Background task scheduling**: Android controls when background tasks run. There may be delays, but the foreground triggers (on completion + after metadata save) provide immediacy when the app is open.

---

## Commit

```
feat: background session sync to cloud analytics endpoint
```
