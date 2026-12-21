# Phase 41: Tire Scan & DOT Scan

**Goal:** Fill Tire Information from photos. One **tire scan** (the scan
button beside Tire Model) reads a photo framed by a
circle guide, best effort: make, model, size with load index / speed rating,
and the DOT date. Every read is reviewed before it's used. On the review,
each value has its own scan button that reads just that value from a
**close-up**. Keep it simple: no language model, no new saved fields.

---

## Design Decisions

- **Backend:** scoring service (`ATIinc/brake-inspection`, branch `feat/dot-inspection`), `POST /scan/tire` and `POST /scan/tire/{field}` (`field` one of `brand`, `model`, `size`, `loadSpeed`, `dateCode`; any other is a 404), same upload rules as `/scan/plate` (multipart `file`, JPEG, ≤ 8 MB). Only the photo is sent.
- **Contracts** (`services/vehicleScan.ts`):
  - `/scan/tire` → `{brand, model, size, loadSpeed, dateCode: ScanField}`
  - `/scan/tire/{field}` → `ScanField` for that one field: read from a close-up framed by a 4:1 guide (no unrolling), with `image` the enhanced close-up and `clock` null; `value` null when nothing was read. On a close-up the DOT date needn't be beside "DOT": any 4 digits that are a real week and year.
  - `ScanField` = `{value, confirmed, image, clock}`: `clock` is where on the tire it was read, 1-12 as you face it (tire scan only; shown as a small dial by the label, read out as "At 7 o'clock on the tire"); `confirmed` false marks a best guess; `image` is a JPEG data: URI of where it was read (only data: URIs are accepted).
