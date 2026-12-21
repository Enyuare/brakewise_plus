# Phase 45: BrakeWise Plus Board

**Goal:** The inspection app finds the BrakeWise Plus tool and uses it on
Android and iOS: its camera for brake photos (and note photos), its probe for
tread depth, its button to capture, and its light. The tool button depends on
the screen: on the brake photo screen a press takes the picture; on the tread
depth screen it records the depth into the selected groove. Lens switching is
an on-screen button.

Source: the prototype received 2026-12-11 (`brakewise_plus-main`, firmware
3.6.0). Only its interface doc is copied
(`docs/BRAKEWISE_PLUS_INTERFACE.md`); the firmware and reference apps stay in
that repo. Its board code was the model for the native transport.

---

## Device names (2026-12-11, user)

| Name | Hardware | In code |
|---|---|---|
| BrakeWise | UVC borescope on the device | `"BrakeWise"` |
| BrakeWise Pro | UVC borescope + MIDI laser tread tool (laser distance, automatic tread depth). A separate, future device | `"BrakeWisePro"` (was `"BrakeWisePlus"` until this phase) |
| BrakeWise Plus | The board: dual-lens camera head, tread probe, button, light; no lasers | `"BrakeWisePlus"`, camera provider `"board"` |

The model isn't stored, so the rename touched only `services/brakeWiseDevice.ts`,
`app/capture.tsx`, the resolution constant (`BRAKEWISE_PRO_RESOLUTION`) and
tests. Phases 37–38 and earlier logs that say "BrakeWise+" mean the laser
setup, now BrakeWise Pro.

---

## Design Decisions

- **HTTP only, on both platforms.** The board is one USB device: a USB
  network adapter (CDC-NCM, the tool at `192.168.7.1`) and a MIDI port.
  Video, stills, the button, depth, the lens and the light all go over HTTP
  with the `X-BrakeWise-Key` header. The key ships in every app and the
  firmware; it isn't a secret or a security boundary, so it lives in the
  native module next to the host.
- **No double readings.** `/button?action=3` and `/still` also send a MIDI
  reading or "picture ready" when the OS has mounted the board's MIDI port.
  `services/treadTool.ts` drops MIDI reading events while the board's event
  stream is up.
- **Native code is transport only** (`modules/brakewise-board`, Kotlin +
  Swift, kept in step): `isLinkUp()`, `request()`, `download()`, the
  `onBoardEvent` stream (`connected`, `disconnected`, `buttonPressed` from
  `/tread.events`, held only while JS listens) and the `BoardCameraView`
  MJPEG preview. Behaviour lives in `services/brakeWiseBoard.ts` and is
  tested in Jest. Pure Kotlin: no `.so`, so the 16 KB rule is met.
- **No Local Network prompt without the tool.** Nothing contacts the board
  until `isLinkUp()` sees its link, which sends no traffic: iOS checks for a
  192.168.7.x interface address (`getifaddrs`); Android checks for the board
  network it requested (`TRANSPORT_ETHERNET`, plus `TRANSPORT_USB` on API 31+,
  without `NET_CAPABILITY_INTERNET`) and binds every connection to it.
- **Plugged in but silent:** the screens say "Allow Local Network for
  BrakeWise in Settings to use the BrakeWise Plus tool." on iOS (almost always
  a denied prompt, which iOS can't report) and an unplug-and-retry hint on
  Android.
- **Stills follow the prototype:** refuse unless the camera streams, ask
  `/still` (retry 503 for 8 s), poll `/capture.jpg` until a new
  `X-Capture-Id` arrives, retry one failed download, size from the headers.
- **Plain HTTP is allowed only to the tool.** iOS: `NSAllowsLocalNetworking`
  (no `NSAllowsArbitraryLoads`, so no ATS justification in App Store
  Connect). Android: `plugins/with-brakewise-board-network.js` permits
  cleartext only to `192.168.7.1` in release; debug variants keep cleartext
  for Metro.
