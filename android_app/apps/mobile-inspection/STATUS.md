# STATUS.md

> **Read this file at the start of every session.**

## Current State

| Field | Value |
|-------|-------|
| **Active Phase** | [Phase 40: Remove Annotated Images, Re-analyze on Demand](phases/40-on-demand-reanalysis.md) |
| **Status** | Phase 45 (BrakeWise Plus board on Android and iOS; laser setup renamed BrakeWise Pro) built and unit-tested, awaiting builds and a device check on a board; Phase 44 (tire make/model/size suggestions, plus vehicle make/model, wheel lock key and vehicle location suggestions) built, awaiting device check and OTA; Phase 40 built (mobile + dashboard), awaiting dashboard `SCORING_API_BASE_URL` + deploy, web check, device QA and OTA; Phases 37–38 (tread tool, Android + iOS) built and device-tested, PR #21 open; Phase 36 built (mobile + dashboard backend), awaiting BigQuery DDL, dashboard deploy and device QA; Phase 35 built, awaiting device QA and backend support for two new session fields; Phase 33 result UI (white surface style) built, awaiting staging device check; Phase 32 in progress (device QA pending); Phase 30 in progress; Phase 27 not started |
| **Last Updated** | 2026-12-11 |
| **Updated By** | Claude |

---

## Phases

| # | Phase | Status |
|---|-------|--------|
| 01 | [Project Structure & Navigation Stubs](phases/01-project-structure-navigation.md) | ✅ Complete |
| 02 | [Refactor Styles to NativeWind](phases/02-nativewind-styling.md) | ✅ Complete |
| 03 | [Camera Integration (UVC Attempt)](phases/03-uvc-camera-attempt.md) | ⏸️ Blocked |
| 04 | [Camera Provider + Vision Fallback](phases/04-camera-provider-vision-fallback.md) | ✅ Complete |
| 05 | [Session Wheel Selection UI](phases/05-session-wheel-selection.md) | ✅ Complete |
| 06 | [Database Setup (Drizzle + expo-sqlite)](phases/06-database-setup.md) | ✅ Complete |
| 07 | [Wire Up Sessions Flow](phases/07-sessions-flow.md) | ✅ Complete |
| 08 | [Wire Up Photos Flow](phases/08-photos-flow.md) | ✅ Complete |
| 09 | [Upload & API Integration](phases/09-upload-api-integration.md) | ✅ Complete |
| 10 | [UX Polish](phases/10-polish-edge-cases.md) | ✅ Complete |
| 11 | [UI Refactors](phases/11-ui-refactors.md) | ✅ Complete |
| 12 | [UVC Camera Media Library Fix](phases/12-uvc-media-library-fix.md) | ✅ Complete |
| 13 | [Session Detail UI Improvements](phases/13-session-detail-ui.md) | ✅ Complete |
| 14 | [Final Testing & Cleanup](phases/14-final-testing-cleanup.md) | ✅ Complete |
| 15 | [UVC Dual Camera Selection](phases/15-uvc-dual-camera-selection.md) | ✅ Complete |
| 16 | [Processed Image Display](phases/16-processed-image-display.md) | ✅ Complete |
| 17 | [Image Cropping](phases/17-image-cropping.md) | ✅ Complete |
| 18 | [API Status Handling](phases/18-api-status-handling.md) | ✅ Complete |
| 19 | [Photo Naming & API Params](phases/19-photo-naming-api-params.md) | ✅ Complete |
| 20 | [Report Metadata](phases/20-report-metadata.md) | ✅ Complete |
| 21 | [Unprocessable Photo Status](phases/21-unprocessable-status.md) | ✅ Complete |
| 22 | [API JSON Request Body](phases/22-api-json-body.md) | ⏳ Not started |
| 23 | [Background Session Sync](phases/23-background-session-sync.md) | ✅ Complete |
| 24 | [Session Identifier & Vehicle Make](phases/24-session-identifier-make.md) | ✅ Complete |
| 25 | [Image Display Fixes](phases/25-image-display-fixes.md) | ✅ Complete |
| 26 | [App Store Submission Blockers](phases/26-app-store-submission-blockers.md) | ✅ Complete |
| 27 | [Reliability Fixes](phases/27-reliability-fixes.md) | ⏳ Not started |
| 28 | [Medium / Polish](phases/28-polish.md) | ⏳ Not started |
| 29 | [Readability Refactors](phases/29-readability-refactors.md) | ⏳ Not started |
| 30 | [Expo SDK 57 Upgrade](phases/30-expo-sdk-57-upgrade.md) | 🔄 In progress |
| 32 | [License Plate OCR, VIN Scan & Vehicle Year](phases/32-plate-scan-vehicle-details.md) | 🔄 In progress |
| 33 | [Brake Inspection Result UI](phases/33-brake-overlay.md) | 🔄 In progress |
| 34 | [iPhone Borescope via U-101 Adapter](phases/34-ios-u2i-adapter.md) | ⏸️ Blocked (Oasis SDK + MFi registration) |
| 35 | [Simplified Inspection Flow & Light Surface](phases/35-simplified-inspection-flow.md) | 🔄 In progress |
| 36 | [Inspection Notes Feed](phases/36-inspection-notes-feed.md) | 🔄 In progress |
| 37 | [Tread-Depth Tool Hardening](phases/37-tread-tool-hardening.md) | 🔄 In progress |
| 38 | [iOS Tread-Depth Tool](phases/38-ios-tread-tool.md) | 🔄 In progress |
| 40 | [Remove Annotated Images, Re-analyze on Demand](phases/40-on-demand-reanalysis.md) | 🔄 In progress |
| 41 | [Tire Scan & DOT Scan](phases/41-tire-dot-scan.md) | 🔄 In progress |
| 42 | [Tread Depth Picker](phases/42-tread-depth-picker.md) | 🔄 In progress |
| 43 | [Installed Tires (Proof of Concept)](phases/43-installed-tires-poc.md) | 🔄 In progress |
| 44 | [Tire Make, Model and Size Suggestions](phases/44-tire-catalog-suggestions.md) | 🔄 In progress |
| 45 | [BrakeWise Plus Board](phases/45-brakewise-plus-board.md) | 🔄 In progress |