- **Circle guide:** the tire guide is a circle; the tech lines the tire's outer edge up with it. The photo is cropped to the circle's square plus 10% on every side and scaled to at most 2000 px (DOT photos too), and the server reads the sidewall where the circle says it is: no rim model. Simulated on 10 photos with framing off by up to 12% of the radius and 10% in size, this read as well as the rim model and saves its 0.3–1.1 s on a CPU.
- **Pipeline (backend):** the band between 58% and 100% of the circle's radius is unrolled and read by Cloud Vision twice (as photographed and contrast-enhanced, in parallel). Rules read size and load/speed; the model is the NHTSA tire line named in the text. About 1.4 s per tire scan, $0.003 (two Vision calls). No language model.
- **Confirmed vs guessed:** a value is confirmed when the reads agree (a DOT date: read at least twice, all the same). Otherwise the most likely read is sent as a guess, marked "Check" on the review screen next to the picture of where it was read. A model is only confirmed when its whole name (8+ letters) was read, since two reads can agree on the wrong sibling line.
- **Review (`components/ScanReview.tsx`):** shared by plate and tire scans. Plate: photo (tap to re-read a character) and the plate. Tire: each value in an editable field with its picture and a scan button beside it; the DOT date is checked (WWYY: week 01–53, not in the future). The tire review opens even when the scan read nothing, so every value can be scanned up close. Use hands the reviewed values to the session screen.
- **Close-ups:** a value's scan button brings the camera back with a 4:1 guide and that value's hint ("Line up the size (like 225/45R17) in the frame"); the header button reads Back and returns to the review, dropping a read in flight. Each goes to `/scan/tire/{field}` (`scanTireField`); the read replaces that value (and its picture) on the review.
- **Data:** NHTSA's tire lines (UTQG list and tire safety issues), stored as downloaded (Git LFS) in the backend repo (`app/OCR/data/downloads/`; `app/OCR/data/README.md` gives the sources); brands and common sidewall words are hand-kept lists (`app/OCR/data/lists/`). `scripts/stage.sh` refreshes them before a deploy and prints the deploy commands; it commits and deploys nothing. Snow and light-truck tires are missing from NHTSA's list; the tech types those models on the review screen. Nothing is sent to NHTSA during a scan. The app has a copy of the brands, models and sizes for suggestions when a read fails ([Phase 44](44-tire-catalog-suggestions.md)).
- **Fields:** existing ones only. Tire scan fills Tire Make, Tire Model, Size (`"225/45ZR17 94W"`) and DOT Year (if a DOT date was used); empty review fields keep what the tech entered. When the tire was made shows as a note under Tire Information (`utils/tireDot.ts`; DOT week 01 is the year's first full calendar week, 49 CFR 574.5, not ISO's) and is not saved; saving the DOT code would need a new session column, sync field and dashboard column.
- **Light:** tire scans and their close-ups set VisionCamera's `torchMode` "on" while the camera is live and "off" otherwise (review, scanning), only when `device.hasTorch`; plate/VIN and torchless devices never touch it. "On" is only sent once the camera reports it's running (`onStarted`): iOS turns a torch set earlier back off as the session starts, and Android (CameraX) rejects it ("Camera is not active"). Android gets no "off" when the camera stops (CameraX turns the torch off as the camera closes, and would reject it). A flash icon (Ionicons `flash` / `flash-off`) by Cancel in the camera header lets the tech turn it off (glare, flattened lettering). A failed torch call goes to the Camera's `onError` (logged).
- **UI:** the square `ScanButton` (`components/ScanButton.tsx`, shared with plate/VIN) beside Tire Model (`LabeledInput`'s `rightElement`) and beside each tire value on the review; `ScanModal` mode `tire` (circle guide, then 4:1 close-ups).
- **Orientation:** a close-up holds the screen in the orientation it opened in, so turning the device to line a value up on the sidewall doesn't turn the screen; the tire scan, its review, and plate and VIN scans turn with the device. iOS: the local module `modules/orientation-lock` answers `prefersInterfaceOrientationLocked` (iOS 26+) for every view controller while a close-up is open. The app supports iPad multitasking, so iPadOS ignores a view controller's supported orientations (the Modal's `supportedOrientations`) and refuses orientation changes the app asks for (`requestGeometryUpdate`, expo-screen-orientation); `UIRequiresFullScreen` is deprecated and stops working on iPadOS 27 builds. The system honors the lock only while the app fills the screen; before iOS 26 nothing locks. Android is always portrait (`android:screenOrientation`).
- **Camera:** `ScanCamera` (in `ScanModal.tsx`) owns the `<Camera>` and its photo output, so both mount and unmount with the Modal: reusing a photo output in a new capture session crashes iOS (AVCaptureOutput `detachFromFigCaptureSession` assertion).

## Tasks

### Backend (brake-inspection)
- [x] `app/OCR/TireOCR/` (TireOCR, TireParser, TireValidator, ConfidenceCalculator, Matcher, Mosaicer), `app/OCR/data/TireData.py`, `app/OCR/data/` (NHTSA downloads, `lists/`, README)
- [x] `/scan/tire` and `/scan/tire/{field}` in `app/app.py` (`TireOCR.scan_sidewall`, `TireOCR.scan_close_up`); review fields with pictures
- [x] `scripts/update_tire_data.py`, `scripts/stage.sh` (refresh NHTSA data, print deploy commands), `scripts/debug/show_tire_steps.py`
- [x] Tests: `tests/test_tire_ocr.py`, `tests/test_scan_routes.py`

### Mobile
- [x] `scanTire` / `scanTireField` with typed contracts and mocks (`EXPO_PUBLIC_VEHICLE_SCAN_MOCK`)
- [x] `ScanModal` tire (circle) / dot modes; guide never taller than the view; tire crop margin, 2000 px cap
- [x] `ScanReview` shared by plate, tire and DOT
- [x] Session screen: scan buttons, one save per scan, DOT note
- [x] One scan button, beside Tire Model; the review opens even when nothing was read; a close-up scan per value (`scanTireField`, the DOT date too); no separate DOT scan
- [x] About/Privacy: tire and DOT photos go to Cloud Vision
- [x] Tests: `vehicleScan`, `ScanModal`, `SessionDetail`, `tireDot`

### Before shipping
- [ ] Run `scripts/stage.sh` in the scoring service, commit any data change, then deploy with the command it prints
- [ ] Device QA on iPad + Android: circle framing, review screen on a phone, DOT close-up in shop light; light on/off, off after Cancel and after backgrounding the app, back on after Retake, no torch on a flash-less iPad
- [ ] Collect real DOT close-ups and tire photos to measure accuracy (tested so far on 10 photos)
- [ ] Update App Store privacy labels if tire photos change the declared data
