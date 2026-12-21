# CLAUDE.md

## Project Config

- **Language:** TypeScript (React Native via Expo)
- **Test Command:** `npm test` (Jest + jest-expo)
- **Lint Command:** `npm run lint` (ESLint)
- **Test Location:** `__tests__/`

---

## Session Start

1. Read `STATUS.md` to understand current state
2. Read the active phase file listed in `STATUS.md`
3. Run `npm test` and `npm run lint` to confirm current state
4. Confirm understanding with the user before proceeding

---

## Verification

After making changes, verify your work:

```bash
# Run unit tests
npm test

# Run linter
npm run lint

# Type check
npx tsc --noEmit

# Dependency health (SDK version alignment)
npx expo-doctor

# Build release APK (Android only; runs prebuild --clean)
bun run build:android
```

---

## Code Standards

### Style
- Double quotes · semicolons · 2-space indent · trailing commas in multi-line structures
- Repo-wide rules in the root `CLAUDE.md` also apply (e.g. conditional rendering is `cond ? <X /> : null`, never `cond && <X />`)

### Stack
- **Platform:** Expo SDK 57 · React Native 0.86 (New Architecture only) · React 19.2 · TypeScript 6 · Hermes v1
- **UI:** NativeWind (Tailwind class-based styling; native camera components may keep inline styles — acceptable exception)
- **Navigation:** Expo Router; import React Navigation APIs from `expo-router/react-navigation`, never `@react-navigation/*`
- **DB:** Drizzle ORM + expo-sqlite; Drizzle schema (`db/schema.ts`) is the single source of truth — runtime SQL in `db/index.ts` must not drift from it
- **Camera:** dual-provider system — VisionCamera v5 (iOS; Nitro-based, output API: `usePhotoOutput` → `capturePhoto`), UVC provider (Android external borescope); these share one capture path. Default borescope mode is chosen identically on both platforms: Kotlin `selectPreferredPreviewSize` (`plugins/usb-camera/UvcCameraView.kt.template`) and its TS port `utils/cameraFormat.ts` — change both together
- **Tests:** Jest + jest-expo + React Testing Library (`__tests__/`)
- **Builds:** EAS; preview and production builds use Expo Updates/OTA on Android and iOS. EAS iOS image is pinned to Xcode 26.6 (`macos-tahoe-26.5-xcode-26.6`); SDK 57 requires Xcode 26.4+
- **iOS scene lifecycle:** builds with Xcode 27 (iOS 27 SDK) don't launch on iOS 27 without the UIKit scene lifecycle. `expo-build-properties` → `ios.enableSceneSupport: true` in `app.json` provides it on SDK 57; drop the option on SDK 58. After changing it, regenerate `ios/` (`npx expo prebuild --platform ios --clean`): a stale `ios/` folder keeps the old AppDelegate

### Supported Devices
- **iOS:** deployment target 16.4. iPhone 8 and later; iPad (5th gen)+, iPad mini (5th gen)+, iPad Air (3rd gen)+, all iPad Pro. The binary is universal; iPad is the validated platform
- **iOS external UVC camera:** iPadOS 17+, validated on iPad Pro M1 (2021)+ and iPad A16+. iPhone uses the built-in back camera only
- **iOS tread tool:** Core MIDI local Expo module `modules/tread-tool` (Swift), same events as the Android `TreadDepthMidiModule`; keep the two in step
- **BrakeWise Plus board:** local Expo module `modules/brakewise-board` (Kotlin + Swift: one shared UDP link to port 5005 carrying the live preview, button events, commands and stills); behaviour lives in `services/brakeWiseBoard.ts`. Keep the Kotlin and Swift sides in step. Interface: `docs/BRAKEWISE_PLUS_INTERFACE.md` (firmware 3.7.x; the board has no HTTP from 3.7.0). Nothing may contact the board until `isLinkUp()` is true: on iOS that keeps the Local Network prompt away from users without the tool. Device names: BrakeWise = borescope; BrakeWise Pro = borescope + MIDI laser tread tool; BrakeWise Plus = the board (no lasers)
- **iOS orientation lock:** local Expo module `modules/orientation-lock` (Swift, iOS 26+ `prefersInterfaceOrientationLocked`). The app supports iPad multitasking, so iPadOS ignores Modal `supportedOrientations` and expo-screen-orientation locks
- **Android:** minSdk 24 (Android 7.0), target/compile SDK 36; requires USB host for the UVC borescope; MIDI tread tool optional
- Before/after migration details: `docs/DEVICE_SUPPORT.md`. Update it whenever the SDK, deployment target, or capture hardware changes

