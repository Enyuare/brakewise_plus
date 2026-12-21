# ARCHITECTURE.md

## What This Is

A mobile app for service technicians to capture brake-related vehicle photos, upload them to a backend for automated scoring, and review results asynchronously. The app is optimized for speed (finish a session in under 5 minutes) and low cognitive load. Android is the primary deployment target (USB borescope via UVC); iOS is a supported path using react-native-vision-camera.

---

## Key Concepts

- **Session**: A unit of work for a single vehicle, keyed by license plate, containing multiple photos.
- **Photo**: A captured image within a session that is independently uploaded and scored.
- **Score**: The automated scoring result (1-3) plus a short explanation.
- **Camera Provider**: A swappable implementation for photo capture. Android uses a custom UVC driver for the external USB borescope. iOS (iPad only — iPhone not supported) uses react-native-vision-camera, which prefers an `external` UVC device on compatible iPads (iPad Pro M1 2021+, iPad A16+, iPadOS 17+) and falls back to the `back` camera.

---

## System Architecture

### Overview

The app is a local-first workflow with fire-and-forget uploads:
1. Technician creates a session with a license plate.
2. Technician captures one or more photos (camera provider).
3. Photo is saved locally and upload starts immediately.
4. API scores the photo and returns result.
5. UI updates as photo status changes (uploading → scored/failed).

### Components

- **UI (Expo Router)**: Screens for sessions, session detail (wheel selection), capture, and photo detail.
- **Local Storage**:
  - SQLite for metadata (sessions, photos, status)
  - Filesystem for image files
  - Device UI preferences (e.g. whether Brake Pad Measurements is open) in `utils/preferences.ts`, using expo-sqlite's key-value store (`expo-sqlite/kv-store`, its own database, not the Drizzle schema)
- **Services**:
  - `camera` (provider-based capture)
  - `api` (upload and scoring)
  - `sync` (background session sync to cloud)
- **State**: Local component state + `photoEvents.ts` pub/sub for cross-component photo status updates. No global store.

### Data Flow (Simplified)

```
Create Session -> Save to SQLite
Capture Photo  -> Save file + insert photo (status=uploading)
               -> Fire-and-forget uploadAndScore(photo)
               -> update status + score/reason
UI             -> renders from SQLite/state updates
```

### Capture Behavior

- Uses the device native camera experience via the selected provider.
- Supports external cameras when available; prompts to attach if none are found.
- After capture:
  - Save image to local filesystem
  - Insert photo row (status = `uploading`)
  - Start upload in background (fire-and-forget)
  - Return immediately to Session Detail

---

## UX Guidelines

- Industrial, utilitarian UI (light theme, high contrast)
- Primary action always visible; minimize taps
- Status is explicit text (Uploading, Scored, Failed)
- Large touch targets; no hidden gestures

---

## Data Model

### Session

```ts
Session {
  id: string            // UUID (local)
  licensePlate?: string // nullable; normalized to uppercase in UI only
  identifier?: string   // inspector-assigned ID (alternative to plate)
  vin?: string          // 17-character vehicle identification number
  make?: string         // vehicle make
  model?: string        // vehicle model
  year?: number         // 4-digit model year
  mileage?: number      // non-negative odometer reading
  failureReason?: string // why an inspection could not be completed
  failureNotes?: string  // technician-provided failure details
  createdAt: number
  updatedAt: number
  deletedAt?: number    // soft delete
  isComplete: number    // 0|1, set when the user leaves the inspection screen (informational; sync no longer depends on it)
  lastSyncedAt?: number // Unix ms, null until first sync
  latitude?: number     // device location at session creation
  longitude?: number
  geoHash?: string      // precision 6 (~1.2 km)
  wheelLockKeyLocation?: string // where the wheel lock key is, e.g. "Trunk"
  vehicleLocation?: string      // where the vehicle is parked, e.g. "Spot 4"
  tireMake?: string             // Tire Information (Tires mode)
  tireModel?: string
  tireYear?: number             // 4 digits
  tireSize?: string             // uppercased, e.g. "225/45R17"
}
```

