# BrakeWise inspection app 1.4.6 — iPhone build

This folder is the BrakeWise inspection app (Expo / React Native, the same
code as [`../mobile_inspection_app/`](../mobile_inspection_app/)) set up to
build and install on an iPhone. The app is in `apps/mobile-inspection`.

## What is different from `mobile_inspection_app`

- **Signing with your own Apple team** (`app.config.js`): `IOS_BUNDLE_ID`
  replaces the bundle ID, so a personal Apple team can sign the app.
  `LOCAL_NO_OTA=1` turns off over-the-air updates, so the phone runs exactly
  this code.
- **BrakeWise Plus tool only** (`constants/camera.ts`, `app/capture.tsx`,
  `components/capture/CaptureStatusView.tsx`): built with
  `EXPO_PUBLIC_REQUIRE_BRAKEWISE_PLUS=1`, brake and note photos use only the
  BrakeWise Plus tool's camera, never the phone camera or another borescope.
  Without the tool, the capture screen shows "BrakeWise Plus Tool Needed"
  with a Retry button. Plate, VIN and tire scans still use the phone camera.
  Without the variable, the app behaves as before.
- **Light errors** (`app/capture.tsx`,
  `components/capture/CaptureCameraView.tsx`): when the tool's light level
  cannot be set, the reason shows under the light buttons.
- Tests for all of the above are in `__tests__/Capture.test.tsx`.

## Build and install

Needs a Mac with Xcode, Node and Bun. The native `ios/` folder is generated
by Expo and is not stored in git (see `apps/mobile-inspection/.gitignore`).

```
cd ios_app
bun install
cd apps/mobile-inspection

export IOS_BUNDLE_ID=com.yourname.brakewise   # a bundle ID your team can sign
export LOCAL_NO_OTA=1
export EXPO_PUBLIC_REQUIRE_BRAKEWISE_PLUS=1

npx expo prebuild --platform ios               # writes ios/ and runs pod install
open ios/BrakeWise.xcworkspace                 # set your team under Signing & Capabilities
```

Build the `BrakeWise` scheme for your iPhone from Xcode. If Xcode does not
list the phone (a newer iOS than the Xcode version supports), build for
"Any iOS Device (arm64)" and install with
`xcrun devicectl device install app --device <device id> <path to BrakeWise.app>`.

Set the three variables on every build: without
`EXPO_PUBLIC_REQUIRE_BRAKEWISE_PLUS=1` the phone camera comes back for brake
photos. A free (personal) Apple team signs installs that expire after 7 days.

The app talks to the tool over the USB network (UDP `192.168.7.1:5005`), so it
needs firmware 3.7.x.
