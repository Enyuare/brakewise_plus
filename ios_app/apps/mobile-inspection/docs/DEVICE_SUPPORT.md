# Device Support

Supported device range for the mobile-inspection app, before and after the
Phase 30 migration from Expo SDK 54 to Expo SDK 57.

There are two kinds of floor:

- **OS floor:** the minimum OS the binary installs and launches on. Expo SDK /
  React Native set it.
- **Capture hardware:** the devices that support the borescope workflow. The UVC
  camera stack and USB bandwidth set it, and the SDK upgrade does not change it.

The iOS binary is **universal** (`supportsTablet: true`, iPhone + iPad). iPad is
the validated platform; iPhone support is planned.

---

## Before / After

| | **Before: SDK 54 / RN 0.81** | **After: SDK 57 / RN 0.86** |
|---|---|---|
| **iOS deployment target** | 15.1 | **16.4** |
| **iPhone (OS floor)** | iPhone 6s / 6s Plus, SE (1st gen), 7 / 7 Plus and newer | **iPhone 8 / 8 Plus, X, SE (2nd gen) and newer** |
| **iPad (OS floor)** | iPad Air 2, iPad mini 4, iPad (5th gen) and newer; all iPad Pro | **iPad (5th gen)+, iPad mini (5th gen)+, iPad Air (3rd gen)+; all iPad Pro** |
| **iPad external UVC camera** | iPadOS 17+; validated on iPad Pro M1 (2021)+ and iPad A16+ | Unchanged; default mode now matches Android (1280x704 side camera on Oasis/Vividia, 1280x720 on the BrakeWise Pro) |
| **iPhone camera** | Built-in back camera only | Unchanged |
| **iOS MIDI tread tool** | Not supported | **Supported (Phase 38)** via Core MIDI (`modules/tread-tool`): tread-depth readings, LED and lasers-off commands. Class-compliant USB MIDI, so no driver or MFi. USB-C devices connect directly; Lightning devices need the Lightning-to-USB camera adapter. Laser-photo analysis stays Android-only |
| **Android minSdk** | 24 (Android 7.0) | 24 (Android 7.0), unchanged |
| **Android target / compile SDK** | 36 / 36 (Android 16) | 36 / 36 (Android 16), unchanged |
| **Android ABIs** | armeabi-v7a, arm64-v8a, x86, x86_64 | Unchanged |
| **Android hardware gate** | `android.hardware.usb.host` required; MIDI tread tool optional | Unchanged |
| **Android 16 KB page size** | Not supported (4 KB-aligned UVC libraries) | **Supported** (all 64-bit libraries 16 KB-aligned) |
| **JS engine** | Hermes | Hermes v1 |

### Devices dropped by the migration

| Platform | Devices |
|----------|---------|
| iPhone | iPhone 6s, iPhone 6s Plus, iPhone 7, iPhone 7 Plus, iPhone SE (1st gen) |
| iPad | iPad Air 2, iPad mini 4 |
| Android | None |

None of the dropped iPads can use the external UVC camera, which needs iPadOS 17+.
The validated capture hardware stays the same.

---

## BrakeWise devices

| Device | What it is | Android | iOS |
|---|---|---|---|
| **BrakeWise** | A UVC borescope plugged into the device | UVC provider (`plugins/usb-camera`), USB host required | External camera through VisionCamera; iPadOS 17+ |
| **BrakeWise Pro** | The UVC borescope plus the MIDI laser tread tool (laser distance on brake photos, automatic tread depth) | Supported | Tread depth only (Core MIDI); laser-photo analysis is Android-only |
| **BrakeWise Plus** (Phase 45) | Its own board (firmware 3.6.0) with a dual-lens camera head, the tread probe, a button and a light; no lasers. One USB device: a USB network adapter (CDC-NCM, the tool at `192.168.7.1`) plus a MIDI port | Needs a tablet whose kernel supports USB Ethernet (CDC-NCM): test each target tablet before promising it | Any supported iPhone or iPad: iOS has a class driver for USB Ethernet. Lightning devices need Apple's Lightning-to-USB 3 camera adapter with power plugged in |