### Photo

```ts
Photo {
  id: string
  sessionId: string
  wheelLocation: "driver_front" | "passenger_front" | "driver_rear" | "passenger_rear"
  localUri: string
  outputGcsUrl?: string        // GCS URL of processed image returned by API (the image itself is never kept or shown)
  classification?: number      // raw scoring value from API
  classificationText?: string  // raw label from API
  classificationMm?: number    // brake measurement in mm
  confidence?: number
  targetDistanceMm?: number    // laser-triangulated camera-to-target distance
  distanceMessage: string      // laser-analysis result or rejection diagnostic
  status: "uploading" | "scored" | "failed" | "unavailable" | "retake" | "unprocessable"
  score?: number               // 1 | 2 | 3 | -1
  reason?: string
  error?: string
  retakeAttempts: number       // number of prior captures/retakes for this wheel
  createdAt: number
  deletedAt?: number           // soft delete
}
```

### State Machine

```
uploading -> scored        (score 1–3: valid measurement)
          -> retake        (score -1: invalid photo, attempts < MAX_RETAKE_ATTEMPTS)
          -> unprocessable (score -1: invalid photo, attempts >= MAX_RETAKE_ATTEMPTS)
          -> unavailable   (HTTP 5xx from API)
          -> failed        (network error, DB error, or missing metadata)
```

Rules:
- Capture always succeeds locally; upload is fire-and-forget.
- Any terminal status does not block new captures for the same wheel.
- `retake` and `unprocessable` photos are soft-deleted when a retake is captured.

### SQLite Tables

`db/schema.ts` is the source of truth. `db/index.ts` applies runtime migrations for existing installs.

**sessions**
```sql
id TEXT PRIMARY KEY
license_plate TEXT
identifier TEXT
vin TEXT
make TEXT
model TEXT
year INTEGER
mileage REAL
failure_reason TEXT
failure_notes TEXT
created_at INTEGER NOT NULL
updated_at INTEGER NOT NULL
deleted_at INTEGER
is_complete INTEGER DEFAULT 0
last_synced_at INTEGER
latitude REAL
longitude REAL
geo_hash TEXT
wheel_lock_key_location TEXT
vehicle_location TEXT
tire_make TEXT
tire_model TEXT
tire_year INTEGER
tire_size TEXT
```

**photos**
```sql
id TEXT PRIMARY KEY
session_id TEXT NOT NULL
wheel_location TEXT NOT NULL
local_uri TEXT NOT NULL
output_gcs_url TEXT
classification REAL
classification_text TEXT
classification_mm REAL
confidence REAL
reanalyzed_at INTEGER         -- Phase 40: per-pad result re-analyzed on demand
target_distance_mm REAL
distance_message TEXT NOT NULL
status TEXT NOT NULL
score INTEGER
reason TEXT
error TEXT
retake_attempts INTEGER DEFAULT 0
created_at INTEGER NOT NULL
deleted_at INTEGER
```

**wheel_metadata**
```sql
id INTEGER PRIMARY KEY AUTOINCREMENT
session_id TEXT NOT NULL
wheel_location TEXT NOT NULL
brake_lining_mm REAL   -- legacy single value; no longer written
outer_pad_mm REAL
inner_pad_mm REAL
outer_tread_mm REAL
center_tread_mm REAL
inner_tread_mm REAL
is_invalid INTEGER DEFAULT 0
created_at INTEGER NOT NULL
updated_at INTEGER NOT NULL
UNIQUE(session_id, wheel_location)
```

**notes** (Phase 36, ad-hoc tech notes)
```sql
id TEXT PRIMARY KEY      -- device UUID; the server upserts by it
session_id TEXT NOT NULL
body TEXT                -- NULL for a photo-only note
created_at INTEGER NOT NULL
updated_at INTEGER NOT NULL
deleted_at INTEGER
synced_at INTEGER        -- set when POST /api/mobile/notes succeeds
sync_error TEXT          -- last failure (HTTP status / error name only)
```