### Architecture
- **Simplicity over complexity** — the simplest correct solution wins; resist abstraction until it's clearly needed
- **Feature decomposition over functional decomposition** — organize by feature/screen, not by layer (no `services/` sprawl)
- **DRY** — shared constants, colors, labels, and status logic live in `constants/` or `utils/`; never copy-paste across screens
- **React state:** prefer `useEffect` directly in components over extracting custom hooks — hooks add indirection without payoff unless logic is genuinely reused across multiple components
- **One source of truth per concept:** use Drizzle-inferred types, not hand-rolled duplicates; one status helper, one wheel-list constant, one capture path

### Apple / App Store Guidelines
- Permission strings (`NSCameraUsageDescription`, `NSLocationWhenInUseUsageDescription`, `NSLocalNetworkUsageDescription`, `NSPhotoLibraryUsageDescription`) must be set in `app.json`, not in generated native folders
- Privacy manifest (`PrivacyInfo.xcprivacy`) must declare all accessed APIs and data categories
- Privacy policy URL and support URL are required in the app UI and in App Store Connect
- iOS OTA updates are allowed for JS/assets through `expo-updates`; native changes still require a new App Store/TestFlight build
- App icon must be 1024×1024px square, no transparency
- App Store privacy labels must accurately reflect all transmitted data (photos, location, license plate)
- All network calls must use HTTPS, with no plain-HTTP exceptions (`NSAllowsArbitraryLoads` false, no `NSAllowsLocalNetworking`, no cleartext network security config). The BrakeWise Plus tool is reached over UDP on its private USB link (firmware 3.7.0+ has no HTTP), which ATS and Android cleartext rules do not cover; iOS still needs `NSLocalNetworkUsageDescription` for it. Never add `NSAllowsArbitraryLoads` or base-config cleartext to release builds

### Guardrails (hard lessons from Phases 26–29)
- Never log PII (license plates, identifiers, URIs) via `console.log` in production paths
- Empty `catch {}` blocks are banned — log or handle the error, never silently swallow it
- Retry logic must cover non-2xx HTTP responses, not just network-level failures
- Fire-and-forget async calls must have a `.catch` or be wrapped in try/catch at the call site
- API base URL and other environment values go in `EXPO_PUBLIC_*` env vars, never hardcoded
- Status/score/wheel display logic must be centralized in one helper — never duplicated per screen

### SDK 57 Notes (Phase 30)
- Bump `expo.version` in `app.json` whenever native dependencies change — `runtimeVersion` uses the `appVersion` policy, so this is what keeps new JS bundles off older binaries
- Global `fetch` is `expo/fetch`: upload files as expo-file-system `File` objects (Blob-compatible) in `FormData`, and read binary responses with `arrayBuffer()` — no RN-style `{ uri, type, name }` objects or `FileReader`
- expo-file-system `File.copy()` / `File.move()` return Promises — `await` them or use `copySync()` / `moveSync()`
- `InteractionManager` is deprecated (removed in RN 0.88) — use `requestIdleCallback`
- Android navigation bar is configured through the `expo-navigation-bar` config plugin in `app.json`, not runtime calls
- Gradle 9 removed `jcenter()` — native plugins must not add it
- AndroidUSBCamera `libuvc` / `libnative` are vendored 16 KB-aligned rebuilds (`plugins/usb-camera/maven`, substituted in `with-usb-camera.js`). Regenerate them only with `plugins/usb-camera/vendor/build-16kb-aars.sh` (pinned source + checksums, reproducible); never hand-edit the AARs. Any new native dependency must be 16 KB-aligned for Google Play
- Custom Android modules (`plugins/usb-camera`, `plugins/tread-depth-midi`) still use legacy bridge APIs through the New Architecture interop layer; after any SDK bump, confirm `UvcCameraPackage` and `TreadDepthMidiPackage` are registered in the generated `MainApplication.kt`

---

## Project Reference

- `docs/ARCHITECTURE.md` - System design, data models, interfaces
- `docs/DEVICE_SUPPORT.md` - Supported OS/device range and build toolchain (before/after SDK 57)
- `phases/` - Implementation phases (load only the active one)
- `logs/` - Implementation logs per phase