<!-- 
Status legend:
✅ Complete
🔄 In progress  
⏳ Not started
⏸️ Blocked (waiting on previous phase)
-->

---

## Recent Activity

| When | Who | What | Next |
|------|-----|------|------|
| 2026-12-14 | Claude + User | Phase 45: BrakeWise Plus board moved to UDP (firmware 3.7.x, no HTTP/TCP on the board). `modules/brakewise-board`: one shared UDP link to `192.168.7.1:5005` (`BoardUdp.kt`/`BoardUdp.swift`) for preview, stills, button events and commands; native API `command`/`takePicture` replaces `request`/`download`. Plain-HTTP allowances removed (`with-brakewise-board-network.js`, `NSAllowsLocalNetworking`). MIDI matches the new USB name "BrakeWise Plus Tool". Version 1.4.1 | Android installed on the onn tablet, board test pending; iOS needs a Mac build; boards must be reflashed to 3.7.x |
| 2026-12-14 | Claude + User | Phase 45: front-lens picture crop. The BrakeWise Plus front lens leaves dark round corners (its image circle is smaller than the sensor and sits low). `takePicture` takes an optional crop (`BoardPictureCrop`); `takeStill` passes `BOARD_FRONT_LENS_CROP` (835x626 at x 250, y 94 of the 1280x720 frame, measured on a white sheet) for the front lens, and the native side cuts and enlarges the picture to 960x720 (`BoardUdp.kt`/`BoardUdp.swift`). Side lens unchanged. Version 1.4.2 | Android built for the onn tablet; iOS needs a Mac build; crop measured on one tool only |
| 2026-12-14 | Claude + User | Phase 45: live tread depth over MIDI. The BrakeWise Plus tool streams SysEx telemetry (0x60, depth in micrometres, 20 per second); `ToolStorage.decode` (Android) and `TreadToolProtocol.SysExAssembler`/`liveDepthMm` (iOS) now decode it into a `liveDepth` tool event. The tread-depth screen shows "Live tool reading (MIDI)" with the depth and readings per second, so MIDI can be checked before pressing; it never fills a groove and is not dropped while the board is connected. Version 1.4.3 | Android built for the onn tablet; iOS needs a Mac build |
| 2026-12-15 | Claude + User | Phase 45: pictures back to 1280x720 (firmware 3.7.12). `BOARD_FRONT_LENS_CROP` is now the largest 16:9 area inside the front lens image circle (966x543 at x 184, y 172), enlarged to 1280x720, so front- and side-lens pictures are both 1280x720. Version 1.4.4 | Android built for the onn tablet |
| 2026-12-15 | Claude + User | Phase 45: live-view bitmap smoothing (FILTER_BITMAP_FLAG in `BoardCameraView.kt`, added 2026-12-14) removed at the user's request; Android draws the live frame unfiltered again. Display only, no effect on pictures or firmware. Version 1.4.5 | Android built for the onn tablet |
| 2026-12-15 | Claude + User | Phase 45: front-lens crop removed at the user's request. `takeStill` passes no crop, so both lenses save the tool's 1280x720 picture unchanged (the front lens's dark corners show again); `BOARD_FRONT_LENS_CROP` removed. The native `takePicture` crop parameter remains, unused. Version 1.4.6 | Android built for the onn tablet |
| 2026-12-11 | Claude + User | Phase 45: BrakeWise Plus board (prototype firmware 3.6.0) connected. New `modules/brakewise-board` (Kotlin + Swift: HTTP link to `192.168.7.1`, button event stream, MJPEG preview), `services/brakeWiseBoard.ts`, `"board"` camera provider. Brake photos: the tool button captures, on-screen lens toggle, light on while capturing. Tread depth: the button records the depth into the selected groove. MIDI readings dropped while the board is connected. The laser setup is now **BrakeWise Pro** (`"BrakeWisePro"`). iOS: `NSLocalNetworkUsageDescription` + `NSAllowsLocalNetworking`, nothing contacts the tool unless its link is up. Android: cleartext only to the tool. Version 1.4.0 | Builds; device check on a board (Android tablet + iPad); team questions in the phase file |
| 2026-12-09 | Claude + User | Phase 43: `EXPO_PUBLIC_INSTALLED_TIRES_POC` removed, so the Installed tab is in every build/update from this code (data still device-only, not synced) | Hold production OTAs of it until the backend lands, or accept device-only data |
| 2026-12-09 | Claude + User | Phase 43: proof-of-concept bar removed (pills, Sample data, Clear) along with designs A, C and D (`PillSelector`, `InstalledTiresSection/Compare/Quick`, `InstalledTreadGrid`, the design preference). Only the Installed tab remains, still behind `EXPO_PUBLIC_INSTALLED_TIRES_POC` and device-only | Device check; plan the backend for installed tires |
| 2026-12-09 | Claude + User | Phase 43: **design B (Tab) picked**. "Same as current tires" copies DOT year; plain "+" on the add button. Wheel tiles: the tread tire is the same size measured or not (status pill overlays its bottom, `WheelButton`), and wheel names are centered (`WheelButton`, `WheelPhotoButton`) | Device check; then plan the real build of B (sync, Dataform, dashboard) |
| 2026-12-09 | Claude + User | Phase 43 design B: starts with two tabs (Brakes · Tires) and a quiet borderless "+ Installed" button; tapping it adds the Installed tab and opens it; "Remove installed tires" takes it away | Device check of design B |
| 2026-12-09 | Claude + User | iPad updated to iPadOS 27.2.1 and local Xcode to 27.0: the dev build crashed at launch ("UIScene life cycle is required for apps built with this SDK"). Added `expo-build-properties` (~57.0.24, config plugin only) with `ios.enableSceneSupport: true`; regenerated `ios/` (the old one was a 1.2.0 prebuild). Xcode 27 Debug build launches on an iOS 27 iPad simulator and loads the app | Rebuild the dev client on the iPad; device QA; ship in the next store build (own PR from main, separate from Phase 43) |
| 2026-12-08 | Claude + User | Phase 43 (proof of concept, branch `poc/installed-tires`): the new tires installed on a car, beside the current ones. Four designs behind pills at the top of the inspection screen: A Section, B Tab (Brakes · Tires · Installed), C Compare (Current \| Installed table), D Quick (one depth for all four). Always all four wheels; saved on the device only (key-value store), not synced. Off unless `EXPO_PUBLIC_INSTALLED_TIRES_POC=true`. JS only, so it can go out by OTA on runtime 1.3.1 | Device check of each design; team picks one; then the real feature (backend first: `app_data` schema check, sync, Dataform, dashboard) |
| 2026-12-07 | Claude + User | Inspection screen: the pad section is now "Brake Pad Measurements" with a ruler icon, and tapping its title collapses or expands it (chevron at the right edge). Collapsed by default; the last choice is kept on the device across restarts (`utils/preferences.ts`, expo-sqlite key-value store; no new dependency, OTA-ready) | Device check (iPad portrait + landscape, force-quit and reopen); OTA |
| 2026-12-07 | Claude + User | Report Issue reasons are now: Steel wheels blocking caliper, Wheel spokes blocking caliper, BrakeWise is unable to fit, Drum brakes, No viewing window, Other. Stored and synced exactly as shown (older reports keep their lowercase values; the dashboard shows both); reopening an older report starts with no reason picked | OTA |
| 2026-12-04 | Claude + User | Phase 42: tread depths are picked from a wheel (like the Timer app) instead of typed. Tapping Outer/Center/Inner opens a bottom sheet with "—" and 0–32/32"; saves when the wheel comes to rest. Wheel built in-house from ScrollView + Animated (no third-party picker, no native code, OTA-ready); unit kept in one `TREAD_DEPTH_SCALE` constant. Sheet buttons: Apply To All (all three grooves, then back to the session), Next (next empty groove, left to right as shown, cycling; hidden when none), Done (back to the session) | Device check of the sheet buttons and with the tread tool; OTA |
| 2026-12-03 | Claude + User | Phase 41: tire close-ups hold the screen's orientation through a new local iOS module, `modules/orientation-lock` (iOS 26+ `prefersInterfaceOrientationLocked`; iPadOS ignored the Modal's `supportedOrientations`). Native change: `expo.version` 1.3.2 | New iOS build; device QA of the lock on iPad |
| 2026-12-02 | Claude + User | Phase 41: one tire scan button, beside Tire Model (no Tire Make / DOT Year buttons); the tire review always opens and each value has a close-up scan (`/scan/tire/{field}`, the DOT date too; no plant, no brand sent). Fixed an iOS crash on a second scan (photo output reused across capture sessions) | Deploy the scoring service; device QA of the close-ups |
| 2026-11-25 | Claude + User | Phase 41: Tire scan (button on Tire Make, circle guide) and DOT scan (button on Year); every read goes to a shared review screen (`ScanReview`, also used by plate scan) showing where each value was read and marking guesses to check; reviewed values fill make/model/size/year, when/where made shows as a note. Backend `/scan/tire` + `/scan/dot` (no language model, no rim model, ~1.4 s; NHTSA data refreshed on deploy) | Deploy the scoring service; device QA; collect real tire photos and DOT close-ups |
| 2026-11-23 | Claude + User | Phase 40: the scoring service's annotated image is no longer kept or shown (legal); mobile drops `processed_uri` and deletes saved `_processed.jpg` files; older photos without part locations are re-analyzed on demand when opened (mobile photo screen, web wheel detail) via `/process?save=false`, cached (SQLite `reanalyzed_at`; dashboard memory + GCS `brake-results/v1/`), and drawn with "Re-analyzed with the current model"; recorded results unchanged | Set `SCORING_API_BASE_URL` on the dashboard and deploy; web check; device QA; OTA |
| 2026-11-09 | Claude + User | Phase 36: techs add notes (text and/or one photo) to an inspection; borescope photo with a device-camera fallback, unscored; saved locally, then uploaded to the web dashboard server (`POST /api/mobile/notes`), which stores the photo in GCS and the note in `metadata.inspection_notes`; dashboard Notes modal shows them with thumbnails | Apply `sql/inspection_notes.sql`, set `NOTES_BUCKET` + bucket IAM, deploy the dashboard, device QA |
| 2026-11-05 | Claude + User | Phase 35: the inspection screen is now the report (no finish prompt, report or measurements screens); Back always returns Home and syncs; any dirty session syncs; light `#DDE1E6` surface app-wide with one `LabeledInput` style; new wheel lock key / vehicle location fields | Device QA on iPad + Android; backend `/metadata` must store the two new fields; decide the Issue (failure report) design, currently unlinked |
| 2026-11-05 | Claude + User | Planned Phase 34: iPhone borescope through the Vividia U-101 (U2i) adapter. iPhone has no native UVC, and the adapter needs Oasis's SDK (likely an MFi/ExternalAccessory protocol). iOS will pick at runtime: native UVC external > U2i > back camera | The borescope streams through the U-101 in VividiaCam on an iPhone (confirmed). Still needed: the Oasis SDK and the MFi app registration |
| 2026-11-04 | Claude + User | Phase 33: team chose the "white surface" style; other variations and all preview chips removed; result drawn on a light gray surface `#DDE1E6` (mobile photo screen, web wheel modal), chosen over a darker `#C9CED6` | Device check on staging; web check with a real session |
| 2026-11-03 | Claude + User | Phase 33: result UI from the design board (B4/B5 + white-surface + mixed variations) on the original photo with bubbles pinned below it; per-pad results and part locations parsed from the staging response and stored; shared layout in `@brakewise/shared`; web dashboard renders the same result in the wheel modal (pinned to the photo's leading edge) from the scoring metadata in GCS; only original photos are shown anywhere, and the result UI is sized down to stay readable without dominating; mock prototype and dev previews removed | Device check on staging (markers on parts); web check with a real session; team picks a variation |
| 2026-10-29 | Claude + User | Phase 32 Cloud Vision OCR (`feat/vision-ocr`, stacked on #7): `/scan/plate` and `/scan/vin` added to the scoring service (`ATIinc/brake-inspection` `feat/vehicle-scan-ocr`), app calls them via `API_BASE_URL` (mocks opt-in), shared VIN check digit, `docs/OCR_EVALUATION.md` method | Run the photo-set evaluation; pick `OCR_FEATURE`; deploy the scoring service before shipping the app |
| 2026-10-30 | Claude + User | Phase 32: scanned VINs decoded with NHTSA vPIC (`decodeVin` in `services/vehicleScan.ts`); fills only the make/model/year the scan left null; a failed decode keeps the VIN; VIN never logged; disclosed on About/Privacy | Device QA of the live decode; update App Store privacy labels for VINs sent to NHTSA |
| 2026-10-29 | Claude + User | Phase 32 revision (Canadian privacy): plate scan is OCR only (fills the plate); new VIN scan fills VIN/make/model/year; create-session merged into one page; Mileage marked optional; IDENTIFIER / LICENSE PLATE / VEHICLE labels on the inspection page | Device QA on iPad + Android; confirm both response contracts with the cloud function team |
| 2026-10-27 | Claude + User | Phase 32: plate scan button on Step 1 (built-in back camera via VisionCamera, mocked cloud function behind a typed `VehicleScanResponse` contract) fills plate/VIN/make/model/year; new Year field persisted to SQLite and the sync payload; app version 1.2.0 for `expo-font` | Device QA on iPad + Android; confirm response contract with the cloud function team, then replace the mock |
| 2026-10-14 | Claude + User | Phase 30: upgraded to Expo SDK 57 / RN 0.86 / VisionCamera v5; tests, lint, tsc and a clean Android release build pass; documented the before/after device range in `docs/DEVICE_SUPPORT.md` | EAS development build on a physical iPad (needs `expo-dev-client`); Android device QA with the UVC borescope and MIDI tool |
| 2026-05-29 | User + Codex | Verified Phase 26 changes on device, including iPad UI adjustments for headers, About/Privacy, and create-session form sizing. Marked Phase 26 complete | Start Phase 27: Reliability Fixes |
| 2026-05-28 | Codex | Implemented Phase 26 source changes: About/Privacy surface, BrakeWise in-app branding, permission/dependency pruning, dead-code/assets cleanup, SDK patch alignment, App Store notes, and stale iOS docs cleanup | Resolve hosted privacy-policy URL/support owner, run real-device iPhone/iPad QA, iOS archive/upload validation |
| 2026-05-27 | Claude + User | Consolidated 3-way App Store review into `CLAUDE-REPORT.md`; split into Phases 26–29. Marked Phase 25 complete — Tasks 3 & 4 (native camera rotation, capture layout) deferred, no near-term work planned | Phase 26: settle privacy-policy ownership, then start submission blockers |
| 2026-05-19 | Codex | Added the iOS Vision Camera provider. iOS now prefers an external camera on iPadOS 17+ and falls back to the built-in back camera; Android still selects UVC | Validate on physical iPhone and iPad before App Store submission |
| 2026-04-08 | Codex + User | Removed the JS crop workaround and fixed UVC capture by saving the preview buffer with the negotiated camera dimensions via `MediaUtils.saveYuv2Jpeg(...)`, eliminating the duplicated-image artifact without the later color regression | Tasks 3 and 4: native rotation and capture layout |
| 2026-04-08 | Claude + User | Created Phase 25: Image Display Fixes — 4 tasks covering session thumbnails, photo detail, native camera rotation, and capture layout | Task 1: WheelPhotoButton |
| 2026-04-07 | Claude + User | Completed Phase 24: Session Identifier & Vehicle Make — added identifier/make fields to session creation, vehicle_makes lookup table with autocomplete, updated sync payload | — |
| 2026-03-31 | Claude + User | Completed Phase 23: Background session sync — replaced unreliable uploadMetadata with background sync service, location capture, dirty tracking | — |
| 2026-03-12 | Claude + User | Completed Phase 21: Unprocessable photo status — gray "Could not process" UI replacing misleading CHECK fallback | — |
| 2026-03-11 | Gemini + User | Completed Phase 20: Report Metadata (simplified wheel measurements) | — |
| 2026-02-27 | Claude + User | Added Phase 20 (API JSON body), renumbered Report Metadata to Phase 21 | Phase 20: API JSON Body |
| 2026-02-20 | Claude + User | Completed Phase 19: Photo naming with license plate/wheel and API query params | — |
| 2026-02-04 | Claude + User | Completed Phase 18: API status handling with unavailable/retake statuses, retake tracking across photos | Phase 19: Photo Naming & API Params |
| 2026-02-03 | Claude + User | Completed Phase 17: 16:9 image cropping with configurable right-side crop | Phase 18: API Status Handling |
| 2026-02-03 | Claude + User | Completed Phase 16: Display annotated images from scoring API in UI | Phase 17: Image Cropping |
| 2026-02-02 | Claude + User | Completed Phase 15: UVC dual camera selection via resolution switching for Vividia borescope | Phase 16: Processed Image Display |
| 2026-01-29 | Claude + User | Completed Phase 14: Bug fixes for retake photo, layout overlap, camera permission hang | MVP Complete |
| 2026-01-29 | Claude + User | Completed Phase 13: License plate editing, wheel button sizing, inspection report screen | Phase 14: Final Testing & Cleanup |
| 2026-01-29 | Claude + User | Completed Phase 12: UVC camera capture via preview callback (bypassed storage permission) | Phase 13: Session Detail UI |
| 2026-01-29 | Claude + User | Added Phase 12 (UVC Media Library Fix), renumbered subsequent phases | Phase 12: UVC Fix |
| 2026-01-29 | Claude + User | Added Phase 12 (Session Detail UI), renumbered Final Testing to Phase 13 | Phase 12: Session Detail UI |
| 2026-01-29 | Claude + User | Completed Phase 11: Light theme, terminology updates, rounded components | Phase 12: Session Detail UI |
| 2026-01-28 | Claude + User | Added Phase 11 (UI Refactors), renumbered Final Testing to Phase 12 | Phase 11 |
| 2026-01-28 | Claude + User | Completed Phase 10: modal, capture text, PASS/CHECK/REPLACE scoring | Phase 11: UI Refactors |
| 2026-01-28 | Claude + User | Completed Phase 09: Fire-and-forget upload with scoring API | Phase 10: UX Polish |

---

## Blockers

- ~~External camera hardware not UVC-compliant; UVC provider cannot access a usable feed.~~ **Resolved** - UVC camera now working with preview callback capture.

---

## Quick Reference

**To resume:** Read "Current State" above, then load the active phase file.

**Key docs:**
- `docs/ARCHITECTURE.md` - Full system design
- `phases/<active>.md` - Current phase details
- `logs/<active>.md` - Current phase implementation log
