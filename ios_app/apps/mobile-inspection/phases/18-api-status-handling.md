# Phase 18: API Status Handling Improvements

**Goal:** Improve error handling for HTTP failures and add support for "retake" scores (-1) from the AI service.

**Log:** `logs/18-api-status-handling.md`

---

## Background

The current implementation treats all API failures the same way. We need to:
1. Distinguish HTTP errors (service unavailable) from other failures
2. Handle score values of -1 (AI unable to determine quality) as a "retake" status
3. Track retake attempts and fall back to CHECK status after configurable threshold

---

## Tasks

### 1. Add "Unavailable" Status for HTTP Errors

- [ ] Add new photo status `unavailable` to distinguish from other failures
- [ ] Update `services/api.ts` to detect HTTP errors and set appropriate status
- [ ] Update UI to show "UNAVAILABLE" instead of "FAILED" for HTTP errors
- [ ] Update error message: "AI service unavailable. Please Retry Upload in a few minutes and contact us if problem persists."

**Files:**
- `db/types.ts`
- `db/schema.ts`
- `services/api.ts`
- `app/photo/[photoId].tsx`

### 2. Add "Retake" Status for Score -1

- [ ] Add new photo status `retake` for AI inconclusive results
- [ ] Update `db/schema.ts` to add `retakeAttempts` column
- [ ] Add migration for `retake_attempts` column
- [ ] Update `services/api.ts` to handle score -1:
  - If retakeAttempts < MAX_RETAKE_ATTEMPTS: set status to `retake`
  - If retakeAttempts >= MAX_RETAKE_ATTEMPTS: set status to `scored` with score 2 (CHECK)
- [ ] Increment retake attempts counter on each -1 score

**Files:**
- `db/types.ts`
- `db/schema.ts`
- `db/index.ts`
- `db/queries.ts`
- `services/api.ts`

### 3. Update Photo Detail UI

- [ ] Add styling for `unavailable` and `retake` statuses
- [ ] Show appropriate messages for each status:
  - **Unavailable**: "AI service unavailable. Please Retry Upload in a few minutes and contact us if problem persists."
  - **Retake (first time)**: "Our AI was unable to determine brake quality. Please Retake Photo and try again."
  - **CHECK (after max retakes)**: "Our AI was unable to determine brake quality after multiple attempts."
- [ ] Show "Retake Photo" button prominently for retake status

**Files:**
- `app/photo/[photoId].tsx`
- `components/WheelPhotoButton.tsx`

---

## Implementation Details

### New Photo Statuses

```typescript
export type PhotoStatus = 
  | "uploading" 
  | "scored" 
  | "failed" 
  | "unavailable"  // HTTP errors - service down
  | "retake";      // AI returned -1, needs retake
```

### Database Schema Changes

```typescript
// Add to photos table
retakeAttempts: integer("retake_attempts").default(0),
```

### Configuration

```typescript
// In services/api.ts or a config file
const MAX_RETAKE_ATTEMPTS = 2;
```

### Score -1 Handling Logic

```typescript
if (score === -1) {
  const attempts = (currentAttempts ?? 0) + 1;
  
  if (attempts >= MAX_RETAKE_ATTEMPTS) {
    // Fall back to CHECK status
    updatePhotoScore(photoId, 2, "AI unable to determine after multiple attempts");
  } else {
    // Set retake status
    updatePhotoRetake(photoId, attempts);
  }
}
```

### Status Colors

```typescript
const STATUS_COLORS: Record<PhotoStatus, string> = {
  uploading: "text-status-uploading",
  scored: "text-status-scored",
  failed: "text-status-failed",
  unavailable: "text-status-failed",  // Same as failed visually
  retake: "text-yellow-500",          // Yellow/warning color
};
```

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

### Manual Testing

- [ ] Disconnect network and capture photo - verify "Unavailable" status
- [ ] Simulate score -1 response - verify "Retake" status shown
- [ ] Capture again after retake - verify attempt counter increments
- [ ] After 2 retakes with -1, verify CHECK status with appropriate message
- [ ] Verify Retry Upload works for unavailable status
- [ ] Verify Retake Photo button works for retake status

---

## Commit

```
feat: improve API status handling with unavailable and retake states

- Add unavailable status for HTTP errors with user-friendly message
- Add retake status for AI score -1 (inconclusive)
- Track retake attempts, fall back to CHECK after 2 attempts
- Update photo detail UI with status-specific messages
```
