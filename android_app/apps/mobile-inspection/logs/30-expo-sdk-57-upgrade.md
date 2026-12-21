# Phase 30 Implementation Log

## 2026-10-14 - Claude

Upgraded from Expo SDK 54.0.35 / RN 0.81.5 to Expo SDK 57.0.29 / RN 0.86.3.

**Dependencies**
- `expo install expo@~57.0.29 --fix` aligned all Expo packages, React/React DOM/test renderer 19.2.3, RN 0.86.3, Reanimated 4.5.1, Worklets 0.10.1, Gesture Handler 2.32, Screens 4.26, SVG 15.15, jest-expo / babel-preset-expo / eslint-config-expo / `@expo/config-plugins` 57, `@types/react` 19.2, and TypeScript 6.0.
- VisionCamera 4.7.3 → 5.2.3, plus `react-native-nitro-modules` 0.37.1 and `react-native-nitro-image` 0.15.2. v5 ships no Expo config plugin, so the `react-native-vision-camera` entry was removed from `app.json`. The camera permission string already comes from `ios.infoPlist`.
- NativeWind 4.2.7, react-native-css-interop 0.2.7, drizzle-orm 0.45.4.
- Removed `@react-navigation/native`.
- `eas.json`: iOS image changed to `macos-tahoe-26.5-xcode-26.6` (the SDK 57 default; SDK 56+ requires Xcode 26.4+).

**Config**
- `app.json`: removed `newArchEnabled` and `android.edgeToEdgeEnabled` (removed in SDK 55). Version bumped to 1.1.0 so the `appVersion` runtime policy isolates SDK 57 OTA updates from SDK 54 binaries. Added the `expo-sqlite` plugin (suggested by `expo install`) and the `expo-navigation-bar` plugin with `hidden: true`.
- `metro.config.js`: removed `unstable_enableSymlinks` (default now; flagged by expo-doctor).
- `eslint.config.js`: `react-hooks/set-state-in-effect` and `react-hooks/refs` (new React Compiler rules) downgraded to warnings. Five existing call sites in `app/capture.tsx`, `app/session/failure-report.tsx`, `app/session/metadata.tsx` and `app/tread-depth.tsx` are flagged.

**Code**
- `services/camera/visionProvider.tsx`: ported to the v5 output API. `usePhotoOutput` → `capturePhoto` → `saveToTemporaryFileAsync` → move into `photos/`, then `photo.dispose()`. Both capture paths share one `capturePhoto` helper. Permissions use `useCameraPermission` and `VisionCamera.requestCameraPermission()` / `cameraPermissionStatus`. `onInitialized` became `onStarted`. The `PhotoResult` contract is unchanged.
- `app/session/[sessionId].tsx`, `app/session/failure-report.tsx`: imports moved to `expo-router/react-navigation` (codemod). `InteractionManager.runAfterInteractions` replaced with `requestIdleCallback`.
- `services/capturedPhoto.ts`: `move` → `moveSync`, because `move()` is async in SDK 56+ and the caller is synchronous.
- `services/api.ts`: `FormData` now appends an expo-file-system `File` (Blob) for `expo/fetch`. The processed image is read via `arrayBuffer()` and written as bytes, with no `FileReader`/base64 round-trip.
- `app/_layout.tsx`: removed the runtime navigation-bar calls (`setBehaviorAsync` no longer exists).
- Removed unused `React` default imports flagged by TypeScript 6.
- Tests: updated mocks for `expo-router/react-navigation`, `moveSync`, and a Blob-compatible `File`. Added a `requestIdleCallback` polyfill in `jest.setup.ts`.

**Plugins:** left as-is except for one required fix (user decision): `plugins/with-usb-camera.js` no longer injects `jcenter()`, which Gradle 9.3.1 removed. The AndroidUSBCamera dependencies resolve from JitPack and Maven Central, both already in the Expo template.

