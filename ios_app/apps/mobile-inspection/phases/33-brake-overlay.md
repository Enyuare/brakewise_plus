# Phase 33: Brake Inspection Result UI

**Goal:** Stop showing the scoring service's annotated JPEG and draw the
result on the client instead: the original photo with part markers, and a row
of result bubbles pinned outside the photo (designs B4/B5 from the "Brake
Inspection Overlay" design board): below its bottom edge on mobile, along its
leading (left) edge on the web dashboard, both from one shared layout.

---

## Background

- Per-pad backend: `brake-inspection` commit `e778276`
  (`feat/output-ui-centers`), deployed to **staging**. Dev builds already
  call staging (`services/api.ts` `STAGING_API_BASE_URL`).
- New fields arrive in the existing `metadata` response header:
  `inner_*` / `outer_*` classification, mm and confidence, plus
  `component_coordinates` (`[x, y] | null` for `inner_pad`, `outer_pad`,
  `rotor_1`, `rotor_2`, `inner_plate`, `outer_plate`).
- The team picked B4 ("compact bubbles, details below, no caret") and B5
  ("outlined speech bubbles") to iterate on, plus a white-surface variation.
- An earlier mock-driven overlay prototype (labels drawn inside the photo,
  dev preview screens) was replaced by this design.

## Approach

- **Shared layout** (`packages/shared/src/brakeResult.ts`): readings +
  customer → annotations → `layoutBrakeResult` returns plain data in design
  units (600 wide): photo placement, markers, leader polylines, B4 tails,
  bubbles, details. Renderers only scale by `width / 600`.
  - Photo: square frame, cover-cropped and centered on the detected parts;
    zooms out only when the parts are spread wider than the frame.
  - Bubbles sit **outside the photo**, set by `pinTo`:
    - `"bottom"` (mobile): a row below the photo's bottom edge, one column
      per labeled part, ordered left to right (outer pad | rotor | inner
      pad; a fourth column for a second rotor).
    - `"leading"` (web): a column along the photo's left edge, ordered top
      to bottom by marker, details under each bubble; carets and B4 tails
      point right, and the photo is centered against a taller column.
      Leading is always the left edge for now (the dashboard is LTR only).
  - Details under each pad: range (`< 4 mm` / `4 to 7 mm` / `> 7 mm`, from
    the same thresholds as the status) for everyone, plus `~N.N mm` when
    the customer has `showMm`. No advice text. Rotor: title only.
- **Style: "white surface"** (chosen 2026-11-04; the B4, B5 and B4 × B5
  variations and the style / status-preview chips were removed). White
  bubbles with a status-colored border and caret, a solid status-colored
  badge with dark text, status-colored leader and marker. Gray parts (rotor,
  Check Image, N/A) use white for border, leader and marker.
- **Bubble size:** bubbles hug their content: the widest title or status pill
  sets one width for every bubble, and the height is title + pill with small
  fixed padding. No label may be hidden, which outranks equal widths and
  font size: label widths are measured on the device (mobile renders each
  label off-screen; web uses canvas text metrics), and when the widest label
  can't fit its column, all bubble text shrinks together. Graphic text
  ignores the system font-size setting (it's a scaled drawing) and, as a
  last resort, auto-shrinks instead of truncating. Titles sit at the same
  height in every bubble, pill or not. The pill's corners (4) are squarer
  than the bubble's (10). Under the photo the row is centered; beside it the
  column sits against the photo.
- **Surface:** the result has no background of its own; it is drawn on a
  light gray surface (`BRAKE_RESULT_COLORS.surface`, `#DDE1E6`, chosen
  2026-11-04 over a darker `#C9CED6`) — the mobile photo detail screen and
  the web wheel modal's result area. Details are dark ink. White borders and
  lines for gray parts (rotor, Check Image) are subtle on this surface; if
  they need more presence, switch those to a light gray such as `#9CA3AF`.
- **Full-screen viewer:** the inline result doesn't zoom; tapping (mobile)
  or clicking (web) it opens a full-screen viewer. The bubbles keep the
  inline result's size and stay pinned (bottom on mobile, leading edge on
  web); the photo fills the rest of the screen, centered in it,
  and can be zoomed 1×–4× and panned, with markers and leaders following it
  (a part zoomed out of view drops its marker and leader). Shared layout:
  `layoutBrakeResultViewer`; zoom math: `zoomBrakeResultView` /
  `clampBrakeResultView` (a smaller-than-screen photo stays fully in view, a
  larger one can't be panned past an edge).
  - Mobile: React Native `Modal`; pinch, drag, double tap; Close and Reset.
  - Web: full-window overlay; scroll wheel / trackpad pinch, drag,
    double-click, −/+/Reset; Close or Esc.
- **Size:** readable, not dominant. Bubble, text and marker sizes are
  scaled down from the artboards, and the rendered result is capped (mobile
  480pt wide, web modal 720px), so titles top out around 19–20px.
- **Original photo only:** the annotated image from the scoring service is no
  longer shown anywhere: mobile wheel thumbnails and photo detail use
  `localUri`; the web dashboard's wheel images use the scoring service's
  `input/` photo (derived from `output_gcs_url`) and the segmentation legend
  was removed. `processedUri` is still saved but unused (see backend notes).
- **Colors** from the designs: yellow `#FFDD2E`, red `#FF3118` (`#FF6A55`
  as text on dark), gray `#C2C2C2`. Green isn't in the designs; `#34C759` is
  a placeholder for the team to confirm.
- **Font:** platform system font (the designs use Nunito Sans).
- **Mobile:** `components/BrakeInspectionResult.tsx` (expo-image +
  react-native-svg + Views). `app/photo/[photoId].tsx` uses it for scored
  photos with part locations, on the original `localUri`; older photos keep
  the annotated image.
- **Storage:** seven new `photos` columns (`inner_/outer_classification`,
  `_mm`, `_confidence`, `component_coordinates` JSON).

## Tasks

- [x] Shared layout, variations and range text (`brakeResult.ts`, `domain.ts`)
- [x] Parse per-pad fields and part locations (`services/api.ts`)
- [x] Store them (`db/schema.ts`, `db/index.ts` migrations, `db/queries.ts`)
- [x] Mobile renderer + photo detail screen
- [x] Remove the mock-driven overlay prototype and dev previews (mobile + web)
- [x] Tests: `brakeResultLayout.test.ts`, `api.test.ts`,
  `databaseInitialization.test.ts`, `PhotoDetail.test.tsx`
- [ ] Device check on staging (iPad + Android): markers land on the parts
- [ ] Replace the test fixture with a captured staging response (no license)
- [x] Team picked "white surface"; other variations, style chips and status
  preview chips removed; result drawn on a light gray surface
- [x] Web dashboard: `WheelModal` fetches
  `GET /api/inspections/:sessionId/wheels/:wheelLocation/brake-result`
  (session access checked), which takes the wheel's `output_gcs_url` from
  BigQuery and reads the original photo (`.../input/<name>.jpg`) and the
  scoring metadata JSON (`.../output/<name>-<class text>.json`) from GCS.
  Rendered by `src/client/components/BrakeInspectionResult.tsx` (DOM + SVG,
  scaled with CSS container units); wheels without per-pad metadata show
  the original photo alone
- [ ] Web check against real data: a staging-scored session must reach the
  dashboard's BigQuery table, and the dashboard's credentials must read the
  scoring bucket's `input/` and metadata objects
- [ ] Sync the new columns in `services/sync.ts`
- [ ] Update `docs/API_CONTRACT.md`

## Backend notes (to raise with the scoring service team)

1. The `/process` response body is **still the annotated JPEG** (drawn with
   `show_label=False`) and the annotated output is still uploaded to GCS.
   With the UI drawn on the client, both are redundant: return JSON only and
   drop the output upload.
2. Coordinate pixel space: `app.py` says "original photo's pixels",
   `BrakeClassifier._component_coordinates` says "masks' own pixels".
   Confirm they are the uploaded photo's pixels (the device check will show
   it).
3. Add `image_width` / `image_height` so clients don't need to decode the
   photo before placing markers.
4. Everything (including ~70 feature values) rides in one response header;
   fine today, but a JSON body avoids header size limits.

## Backward compatibility (2026-11-06)

> **Replaced by Phase 40 (2026-11-23):** the annotated image is no longer kept
> or shown anywhere (legal). Older photos are re-analyzed on demand and drawn
> with the result UI instead. See `phases/40-on-demand-reanalysis.md`.

Scores without `component_coordinates` (scored before the per-pad model, or
no parts found) fall back to the scoring service's **annotated** image again,
as before this phase, instead of the bare original photo:

- Mobile: `photoDisplayUri(photo)` (`components/BrakeInspectionResult.tsx`)
  picks `processedUri` when a scored photo has no part locations; used by the
  photo detail screen and the wheel tiles.
- Web: wheels carry `annotatedImageUrl` (the `output_gcs_url` image); the wheel
  modal shows it when the brake-result endpoint finds no part locations.
  Inspection-list thumbnails still show the original photo.
