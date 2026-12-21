# Phase 38 Implementation Log

## 2026-11-16 - Claude

- `modules/tread-tool/ios/TreadToolProtocol.swift`: ICD constants, UMP Control Change extraction (skips other message types by size), CC16 decoding, tool-name matching ("Break/Brake Tread Tool", any case, port-suffixed display names).
- `TreadToolConnection.swift`: Core MIDI client (setup-change notifications for hot-plug), MIDI 1.0 input port connected to the tool's source, output port for CC17 LED / CC18 lasers-off (re-sent on reconnect like Android), events emitted with the Android payload. Reserved values logged with `os.Logger`.
- `TreadToolModule.swift`: Expo module `TreadToolModule`; subscribing starts discovery (`OnStartObserving`).
- `services/treadTool.ts`: `createTreadToolService(nativeModule, emitter)`; iOS uses `requireOptionalNativeModule("TreadToolModule")` (from `expo`), Android keeps `NativeModules.TreadDepthMidiModule`.

**Verification:**
- Swift protocol checks (standalone `swiftc` harness, 18 cases) pass.
- `swiftc -typecheck` against the iOS 16.4 simulator SDK is clean.
- `expo prebuild -p ios` + `pod install` resolve `TreadTool`; `xcodebuild` of the `TreadTool` pod target (simulator) succeeds. A full app build was not run locally (Xcode 27 here; see DEVICE_SUPPORT).
- `npm test`, `npx tsc --noEmit`, `npm run lint` pass.

**Device QA (pending):**
- Tires → wheel → press the tool in each groove: fields fill in order and persist.
- Plug the tool in with the screen open, tap a field, press: the field fills.
- Unplug and replug: readings resume.
- No tool attached: manual entry unchanged, no errors.

## 2026-11-16: iPad test, tool did nothing

- Mac probe (same Swift files, real tool): Core MIDI names it "Break Tread Tool" (endpoint, device, model), the matcher accepts it, and button presses decode to `measurement` events (B0 10 38 → 14.00 mm). The tool also sends SysEx with each press; ignored as intended.
- iPad build checked: `TreadToolModule` registered and linked, Metro serving current JS. Screen showed the no-tool hint, so `canMeasureTreads` returned false on open.
- Likely cause: the first Core MIDI query ran before the app had a MIDI client, and iOS lists USB MIDI devices asynchronously once one exists. With no groove selected, readings were then dropped.
- Fixes: the module starts Core MIDI on load (`OnCreate`); a reading with nothing selected fills the first empty groove (ignored once all three are filled).

## 2026-11-16: Detect a tool plugged in on the open screen

- iPad QA: works when the tool is attached before opening Tread Depth, but plugging it in on the open screen was not detected (only checked on open).
- Both native modules now emit app-level `toolConnected` / `toolDisconnected` events (not ICD values): iOS from `refreshEndpoints`, Android when the receive port opens and on device removal.
- `app/tread-depth.tsx`: `toolConnected` sets the tool hint and highlights Outer if nothing is selected; `toolDisconnected` returns to the manual hint.

## 2026-11-16: Device QA

- iPad (A16) and Android tablet with the real tool: readings fill Outer → Center → Inner, and the tool is detected whether plugged in before or after opening Tread Depth. PR #21.
