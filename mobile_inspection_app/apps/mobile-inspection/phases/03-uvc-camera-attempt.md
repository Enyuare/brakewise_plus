# Phase 03: Camera Integration (UVC Attempt)

**Goal:** Attempt external USB camera support on Android via UVC libraries.

**Log:** `logs/03-uvc-camera-attempt.md`

---

## Tasks

- [x] Add Android dependencies via Expo config plugins:
  - `com.github.jiangdongguo.AndroidUSBCamera:libausbc:3.2.7`
  - `com.github.jiangdongguo.AndroidUSBCamera:libuvc:3.2.7`
- [x] Extend plugin to:
  - Inject Gradle deps
  - Add manifest features + USB attach intent filter + meta-data for `@xml/device_filter`
  - Declare `UvcCameraActivity` and register `UvcCameraPackage` in `MainApplication`
- [x] Add `@xml/device_filter` resource
- [x] Implement `services/camera.ts` initial version (permissions + stub capture)
- [x] Wire capture flow to camera service
- [x] **Tests**: Manual verification on Android device

---

## Verification

```bash
# Run on device
npm run android
```

Manual:
- Capture flow executes but no usable camera feed is produced.

---

## Commit

```
feat: attempt uvc camera integration
```

---

## Notes

- Blocked: current Teslong hardware is not UVC-compliant, so the external feed is unusable.
- All Android changes should remain in plugins so `npx expo prebuild` is safe.