- **Board captures upload with no target distance** and the message
  "Distance not attempted: BrakeWise Plus has no laser.", which `/process`
  already accepts. After a board capture the app opens capture-complete, as
  for BrakeWise Pro.
- **Native change:** `expo.version` 1.3.2 → 1.4.0. Older binaries ignore the
  board (`requireOptionalNativeModule`), so later OTAs stay safe.

---

## Apple distribution risks

| Risk | Level | Mitigation |
|---|---|---|
| Local Network prompt shown to users without the tool (5.1.1) | High | `isLinkUp()` gate; clear `NSLocalNetworkUsageDescription` |
| Local Network denied: the tool looks broken | Medium | Settings hint on the capture and tread screens |
| Cleartext HTTP (ATS) | Medium | `NSAllowsLocalNetworking` only; confirm on a device that it covers the IP |
| Reviewers can't test the tool (2.1) | Medium | App fully usable without it; review notes + video (`docs/APP_STORE_SUBMISSION.md`) |
| iPhone: the board makes it possible, but untested | Medium | iPad stays the validated platform; iPhone is a later decision |
| MFi | Low | Not needed: standard USB Ethernet and MIDI classes |
| Privacy labels / manifest | Low | No new data or destination; no required-reason APIs in the module |

---

## Files

- `modules/brakewise-board/` — native module (`Board.swift`,
  `BoardEventStream.swift`, `BoardCameraView.swift`, `BrakeWiseBoardModule.swift`;
  `BoardLink.kt`, `BoardEventStream.kt`, `BoardCameraView.kt`,
  `BrakeWiseBoardModule.kt`; `index.ts`)
- `services/brakeWiseBoard.ts` — status, stills, depth, lens, light, events
- `services/camera/boardProvider.tsx` — the `"board"` camera provider
- `services/camera/platformProvider.ts` — the platform's own provider
- `services/brakeWiseDevice.ts` — detects the board first
- `services/camera.ts` — `findBorescope()` prefers the board for note photos
- `services/treadTool.ts` — MIDI gate
- `app/capture.tsx`, `app/tread-depth.tsx` — button, lens toggle, light
- `plugins/with-brakewise-board-network.js`, `app.json`

---

## Checklist

- [x] Native module (Android + iOS)
- [x] Board service, provider, device detection, MIDI gate
- [x] Capture screen: board camera, button capture, lens toggle, light
- [x] Tread depth screen: button records depth, notices
- [x] App config: network security config, iOS keys, version 1.4.0
- [x] Jest tests
- [x] Docs: interface copy, device support, App Review notes, CLAUDE.md
- [x] Android release build (2026-12-11): merged manifest has `networkSecurityConfig` and the network permissions; `BrakeWiseBoardModule` is in the APK's module list; JS bundle has the board code
- [x] iOS simulator build (2026-12-11, Xcode 27.0): board Swift compiles without warnings; Info.plist has the local network string and `NSAllowsLocalNetworking` (arbitrary loads false); pod registered
- [ ] Device check on a firmware 3.6.0 board:
  - Android tablet: preview within a few seconds, lens toggle, touch and
    button capture save a full-resolution still, light on/off, tread presses
    fill Outer → Center → Inner with no double fills
  - iPad: no Local Network prompt without the tool; prompt on plug-in; deny →
    Settings hint; `NSAllowsLocalNetworking` alone reaches `192.168.7.1`
  - Uploads and sync stay on Wi-Fi/cellular with the tool plugged in
  - Unplug/replug during preview: error with Retry, then recovery
  - Regression: UVC borescope, BrakeWise Pro laser tool, iPad external camera
  - A board photo uploads and gets scored
- [ ] Team questions: is the board's still (416 KB limit) close enough to
  the 1280×720 the scoring model sees? Does the Memor 12 support CDC-NCM?
  Should the light also turn on channel 2?