**note_photos** (one photo per note today, `MAX_PHOTOS_PER_NOTE`; the table allows more)
```sql
id TEXT PRIMARY KEY      -- UUID; also the GCS object name
note_id TEXT NOT NULL
local_uri TEXT NOT NULL  -- Paths.document/notes/<photoId>.jpg
gcs_uri TEXT             -- returned by the server after sync
created_at INTEGER NOT NULL
deleted_at INTEGER
```

**vehicle_makes**
```sql
id INTEGER PRIMARY KEY AUTOINCREMENT
name TEXT NOT NULL UNIQUE
```
Pre-seeded with ~50 common makes at DB init.

Indexes: `photos.session_id`, `photos.wheel_location`, `sessions.license_plate`, `notes.session_id`, `note_photos.note_id`

---

## Interfaces

### Screens / Routes

- `/` — SessionsList
- `/about-privacy` — About, support, and privacy notice
- `/create-session` — New Inspection (vehicle identification)
- `/session/[sessionId]` — Vehicle Inspection: the inspection *is* the report. Editable vehicle details, Brakes/Tires wheel grid, brake pad measurements. No finalize step: a pinned **Finish** footer and Back both return Home with no prompt (leaving marks the session complete and syncs)
- `/photo/[photoId]` — PhotoDetail
- `/capture` — Capture flow (expects `sessionId` + `wheelLocation` params; or `sessionId` + `noteId` + `purpose=note` for a note photo)
- `/notes/[sessionId]` — Notes feed for an inspection (opened from the Notes card on the inspection screen): every note oldest first with its photo, text and upload status, and a composer pinned at the bottom to add a note with text, a photo, or both; tap a photo for a full-screen zoomable viewer (`components/PhotoViewer.tsx`)

---

## Tech Stack

- **Framework**: React Native 0.86 via Expo (SDK 57); minimum iOS 16.4 / Android 7.0 — see `docs/DEVICE_SUPPORT.md`
- **Navigation**: Expo Router
- **Language**: TypeScript
- **Styling**: NativeWind (Tailwind for React Native; native camera components use inline styles)
- **Database**: expo-sqlite + Drizzle ORM
- **Camera (Android)**: Custom UVC driver (`uvcProvider`) for external USB borescope
- **Camera (iOS)**: react-native-vision-camera v5 (`visionProvider`, photo output API) — prefers `external` device (iPadOS 17+ UVC), falls back to `back`
- **Media**: expo-file-system (File API) for local image storage
- **API retry**: `exponential-backoff` (wraps fetch; 3 attempts, 5 s max delay)
- **Background sync**: expo-background-task (15 min minimum interval)
- **Location**: expo-location (captured at session creation)
- **Device ID**: react-native-device-info `getUniqueId()`
- **Linting**: ESLint (Expo config)

---

## File Structure

```
app/
  _layout.tsx                  // Root layout; DB init, background task registration
  index.tsx                    // SessionsList
  create-session.tsx           // New Inspection
  capture.tsx                  // Capture flow (sessionId + wheel params)
  session/
    [sessionId].tsx            // Vehicle Inspection (the report)
  photo/
    [photoId].tsx              // PhotoDetail
components/
  LabeledInput.tsx             // The shared input style (white card, label inside)
  SessionListItem.tsx
  UvcCameraView.tsx
  WheelPhotoButton.tsx
db/
  index.ts                     // expo-sqlite open, Drizzle init, runtime migrations
  schema.ts                    // Drizzle table definitions (source of truth)
  queries.ts                   // DB query functions
  types.ts                     // Shared unions: ScoreValue, PhotoStatus, WheelLocation
services/
  api.ts                       // uploadAndScore(), processPhoto()
  camera.ts                    // Provider-selecting camera service (platform → provider)
  camera/
    types.ts                   // CameraProvider interface, shared types
    uvcProvider.tsx            // Android UVC camera implementation
    visionProvider.tsx         // iOS react-native-vision-camera implementation
  photoEvents.ts               // Pub/sub for photo status changes across components
  scoring.ts                   // Score derivation from API classificationMm
  sync.ts                      // Background session sync to /metadata endpoint
  uvcCamera.ts                 // Low-level UVC hardware interface
utils/
  licensePlate.ts              // normalize/search, getVehicleIdentifier()
__tests__/                     // Jest + React Testing Library
docs/
phases/
logs/
```

