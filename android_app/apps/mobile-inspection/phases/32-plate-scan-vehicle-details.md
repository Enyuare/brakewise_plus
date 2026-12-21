# Phase 32: License Plate OCR, VIN Scan & Vehicle Year

**Goal:** On a single create-session page, let techs:
- scan a license plate, which fills **only the plate** (OCR)
- scan a VIN, which fills **VIN, make, model and year**

Add a numeric Year field that is saved locally and synced. Both cloud functions
are built separately and are mocked here. This phase covers the app UI only.

**Log:** `logs/32-plate-scan-vehicle-details.md`

---

## Background

- Vehicle details were collected across two screens, passed between them as
  Expo Router params:
  - `app/create-session.tsx`: identifier, plate, VIN
  - `app/create-session-second.tsx`: make, model, mileage
- `cameraService` is hardwired to the UVC borescope on Android. On iPad,
  `VisionPreview` prefers an external camera. Neither is suitable for
  photographing a plate or a VIN.
- No icon library was installed.

### Revision (2026-10-29)

The first version (PR #7 before the revision) used one plate scan to fill
plate, VIN, make, model and year across two steps. Team feedback changed this:

- **Canadian privacy law:** a license plate scan must be OCR only. Vehicle
  details may not be inferred from a plate.
- Vehicle details now come from a separate **VIN scan** instead.
- The two steps were merged into **one page**.

## Design Decisions

- **One page** (`app/create-session.tsx`). Fields in order: Identifier, License
  (+ scan), VIN (+ scan), Make, Model, Year, Mileage ("Optional"), then Cancel /
  Start Inspection. `create-session-second.tsx` and its route were removed.
- **Two typed contracts** (`services/vehicleScan.ts`):
  - `PlateScanResponse { licensePlate }`: `toPlateScanResult` builds the result
    from the plate field alone, so extra fields in a response never reach the
    form.
  - `VinScanResponse { vin, make, model, year }`: an invalid make, model or year
    becomes `null` while the VIN is kept.
  - Type guards (`isPlateScanResponse` / `isVinScanResponse`) check the raw
    body.
  - A mismatch, or no valid plate/VIN, makes `scanLicensePlate` / `scanVin`
    return `null`, and the modal offers a retry.
- **Scans overwrite fields.** Each value a scan returns replaces the field;
  values it doesn't return keep what the tech entered.
- **One camera component, two modes** (`components/ScanModal.tsx`,
  `mode: "plate" | "vin"`):
  - VisionCamera `useCameraDevice("back")` inside an RN `Modal`
  - mode-specific copy and guide frame (2:1 for a plate, a 6:1 strip for a VIN)
  - the camera stays active through capture (Android CameraX fix)
  - the temp photo is deleted once the scan finishes and never enters `photos/`
- **Year** (`utils/vehicleYear.ts`):
  - digits only, capped at 4 characters
  - a 1–3 digit entry blocks Start Inspection
  - `formatVehicleDescription` is the single "2019 Toyota Camry" formatter
- **Inspection page labels** (`app/session/[sessionId].tsx`): small uppercase
  IDENTIFIER and LICENSE PLATE labels above those values. VEHICLE appears above
  the vehicle/mileage line only when that line is shown.
- **Icons:**
  - `@expo/vector-icons` (`Ionicons` `scan-outline`, with a typed glyph name)
  - `expo-font` is a native module, so the app version is bumped to 1.2.0

## Data Model

```sql
ALTER TABLE sessions ADD COLUMN year INTEGER;
```

The column is also added to the Drizzle schema, `CREATE TABLE`,
`getDirtyCompleteSessions` and the `updateSession` fields. The unused
hand-written `Session` / `CreateSessionInput` duplicates in `db/types.ts` were
removed.

## Sync Payload Changes

`session.year: number | null` is added to the `/metadata` payload. In BigQuery,
`metadata.app_data` has `session.year`, and `brakewise-dataform` passes it into
`dataform_intermediate.inspections`.

## Tasks

### T1 — Year column, queries, and sync ✅
### T2 — Plate OCR and VIN scan services with typed contracts and mocks ✅
### T3 — ScanModal (plate/VIN modes, back camera, temp-photo cleanup, failure/permission states) ✅
### T4 — Single create-session page with plate and VIN scan buttons ✅
### T5 — Year in session detail, completion summary, list item, privacy text ✅
### T6 — Field labels on the inspection page; Mileage "Optional" ✅
### T7 — Tests (year utils, scan contracts, modal, create-session page, session labels, DB init, sync) ✅

## Verification

- [x] `npm test` (28 suites / 159 tests), `npm run lint` (no new warnings), `npx tsc --noEmit`
- [x] `npx expo-doctor`: the same 3 checks fail as on `main`. The duplicate list
  now also shows `expo-font` 57.0.4 (bun hoisting; same version)
- [ ] iPad with a borescope attached:
  - both scans open the built-in back camera
  - a plate scan fills only License
  - a VIN scan fills VIN, Make, Model and Year
  - session detail shows the labels and "2019 Toyota Camry"
- [ ] Android (`bun run build:android`):
  - both scans capture without "Camera is closed"
  - UVC brake capture still works afterwards
  - the year keypad accepts digits only
- [ ] The wheel layout still fits with the new labels on a small phone
- [ ] A synced `/metadata` body contains `year`, and no scan photo remains on the device

## Real OCR (branch `feat/vision-ocr`, stacked on this phase's PR)

- **Backend:** `POST /scan/plate` and `POST /scan/vin` in the existing scoring
  service (`ATIinc/brake-inspection`, branch `feat/vehicle-scan-ocr`). No new
  service.
  - They call **Google Cloud Vision** with the service's own account, so there
    is no API key.
  - Extraction rules are in `app/vehicle_scan.py`.
- **App:** `services/vehicleScan.ts` posts to `${API_BASE_URL}/scan/plate|vin`,
  retrying network errors, 5xx and 429.
  - Mocks run only with `EXPO_PUBLIC_VEHICLE_SCAN_MOCK=true`.
  - The VIN mock returns null details.
- **Shared VIN rules** in `@brakewise/shared`: no I/O/Q, plus the check digit.
  The scoring service keeps a Python copy tested with the same VINs.
  - OCR requires the check digit.
  - Manual entry blocks I/O/Q and warns (doesn't block) on a check-digit
    mismatch, because some imports lack a valid one.
- **Evaluation:** `docs/OCR_EVALUATION.md` (repo root). Results are pending the
  photo set.

## VIN Decode (vPIC), 2026-10-30

The partner CARFAX API access could not be recovered, and the CARFAX Service
Lane Experience API only returns a Car Care sign-up link, not vehicle data. VIN
details now come from NHTSA vPIC (free, public, no key). The team tested it
with US and Canadian partner VINs.

- `decodeVin(vin)` in `services/vehicleScan.ts`:
  - `GET {EXPO_PUBLIC_VPIC_API_URL ?? https://vpic.nhtsa.dot.gov/api}/vehicles/DecodeVinValues/{vin}?format=json`
  - 5 s timeout; 2 attempts, retrying network errors, 5xx and 429
  - never rejects: on failure it resolves null details
- The response is untrusted (`toVinDetails`):
  - only string `Make` / `Model` / `ModelYear` values are read, trimmed and
    capped at 50 characters; the year goes through `parseVehicleYear`
  - make and model take the `COMMON_VEHICLE_MODELS` spelling when it matches,
    so "TOYOTA" becomes "Toyota"
- `scanVin` decodes only for scanned VINs, and fills only the details the scan
  left null. A failed decode still fills the VIN.
- Privacy:
  - only the VIN is sent to NHTSA; it is never logged (warnings log the error
    type or HTTP status only)
  - disclosed on the About/Privacy screen
- The VIN mock returns null details, so the mock flow exercises the real
  decode.

## Follow-ups (out of scope)

- Run the evaluation and choose `OCR_FEATURE`.
- Deploy the scoring service **before** shipping this app change; until then,
  scans show "Try again".
- Lower the Vision quota and add a billing budget alert.
- App auth for the scan endpoint (pending auth design).
- Decide whether plate OCR can run on the device (e.g. ML Kit) so plate photos
  never leave it, and whether VIN barcode reading should replace photo OCR.
- Decode typed VINs too, not just scanned ones.
- Update `PrivacyInfo.xcprivacy` and the App Store privacy labels for the
  photos sent to Google Cloud Vision and the VINs sent to NHTSA.
