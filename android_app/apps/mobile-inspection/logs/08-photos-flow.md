# Log: Phase 08 - Wire Up Photos Flow

**Started:** 2026-01-27  
**Completed:** 2026-01-27  
**Agents:** Claude Opus 4.5

---

## Approach

Wire SessionDetail and PhotoDetail screens to the database. Remove all stub data. Display actual captured photos in wheel buttons and photo detail screen. Add retake functionality.

---

## Implementation Log

### 2026-01-27 — Photos flow wired to database

**Files:**
- `db/queries.ts` — Added `getPhotoBySessionAndWheel()` and `getPhotoCountBySessionId()` queries
- `components/WheelPhotoButton.tsx` — Updated to show actual photo thumbnail using expo-image, status overlay at bottom
- `app/session/[sessionId].tsx` — Removed stub data, loads session and photos from database, uses `useFocusEffect` for refresh
- `app/capture.tsx` — Now saves photo to database with `createPhoto()`, uses `expo-crypto` for UUID
- `app/photo/[photoId].tsx` — Removed stub data, loads from database, displays actual photo image, added "Retake Photo" button
- `app/index.tsx` — Added photo count to session list items
- `__tests__/PhotoDetail.test.tsx` — Updated mocks for database queries and expo-image

---

## Tests Added

| Test | What it verifies |
|------|------------------|
| PhotoDetail.test.tsx | Renders "not found" when photo doesn't exist |
| Manual | Capture photo, see thumbnail in wheel button, view detail, retake |

---

## Issues & Resolutions

### Issue: expo-sqlite doesn't work in Jest environment

**Problem:** Tests failed with `NativeDatabase is not a constructor`  
**Cause:** expo-sqlite requires native modules not available in Jest  
**Fix:** Mock `../db/queries` module in tests

### Issue: useFocusEffect causing infinite re-render loop in tests

**Problem:** Test failed with "Too many re-renders"  
**Cause:** useFocusEffect mock was calling callback during render  
**Fix:** Mock useFocusEffect as a no-op for tests

---

## Decisions

| Decision | Options | Choice | Why |
|----------|---------|--------|-----|
| Photo display | 1. Camera emoji 2. Actual thumbnail | Actual thumbnail | Better UX, user can see what was captured |
| Image component | 1. RN Image 2. expo-image | expo-image | Better caching and performance |
| Retake behavior | 1. Delete old, capture new 2. Capture new (multiple per wheel) | Capture new | Simpler, old photo stays in DB until replaced |

---

## Verification Results

```
npm test
> jest
 PASS  __tests__/CaptureButton.test.tsx
 PASS  __tests__/PhotoDetail.test.tsx

Test Suites: 2 passed, 2 total
Tests:       2 passed, 2 total

npm run lint
> expo lint
(no errors)
```
