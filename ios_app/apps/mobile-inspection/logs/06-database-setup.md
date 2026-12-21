# Log: Phase 06 - Database Setup (Drizzle + expo-sqlite)

**Started:** 2026-01-27  
**Completed:** 2026-01-27  
**Agents:** Claude Opus 4.5

---

## Approach

Runtime table creation via `initializeDatabase()` function. `drizzle-kit push` doesn't work with expo-sqlite since the database runs on-device.

User provided initial schema in `db/schema.ts`. We added indexes and fixed `deletedAt` nullability, then created initialization and query modules.

---

## Implementation Log

### 2026-01-27 — Database layer implementation

**Files:**
- `db/schema.ts` — Fixed `deletedAt` to be nullable, added indexes for `sessions.license_plate`, `photos.session_id`, `photos.wheel_location`
- `db/index.ts` — Drizzle + expo-sqlite initialization, `initializeDatabase()` for table creation
- `db/queries.ts` — CRUD operations for sessions and photos, queue helpers

---

## Tests Added

| Test | What it verifies |
|------|------------------|
| Manual | Create sessions/photos, verify persistence across reload |

---

## Issues & Resolutions

### Issue: drizzle-kit push doesn't work with expo-sqlite

**Problem:** `npm run db:push` failed with "You can't use 'push' command with Expo SQLite"  
**Cause:** expo-sqlite runs on-device, not as a local file that drizzle-kit can access  
**Fix:** Added `initializeDatabase()` function with raw SQL `CREATE TABLE IF NOT EXISTS` statements. Removed drizzle.config.ts and db:push/db:studio scripts.

---

## Decisions

| Decision | Options | Choice | Why |
|----------|---------|--------|-----|
| Migration strategy | 1. Generated migrations 2. drizzle-kit push 3. Runtime CREATE TABLE | Runtime CREATE TABLE | Only option that works with expo-sqlite |
| Soft delete | Hard delete vs soft delete | Soft delete for sessions | User's schema included `deletedAt` field |

---

## Verification Results

```
npm run lint
> inspection-bay-brakes@1.0.0 lint
> expo lint

(no errors)
```