BrakeWise Plus is driven over HTTP on both platforms by `modules/brakewise-board`
(Kotlin + Swift) and `services/brakeWiseBoard.ts`; its interface is in
`docs/BRAKEWISE_PLUS_INTERFACE.md`. iPad stays the validated iOS platform:
the board makes an iPhone borescope possible, but it has not been tested on one.

---

## Build toolchain

| | **Before** | **After** |
|---|---|---|
| Xcode (minimum) | 16.1 | **26.4** |
| EAS iOS image | `macos-sequoia-15.6-xcode-26.2` | `macos-tahoe-26.5-xcode-26.6` (`sdk-57`) |
| Gradle | 8.x | **9.3.1** |
| Android Gradle Plugin | 8.11.0 | 8.12.0 |
| Kotlin | 2.1.20 | 2.1.20 |
| NDK | 27.1.12297006 | 27.1.12297006 |
| Node.js | ≥ 20.19.4 | ≥ 20.19.4 (even-numbered releases) |

---

## Key library versions

| | **Before** | **After** |
|---|---|---|
| Expo | 54.0.35 | 57.0.29 |
| React Native | 0.81.5 | 0.86.3 |
| React | 19.1.0 | 19.2.3 |
| TypeScript | 5.9 | 6.0 |
| expo-router | 6.0 | 57.0 |
| react-native-vision-camera | 4.7.3 | 5.2.3 (Nitro Modules) |
| react-native-reanimated / worklets | 4.1 / 0.5 | 4.5 / 0.10 |

---

## Open items

- **BrakeWise Plus on real hardware (Phase 45).** Not yet checked on a board:
  CDC-NCM on each Android tablet (Memor 12 first), the Local Network prompt
  appearing only while the tool is plugged in, `NSAllowsLocalNetworking`
  covering `192.168.7.1`, and internet traffic staying off the tool's link.
- **App Store review notes say "iPad only".** The binary is universal
  (`TARGETED_DEVICE_FAMILY = "1,2"`). Update the notes when iPhone UI support lands.
- **iOS 27 SDK: scene lifecycle adopted (2026-12-09).** Apps built with Xcode 27
  must use the UIKit scene lifecycle or they won't launch on iOS 27 ("UIScene life
  cycle is required for apps built with this SDK"). `expo-build-properties` with
  `ios.enableSceneSupport: true` (needs expo 57.0.23+) moves React Native startup to
  Expo's `EXExpoAppSceneDelegate` and adds the scene manifest to Info.plist. Remove
  the option on SDK 58, whose template includes it. A Debug build with Xcode 27.0
  launches on an iOS 27 iPad simulator and loads the app. Still to do: device QA,
  and a store build with it (EAS image still Xcode 26.6) before moving EAS to Xcode 27.
- **Android 16 KB page size: resolved.** AndroidUSBCamera 3.2.7 shipped 4 KB-aligned
  native libraries, and upstream is unmaintained. `libuvc` and `libnative` are now
  rebuilt from the pinned 3.2.7 source with NDK 27 and vendored in
  `plugins/usb-camera/maven` (see `plugins/usb-camera/vendor/build-16kb-aars.sh`).
  MMKV is forced to 1.3.14. All 64-bit libraries in the release APK are 16 KB-aligned.
  Needs on-device borescope QA before a Play release.
- **iOS local builds on Xcode 27.0 work again (2026-12-09).** `expo-crypto`
  57.0.4 compiles with Xcode 27.0 (27A266a); the earlier Swift-macro failure no
  longer reproduces. Local Xcode 27 builds need the scene lifecycle above.

---

## Sources

- [Expo SDK version / platform table](https://docs.expo.dev/versions/latest/)
- [Expo SDK 56 changelog](https://expo.dev/changelog/sdk-56): iOS 16.4 minimum and list of dropped devices
- [Expo SDK 57 changelog](https://expo.dev/changelog/sdk-57)
- [EAS build infrastructure](https://docs.expo.dev/build-reference/infrastructure/)
- `react-native@0.86.3` `gradle/libs.versions.toml`; VisionCamera 5.2.3 podspec
  (inherits the React Native iOS floor) and `minSdkVersion` 23
