# Phase 35: Simplified Inspection Flow & Light Surface

**Goal:** Customers found the inspection workflow confusing. Make the inspection
screen the report itself (no finish/report/save steps), make Back always go
Home with no prompt, and give the app one consistent light surface with
high-contrast white inputs. Inspired by the "BrakeWise Inspection App UX
Concept" design canvas (boards 3/4 New Inspection, 5 Inspection · Brakes).

---

## Before / after

| Before | After |
|---|---|
| Home → New Inspection → Inspection → **Finish** → 4-option prompt → Inspection Report → Add Measurements → Save Report → Home | Home → New Inspection → Inspection (the report) → Finish or Back → Home |
| Back on the inspection opened the finish prompt | Back (header, swipe, Android hardware) returns Home |
| Sync only for sessions marked complete by the finish steps | Leaving the inspection marks it complete and syncs; any dirty session syncs |
| Three input styles across screens | One `LabeledInput` (white card, label inside, border + shadow) on `brand-bg` `#DDE1E6` |

## Tasks

- [x] `brand-bg` → `#DDE1E6` (mirrors `BRAKE_RESULT_COLORS.surface`); stack `contentStyle` uses the shared constant
- [x] `components/LabeledInput.tsx`; used by New Inspection, the inspection screen and `VehicleAutocomplete`
- [x] New Inspection: standard stack header, no Cancel/`AppHeader`, new optional fields
- [x] Inspection screen: inline-editable vehicle info (validated, saved as typed), Brakes/Tires toggle, white wheel tiles with a result pill, Additional Information, Brake Pad Measurement (0–20 mm); landscape puts vehicle info full width, then the wheel assembly beside a column of the input sections (Additional Information, Brake Pad Measurement, and future input sections), fields are always half a section wide
- [x] Removed the finish prompt, Finish button, `complete-session` and `metadata` screens, `AppHeader`
- [x] Team request: a pinned **Finish** footer on the inspection. It is a shortcut for Back (`router.dismissTo("/")`, no prompt); the unmount cleanup still marks complete and syncs
- [x] Capture returns with `router.back()` so the stack is always `[index, session]`
- [x] Sync: `getDirtySessions` (no `is_complete` gate); leaving the inspection marks complete + syncs
- [x] New session columns `wheel_lock_key_location`, `vehicle_location` (schema, migration, create, sync payload, API contract)
- [x] About & Privacy restyled as titled white cards on `brand-bg`; Data Collected lists wheel lock key and vehicle location, and How Data Is Used notes in-progress sync
- [x] Tire Information section in Tires mode (Tire Make, Tire Model, Year, Size from design board "6. Inspection · Tires"): `sessions.tire_make/tire_model/tire_year/tire_size`, migration, sync payload, API contract, privacy notice
- [x] Tread Depth simplified (design boards "12. Tread Depth"): three Outer/Center/Inner fields under the tire in 32nds (0–32), saved as typed, no Save/Finish; the focused field's groove is highlighted; subdued Away/Toward labels; BrakeWise Pro (then BrakeWise+) tool readings fill the selected groove and advance to the next
- [x] Brake pad measurement is per pad: Outer and Inner per wheel (mm, 0–20, 0.1 steps), matching the web dashboard; `wheel_metadata.outer_pad_mm/inner_pad_mm`, migration, sync payload. Legacy `brake_lining_mm` kept but no longer written
- [x] Report Issue: subdued "Report an issue" link (flag icon) beside the Brakes/Tires switcher opens a draggable white bottom sheet (alternate design "2a · Report a wheel issue"): medium and full heights, drag down or Cancel to dismiss, background dims only near full height; reason dropdown (adds "Other"), affected-wheel checkboxes, notes, Cancel + Submit. Saves onto the session (`sessions.failure_wheels` JSON, synced as `failure_wheels`); does not end the inspection. Old `session/failure-report` screen removed
- [ ] App Store Connect privacy labels: review for the new fields (lock key, vehicle location, tire info; free-form text, part of inspection data)
- [x] Backend `/metadata` stores the new fields: session lock key, vehicle location, tire make/model/year/size; wheel `outer_pad_mm`/`inner_pad_mm`; session `failure_wheels` and the new `"other"` failure reason (outside this repo). Verified 2026-11-27: `/metadata` stores the payload unchanged and Dataform (`brakewise-dataform` de04365) carries them into `dataform_intermediate.inspections`; the web dashboard reads the mobile pad values alongside `session_pad_measurements`
- [x] A sync deferred because a photo was still processing (leaving the inspection during scoring) retries when a photo gets its result, instead of waiting for the next app start or background run (`retryDeferredSyncs`)
- [ ] Device QA (iPad, Android TC21/TC22)
- [x] **Temporary:** `eas.json` `production` profile sets `EXPO_PUBLIC_API_BASE_URL` to the **staging** scoring service (2026-11-06), because prod does not have the `/scan/plate` and `/scan/vin` routes yet. Remove it once prod has them, so production builds fall back to the prod URL in `services/api.ts`. Removed 2026-11-27: prod serves `/scan/plate`, `/scan/vin`, `/process` and `/metadata`, every route the app calls

## Out of scope / open

- **"Invalid photo"** checkbox from Add Measurements is gone from the UI (design shows mm only); `wheel_metadata.is_invalid` and its sync field remain.
- Home list items (still being designed), the brake result viewer, photo detail and camera screens are unchanged apart from inheriting the new surface.
