# Phase 32 Implementation Log

## 2026-10-27 - Claude

**Dependencies / config**
- `npx expo install @expo/vector-icons expo-font` installed 15.1.1 and 57.0.4.
- `app.json`:
  - added the `expo-font` plugin
  - bumped the version 1.1.0 → 1.2.0, because a native module was added
  - `NSCameraUsageDescription` now also mentions scanning license plates

**Data**
- `db/schema.ts`: `year: integer("year")`.
- `db/index.ts`: `year INTEGER` in `CREATE TABLE`, plus an `ALTER TABLE` migration.
  It ignores only "duplicate column" errors and logs anything else.
- `db/queries.ts`: `year` added to the `updateSession` fields and to the
  `getDirtyCompleteSessions` SELECT. `NewSession` picks it up from the Drizzle type.
- `db/types.ts`: removed the unused hand-written `Session` and `CreateSessionInput`.
- `services/sync.ts`: `session.year` added to the payload.

**Scan**
- `services/vehicleScan.ts`:
  - types: `VehicleScanResponse`, `VehicleScanResult`
  - functions: `isVehicleScanResponse` guard, `toVehicleScanResult` normalizer,
    `resolveVehicleScan`, `scanVehicle`
  - the mock resolves `MOCK_VEHICLE_SCAN_RESPONSE` after 1.2 s
  - a TODO describes the real request
- `components/PlateScanModal.tsx`:
  - full-screen modal on the VisionCamera back camera, with a plate guide frame
  - states: "Reading plate…", retry/manual on failure, permission prompt
  - the temp photo is deleted in `finally`
- `app/create-session.tsx`:
  - scan button next to License
  - the scan overwrites non-null fields
  - a "Scanned: …" summary appears
  - make, model and year are forwarded to Step 2
- `app/create-session-second.tsx`:
  - Year input (`number-pad`, `maxLength` 4, sanitized, "Year must be 4 digits.")
  - pre-fills from params
  - Back returns make, model and year
  - `createSession` receives `year`

**Display:** session detail header, completion summary row, list item
secondary text and About/Privacy all show the year. The year/make/model text
goes through `formatVehicleDescription`.

**Tests:**
- new: `vehicleYear`, `vehicleScan`, `PlateScanModal`
- extended: `CreateSession` (scan flow, year, Back round-trip),
  `databaseInitialization`, `sync`, `sessionQueries`
- fixtures updated with `year`
- Ionicons is mocked in `CreateSession.test.tsx`, because its async font load
  warned outside `act()`

**Verification**
- 28 suites and 142 tests pass. `tsc` is clean.
- Lint shows the same 5 existing warnings as before.
- `expo-doctor` fails the same 3 checks as on `main`.
- Device QA has not been run yet.

## 2026-10-27 - Claude (Android fix)

- **Problem:** Android device QA hit `ImageCaptureException: Camera is closed`.
  The modal switched to "scanning" before calling `capturePhoto()`, which set
  `isActive` to false. That stopped the CameraX session while the capture was
  still in flight.
- **Fix:** added a `"capturing"` state, during which the camera stays active.
  The modal moves to `"scanning"` (camera off) only after the photo is saved
  to a temp file.
- **Regression test:** `PlateScanModal.test.tsx` checks the camera is still
  active while a capture is pending. There are now 143 tests.

## 2026-10-29 - Claude (revision: plate OCR only, VIN scan, single page)

Team feedback: under Canadian privacy law a plate scan must be OCR only, so
vehicle details now come from a separate VIN scan. The two create-session
steps were also merged into one page.

- **`services/vehicleScan.ts`**: replaced the combined contract with two.
  - Plate: `PlateScanResponse` / `PlateScanResult`, `isPlateScanResponse`,
    `toPlateScanResult`, `scanLicensePlate`. The result is built from the plate
    field alone.
  - VIN: `VinScanResponse` / `VinScanResult`, `isVinScanResponse`,
    `toVinScanResult`, `scanVin`.
  - Each has its own mock and endpoint TODO.
- **`components/PlateScanModal.tsx` → `components/ScanModal.tsx`**:
  - a `mode: "plate" | "vin"` prop with discriminated-union props, so
    `onResult` is typed per mode
  - per-mode copy and guide frame
  - the capture path, the "capturing" Android fix and temp-photo deletion are
    unchanged
- **`app/create-session.tsx`**:
  - one page: Identifier, License + scan, VIN + scan, Make, Model, Year, Mileage
    (with an "Optional" caption)
  - the location capture and validation moved here from the old Step 2
  - `app/create-session-second.tsx` and its `Stack.Screen` were removed
