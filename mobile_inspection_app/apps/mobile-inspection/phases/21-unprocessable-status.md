# Phase 19: Unprocessable Photo Status

**Goal:** When the AI cannot process a photo after max retake attempts, show gray coloring and "Could not process" instead of displaying a misleading CHECK result.

**Log:** `logs/19-unprocessable-status.md`

---

## Background

In Phase 18, when max retake attempts are reached (score -1 twice), the photo falls back to `status: "scored"` with `score: 2` (CHECK). This is misleading — the CHECK label implies a real result from the AI, but the AI actually failed to process the image.

The correct behavior is to save a distinct `"unprocessable"` status and communicate clearly to the user via gray coloring and "Could not process" text.

---

## Backward Compatibility

**No DB migration required.** The `status` column in SQLite is an unconstrained `text` field — adding a new value `"unprocessable"` requires no schema changes. The new value is simply written by the updated app code.

**Existing `scored` rows with `score: 2`** (the old CHECK fallback) will continue rendering as CHECK. They will not be updated and will not crash. This is acceptable — old data shows a slightly misleading result but the app remains stable.

**Crash risk analysis for new status on old code path:** Not applicable — `"unprocessable"` is only written by new code, which also adds all required UI handling. The risk is one-directional only (old rows seen by new code), which is safe as detailed above.

**TypeScript `Record<PhotoStatus, string>` maps** (`STATUS_COLORS` etc.) are exhaustive by the type system. Adding `"unprocessable"` to the `PhotoStatus` union forces the compiler to require it in every such map — any missed location is a compile error, not a silent runtime crash.

**Decisions confirmed:**
- **Wheel count display:** `unprocessable` wheels count as inspected ("X of 4 wheels inspected") — Option A
- **Complete Inspection button:** unchanged — requires at least 1 `scored` photo (`canContinue` logic stays as-is)
- **Complete session summary screen** (`app/session/complete-session.tsx`): currently skips non-`scored` photos in the wheel summary list. `unprocessable` wheels will simply not appear there. No change needed.

---

## Tasks

### 1. Add `UnprocessablePhoto` Type

**File:** `db/types.ts`

- Add new interface:
  ```typescript
  export interface UnprocessablePhoto extends PhotoBase {
    status: "unprocessable";
  }
  ```
- Add `UnprocessablePhoto` to the `Photo` union type
- Update schema comment in `db/schema.ts` to document new status value

### 2. Add `updatePhotoUnprocessable` Query

**File:** `db/queries.ts`

- Add function similar to `updatePhotoUnavailable`:
  ```typescript
  export function updatePhotoUnprocessable(id: string): void { ... }
  ```
- Sets `status = "unprocessable"`, clears `error` and `score`

### 3. Update API Service

**File:** `services/api.ts`

- In `processPhoto`, replace the CHECK fallback when `newAttempts >= MAX_RETAKE_ATTEMPTS`:
  ```typescript
  // Before:
  updatePhotoScore(photoId, 2, "AI unable to determine after multiple attempts");

  // After:
  updatePhotoUnprocessable(photoId);
  ```

### 4. Update `WheelPhotoButton`

**File:** `components/WheelPhotoButton.tsx`

- Add `unprocessable` to `STATUS_COLORS` with gray:
  ```typescript
  unprocessable: "text-gray-400",
  ```
- Add gray border for `unprocessable` status in `getBorderClass()`
- Show `"Could not process"` label in the overlay instead of `photo.status.toUpperCase()`

### 5. Update Photo Detail Screen

**File:** `app/photo/[photoId].tsx`

- Add `unprocessable` to `STATUS_COLORS` with gray
- In the result row: show gray "Could not process" label for `unprocessable` status (not a scored badge)
- Add an `unprocessable` section with:
  - Message: "Our AI was unable to process this photo after multiple attempts. Please retake for a new result, or proceed with inspection."
  - "Retake Photo" button (same as existing retake button)

### 6. Update Session Screen

**File:** `app/session/[sessionId].tsx`

- Update `wheelCount` to also count `unprocessable` photos (Option A — wheel was attempted, counts as inspected):
  ```typescript
  if (wp.status === "scored" || wp.status === "unprocessable") {
    return true;
  }
  ```
- `canContinue` stays unchanged — still requires at least 1 `scored` photo

---

## Implementation Details

### New Photo Status

```typescript
export type PhotoStatus =
  | "uploading"
  | "scored"
  | "failed"
  | "unavailable"
  | "retake"
  | "unprocessable";  // AI failed after max retake attempts
```

### Status Colors

```typescript
// WheelPhotoButton and photo/[photoId]
unprocessable: "text-gray-400",
```

### WheelPhotoButton Overlay Label

```typescript
const getStatusLabel = (photo: Photo): string => {
  if (photo.status === "unprocessable") return "Could not process";
  return photo.status.toUpperCase();
};
```

### Border for Unprocessable

```typescript
if (photo.status === "unprocessable") {
  return "border-4 border-gray-600";
}
```

---

## Files Changed

- `db/types.ts` — add `UnprocessablePhoto` interface and union
- `db/schema.ts` — update status comment
- `db/queries.ts` — add `updatePhotoUnprocessable`
- `services/api.ts` — use `updatePhotoUnprocessable` on max retakes
- `components/WheelPhotoButton.tsx` — gray color + "Could not process" label
- `app/photo/[photoId].tsx` — gray result + message + retake button

---

## Verification

```bash
npm test
npm run lint
```

### Manual Testing

- [ ] Simulate score -1 three times for same wheel — verify `unprocessable` status saved
- [ ] Verify wheel button shows gray border and "Could not process" overlay
- [ ] Verify photo detail shows gray "Could not process" result, message, and Retake Photo button
- [ ] Verify a genuine CHECK result (score 2 from API) still shows green CHECK badge
- [ ] Verify `canContinue` / Complete Inspection button behavior with mix of scored + unprocessable wheels

---

## Commit

```
feat: add unprocessable status for photos AI cannot score after max retakes

- Replace misleading CHECK fallback with distinct unprocessable status
- Show gray "Could not process" in wheel button overlay and photo detail
- Preserve genuine CHECK (score 2) appearance for real AI results
```
