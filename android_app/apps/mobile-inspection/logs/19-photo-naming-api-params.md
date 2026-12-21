# Phase 19 Log: Photo Naming & API Query Parameters

**Started:** 2026-02-20
**Completed:** 2026-02-20

---

## Changes

### 1. Photo Naming Convention (`app/capture.tsx`)

- Added `renamePhoto()` helper that moves cropped photos to standardized filenames
- Format: `{LICENSE_PLATE}_{wheelLocation}_{timestamp}.jpg`
- Example: `ABC123_passenger_front_1706976543210.jpg`
- Added `sanitizeForFilename()` to replace special characters with underscores
- Looks up session via `getSessionById()` to get the license plate
- Falls back to `UNKNOWN` if session lookup fails

### 2. API Query Parameters (`services/api.ts`)

- Added `wheelLocation` to `UploadMetadata` interface
- Upload endpoint now includes query params: `/process?license={plate}&wheel={location}`
- Uses `URLSearchParams` for proper URL encoding of special characters
- Updated `processPhoto()` to pass `wheelLocation` in metadata

### 3. Processed Image Naming (automatic)

- No code change needed — processed images already derive filename from the original
- `{licensePlate}_{wheelLocation}_{timestamp}.jpg` → `{licensePlate}_{wheelLocation}_{timestamp}_processed.jpg`

---

## Design Decisions

- **Naming in capture.tsx, not providers**: All naming context (license plate, wheel location) is available in `capture.tsx` after crop. Avoids threading parameters through the camera provider interface.
- **Move instead of copy**: Uses `File.move()` to rename, avoiding duplicate files on disk.
- **Sanitization**: Strips non-alphanumeric characters to ensure filesystem compatibility across devices.

---

## Files Modified

- `app/capture.tsx` — Added imports, `sanitizeForFilename()`, `renamePhoto()`, updated `handleCapture()`
- `services/api.ts` — Added `wheelLocation` to metadata, added query params to fetch URL, updated `processPhoto()` call

---

## Verification

- `npm test` — 2/2 passing
- `npm run lint` — clean
