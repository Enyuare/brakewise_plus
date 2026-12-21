# Phase 40: Remove Annotated Images, Re-analyze Older Photos on Demand

**Goal:** Legal does not want the scoring service's segmented, annotated image
(mask outlines drawn by the backend) shown in the mobile app or on the web
dashboard. Show only the original photo everywhere. Photos scored before the
per-pad model (no part locations, so nothing for the Phase 33 result UI to
draw) are re-analyzed on demand when someone opens their details, then drawn
like any newer photo.

**Log:** logs/40-on-demand-reanalysis.md

---

## Decisions (2026-11-20)

- **Display:** the Phase 33 app-drawn result (markers, leader lines, bubbles
  on the original photo) stays. It replaces the Phase 33 "backward
  compatibility" fallback to the annotated image for older photos.
- **Mismatch:** today's model can disagree with the result recorded at
  inspection time. The re-analyzed result is always drawn, labeled
  "Re-analyzed with the current model" (`BRAKE_RESULT_REANALYZED_NOTE`).
  Recorded results never change: pills, lists, tiles, reports, BigQuery and
  the `/metadata` sync keep the capture-time result.
- **Endpoint:** the existing `POST /process?save=false&wheel=<wheel>`; no
  scoring-service change. Results are read from the `metadata` header, and
  the JPEG body (the annotated image) is cancelled unread. No license plate
  is sent; the upload's file name is neutral.
- **When:** only when a scored photo has no stored per-pad result and has not
  been re-analyzed before, and only when someone opens it (mobile photo
  screen, web wheel detail). Lists and thumbnails never trigger it.

## Caching (the scoring service is CPU-only, one photo at a time)

- **Mobile:** the outcome is stored on the photo (per-pad columns,
  `component_coordinates`, new `reanalyzed_at`). `reanalyzed_at` labels the
  result and marks the attempt, so "no parts found" isn't requested again.
  It never bumps `updated_at`, so it doesn't re-sync the session. Concurrent
  opens of one photo share a request. Failures aren't stored; the photo
  screen offers **Try again**.
- **Web dashboard server:** memory LRU (500) → durable cache object
  `gs://$BRAKE_RESULT_CACHE_BUCKET/brake-results/v1/<sha256(input URI)>.json`
  (hashed: the photo path carries the plate) → one request per photo in
  flight → at most 2 scoring calls per instance (a wait over 30 s gets 503).
  Readings and "no parts found" are cached; failures never are. Bump
  `CACHE_VERSION` to re-run them all.
- **Web client:** `fetchBrakeResult` keeps one request per wheel for the
  page's lifetime; a failure is dropped so **Try again** asks again.

## What changed

**Mobile**
- `processed_uri` removed: no longer saved from `/process`; the column is
  dropped (SQLite 3.50 via expo-sqlite) and, on the launch that drops it,
  every `*_processed.jpg` in the photos folder is deleted
  (`deleteLegacyProcessedImages`, logs counts only).
- `reanalyzePhoto` (`services/api.ts`), `updatePhotoReanalysis` and
  `readingColumns` (`db/queries.ts`).
- Wheel tiles and the photo screen use `localUri` only (`photoDisplayUri`
  removed). The photo screen shows the original with a spinner while
  re-analyzing, the result with the note, or the original alone when no
  parts were found.

**Web dashboard**
- `annotatedImageUrl` removed; `imageUrl` is the `input/` photo or null (no
  fallback to the output image).
- `GET /api/inspections/:sessionId/wheels/:wheel/brake-result` now returns
  `{ imageUrl, readings | null, reanalyzed }`: stored readings when present,
  otherwise a re-analysis (`server/brakeReanalysis.ts`). 404 only when there
  is no photo, 400 for an unknown wheel, 503 + `Retry-After` when the
  re-analysis can't run.
- Wheel detail: original photo + "Analyzing photo…" while loading; the
  re-analysis note spans the photo and the pad diagram (same readings);
  **Try again** on failure.
- `/api/gcs-image` serves only `input/` and `notes/` photos, and only when
  the credentials can't sign URLs (local user ADC); on Cloud Run it serves
  nothing.

## Rollout

1. Dashboard env: `SCORING_API_BASE_URL` (https; prod scoring service).
   Optional `BRAKE_RESULT_CACHE_BUCKET` (defaults to `NOTES_BUCKET`, where
   the service account already writes). Without the scoring URL, cached
   results are served and new re-analyses return 503.
2. Confirm production signs image URLs (`client_email` in the credentials);
   otherwise photos fall back to the proxy, as before.
3. Mobile is JS-only: OTA to `preview` / `production` (iOS and Android
   separately, prod API URL override). Installs on older binaries outside
   this runtime keep the old fallback until they update from the store.

## Tasks

- [x] Shared: `parseScoringMetadataHeader` (never echoes the header),
  `BRAKE_RESULT_ANALYZING_LABEL`, `BRAKE_RESULT_REANALYZED_NOTE`
- [x] Mobile: schema/migration, cleanup, `reanalyzePhoto`, photo screen,
  tiles, tests
- [x] Dashboard: re-analyzer + cache, route, client memo, wheel detail,
  proxy restriction, tests
- [x] Docs: API contract, architecture, Phase 33 note, dashboard README
- [ ] Set `SCORING_API_BASE_URL` on the dashboard and deploy
- [ ] Web check: an older session's wheel re-analyzes once, then is
  instant (cache hit) after a reload and on another instance
- [ ] Device check (iPad + Android): older photo → spinner → result with
  the note; reopen makes no request; airplane mode → Try again;
  `_processed.jpg` files gone after the first launch
- [ ] OTA publish

## Risks / follow-ups

- **Load:** first opens of older photos compete with live scoring. Options
  if it shows: point `SCORING_API_BASE_URL` at a separate Cloud Run service
  of the same image (config only), or backfill off-hours.
- **Repeat failures** aren't cached, so a photo the scoring service always
  rejects is retried on each open (only when opened).
- **"Current model" label goes stale** after future model changes; bump the
  web `CACHE_VERSION`. Mobile has no reset.
- **BrakeWise Pro depth photos** (then BrakeWise+) (PR #26, `/process/depth`): confirm they store
  part locations, so they are never re-analyzed with the classifier-only
  `/process`.
- Mobile and web re-analyze separately (at most once each per photo).

## Backend asks (scoring service team; not built here)

1. A JSON-only response (no annotated JPEG body), or a `/classify` route.
2. Stop uploading the annotated output to GCS.
3. Re-classify from the saved segmentation `.npz` (no model inference) when
   it exists (photos since ~2026-11-17).
4. Auth and rate limiting: the service is public today.
