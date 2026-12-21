# Phase 30: Expo SDK 57 Upgrade

**Goal:** Move the app from Expo SDK 54 / React Native 0.81 to Expo SDK 57 /
React Native 0.86 (React 19.2, TypeScript 6, Hermes v1), including VisionCamera
v5, and document the supported device range before and after the migration.

**Log:** `logs/30-expo-sdk-57-upgrade.md`
**Device support:** `docs/DEVICE_SUPPORT.md`

---

## Background

Verified state (2026-10-14):

- Expo 54.0.35, RN 0.81.5, React 19.1.0, VisionCamera 4.7.3.
- `npm test` (24 suites / 109 tests) and `npm run lint` pass.
- `docs/APP_STORE_SUBMISSION.md` lists 16 moderate audit advisories that only an
  SDK upgrade clears.
- SDK 57 is the latest stable SDK; SDK 58 (RN 0.88) is in beta.
- `/ios` and `/android` are gitignored; all native changes go through `app.json`
  and `plugins/*`.

Breaking changes that touch this app (SDK 55 → 57 changelogs):

| SDK | Change | Where |
|-----|--------|-------|
| 55 | `newArchEnabled` / `edgeToEdgeEnabled` removed from app.json | `app.json` |
| 55 | `expo-navigation-bar` methods deprecated (no-ops under edge-to-edge) | `app/_layout.tsx` |
| 56 | iOS minimum 15.1 → 16.4, Xcode 26.4+ | `eas.json`, docs |
| 56 | `expo-router` drops `@react-navigation/*` | `app/session/*` |
| 56 | `File.copy()` / `File.move()` return Promises | `services/capturedPhoto.ts`, `services/camera/visionProvider.tsx` |
| 56 | `expo/fetch` is the global `fetch` | `services/api.ts` |
| 56 | TypeScript 6, Hermes v1 default | whole app |
| 57 | Reanimated 4.5 / Worklets 0.10 / Gesture Handler 2.32 | deps |
| — | VisionCamera v5 (Nitro rewrite, output-based API) | `services/camera/visionProvider.tsx` |

---

## Tasks

### T1 — Dependency bump
`expo install expo@^57 --fix` until `expo-doctor` is clean (expo ≥ 57.0.17 for the
Hermes v1 memory fix). Add VisionCamera v5 + Nitro peers. Point the EAS iOS
image at Xcode 26.4+.

### T2 — app.json
Remove `newArchEnabled` and `edgeToEdgeEnabled`. Bump `expo.version` so the
`appVersion` runtime policy keeps SDK 57 OTA updates away from SDK 54 binaries.
Update the VisionCamera plugin entry.

### T3 — expo-router navigation
Replace `@react-navigation/native` imports, update test mocks, and replace
`InteractionManager` (removed in RN 0.88).

### T4 — Async file-system copy/move
Await `move`/`copy`; update mocks.

### T5 — expo/fetch
Upload `File` objects in `FormData`; download processed images via
`arrayBuffer()` instead of `blob()` + `FileReader`.

### T6 — VisionCamera v5
Port `visionProvider.tsx` to the v5 API with the `PhotoResult` contract unchanged.

### T7 — Navigation bar
Move hidden-navigation-bar config into the `expo-navigation-bar` plugin.

### T8 — Native plugins
Make `MainApplication.kt` injection fail loudly; re-check `jcenter()`; diff the
prebuild output.

### T9 — Docs
CLAUDE.md, README, ARCHITECTURE, APP_STORE_SUBMISSION, DEVICE_SUPPORT, and a
shareable before/after page.

---

## Follow-ups (out of scope)

- iOS 27 SDK scene lifecycle (`expo-build-properties` → `ios.enableSceneSupport`)
  before building against the iOS 27 SDK or moving to SDK 58.
- Port the UVC and tread-depth Kotlin modules from legacy bridge APIs
  (`ReactContextBaseJavaModule`, `SimpleViewManager`, `RCTEventEmitter`) to Expo
  Modules; they currently run through the New Architecture interop layer.
- `File.write()` becomes async in SDK 58 (`services/api.ts`).
- Five existing call sites flagged by the new `react-hooks/set-state-in-effect` / `react-hooks/refs` rules (downgraded to warnings).
- Duplicate expo-constants / expo-file-system / expo-linking links from Bun's isolated linker (also on `main`).
- App Store review notes say "iPad only" while the binary is universal.

---

## Verification

- `npx expo-doctor`, `npx tsc --noEmit`, `npm run lint`, `npm test`.
- `bun run build:android`: `UvcCameraPackage` and `TreadDepthMidiPackage` in the
  generated `MainApplication.kt`; minSdk 24 / targetSdk 36; 16 KB alignment check.
- `bun run build:ios`: `IPHONEOS_DEPLOYMENT_TARGET = 16.4`.
- Device QA: Android + UVC borescope + MIDI tool; iPad Pro M1+ with external
  camera and built-in fallback; iOS 16.4 simulator (iPhone and iPad).
