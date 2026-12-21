# Phase 26: App Store Submission Blockers

**Goal:** Close everything Apple will reject or question, so the iOS build can be
submitted, and remove unused code/dependencies that affect the submitted surface.
This combines Tracks 1 and 3 of the consolidated review.

**Source of record:** `CLAUDE-REPORT.md` (Tracks 1 and 3). Task IDs (T1–T6,
T17–T19) match that report.

**Log:** `logs/26-app-store-submission-blockers.md`

---

## Background

Verified state (2026-05-26):

- `npm test` (9 suites / 30 tests), `npm run lint`, `npx tsc --noEmit` all pass.
- `npx expo-doctor` fails on (a) the non-square icon and (b) 9 packages off the
  SDK 54 pinned versions.
- `/ios` and `/android` are **gitignored**. The committed source of truth for
  native config is `app.json` + `plugins/*`; the generated `Info.plist` is a build
  artifact. **All fixes here go in `app.json`/plugins, not the generated folders.**
- No privacy/support/About surface exists anywhere in `app/`.

---

## Decision Needed

**Privacy policy content + URL + support contact (blocks T2).** App Store Connect
requires a hosted privacy-policy URL, and the app needs an in-app surface. Who owns
the legal copy? This is the only true open decision in the whole review.

---

## Tasks

### T1 — Fix stale "iOS is a test path" docs *(docs only)*

iOS is **already production** with the external camera: `visionProvider.tsx:79-81`
prefers `useCameraDevice("external")` (UVC on iPadOS 17+) and only falls back to
`"back"`. The functionality is correct — the documentation is what's misleading.
Internal "test path" wording can also leak into reviewer notes (Guideline 2.1).

**Do:**
- Update `README.md:3`, `README.md:191`, `STATUS.md:9-10,60`, and the comment in
  `services/camera.ts:38` to describe iOS as production (external camera,
  back-camera fallback).
- Real-device QA on iPhone + iPad: create session, camera permission, capture,
  upload, retry, report, background sync, deletion, offline/error paths.
- Write App Review notes (backend dependency, sample workflow, demo data, whether
  reviewers need an external camera / specific hardware).

### T2 — Privacy policy, in-app privacy surface, App Store privacy labels

Data collected: location + geohash (`app/create-session.tsx:39-60`),
license/identifier/make (`:84-100`), photos (`app/capture.tsx:160-194`), persistent
device id (`services/sync.ts:9,190`) — all POSTed to a public URL
(`services/api.ts:33-34`, `services/sync.ts:153`). No privacy/consent/deletion UI
exists today.

**Do:**
- Add an in-app **About/Privacy** screen reachable from the home header
  (`app/index.tsx` — currently only "+ New Inspection").
- Include: privacy policy, support/contact, data-retention + deletion-request
  language, consent withdrawal.
- Complete App Store Connect privacy labels: photos, license/vehicle identifiers,
  precise/coarse location, device ID, data sent to backend.
- Decide whether `DeviceInfo.getUniqueId()` is needed; if kept, disclose it.
- Prepare final website copy only after permission/data-collection decisions match
  the actual submitted app behavior.

### T3 — Minimize iOS permissions; remove deps that inject unused strings

> **Reconciliation:** Gemini said *add* `NSMicrophoneUsageDescription`; Codex said
> the generated `Info.plist` is *overbroad* (always-location, microphone,
> photo-library). Both trace to the same root cause — `expo-camera` +
> `expo-media-library` are configured/installed but never imported (the real camera
> is `react-native-vision-camera` on iOS, native UVC on Android). **Remove the
> unused deps instead of adding more permission strings.**

**Do:**
- Remove the `expo-camera` plugin block (`app.json:50-56`) and uninstall
  `expo-camera` + `expo-media-library` (confirm Expo Router/Updates don't pull them
  transitively).
- `expo-location` is configured with always-and-when-in-use wording
  (`app.json:64-69`) but the app only takes a one-shot foreground fix at session
  creation. Switch to **when-in-use only** and tighten the purpose string.
- Make all purpose strings specific (camera = brake photos; location = inspection
  site).
- Re-run `expo prebuild` and inspect the generated `Info.plist` to confirm only
  camera + when-in-use location remain.
- Confirm microphone is **not** requested (vision-camera adds it only when
  `enableMicrophonePermission` is set).

### T4 — Keep app icon stable; use BrakeWise branding in-app

For the first App Store submission, keep `assets/images/ati-logo.png` as the app
icon source even though it is not ideal. Do not spend more time trying to create a
new iOS icon in this phase.

`assets/images/brakewise-logo.png` is the product logo artwork (1536×1024). Use it
for in-app BrakeWise branding, especially the home/header area and the About/Privacy
screen.

**Do:**
- Keep `app.json` icon references on the existing app icon unless `expo-doctor`
  still blocks submission.
