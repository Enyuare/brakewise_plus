-- metadata.inspection_notes: per-inspection notes from the dashboard and the
-- mobile app. The table predates this file (it was created by hand); this
-- records its full shape so it can be recreated or ported to the planned
-- Postgres / SQL Connect backend.
--
-- Run the ALTER once per environment BEFORE deploying the server version that
-- reads `source` / `photo_uris` (Phase 36, mobile notes with photos).

-- Original shape, for reference:
-- CREATE TABLE `ati-inspections.metadata.inspection_notes` (
--   note_id    STRING NOT NULL,   -- UUID (server-generated for dashboard notes, device-generated for mobile)
--   session_id STRING NOT NULL,   -- inspection session GUID (dataform_intermediate.inspections.session_id)
--   note       STRING,            -- 1–4000 chars; NULL for a photo-only mobile note
--   created_at TIMESTAMP NOT NULL,
--   updated_at TIMESTAMP NOT NULL
-- );

ALTER TABLE `ati-inspections.metadata.inspection_notes`
  ADD COLUMN IF NOT EXISTS source STRING,              -- 'dashboard' | 'mobile'; NULL = dashboard note written before this column
  ADD COLUMN IF NOT EXISTS device_id STRING,           -- author device for mobile notes
  ADD COLUMN IF NOT EXISTS photo_uris ARRAY<STRING>;   -- gs:// URIs, gs://<NOTES_BUCKET>/notes/<session_id>/<note_id>/<photo_id>.jpg

-- Mobile photo-only notes have no text. Only needed if `note` is REQUIRED
-- (check the table schema first); skip when it is already NULLABLE.
ALTER TABLE `ati-inspections.metadata.inspection_notes`
  ALTER COLUMN note DROP NOT NULL;
