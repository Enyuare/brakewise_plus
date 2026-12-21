# Phase 34: iPhone Borescope via Vividia U-101 (U2i) Adapter

**Goal:** Let iPhone read our borescope through the Vividia U-101 "U2i"
adapter (partner: Oasis Scientific). Native UVC external cameras keep working
on iPad, through our other UVC-capable adapter. Android is unchanged.

> **2026-12-11 (Phase 45):** the BrakeWise Plus board connects over standard
> USB Ethernet, which iOS supports on iPhone, so it can give iPhone a
> borescope without the U-101 or MFi. Untested on iPhone so far; weigh it
> before more work here.

---

## Background

- **iPhone (iOS) has no UVC driver and no DriverKit USB support.** Apple DTS
  confirmed it in Feb 2026 (developer forums thread 816019); it's an OS
  limit, not a connector one. iPadOS 17+ has native UVC, which we already use
  via VisionCamera external devices (log 31).
- **The U-101 is not native UVC.** It works on iOS 12+ through Oasis's own
  app, VividiaCam / Mo-View. It most likely uses a proprietary MFi
  accessory protocol (ExternalAccessory/iAP2), so we need Oasis's SDK or
  protocol spec. Oasis has promised an SDK.
- **The borescope is probably Oasis hardware.** `utils/cameraFormat.ts`
  already prefers 1280x704 as "the Oasis/Vividia side camera". Compatibility
  with the adapter is likely, but nobody has tested it yet.

## Findings (2026-11-05)

- **Hardware works.** Our borescope streams through the U-101 in VividiaCam
  on an iPhone.
- **Our app falls back to the back camera on iPhone with the adapter
  attached.** That's expected: iOS only sees native UVC devices, and iPhone
  has none, so the app has no way to see the adapter yet.
- **There is no public SDK.** It's not on Oasis's downloads page, in the
  App Store listing, on GitHub or in a package registry. VividiaCam (seller:
  Oasis Scientific Inc.) is the only iOS software they publish.
- **Oasis contact:**
  - Go through the partnership contact first.
  - General contact: info@oasisscientific.com, 864-469-0919 (Mon–Fri
    8:30–5:30 ET).
  - Address: 3110 Wade Hampton Blvd Suite #18, Taylors, SC 29687.

## Getting the SDK (sequence)

1. **Ask Oasis for the SDK now, for evaluation only.** Leave out the App
   Store part; an evaluation license or NDA is normal.
2. **Test with development builds.** Apple only checks the MFi product-plan
   registration when it reviews an App Store submission. Development builds
   on our own devices can talk to the accessory without it.
3. **Once it works on devices, ask Oasis to register our bundle ID**,
   `com.ati-inc.brakewise`, with Apple. Leave lead time before the release.

### What to ask Oasis
1. An iOS SDK (xcframework or source) for live view and photo capture,
   plus sample code and license terms
2. How the adapter talks to iOS: the MFi/ExternalAccessory protocol string,
   or a description of the transport if it's something else
3. The frame format, whether we can choose the resolution (we need
   1280x720 or 1280x704), and whether it can take a full-resolution still
4. Whether the SDK reports the adapter being plugged in and unplugged
5. (Later, step 3) Adding `com.ati-inc.brakewise` to their MFi product plan
6. Whether a dual-camera borescope shows both cameras through the adapter
7. Whether the SDK needs a privacy manifest or any Info.plist entries

### What we can do without the SDK
- **Confirm the transport.** Export the VividiaCam app package with Apple
  Configurator on a Mac and read `UISupportedExternalAccessoryProtocols`
  in its Info.plist. Don't reverse-engineer their data protocol: it would
  break when they change firmware and could break their license.
- **Build the app-side groundwork** with a mocked native module:
  - the `"u2i"` `ProviderType`
  - runtime provider selection in `services/camera.ts`
  - the tests

### Sources
- Apple DTS on UVC/MFi (iPhone has no UVC):
  https://developer.apple.com/forums/thread/816019
- VividiaCam: https://apps.apple.com/us/app/vividiacam/id6736701976
- Oasis downloads page: https://www.oasisscientific.com/pages/downloads
- U-101 product page:
  https://www.oasisscientific.com/products/vividia-u-101-usb-camera-to-ios-devices-converter-u2i-adaptor-for-iphones-ipads
