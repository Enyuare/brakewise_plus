# Phase 36: Inspection Notes Feed

**Goal:** Techs can add ad-hoc notes to an inspection (text and/or one photo)
for anything that needs attention outside the brake result. Notes show on the
web dashboard next to the shop's own notes. This is a proof of concept: keep it
simple and use a data format the planned backend refactor (SQL Connect RFC) can
take over as-is.

**Log:** logs/36-inspection-notes-feed.md

---

## Design Decisions

- **Backend:** the web dashboard Bun server (`EXPO_PUBLIC_APP_API_BASE_URL`), where dashboard notes already live, not the scoring service. Photos are stored **unscored** in GCS.
- **Storage format:** existing BigQuery `metadata.inspection_notes` plus `source`, `device_id`, `photo_uris ARRAY<STRING>`. GCS path `notes/<session_id>/<note_id>/<photo_id>.jpg`. Note and photo ids are device UUIDs, so retries are idempotent and the rows map onto SQL Connect `InspectionNote` (+ a future `NotePhoto` table from `photo_uris`).
- **One photo per note** (`MAX_PHOTOS_PER_NOTE`, mobile `constants/notes.ts` and the server route). The mobile `note_photos` table, the repeated `photo` multipart part and `photo_uris[]` already allow more.
- **Camera:** the one capture screen with `purpose=note`: no BrakeWise tool, lasers or scoring. It always opens on the device's back camera. While a borescope is attached, a button toggles between the back camera and the borescope (product feedback, 2026-12-08; no front camera). Brake capture always uses the borescope, with no switch.
- **Feed scope:** the mobile feed shows notes written on this device. Pulling dashboard notes into the app is a later step.
- **Content:** text or a photo, at least one. Text ≤ 4000 characters (dashboard limit).
- **Editing:** none on mobile; unsynced notes can be deleted. The dashboard can still edit a note's text.
- **Sync:** independent of `/metadata`. `syncPendingNotes()` runs at the end of every `syncAllDirty()` and after saving a note; retries 5xx/429/network within one upload. A note that still fails is marked failed and is only re-sent when the tech taps **Retry upload** (product feedback, 2026-11-09: manual, not automatic, retries).
- **Auth:** same as `/customer-config`: the device id must be registered (`dataform_intermediate.devices`). The session is not checked because the Dataform pipeline lags `/metadata`.

## Data Model

```sql
CREATE TABLE notes (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, body TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER,
  synced_at INTEGER, sync_error TEXT
);
CREATE TABLE note_photos (
  id TEXT PRIMARY KEY, note_id TEXT NOT NULL, local_uri TEXT NOT NULL,
  gcs_uri TEXT, created_at INTEGER NOT NULL, deleted_at INTEGER
);
```

Request/response: `docs/API_CONTRACT.md` → `POST /api/mobile/notes`.
BigQuery DDL: `apps/web-dashboard/sql/inspection_notes.sql`.

## Tasks

### Mobile
- [x] `notes` / `note_photos` in `db/schema.ts` and `db/index.ts`; queries in `db/queries.ts`
- [x] `resolveNoteCameraProvider()` + `getCameraProvider()` in `services/camera.ts`; `CaptureCameraView` takes the preview component and provider name as props
- [x] `app/capture.tsx` note mode (`purpose=note`, `noteId`)
- [x] `services/notes.ts`: photo files, draft cleanup, change events, `syncPendingNotes()`
- [x] `components/NotesSection.tsx` on the inspection screen; `app/note-compose.tsx`
- [x] `isRetryableError` shared from `services/api.ts` (vehicle scan + notes)
- [x] About/Privacy copy; `docs/API_CONTRACT.md`, `docs/ARCHITECTURE.md`
- [x] Tests: notes service, queries, NotesSection, NoteCompose, capture note mode, provider fallback, DB init
- [x] Device feedback (2026-12-08): keep the composer above the keyboard (Android edge-to-edge); note photos open on the device camera; device/borescope switch button (`isBorescopeAttached()`, `getNoteCameraProviderType()`, `PreviewProps.backCameraOnly`)

### Backend (web dashboard)
- [x] `sql/inspection_notes.sql` (`source`, `device_id`, `photo_uris`)
- [x] `POST /api/mobile/notes` (`src/server/routes/mobileNotes.ts`) + `bun test`
- [x] Notes read path returns `source` and signed `photoUrls`; dashboard inserts set `source = 'dashboard'`
- [x] NotesModal: "Tech app" tag and photo thumbnails

### Rollout
- [ ] Apply the DDL in BigQuery (before deploying the dashboard)
- [ ] Set `NOTES_BUCKET` per environment; grant the Cloud Run service account `roles/storage.objectCreator`
- [ ] Deploy the dashboard; point a staging build's `EXPO_PUBLIC_APP_API_BASE_URL` at it
- [ ] Device QA: Android with/without the borescope, iPad with/without an external camera, airplane mode (note stays pending, then uploads)
- [ ] App Store privacy labels: confirm photos/notes are covered (photos already declared)

## Out of scope / open

- Showing dashboard notes in the app (two-way feed)
- More than one photo per note (raise `MAX_PHOTOS_PER_NOTE` on both sides)
- Editing notes on mobile; deleting synced notes
- Real auth (auth/roles design doc); checking the session belongs to the device's shop
