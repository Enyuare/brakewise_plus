# Phase 31 Implementation Log: iOS External Default Camera

## 2026-10-16

### Problem

Android opens the borescope in the correct mode by default: the Oasis/Vividia side camera
(1280x704), or the BrakeWisePlus native 1280x720. On iPadOS, `visionProvider` took
VisionCamera's default device and photo resolution. `usePhotoOutput` defaults
`targetResolution` to `UHD_4_3`, so format negotiation picked the borescope's largest
4:3-ish mode and not the side camera.

### Approach

No new iOS native module. VisionCamera v5 owns the `AVCaptureSession` and sets
`device.activeFormat` from output/constraint negotiation, so a separate module setting
the format would be overwritten. The selection is done in JS instead:

- `utils/cameraFormat.ts`
  - `selectPreferredResolution` ports Kotlin `selectPreferredPreviewSize`: 1280x704 → 1280x720 → the 16:9 mode closest to 1280x720 → the largest mode.
  - `selectPreferredExternalDevice` prefers a known dual borescope (USB IDs parsed from the UVC `modelID`, or a 1280x704 mode) when several external cameras exist.
- `constants/camera.ts` mirrors the Kotlin companion-object constants.
- `services/camera/visionProvider.tsx`
  - passes the chosen `targetResolution` to `usePhotoOutput` for external cameras only
  - adds `constraints={[{ resolutionBias: photoOutput }]}` so the preview can't pull the format toward screen size

### Verification

- `npm test`: 25 suites / 118 tests passing (9 new in `__tests__/cameraFormat.test.ts`)
- `npm run lint`: 0 errors (5 existing warnings, unchanged)
- `npx tsc --noEmit`: clean

### On-device QA

- Validated on iPad with the borescope: the default camera now matches Android. The temporary discovery logs were then removed.