- U-101 manual: https://www.manualslib.com/manual/3768795/Vividia-U-101.html

## Runtime camera priority (iOS)

1. A native external device (VisionCamera `position === "external"`)
2. The U2i adapter, when connected
3. The built-in back camera

## Tasks

### 0. Go/no-go gates (no code until these are done)
- [x] Our borescope streams through the U-101 in VividiaCam on an iPhone
      (confirmed 2026-11-05).
- [ ] Record what VividiaCam offers: the resolutions (1280x720 / 1280x704),
      the frame rate and the latency.
- [ ] Oasis SDK received. Record:
      - Format (xcframework or source)
      - Transport (EA protocol string, or network)
      - Frame format (MJPEG / JPEG / pixel buffer)
      - Resolution selection, still capture and hot-plug events
      - License terms and privacy-manifest needs
- [ ] MFi app registration: Oasis adds `com.ati-inc.brakewise` to their MFi
      product plan (needed before App Review if the adapter uses EA).
- [ ] Dual-camera borescope: does the adapter expose both cameras?

### 1. Native module: `modules/u2i-camera` (Expo local module, Swift, iOS only)
- [ ] Podspec vendors the Oasis SDK. No edits to `ios/` (it's CNG).
- [ ] Module API, mirroring `services/uvcCamera.ts`:
      - `isConnected()`
      - `getResolutions()` / `setResolution(w, h)`
      - `capturePhoto() → { path, width, height }`: a JPEG in `Documents/photos`
      - `onConnect` / `onDisconnect` events
- [ ] `U2iCameraView` renders the frame stream, with `onReady` / `onError`.

### 2. Config (`app.json`)
- [ ] `ios.infoPlist.UISupportedExternalAccessoryProtocols`, using the
      protocol string from Oasis
- [ ] `privacyManifests`, if the SDK requires it
- [ ] Bump `expo.version` (native change)

### 3. Provider and runtime selection
- [ ] `services/camera/u2iProvider.tsx` implements `CameraProvider`
      (`services/camera/types.ts`), modeled on `uvcProvider.tsx`. It picks
      the resolution with `selectPreferredResolution` (`utils/cameraFormat.ts`).
- [ ] Add `"u2i"` to `ProviderType`.
- [ ] `services/camera.ts`: replace the fixed `ACTIVE_PROVIDER` with iOS
      runtime resolution, following the priority above. Re-resolve on the
      capture screen's mount and on connect/disconnect events.
- [ ] `app/capture.tsx`: u2i counts as an external camera. Whether it's
      hardware-button-only depends on the Phase 0 findings.
- Untouched:
  - The shared capture path (`CaptureCameraView`, `brakeCapture`,
    `capturedPhoto`)
  - The Android laser flow
  - `ScanModal`

### 4. Tests and docs
- [ ] `__tests__/cameraService.test.ts`: iOS priority and switching on
      connect/disconnect
- [ ] `__tests__/u2iProvider.test.tsx`: `file://` result, and the
      resolution comes from `selectPreferredResolution`
- [ ] `docs/DEVICE_SUPPORT.md`: iPhone + U-101 matrix.
      `docs/ARCHITECTURE.md`: fix "iPad only — iPhone not supported".
      `CLAUDE.md`: Camera / Supported Devices lines.

## Verification
- `npm test`, `npm run lint`, `npx tsc --noEmit`, `npx expo-doctor`
- iOS dev build: the Info.plist has the protocol and the module is autolinked
- Device matrix:
  - iPhone + U-101: preview, capture, upload
  - iPad + native UVC adapter: no regression
  - iPad + U-101: falls through to u2i
  - iPhone with nothing attached: back camera
  - Unplug during preview: recovers
- `bun run build:android` still passes
- TestFlight after Oasis confirms the MFi registration

## Risks
- **Transport unknown.** If it's network-based, the module internals
  change but the provider contract doesn't.
- **iAP2 is low-bandwidth.** Preview fps and capture resolution may be
  limited; measure in Phase 0.
- **App Review timing** depends on Oasis's MFi registration.
