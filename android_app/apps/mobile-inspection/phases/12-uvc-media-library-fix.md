# Phase 12: UVC Camera Media Library Fix

**Goal:** Fix regression where UVC camera capture fails due to missing media library permissions.

**Log:** `logs/12-uvc-media-library-fix.md`

---

## Background

In Phase 09, the vision camera provider was refactored to write photos directly to the app's document directory, removing the need for `expo-media-library` permissions. However, the UVC camera provider (`services/camera/uvcProvider.tsx`) still relies on media library to save captured photos, causing the app to error when using a UVC camera.

---

## Tasks

### Option A: Align UVC with Vision Camera approach
- [ ] Modify UVC native module to save photos to app's document directory instead of media library
- [ ] Update `uvcProvider.tsx` to match vision camera's file handling
- [ ] Remove media library permission requests from UVC provider

### Option B: Re-add media library permissions for UVC only
- [ ] Add conditional media library permission request in `uvcProvider.tsx`
- [ ] Request media library permission only when UVC camera is selected
- [ ] Handle permission denial gracefully

### Verification
- [ ] Test photo capture with UVC camera (if hardware available)
- [ ] Verify vision camera still works without media library prompt
- [ ] Confirm no regression in photo capture flow

---

## Files to Modify

- `services/camera/uvcProvider.tsx` - update photo saving logic or permissions
- `android/app/src/main/java/.../UvcCameraModule.kt` - (Option A) update native capture to write to app directory
- `services/uvcCamera.ts` - potentially update return types or add new methods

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
- Connect UVC camera and capture photo
- Verify photo appears in wheel button
- Verify photo uploads and scores correctly
- Test vision camera still works without extra permission prompts

---

## Commit

```
fix: restore media library permissions for UVC camera capture
```

---

## Notes

Reference Phase 09 log (`logs/09-upload-api-integration.md`) for context on the original refactor that caused this regression.
