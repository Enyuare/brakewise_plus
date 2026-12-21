# Phase 23: Background Session Sync — Implementation Log

## 2026-03-31 — Implementation (Claude + User)

### Task 1: Install Dependencies
- User ran installs: `expo-location`, `expo-background-task`, `react-native-device-info`, `ngeohash`, `@types/ngeohash`
- Added `expo-location` plugin to `app.json` with location permission text
- Added `ACCESS_FINE_LOCATION` and `ACCESS_COARSE_LOCATION` Android permissions
- `expo-background-task` plugin was already present

### Task 2: DB Schema
- Added 5 columns to `sessions` in `db/schema.ts`: `isComplete`, `lastSyncedAt`, `latitude`, `longitude`, `geoHash`
- Added 5 `ALTER TABLE` migrations in `db/index.ts` with try/catch pattern

### Task 3: Capture Location at Session Creation
- Updated `NewSession` type to omit new sync/location columns
- `createSession` accepts optional `location` param
- `create-session.tsx` requests foreground location permission on mount
- Fetches position asynchronously via `expo-location` (stored in ref)
- Computes geohash at precision 6 via `ngeohash`
- Gracefully handles unavailable location (null fields)

### Task 4: Mark Session Complete
- Added `markSessionComplete(id)` to `db/queries.ts`
- Called in `complete-session.tsx` `loadData` callback (idempotent on re-focus)

### Task 5: Sync Queries
- `getDirtyCompleteSessions()` — raw SQL with LEFT JOINs, checks timestamps across session/photos/wheel_metadata
- `getPhotosForSync(sessionId)` — returns all photos including soft-deleted
- `markSessionSynced(id, syncedAt)` — updates `last_synced_at`

### Task 6: Sync Service
- Created `services/sync.ts`
- `buildSyncPayload()` — returns null if no photos, strips local-only fields
- `syncSession()` — single fetch attempt (no backoff; background worker retries naturally)
- `syncAllDirty()` — cheap dirty check before async device ID fetch, concurrency guard
- Extracted `API_BASE_URL` export from `api.ts`, imported in `sync.ts`

### Task 7: Background Task Registration
- `TaskManager.defineTask` at module scope in `_layout.tsx`
- `BackgroundTask.registerTaskAsync` with 15 min minimum interval
- `syncAllDirty()` fire-and-forget on app startup for immediate catch-up

### Task 8: Wire Up Foreground Triggers
- `complete-session.tsx`: `syncAllDirty()` fire-and-forget in `executePendingAction`
- `metadata.tsx`: Replaced `uploadMetadata` calls with `syncAllDirty()` fire-and-forget

### Task 9: Cleanup
- Removed `uploadMetadata()` and `MeasurementPayload` from `services/api.ts`

### Task 10: Tests
- Created `__tests__/sync.test.ts` with 12 tests covering:
  - Dirty session queries (returns dirty, returns empty)
  - Photos for sync (includes soft-deleted)
  - markSessionSynced / markSessionComplete
  - buildSyncPayload (correct structure, excludes local fields, null on no photos)
  - syncAllDirty (skip when empty, sync and mark, no mark on failure, concurrency guard)
- Added `update`, `set`, `orderBy` to jest.setup.ts mockDb

### Task 11: Documentation
- Created this log file
- Updated STATUS.md and ARCHITECTURE.md
