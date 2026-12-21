# Log: Phase 12 - UVC Camera Media Library Fix

**Started:** 2026-01-29  
**Completed:** 2026-01-29  
**Agents:** Claude Opus 4.5

---

## Approach

After investigating the codebase, discovered multiple issues:

1. The native `UvcCameraModule.kt` already saves photos to the app's internal files directory (`reactContext.filesDir/photos/`), not media library
2. The native module returns a raw file path without the `file://` prefix that expo-image requires
3. **Root cause**: The `jiangdg.ausbc` library's `captureImage` method internally calls `CameraUtils.hasStoragePermission()` which checks for `WRITE_EXTERNAL_STORAGE` permission before capturing. This check fails on Android 10+ regardless of runtime permissions due to scoped storage.

The fix required:
- Add `file://` prefix in `uvcProvider.tsx` when the native module returns a raw path
- **Bypass the library's captureImage entirely** by using preview data callbacks to capture frames directly, converting NV21 to JPEG, and writing to app storage without any storage permission checks

---

## Implementation Log

### 2026-01-29 — Fixed UVC camera photo URI format

**Files:**
- `services/camera/uvcProvider.tsx` — Added `file://` prefix to paths returned from native module in both `takePhoto` locations (useImperativeHandle and provider method)

### 2026-01-29 — Added storage permission request for ausbc library (reverted)

**Files:**
- `services/camera/uvcProvider.tsx` — Attempted to add `WRITE_EXTERNAL_STORAGE` then `expo-media-library` permissions, but these don't satisfy the library's internal check on Android 10+

### 2026-01-29 — Implemented direct frame capture to bypass storage permission check

**Files:**
- `android/app/src/main/java/.../uvccamera/UvcCameraView.kt` — Rewrote capture to use preview data callback instead of library's `captureImage()` method
- `plugins/with-usb-camera.js` — Updated `generateUvcCameraView()` to persist the new capture implementation across prebuilds
- `services/camera/uvcProvider.tsx` — Simplified back to camera permission only (no media library needed)

### 2026-01-29 — Fixed API compatibility for ausbc library v3.2.7

**Files:**
- `android/app/src/main/java/.../uvccamera/UvcCameraView.kt` — Fixed `IPreviewDataCallBack.onPreviewData()` signature (2 params in v3.2.7, not 4), removed `setRawPreviewData()` call
- `plugins/with-usb-camera.js` — Same fixes to generated code

---

## Tests Added

| Test | What it verifies |
|------|------------------|
| (manual) | UVC camera capture saves to app directory with proper URI |

---

## Issues & Resolutions

### Issue: UVC captured photos not loading in expo-image

**Problem:** Photos captured via UVC camera would error when trying to display them later  
**Cause:** Native module returned raw file path without `file://` prefix; expo-image requires proper URI scheme  
**Fix:** Added conditional `file://` prefix in uvcProvider.tsx

### Issue: Storage permission error when capturing with UVC camera

**Problem:** App throws "have no storage permission" error when trying to capture photo with UVC camera  
**Cause:** The ausbc library's `captureImage` internally calls `CameraUtils.hasStoragePermission()` which checks for `WRITE_EXTERNAL_STORAGE`. On Android 10+ with scoped storage, this permission check always fails even if granted at runtime.  
**Fix:** Bypassed the library's captureImage by using `IPreviewDataCallBack` to capture raw frames directly, convert NV21 to JPEG using `YuvImage.compressToJpeg()`, and write to app-internal storage without needing any storage permissions.

---

## Decisions

| Decision | Options | Choice | Why |
|----------|---------|--------|-----|
| Where to add file:// prefix | 1. Native Kotlin code 2. TypeScript provider | TypeScript | Simpler, no native rebuild needed, matches visionProvider pattern |
| How to bypass storage permission | 1. Request permissions 2. Capture via preview callback | Preview callback | Library's internal check fails on Android 10+ regardless of permissions |

---

## Verification Results

```
> inspection-bay-brakes@1.0.0 test
> jest

 PASS  __tests__/PhotoDetail.test.tsx
 PASS  __tests__/CaptureButton.test.tsx

Test Suites: 2 passed, 2 total
Tests:       2 passed, 2 total

> inspection-bay-brakes@1.0.0 lint
> expo lint

(no errors)
```

**Manual verification:** UVC camera capture working on device - photos save to app storage and display correctly.
