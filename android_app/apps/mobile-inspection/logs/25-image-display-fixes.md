# Phase 25: Image Display Fixes - Implementation Log

## 2026-04-08

### Capture path update
- Removed the JavaScript `cropTo16x9()` workaround from [`app/capture.tsx`](/home/fred-manley/src/ati/inspection-bay-brakes/app/capture.tsx) so captured photos keep their native portrait or landscape aspect ratio.
- Updated the UVC bridge to save the preview callback buffer with the negotiated camera preview dimensions via `MediaUtils.saveYuv2Jpeg(...)`, removing the duplicated-image artifact without the color shift introduced by the intermediate YUV conversion step.
- Applied the same capture fix to the generated Android `UvcCameraView.kt` in the local build tree for immediate device testing.

### Why this changed
- The old 16:9 crop was masking a native capture issue: some UVC preview buffers appear to include row padding, which made the saved image look duplicated horizontally unless a crop removed the padded region.
- Saving the callback buffer with the actual negotiated preview size fixed the duplicated-image artifact while preserving correct colors.

### Verification
- `npm test -- --runInBand`
- `npm run lint`
- `cd android && ./gradlew :app:compileReleaseKotlin`

### Remaining Phase 25 work
- Tasks 3 and 4 remain: rotate the native UVC preview/capture output for landscape use, then update the capture screen layout around that rotated preview.