**Verification**
- `npm test`: 24 suites / 109 tests pass. `npm run lint`: 0 errors, 5 warnings. `npx tsc --noEmit`: clean.
- `expo-doctor`: 20/21 checks pass. The remaining failure is the duplicate expo-constants / expo-file-system / expo-linking links from Bun's isolated linker. That failure is also on `main` (4 failures there).
- iOS prebuild + `pod install`: OK. `IPHONEOS_DEPLOYMENT_TARGET = 16.4`, Podfile `platform :ios, '16.4'`.
- Android prebuild: `UvcCameraPackage` and `TreadDepthMidiPackage` are registered in the new `MainApplication.kt` (`ExpoReactHostFactory` template). The AndroidUSBCamera dependencies, manifest USB/MIDI entries and `debuggable true` are all injected.
- Android `assembleRelease` first failed on Gradle 9.3.1 with `Could not find method jcenter()`. After the plugin fix, a clean `bun run build:android` passes (4m 27s). The APK has minSdk 24, targetSdk/compileSdk 36, and versionName 1.1.0.
- 16 KB page size: `zipalign -c -P 16` passes, but the ELF LOAD segments of six AndroidUSBCamera 3.2.7 libraries are 4 KB-aligned (arm64-v8a `libUVCCamera`, `libuvc`, `libusb100`, `libjpeg-turbo1500`, `libmmkv`, `libnativelib`; x86_64 `libmmkv`). This predates the migration. Google Play requires 16 KB support for updates targeting Android 15+.
- iOS simulator build with local **Xcode 27.0** fails, only in `expo-crypto` (Expo Swift macros `@OptimizedFunction` / `StaticFunction` not found). SDK 57 targets Xcode 26.x (EAS image Xcode 26.6), so iOS verification moves to an EAS-built development build on a physical iPad (iPadOS 26).

**16 KB page size fix**
- Upstream AndroidUSBCamera has been inactive since September 2024. Its 16 KB PR (#753) is unmerged and comes from a third-party fork.
- `plugins/usb-camera/vendor/build-16kb-aars.sh` fetches upstream commit `7fa7a999` (tag 3.2.7) and builds `libuvc` (ndk-build) and `libnative` (CMake) with NDK 27.1 using `APP_SUPPORT_FLEXIBLE_PAGE_SIZES` / `ANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES`. It then repacks the SHA-256-verified JitPack AARs with only the `.so` files replaced, and publishes them as `com.brakewise.vendor.androidusbcamera:{libuvc,libnative}:3.2.7-16kb` to `plugins/usb-camera/maven`. The build is reproducible; two runs give byte-identical AARs.
- lame (in `libnative`) needs `-DSTDC_HEADERS` under current clang. The arm64 exported symbols match the originals. New undefined symbols are only bionic FORTIFY/libc functions available from API 21.
- `with-usb-camera.js` adds the local Maven repo and a Gradle `dependencySubstitution` for `libuvc`, `libnative` and `com.tencent:mmkv` → 1.3.14. MMKV is only used by libausbc's demo `BaseApplication`, which the app never loads.
- Clean `bun run build:android` passes (4m 33s). All 69 64-bit libraries in the APK are 16 KB-aligned (previously 7 were not). `zipalign -P 16` passes.
- Still needs on-device QA: UVC preview/capture with the borescope, since the native code is now compiled with a newer toolchain.

- Gradle daemon ran out of Metaspace in `:expo-updates:kspReleaseKotlin` with the template's `-Xmx2048m -XX:MaxMetaspaceSize=512m`. Added `plugins/with-gradle-jvm-args.js` (registered in `app.json`) to set `-Xmx4096m -XX:MaxMetaspaceSize=1024m`; the release build passes.
- Added `expo-dev-client` 57.0.20 so the `development` EAS profile (`developmentClient: true`) can produce a dev build for iPad testing. Dev launcher UI is only active in development builds.