---

## Background Session Sync

Sessions are synced to a cloud `/metadata` endpoint for analytics. The device SQLite is always source of truth; the cloud DB is a read-only aggregate.

### Design

- **Sync unit**: Full session snapshot (session + photos metadata + wheel measurements). No images — the scoring API already receives them.
- **Eligibility**: Any non-deleted session that is dirty (any timestamp across session/photos/wheel_metadata exceeds `last_synced_at`), skipped while a photo is still uploading. There is no finalize step, so in-progress inspections sync too; `/metadata` upserts by session id.
- **Triggers**: Background task (expo-background-task, 15 min minimum interval), app startup catch-up, and a foreground trigger when the user leaves the inspection screen.
- **Per-session, all-or-nothing**: Each session is an independent POST. Success marks synced; failure retries next cycle.
- **Location**: Device coordinates captured at session creation via `expo-location`, stored with geohash (precision 6, ~1.2km).
- **Device ID**: `react-native-device-info` `getUniqueId()`.

### Sync Flow

```
User leaves the inspection (or startup / background task) → syncAllDirty()
  → getDirtySessions() (cheap SQLite query)
  → if none: return immediately (no network call)
  → for each: buildSyncPayload() → POST /metadata → markSessionSynced()
```

---

## Inspection Notes

Phase 36: techs add ad-hoc notes to an inspection (text and/or one photo) for anything that needs attention outside the brake result.

