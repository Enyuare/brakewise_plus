# Phase 18: API Status Handling - Implementation Log

## 2026-02-04

### Implementation Complete

Implemented all tasks for Phase 18: API Status Handling Improvements.

#### Changes Made

**1. Database Types (`db/types.ts`)**
- Added `UnavailablePhoto` interface with `status: "unavailable"` and `error: string`
- Added `RetakePhoto` interface with `status: "retake"` and `retakeAttempts: number`
- Updated `Photo` union type to include new statuses

**2. Database Schema (`db/schema.ts`)**
- Added `retakeAttempts` column with default value of 0
- Updated status comment to document new values

**3. Database Migration (`db/index.ts`)**
- Added migration to add `retake_attempts` column for existing installs

**4. Database Queries (`db/queries.ts`)**
- Added `updatePhotoRetake(id, retakeAttempts)` function
- Added `updatePhotoUnavailable(id, error)` function

**5. API Service (`services/api.ts`)**
- Added `HttpError` class to distinguish HTTP failures from other errors
- Added `MAX_RETAKE_ATTEMPTS = 2` constant
- Updated `uploadAndScore` to:
  - Throw `HttpError` for HTTP failures
  - Accept score value of -1 (AI inconclusive)
- Updated `processPhoto` to:
  - Handle score -1: set retake status or fall back to CHECK after max attempts
  - Handle HTTP errors: set unavailable status
  - Track retake attempts counter

**6. Photo Detail UI (`app/photo/[photoId].tsx`)**
- Added status colors for `unavailable` and `retake`
- Added "Unavailable" section with user-friendly message and Retry Upload button
- Added "Retake" section with explanation and prominent yellow Retake Photo button
- Retake Photo button is hidden for retake status (already shown prominently in section)

**7. Wheel Photo Button (`components/WheelPhotoButton.tsx`)**
- Added status colors for `unavailable` and `retake`
- Added yellow border for retake status
- Updated border logic to handle unavailable status same as failed

#### Testing

- All unit tests pass (`npm test`)
- ESLint passes with no errors (`npm run lint`)

### Bug Fix: Retake Tracking Across Photo Records

**Issue:** Retake → CHECK fallback wasn't working. Each retake creates a new photo record with `retakeAttempts = 0`, so the counter never accumulated.

**Fix:**
- Added `getRetakeAttemptsForWheel(sessionId, wheelLocation)` query that checks ALL photos (including soft-deleted) for that wheel position
- Updated `processPhoto` to use this function instead of reading from the current photo record
- Now retake attempts persist across photo retakes within the same session/wheel

### UI Improvements

- Changed reason display to show `photo.reason` for any status (not just scored with specific text)
- Updated default reasons for scores:
  - Score 1: "Brakes likely need replacement"
  - Score 2: "Brakes may need replacement; manual check recommended"
  - Score 3: "Brakes do not need replacement."
- This allows future API responses to include custom reasons in the header

### Phase Complete

All tasks verified working:
- Unavailable status for HTTP errors with retry button
- Retake status for "uncertain" AI responses
- Retake tracking persists across photo retakes within session/wheel
- Falls back to CHECK after 2 retake attempts
- Reason displayed for all photos when present
