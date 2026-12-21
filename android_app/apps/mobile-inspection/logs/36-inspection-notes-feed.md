# Phase 36 Implementation Log

## 2026-11-09 - Claude

**Mobile**
- `notes` and `note_photos` tables (`db/schema.ts`, `CREATE TABLE IF NOT EXISTS` in `db/index.ts`) and note queries in `db/queries.ts`.
- `services/camera.ts`: `getCameraProvider(type)` and `resolveNoteCameraProvider()`. On Android it uses UVC when a USB camera is listed (even before USB permission), otherwise Vision Camera; iOS is always Vision Camera.
- `app/capture.tsx`: `purpose=note` + `noteId` skip BrakeWise device detection, lasers and scoring. The photo goes through `persistNotePhoto`, then `router.back()`. The screen now holds the chosen provider in state, and `CaptureCameraView` takes `PreviewComponent` / `providerName` / `title` props instead of reading the singleton.
- `services/notes.ts`: stores photos at `Paths.document/notes/<photoId>.jpg` (expo/fetch uploads a File under its own name, so the file name must be the `<photoId>.jpg` the server expects) (replacing the note's previous photo), removes draft photos on cancel and at startup, emits change events, and runs `syncPendingNotes()` (multipart POST, backoff, logs only status or error name). Called at the end of `syncAllDirty()`.
- `components/NotesSection.tsx` (in the inspection screen's input sections) and `app/note-compose.tsx`.
- `isRetryable` moved from `services/vehicleScan.ts` to `services/api.ts` as `isRetryableError`.

**Backend (web dashboard)**
- `sql/inspection_notes.sql`, `src/server/routes/mobileNotes.ts` (+ `mobileNotes.test.ts`, `bun test`), `getShopIdForDevice` / `uploadNotePhoto` / `upsertMobileNote` (MERGE on `note_id`, insert-only) in `queries.ts`.
- `InspectionNote` gains `source` and `photoUrls` (signed with the existing helper); NotesModal shows a "Tech app" tag and thumbnails. README lists the rollout steps.

**Verification:** mobile `npm test` (316 passing), `npx tsc --noEmit` clean, `npm run lint` 0 errors (3 pre-existing warnings). Dashboard `tsc` clean, `bun test` 11 passing, client `bun build` succeeds. Not yet run against BigQuery/GCS or on a device.

## 2026-11-09: Device test feedback

- Fixed the first device upload failing with `400`: expo/fetch sends a `File`'s own name as the multipart filename (ignoring FormData's filename argument), so note photos are now stored locally as `<photoId>.jpg`. The server route now logs each rejection reason (fixed strings only).
- Failed uploads are retried manually: `getPendingNotes()` skips notes with `sync_error`, and the notes list shows **Retry upload** (`retryNoteUpload` → `clearNoteSyncError` + sync). `syncPendingNotes()` re-runs once if called mid-sync, so a retry or new note is not dropped.
- Landscape inspection screen: Notes now sits beside Vehicle Information in the top row (each half width); Additional Information stays first in the column beside the wheels. Portrait is unchanged (Notes last). Tried Additional Information in the top row first; product preferred Notes there.
- Note preview: tapping a note opens `app/note/[noteId].tsx` with the full text and full-size photo (`contentFit="contain"`) and a live upload badge. Retry/delete stay on the list. Badge labels and time format moved to `constants/notes.ts`, shared by both.
- Full-screen photo viewer: tapping the photo on the note screen opens `components/PhotoViewer.tsx` (Modal on black; pinch to zoom up to 5×, pan while zoomed, double-tap to zoom in/out; X or back to close). Uses the already-installed gesture-handler + reanimated, so no native change.
- Add Note screen: the photo is now a list-sized thumbnail (`getNoteThumbnailSize`, shared with the notes list) beside the Retake button, instead of a full-width preview; tapping it opens the full-screen viewer.
- Notes section: shows the 4 most recent notes (`NOTES_PREVIEW_COUNT`); **View all (N)** opens `app/notes/[sessionId].tsx` when there are more. The section is capped at the measured Vehicle Information height (cards scroll inside, buttons stay visible). Cards moved to `components/NoteCard.tsx`, shared by both lists.
- Notes section redesign (replaces the 4-note preview, View all and All Notes screen, which were removed along with the Vehicle Information height cap): every note is a small fixed-size card (`components/NoteCard.tsx`, ~1/4 screen width, min 140) in one horizontal row, newest first, ending with a **New note** card of the same size.
- Shorter note cards: photo strip 42% of card width (was 56%), note text one line truncated with an ellipsis, time and badge on one line.
- Note card text: one line when the card has a photo; without a photo it wraps into the photo's space (1 + photo height / 20pt lines, e.g. 6 on iPad landscape), ending in an ellipsis if longer.
- Landscape layout (portrait unchanged): Additional Information moved to the top row beside Vehicle Information; Notes moved to the end of the right column, after Brake Pad Measurement / Tire Information.
- Notes moved above Brake Pad Measurement / Tire Information in both orientations (after Additional Information). Cards shrunk: ~1/5 screen width (min 120), photo strip 40% of width, 52pt text area.

## 2026-11-10: Remove scan debug photo export

- `components/ScanModal.tsx`: removed the `EXPO_PUBLIC_SAVE_SCAN_PHOTOS` debug option that saved each plate/VIN scan photo to the device photo library (added in Phase 32). Scan photos are now only a temp file, uploaded to `/scan` and deleted.
- `expo-media-library` (package and `app.json` plugin) is now unused but still installed. Removing it drops the photo-library permissions, but it is a native change (new binary, `expo.version` bump), so it is left for a native release.

## 2026-11-30: 1.3.1 native cleanup before the first Google Play upload

- Uninstalled `expo-media-library` and removed its `app.json` plugin (unused since 2026-11-10, above), ahead of the first Google Play upload. Google Play makes apps that request `READ_MEDIA_IMAGES` justify it under its Photo and Video Permissions policy, and saving debug scan photos no longer happens.
- Generated config (introspected without the git-ignored `android/` / `ios/` folders): Android drops `READ_MEDIA_IMAGES` and `READ_MEDIA_VISUAL_USER_SELECTED` (plus the library manifest's own `READ_MEDIA_VISUAL_USER_SELECTED` and storage permissions); iOS drops `NSPhotoLibraryAddUsageDescription`.
- `expo.version` 1.3.0 → 1.3.1 (native dependency change). iOS and Android are both rebuilt from 1.3.1 so they share one binary shape and one OTA runtime; iOS 1.3.0 build 7, which still links the module, is superseded in TestFlight.
- Android package `com.fredati.inspectionbaybrakes` → `com.ati_inc.brakewise`, to match the iOS bundle ID `com.ati-inc.brakewise` (Android doesn't allow hyphens; Java convention turns a domain's hyphen into an underscore). Set before the first Play upload, since Play never allows a package change. The native plugins take the package from config: a clean `expo prebuild` generates `com.ati_inc.brakewise.{uvccamera,treaddepth}` and registers both packages in `MainApplication.kt`. The URL `scheme` (`inspectionbaybrakes`) is unchanged.
- To Android, the new package is a different app: it installs beside the sideloaded preview APKs (`com.fredati.inspectionbaybrakes`), which keep their own local data and OTA channel, so sync those devices before switching. EAS keeps keystores per package, so the new package needs its keystore set up before its first build. ANDROID_ID (the app's device ID) depends on the signing key, not the package, so devices keep their registered ID only if the Play app-signing key is the old EAS keystore.
- Local note: `bun remove` left `node_modules/expo-media-library` linked, and stale `android/` / `ios/` folders from an earlier prebuild still list the permissions; EAS builds start clean from the lockfile and a fresh prebuild.

## 2026-12-08: Keyboard and note camera fixes

- **Keyboard covered the composer** (`app/notes/[sessionId].tsx`): `KeyboardAvoidingView` had no `behavior` on Android, and edge-to-edge Android doesn't resize the window, so the keyboard sat over the text box. The screen now listens for keyboard show/hide (the same events as `KeyboardAwareScrollView`), measures its overlap with `measureInWindow` against the keyboard's `screenY`, and pads its bottom by that amount on both platforms. On iOS the move is animated with the keyboard (`LayoutAnimation`, as `KeyboardAvoidingView` does). The feed scrolls back to the newest note whenever its frame changes (`onLayout`).
- **Note photos opened on the borescope**: they now always open on the device's back camera. `resolveNoteCameraProvider()` is replaced by `isBorescopeAttached()` (Android: a USB camera is listed, same check as before; iOS: `hasExternalCamera()` through Vision Camera's device factory) and `getNoteCameraProviderType()` (UVC only for the borescope on Android). The new `PreviewProps.backCameraOnly` makes `VisionPreview` skip an attached external camera, so the borescope rotation/un-mirror don't apply to the back camera.
- **Switch button**: while a borescope is attached, the note capture bottom bar shows a button next to Cancel that toggles device camera ↔ borescope (product chose a two-way toggle; no front camera). Switching re-runs the readiness check and remounts the preview (`key`). If the borescope is gone when Retry is tapped, the screen falls back to the device camera. Brake capture is unchanged.
- `&&` conditionals in `app/capture.tsx` and `CaptureCameraView.tsx` changed to ternaries (repo rule).
- All JS: OTA-safe, no native change.

**Verification:** `npm test` (42 suites, 468 passing), `npx tsc --noEmit` clean, `npm run lint` 0 errors (3 pre-existing warnings). Not yet tested on a device. Switching away from the borescope on Android stops the UVC stream the same way closing the capture screen does, so watch for the known AUSBC crash-on-close (seen with BrakeWise+).
