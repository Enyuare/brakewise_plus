# Phase 37: Tread-Depth Tool Hardening

**Goal:** Readings from the in-house MIDI tread tool fill the Tread Depth fields
whenever they arrive, and the fields stay editable by hand. Follows the
prototype app (`ati-brake-tread-tool-app`, `docs/ICD.md`): the tool's CC16
traffic is an event stream, not a request/response.

**Log:** logs/37-tread-tool-hardening.md

---

## Background

The MIDI bridge and Tread Depth screen were added in September (`571ca97`…`ad0fd55`).
Problems with that version:

- Readings were only used when the device counted as **BrakeWise Pro** (then `BrakeWisePlus` in code; tread tool
  *and* laser API), decided once when the session opened. A tool plugged in later,
  or used without the laser API, was ignored.
- Each groove waited on a 30 s `measure()` request; when no reading came, a red
  error with a Retry button appeared, even while the tech was typing.
- Three thin services (`treadDepth`, `treadToolEvents`, `treadToolControl`)
  wrapped the same native module.

## Design Decisions

- **Events, not requests:** the native module emits every CC16 value on
  `brakewiseTreadToolEvent`: `measurement` (`quarterMm`, `depthMm`),
  `invalidMeasurement`, `lasersOn`, `lasersOff`, `captureImage`. Reserved
  values are logged and ignored (ICD). `measure()` / `cancelMeasurement()` are gone.
- **One JS service:** `services/treadTool.ts` (`treadToolService`) for events,
  detection (`canMeasureTreads`) and control (LED, lasers off).
- **Screen:** always subscribes (inert on iOS / builds without the module). A
  reading fills the selected groove, saves full-precision mm and moves
  Outer → Center → Inner. With no groove selected, a reading fills the first
  empty groove (ignored once all three are filled). With a
  tool connected when the screen opens, Outer starts selected. Invalid
  readings show a notice that clears on the next reading or typed value.
- **Native API change:** `expo.version` bumped to 1.3.0 so this JS never reaches
  older binaries over OTA.

## Tasks

- [x] Native: emit measurement / invalid events, drop the pending-request machinery, log reserved values
- [x] `services/treadTool.ts` replacing the three services; update capture, brake capture, device detection
- [x] `app/tread-depth.tsx`: subscribe to events, remove measurement mode and Retry
- [x] Session screen: drop device-model gating for tread navigation
- [x] Wheel names/abbreviations from `constants/wheels.ts`
- [x] Tests: `treadTool.test.ts`, `TreadDepth.test.tsx`, `SessionDetail.test.tsx`, `Capture.test.tsx`
- [x] Device QA with the tread tool (Android, 2026-11-16)
