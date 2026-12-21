# Phase 37 Implementation Log

## 2026-11-16 - Claude

- `TreadDepthMidiModule.kt.template`: CC16 values 0–100 emit `measurement` events (`quarterMm`, `depthMm`, `receivedAt`); 127 emits `invalidMeasurement`; reserved values are `Log.d`'d. Removed `measure`, `cancelMeasurement`, the pending promise, timeout and their error codes; open/port failures are logged.
- `services/treadTool.ts` replaces `treadDepth.ts`, `treadToolEvents.ts`, `treadToolControl.ts`. Measurement payloads are validated (integer 0–100, `depthMm === quarterMm * 0.25`). `canMeasureTreads` logs detection failures instead of swallowing them.
- `app/tread-depth.tsx`: event subscription instead of `measure()`; no `measurementMode` param; invalid-reading notice instead of error + Retry. Wheel name/abbreviation from `constants/wheels.ts` (`WHEEL_ABBREVIATIONS` added).
- `app/session/[sessionId].tsx`: removed BrakeWise device detection, used only to pick the tread mode (its `void detect().then` also lacked a `.catch`).
- `app.json` `expo.version` 1.2.0 → 1.3.0 (native module API changed).

**Verification:** `npm test` 349 passing; `bun run build:android` succeeds (`TreadDepthMidiPackage` still registered in `MainApplication.kt`); `npx tsc --noEmit` clean; `npm run lint` 0 errors (3 pre-existing warnings); `npx expo-doctor` same 3 dependency findings as `main`.

**Device QA (pending):**
- Tires → wheel → press the tool in each groove: Outer, Center, Inner fill in order and persist.
- Open the screen without the tool, plug it in, tap a field, press: the field fills.
- Type values with the tool idle: no timeout error.
- Brake capture: LED, lasers and capture button still work.

## 2026-11-16: Device QA

- iPad (A16) and Android tablet with the real tool: readings fill Outer → Center → Inner, and the tool is detected whether plugged in before or after opening Tread Depth. PR #21.
