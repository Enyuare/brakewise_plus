# Phase 21: Unprocessable Photo Status - Implementation Log

## 2026-03-12

### Implementation Complete

Implemented all tasks for Phase 21: Unprocessable Photo Status.

#### Changes Made

**1. Database Types (`db/types.ts`)**
- Added `UnprocessablePhoto` interface with `status: "unprocessable"`
- Added `UnprocessablePhoto` to the `Photo` union type

**2. Database Schema (`db/schema.ts`)**
- Updated status comment to document new `"unprocessable"` value

**3. Database Queries (`db/queries.ts`)**
- Added `updatePhotoUnprocessable(id)` function — clears score/reason/error and sets status to `"unprocessable"`

**4. API Service (`services/api.ts`)**
- Replaced CHECK fallback (`updatePhotoScore(id, 2, ...)`) with `updatePhotoUnprocessable(id)` when max retake attempts are reached
- Updated log message accordingly

**5. Wheel Photo Button (`components/WheelPhotoButton.tsx`)**
- Added `unprocessable` to `STATUS_COLORS` with `text-gray-400`
- Added gray border (`border-gray-600`) for `unprocessable` status in `getBorderClass()`
- Overlay label shows "Could not process" instead of `photo.status.toUpperCase()`

**6. Photo Detail Screen (`app/photo/[photoId].tsx`)**
- Added `unprocessable` to `STATUS_COLORS` with `text-gray-400`
- Result row shows gray "Could not process" text for `unprocessable` status
- Added `unprocessable` section with message and Retake Photo button
- Bottom Retake Photo button hidden for `unprocessable` (already shown in section above)

**7. Session Screen (`app/session/[sessionId].tsx`)**
- Updated `wheelCount` to include `"unprocessable"` photos — wheels attempted count as inspected (Option A)
- `canContinue` unchanged — still requires at least 1 `scored` photo

#### Backward Compatibility

No DB migration required. The `status` column is an unconstrained text field; existing `scored` rows with `score: 2` (the old CHECK fallback) continue rendering as CHECK without modification or crash.

### Phase Complete

All tasks verified:
- `npm test` — 5 tests pass
- `npm run lint` — no errors
- Unprocessable status saved correctly on max retakes
- Wheel button shows gray border and "Could not process" label
- Photo detail shows gray result, explanation message, and Retake Photo button
- `wheelCount` includes unprocessable wheels in "X of 4 wheels inspected"
- Genuine CHECK results (score 2 from API) unaffected
