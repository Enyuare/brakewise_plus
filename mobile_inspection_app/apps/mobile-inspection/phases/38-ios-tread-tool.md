# Phase 38: iOS Tread-Depth Tool

**Goal:** The ATI MIDI tread tool fills the Tread Depth fields on iPad and
iPhone the same way it does on Android (Phase 37).

**Log:** logs/38-ios-tread-tool.md

---

## Background

The tool is a class-compliant USB MIDI 1.0 device (`docs/ICD.md` in the tool
app repo), so iOS reads it with Core MIDI: no driver, MFi or entitlement.
Confirmed 2026-11-16: the tool shows up on an iPad in a MIDI monitor app.

## Design Decisions

- **Local Expo module** `modules/tread-tool` (Swift, autolinked, iOS only). No
  new npm or CocoaPods dependency: Core MIDI is a system framework and
  `ExpoModulesCore` ships with `expo`. Avoids patching the Xcode project from a
  config plugin.
- **Same surface as Android:** `brakewiseTreadToolEvent` events (`measurement`,
  `invalidMeasurement`, `lasersOn`, `lasersOff`, `captureImage`),
  `canMeasureTreads`, `setIlluminationBrightness`, `requestLasersOff`.
  `services/treadTool.ts` picks the module per platform; screens are unchanged.
- **Protocol in its own file** (`TreadToolProtocol.swift`, no Core MIDI) so it
  can be compiled and checked standalone. Core MIDI delivers whole UMP messages,
  so the Android byte-stream parser is not ported.
- **Out of scope:** SysEx calibration storage and laser-photo analysis
  (`analyzeLaserPhoto`, ~3,000 lines of Kotlin). Only needed for BrakeWise Pro
  laser brake capture, which stays Android-only.
- **Release:** native change; ships in the 1.3.0 binary with Phase 37 (no extra
  version bump while 1.3.0 is unreleased).

## Tasks

- [x] `TreadToolProtocol.swift`, `TreadToolConnection.swift`, `TreadToolModule.swift`, podspec, module config
- [x] `services/treadTool.ts`: availability by native module, not platform
- [x] Tests updated; Swift protocol checks; pod compiles for simulator
- [x] `docs/DEVICE_SUPPORT.md`, `CLAUDE.md`
- [x] Device QA on iPad (A16) with the tool (2026-11-16)