- **`app/session/[sessionId].tsx`**: IDENTIFIER / LICENSE PLATE labels, plus a
  VEHICLE label shown only when vehicle details exist.
- **Tests:**
  - rewrote `vehicleScan`, including a check that a plate result drops extra
    fields
  - `ScanModal` now runs `describe.each` over both modes
  - `CreateSession` covers the single page: a plate scan fills only the plate,
    a VIN scan fills the details
  - added label tests to `SessionDetail`
- **Results:** 28 suites / 159 tests pass, `tsc` is clean, and lint shows the
  same 5 existing warnings. Not yet checked on a device.

## 2026-10-29 - Claude (Cloud Vision OCR, `feat/vision-ocr`)

- **Where the OCR runs:** `POST /scan/plate` and `/scan/vin` in the scoring
  service (`ATIinc/brake-inspection`, `feat/vehicle-scan-ocr`, Python/FastAPI).
  - Chosen over a new Cloud Run service or calling Vision from the app.
  - No new deployable.
  - No API key: Vision is called with the service account.
  - The Vision call runs in a threadpool so it doesn't block `/process`.
  - Logs carry only the route, status and latency.
  - Those are the repo's first pytest tests (24), plus
    `scripts/eval_vehicle_scan.py`.
- **Extraction (`app/vehicle_scan.py`):**
  - Plates: Vision words are grouped into lines, and the tallest line with both
    letters and digits (2-8 characters) wins.
  - VINs: only whole 17-character tokens; I/O/Q are mapped; the check digit
    must be valid; one unambiguous confusable-character swap is allowed.
- **`packages/shared/src/vin.ts`:** `isVinFormatValid` (no I/O/Q),
  `computeVinCheckDigit` and `isVinCheckDigitValid`, mirrored in Python with
  the same test VINs.
- **App:**
  - `services/vehicleScan.ts` posts to `${API_BASE_URL}/scan/plate|vin`, with
    `backOff` retrying network errors, 5xx and 429. There's no retry on other
    4xx.
  - Mocks run only with `EXPO_PUBLIC_VEHICLE_SCAN_MOCK=true`, so a build can't
    ship fake plates.
- **Manual VIN entry:** I/O/Q are blocked; a check-digit mismatch shows an amber
  warning but doesn't block.
- **Test VINs:** the old mock `4T1B11HK5KU000001` had an invalid check digit, so
  it was replaced with `4T1B11HKXKU000001`.
- **About & Privacy:** now says scan photos go to Google Cloud Vision.
- **Not yet done:** run against Vision on real photos, deploy, and check on a
  device.

## Device testing fixes (2026-11-02)

- **Staging deployed:** backend `main` (`d55f588`) is on
  `brake-inspection-gcloud-staging`; `/scan/plate` and `/scan/vin` return 200.
  Prod doesn't have the routes yet.
- **Scoring URL:** `services/api.ts` uses staging when `__DEV__` (JS served by
  Metro) and prod in release builds. `EXPO_PUBLIC_API_BASE_URL` overrides both.
- **Android "URI is not absolute":** VisionCamera returns a bare path on
  Android, so `ScanModal` converts it to a `file://` URI before upload/delete.
- **Crop to the guide:** only the area inside the on-screen guide is uploaded
  (`utils/scanCrop.ts` maps the guide through the preview's cover scaling;
  10% margin above and below, none at the sides). Uses
  `react-native-nitro-image`'s `cropAsync`; falls back to the full photo if
  the guide wasn't measured.
- **Debug photo export:** with `EXPO_PUBLIC_SAVE_SCAN_PHOTOS=true`, the
  cropped photo is also saved to the photo library (`expo-media-library`).
  - This ships photo-library permissions in every build (Android
    `READ_MEDIA_IMAGES` and related; iOS `NSPhotoLibraryAddUsageDescription`).
    Google Play's photo permission declaration and the App Store privacy
    labels need checking before release.

## 2026-10-30: VIN decode with NHTSA vPIC

- **`services/vehicleScan.ts`**:
  - `decodeVin` with a timeout and retries; it never rejects or logs the VIN
  - `toVinDetails` parses the untrusted vPIC body and maps make/model to the
    catalog spelling
  - `scanVin` fills only the null details from the decode
- **`app/about-privacy.tsx`**: discloses that a scanned VIN is sent to NHTSA
  vPIC.
- **Tests:** `vehicleScan` covers parsing, catalog spelling, field validation,
  retrying 5xx but not 4xx, a network failure without logging the VIN,
  fill-only-nulls, and the scan surviving a failed decode.
