# Phase 16: Processed Image Display

**Goal:** Capture the annotated image returned by the scoring API, save it locally, and display it in the UI instead of the original photo.

**Log:** `logs/16-processed-image-display.md`

---

## Background

The `/process` API endpoint returns:
- **Headers:** `metadata` JSON containing `classification_text` (the score)
- **Body:** Binary image (`image/jpg`) - the annotated/processed version of the uploaded photo

Currently, the app discards the response body and only uses the metadata header. This phase captures the processed image and displays it to technicians so they can see the scoring annotations.

---

## Tasks

### 1. Database Schema Update

- [ ] Add `processedUri` column to `photos` table in `db/schema.ts`
- [ ] Add migration in `db/index.ts` to add column for existing installs
- [ ] Update `Photo` type in `db/types.ts` to include optional `processedUri`

**Files:**
- `db/schema.ts`
- `db/index.ts`
- `db/types.ts`

### 2. Database Query Update

- [ ] Add `updatePhotoProcessedUri` function in `db/queries.ts`
- [ ] Update `updatePhotoScore` to accept optional `processedUri` parameter

**Files:**
- `db/queries.ts`

### 3. API Service Update

- [ ] Modify `uploadAndScore` in `services/api.ts` to:
  - Read response body as blob
  - Save blob to filesystem with naming convention `<originalUri>_processed.jpg`
  - Return `processedUri` along with `score` and `reason`
- [ ] Update `UploadAndScoreResult` interface to include `processedUri`
- [ ] Update `processPhoto` to pass `processedUri` to `updatePhotoScore`

**Files:**
- `services/api.ts`

### 4. UI Update

- [ ] Modify `WheelPhotoButton.tsx` to display `processedUri` when available (scored photos), fallback to `localUri`
- [ ] Check photo detail screen (`app/photo/[photoId].tsx`) for similar update if needed

**Files:**
- `components/WheelPhotoButton.tsx`
- `app/photo/[photoId].tsx` (if applicable)

---

## Implementation Details

### Processed Image File Naming

```
Original: file:///data/user/0/.../photo_abc123.jpg
Processed: file:///data/user/0/.../photo_abc123_processed.jpg
```

### Updated UploadAndScoreResult Interface

```ts
export interface UploadAndScoreResult {
  score: ScoreValue;
  reason: string;
  processedUri: string;
}
```

### Saving Binary Response

```ts
// In uploadAndScore, after checking response.ok:
const blob = await response.blob();
const processedUri = localUri.replace(/\.jpg$/i, "_processed.jpg");
await FileSystem.writeAsStringAsync(
  processedUri,
  await blobToBase64(blob),
  { encoding: FileSystem.EncodingType.Base64 }
);
```

### WheelPhotoButton Image Source Logic

```ts
// Use processed image for scored photos, original for uploading/failed
const imageUri = photo.status === "scored" && photo.processedUri
  ? photo.processedUri
  : photo.localUri;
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

### Manual Testing Checklist

- [ ] Capture a photo and wait for scoring to complete
- [ ] Verify processed image appears in wheel button (should show annotations)
- [ ] Verify photo detail screen shows processed image
- [ ] Verify uploading photos still show original image
- [ ] Verify failed photos still show original image
- [ ] Verify existing scored photos (without processedUri) still display correctly
- [ ] Retake photo flow works correctly with new processed image

---

## Rollback Considerations

- `processedUri` is optional; existing photos without it will continue to work
- UI falls back to `localUri` when `processedUri` is not available
- No breaking changes to existing data

---

## Commit

```
feat: display annotated images from scoring API

- Add processedUri column to photos table
- Capture and save processed image from API response body
- Display processed image in WheelPhotoButton for scored photos
```

---

## Notes

- The processed image file is saved alongside the original (not replacing it)
- Original image is retained for potential retry scenarios
- Consider cleanup of processed images when photo is deleted (future enhancement)