- Refactor in-app header/branding surfaces to use `brakewise-logo.png`.
- Use BrakeWise as the product identity in About/Privacy; use Automated Tire, Inc.
  only as the legal/company owner in copy.
- Re-run `expo-doctor` and record whether the existing icon warning is accepted or
  still must be fixed before upload validation.

### T5 — Prove the required iOS SDK / build pipeline

`eas.json:15-17` production profile pins nothing. Apple requires the iOS/iPadOS 26
SDK for uploads from 2026-04-28; expo-doctor reports SDK 54 patch mismatches.

**Do:** pin/confirm the Xcode 26+ EAS image, run `npx expo install --check` and
align versions, and run an App Store Connect **upload validation** before
submitting.

### T6 — Verify iOS background-task modes actually work

Background sync is registered in `app/_layout.tsx:14-21,40-44`. The
`expo-background-task` plugin (`app.json:63`) should add `UIBackgroundModes`
(`processing`/`fetch`) during prebuild, but this is unverified and there's no
explicit `ios.infoPlist.UIBackgroundModes`.

**Do:** after prebuild, confirm `UIBackgroundModes` is present and that background
sync fires on a real device (kill app with network off → restore → confirm `[sync]`
runs). If it fails silently, declare the modes explicitly.

### T17 — Delete dead code

All items below were verified unused by a full-repo search. Test-only usage does not
count as app usage.

**Do:**
- Delete files with no app imports: `components/PhotoListItem.tsx`,
  `constants/theme.ts`, `hooks/use-color-scheme.ts`,
  `hooks/use-color-scheme.web.ts`.
- Delete `components/CaptureButton.tsx` and `__tests__/CaptureButton.test.tsx`, or
  wire the component into the app.
- Delete deprecated legacy exports in `services/camera.ts:120-173`:
  `CaptureResult`, `CaptureError`, `CaptureResponse`, `capturePhoto`,
  `getCameraStatus`, `requestCameraPermission`.
- Remove the unused `requireNativeComponent` import from `services/uvcCamera.ts`.
- Delete dead exports from `db/queries.ts`: `getPhotosBySessionId`,
  `softDeletePhoto`, `getFailedPhotos`. Keep `getPhotoCountBySessionId`.
- Delete unused `UploadAndScoreError` from `services/api.ts:61-63`.
- Remove unused imports from `services/camera/visionProvider.tsx:8-23`:
  `useState`, `useMemo`, `CameraProps`, `PhotoFile`.
- Remove unused `activeDeviceId` state from `services/camera/uvcProvider.tsx`.
- Turn on `noUnusedLocals`/`noUnusedParameters` in `tsconfig.json`, or add `knip`,
  so dead code cannot silently regrow.

### T18 — Orphaned assets

Unreferenced in `app.json` and source: `assets/images/react-logo.png`,
`react-logo@2x.png`, `react-logo@3x.png`, `partial-react-logo.png`, `icon.png`,
`splash-icon.png`, `favicon.png`, `android-icon-background.png`,
`android-icon-foreground.png`, `android-icon-monochrome.png`. Keep product/company
artwork that is actually used, including `ati-logo.png`, `brakewise-logo.png`, and
`car-top-view.svg`.

**Do:** delete the orphaned assets and confirm `app.json`/source references point
only at current assets.

### T19 — Prune unused dependencies

No source imports found for: `expo-camera`, `expo-media-library`, `expo-haptics`,
`expo-symbols`, `expo-web-browser`, `expo-image-manipulator`, `expo-constants`,
`expo-linking`, `@expo/vector-icons`, `@react-navigation/bottom-tabs`,
`@react-navigation/elements`, `expo-font`.

**Keep `expo-linear-gradient`** — used in `components/AppHeader.tsx`.

**Do:** remove unused dependencies cautiously because Expo Router/Updates may need a
few transitively. Remove the `expo-camera` plugin block with the dependency. Then
re-run `expo-doctor`, tests, lint, and a prebuild. Review
`npm audit --omit=dev` (16 moderate, mostly Expo chains).

---

## Submission Gate (exit criteria for this phase)

Do not submit until all tasks above are closed and these pass:

1. `npm test`  2. `npm run lint`  3. `npx tsc --noEmit`  4. `npx expo-doctor`
5. `npm audit --omit=dev` reviewed/accepted  6. iOS archive built with Xcode 26+
7. App Store Connect upload validation succeeds  8. Real-device smoke test on
iPhone **and** iPad  9. `/process` + `/metadata` live during review  10. Privacy
labels, privacy-policy URL, support URL, screenshots, and review notes complete.

---

## Verification (per change)

```bash
npm test
npm run lint
npx tsc --noEmit
npx expo-doctor
# native-affecting changes (deps/plugins/permissions):
npx expo prebuild --clean
```
