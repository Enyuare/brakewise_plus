# Phase 40 Implementation Log

## 2026-11-23 - Claude

Branch `feat/remove-annotated-images` (from `origin/main`).

**Shared**
- `parseScoringMetadataHeader` throws "Missing/Invalid metadata header" without echoing the header (it carries the plate in its GCS URLs). Replaces the mobile error that copied the header into `photo.error` and the console.
- `BRAKE_RESULT_ANALYZING_LABEL`, `BRAKE_RESULT_REANALYZED_NOTE`.

**Mobile**
- `processed_uri` dropped from schema, `CREATE TABLE` and the migrations (its `ADD COLUMN` block removed so it isn't re-added); `ALTER TABLE photos DROP COLUMN processed_uri` runs once and `initializeDatabase()` returns `{ droppedProcessedUri }`. `app/_layout.tsx` then calls `deleteLegacyProcessedImages()` (`services/capturedPhoto.ts`): deletes `*_processed.jpg`, logs counts only (file-system errors quote the path, which carries the plate).
- New `reanalyzed_at` column. `analysisColumns` clears it on every new score.
- `uploadAndScore` returns `readings` (per-pad + part locations) instead of eleven fields and cancels the response body; `readingColumns` maps readings to columns for both capture-time scoring and re-analysis.
- `reanalyzePhoto(photo)`: copies the photo to `cache/reanalyze-<id>.jpg` (expo/fetch sends the file's own name), `POST /process?save=false&wheel=`, 2 attempts on network/5xx/429 (not on timeout), 90 s timeout, shared in-flight promise per photo, stores via `updatePhotoReanalysis` (no `updated_at` bump; only while still scored without part locations or an earlier re-analysis).
- Photo screen: re-analysis effect (not cancelled on unmount so the result is kept), spinner overlay on the original, note under the result and in the full-screen viewer, **Try again** on failure. Wheel tiles use `localUri`.

**Web dashboard**
- `server/brakeReanalysis.ts` (dependencies injected for tests), wired in `queries.ts` (created on first use). Cache bucket defaults to `NOTES_BUCKET`.
- `getWheelBrakeResult`: stored readings → `reanalyzed: false`; unscored (`score` null) → no readings; otherwise re-analysis.
- Route: 400 unknown wheel, 404 no photo, 503 + `Retry-After: 30` on `ReanalysisUnavailableError`.
- `imageUrl` nullable (placeholder / no `<img>`); `annotatedImageUrl` and `WheelImage`'s `annotated` prop removed.
- `fetchBrakeResult` memoized per wheel (failures dropped). `BrakeDetailStage` extracted for tests.
- `/api/gcs-image`: serves only `input/` and `notes/` JPEGs, and only when the credentials can't sign URLs. (First gated on `NODE_ENV`, which broke photos for `bun run start` on localhost with user ADC.)
- Route tests spread the real `../queries` into `mock.module` (it is shared across test files; a partial mock broke whichever file ran second).

**Verification:** mobile `npm test` 365 passing (40 suites), `npx tsc --noEmit` clean, `npm run lint` 0 errors (3 pre-existing warnings). Dashboard `bun test` 93 passing, `tsc --noEmit --ignoreDeprecations 6.0` clean (the `baseUrl` deprecation is pre-existing), `bun run build` succeeds. Not yet run against the real scoring service, GCS or a device.

## 2026-11-23: Local image proxy

- Dashboard: `/api/gcs-image` was gated on `NODE_ENV`, which broke photos for `bun run start` on localhost with user ADC; it is now gated on the credentials being unable to sign URLs (Cloud Run's service account can, so it serves nothing there).


## 2026-11-23: Local re-analysis check

- "Couldn't analyze this photo" on every older wheel locally: the server ran without `SCORING_API_BASE_URL`, so re-analysis returned 503. With the staging scoring URL set: first open 200 in ~6 s, reopen 0.8 s (cache). README now says to put it in `apps/web-dashboard/.env` locally.