- **UI**: `components/NotesSection.tsx` on the inspection screen after Additional Information and before Brake Pad Measurements / Tire Information, in both orientations (landscape: top of the right column beside the wheels; Additional Information sits beside Vehicle Information in the top row) is an overview card matching the web dashboard's: up to two of the newest photos, the note count, the latest note and its time (or "No notes yet"), plus a count of failed uploads. Tapping it opens the feed, `app/notes/[sessionId].tsx`: notes oldest first (newest next to the composer), each with an upload badge; unsynced notes can be deleted and failed ones show a **Retry upload** button. The composer at the bottom adds a note with text and/or one photo.
- **Photo**: `/capture?purpose=note` reuses the capture screen without the BrakeWise tool, lasers or scoring. It always opens on the device's back camera. While a borescope is attached (`isBorescopeAttached()` in `services/camera.ts`), a switch button in the bottom bar toggles between the back camera and the borescope. `getNoteCameraProviderType()` maps the choice to a provider: Android uses UVC for the borescope and Vision Camera for the back camera; iOS uses Vision Camera for both, and `PreviewProps.backCameraOnly` skips the external camera. Brake capture always uses the borescope and has no switch.
- **Keyboard**: the feed measures how far the keyboard overlaps the screen (`measureInWindow` against the keyboard event's `screenY`) and pads the screen bottom by that much, so the composer stays above the keyboard. `KeyboardAvoidingView` isn't used, because edge-to-edge Android doesn't resize the window for the keyboard.
- **Sync**: `services/notes.ts` `syncPendingNotes()` runs at the end of every `syncAllDirty()` pass and after a note is saved. Each pending note (unsynced and not failed) is one multipart `POST /api/mobile/notes` to the web dashboard server (see `docs/API_CONTRACT.md`). It is independent of `/metadata`.
- **Backend**: notes land in BigQuery `metadata.inspection_notes` with `source = 'mobile'`, `device_id` and `photo_uris`; photos in GCS under `notes/`. The dashboard's Notes modal shows them with a "Tech app" tag and thumbnails. DDL: `apps/web-dashboard/sql/inspection_notes.sql`.
- **Drafts**: the note id exists before the note is saved so the capture screen can attach the photo. Leaving the feed with an unsaved draft deletes the draft photo; photos left by a killed app are removed at startup (`cleanUpAbandonedNoteDrafts`).

---

## Brake Inspection Result UI

Phase 33 (in progress): the scoring result is drawn client-side on the original photo instead of using the annotated image from the scoring service. Phase 40: the annotated image is never kept or shown anywhere (legal).

- **Data**: per-pad results (`inner_*` / `outer_*`) and `component_coordinates` come from the `/process` metadata header and are stored on `photos` (`component_coordinates` as JSON).
- **Shared layout**: `@brakewise/shared` `buildBrakeAnnotations(readings, customer)` → `layoutBrakeResult(...)` returns markers, leaders, bubbles and details in design units; result bubbles are pinned outside the photo, below it on mobile (`pinTo: "bottom"`) and along its leading edge on web (`pinTo: "leading"`). All geometry, colors and wording live here so web can draw the same thing.
- **Web renderer**: the dashboard's `src/client/components/BrakeInspectionResult.tsx` draws the same layout in `WheelModal`; its data comes from `/api/inspections/:sessionId/wheels/:wheelLocation/brake-result`, which reads the original photo and the scoring metadata JSON from GCS next to the wheel's `output_gcs_url`.
- **Mobile renderer**: `components/BrakeInspectionResult.tsx`, used by `app/photo/[photoId].tsx` for scored photos with part locations.
- **Older photos (Phase 40)**: scored before the per-pad model, so no part locations. Opening one re-runs `/process?save=false` on the original photo (mobile `reanalyzePhoto`; dashboard `server/brakeReanalysis.ts`), caches the outcome (`photos.reanalyzed_at` + per-pad columns; dashboard memory + GCS `brake-results/v1/`), and draws it with "Re-analyzed with the current model". The recorded result is unchanged; with no parts found the original photo shows alone. The result uses the "white surface" style and is drawn on a light gray surface (`BRAKE_RESULT_COLORS.surface`). Tapping / clicking the result opens a full-screen viewer (`layoutBrakeResultViewer`): bubbles keep their size and stay pinned while the photo can be zoomed and panned, with markers and leaders following it.

---

## External APIs

See `docs/API_CONTRACT.md` for the current request/response contract for:

- `POST /process` - photo upload and scoring metadata (the annotated image body is discarded); `save=false` for on-demand re-analysis
- `POST /metadata` - completed session metadata sync
- `POST /api/mobile/notes` - inspection notes with photos (web dashboard server)

Hardware-triggered Android capture uses two UVC frames. The first laser-lit
frame is analyzed locally by the native Kotlin detector and then deleted. If
the detector does not find at least two usable spots and produce a finite
distance, the app keeps the camera open, shows a retake instruction, and does
not create a photo row or upload an image. Once the laser gate passes, the app
receives the tool's lasers-off event and waits for two fresh preview frames;
the second clean frame becomes `localUri` and is the only image sent to `/process`.
The Android UVC capture screen is hardware-button-only so touch capture cannot
bypass this laser quality gate. Non-UVC camera providers retain touch capture.
Its nullable laser result and diagnostic are stored as
`photos.target_distance_mm` / `photos.distance_message`. They are sent to
`/process` as `target_distance_mm` (when finite) and `distance_message`
(always), and both fields are included with each photo in the `/metadata`
session-sync payload.

---

## Configuration

### Environment Variables

```bash
EXPO_PUBLIC_API_BASE_URL=...   # Base URL for /process and /metadata endpoints (Phase 27 T11: currently hardcoded in services/api.ts)
# Camera provider is selected by platform in services/camera.ts: Android=uvc, iOS=vision
```

---

## MVP Success Criteria

- Technician can create a session.
- Capture multiple photos rapidly.
- Continue working while uploads occur.
- See scores appear asynchronously.
- Retry failures.
- Review photos per session.

---

## What This Is NOT

- User authentication or accounts
- Offline scoring
- Cross-device sync
- VIN decoding/validation
- Photo editing
- Multi-step scoring pipelines
- Settings/configuration UI
- Background uploads (beyond in-app foreground worker)
