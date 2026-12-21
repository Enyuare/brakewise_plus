# API Contract

This document describes the mobile app API contract as implemented by the
Inspection Bay Brakes app.

## Common Values

Timestamps are Unix epoch milliseconds.

Wheel locations:

```json
[
  "driver_front",
  "passenger_front",
  "driver_rear",
  "passenger_rear"
]
```

Photo statuses sent in metadata sync:

```json
[
  "uploading",
  "scored",
  "failed",
  "unavailable",
  "retake",
  "unprocessable"
]
```

Score values:

```json
{
  "1": "REPLACE",
  "2": "CHECK",
  "3": "PASS",
  "-1": "Could not score; retake or unprocessable"
}
```

The mobile app derives the display score from `classification_mm`:

```json
{
  "< 4": 1,
  "4 to 7": 2,
  "> 7": 3,
  "missing_or_invalid": -1
}
```

## POST /process

Uploads one brake inspection photo for automated scoring.

### Request

This endpoint is multipart form data, not a pure JSON body.

```http
POST /process?license={vehicle_identifier}&wheel={wheel_location}&target_distance_mm={distance}&distance_message={diagnostic}
Content-Type: multipart/form-data
```

Query parameters:

```json
{
  "license": "ABC123",
  "wheel": "driver_front",
  "target_distance_mm": 72.5,
  "distance_message": "Measured 72.5 mm; frame=1280x720, candidates=2"
}
```

`license` is a legacy parameter name. The app sends the real license plate when
one exists. If the session has no real plate, the app sends the session
identifier instead. The app does not send the legacy placeholder `"UNKNOWN"`.

`target_distance_mm` is an optional/nullable floating-point value measured from
the temporary laser frame. The app omits the query parameter when native laser
analysis does not produce a valid finite distance; the backend must treat an
omitted value as `null`.

`distance_message` is always present for new captures. It is a short diagnostic
describing whether laser analysis was attempted, the detected spot geometry,
the calibration source, and any rejection reason. It is capped at 500
characters. Hardware captures that do not detect two usable laser spots and a
finite distance are rejected locally before `/process` is called; the user must
retake the photo.

Form fields:

```json
{
  "file": {
    "type": "image/jpeg",
    "name": "{photo_id}.jpg",
    "content": "<binary jpeg image>"
  }
}
```

Example:

```http
POST /process?license=ABC123&wheel=driver_front&target_distance_mm=72.5&distance_message=Measured%2072.5%20mm%3B%20candidates%3D2
```

### Success Response

The response body is the scoring service's annotated JPEG image. The apps never
read, keep or show it (Phase 40: legal); they cancel the body once the
`metadata` header is read. The app draws its own result on the original photo
from the header (Phase 33).

```http
HTTP/1.1 200 OK
Content-Type: image/jpeg
metadata: {"classification":2,"classification_text":"CHECK","classification_mm":5.5,"confidence":0.91,"output_gcs_url":"gs://bucket/path/image_processed.jpg"}
```

The `metadata` response header is a JSON string:

```json
{
  "classification": 2,
  "classification_text": "CHECK",
  "classification_mm": 5.5,
  "confidence": 0.91,
  "output_gcs_url": "gs://bucket/path/image_processed.jpg"
}
```

Fields:

```json
{
  "classification": "number or numeric string; raw model classification",
  "classification_text": "string or null; raw model label",
  "classification_mm": "number or numeric string; brake measurement in mm",
  "confidence": "number or numeric string; model confidence",
  "output_gcs_url": "string or null; location of processed image"
}
```

Per-pad fields used for the result UI (absent before the per-pad model):
`inner_classification`, `inner_classification_mm`, `inner_confidence`,
`inner_classification_text`, `inner_cut_off`, the same five `outer_*` fields,
and `component_coordinates` (`{inner_pad, outer_pad, rotor_1, rotor_2,
inner_plate, outer_plate}`, each `[x, y]` in the uploaded photo's pixels or
null). An invalid header is reported as "Invalid metadata header" without its
contents (it carries the plate inside the GCS URLs).

### Error Response

Preferred error body:

```http
HTTP/1.1 400 Bad Request
Content-Type: application/json
```

```json
{
  "error": "Unable to process image"
}
```

Any non-2xx response is treated as service unavailable by the app. If the
response body does not contain JSON with an `error` field, the app falls back to
the HTTP status text.

### App Behavior

The app retries the upload up to 3 attempts with exponential backoff.

After a successful `/process` response:

```json
{
  "classification_mm": 3.5,
  "derived_score": 1,
  "status": "scored",
  "display": "REPLACE"
}
```

If `classification_mm` is missing or invalid, the app marks the photo as
`retake`. After 2 retake attempts for the same session wheel, the app marks it
as `unprocessable`.

### Re-analysis on demand (Phase 40)

Photos scored before the per-pad model have no part locations. When one is
opened (mobile photo screen; web wheel detail, from the dashboard server), the
photo is sent again for display only:

```http
POST /process?save=false&wheel=driver_front
Content-Type: multipart/form-data
```

- `save=false`: the scoring service stores nothing.
- No `license`, `target_distance_mm` or `distance_message`. The file part is
  named `<photoId>.jpg` (mobile) or `photo.jpg` (dashboard), never the
  plate-based local file name.
- Only the `metadata` header's per-pad fields are used; the body is cancelled.
- The result is cached (mobile `photos.reanalyzed_at` + per-pad columns;
  dashboard `brake-results/v1/<hash>.json`), shown with "Re-analyzed with the
  current model", and never replaces the recorded result or reaches
  `/metadata`.
- Mobile retries once on network errors, 5xx or 429 (not on a 90 s timeout).

## POST /metadata

Uploads a completed inspection session snapshot for reporting and analytics.
The device SQLite database remains the source of truth. Images are not included
in this request because `/process` already receives each image.

### Request

```http
POST /metadata
Content-Type: application/json
```

```json
{
  "device_id": "device-unique-id",
  "synced_at": 1716400000000,
  "session": {
    "id": "session-uuid",
    "license_plate": "ABC123",
    "identifier": "UNIT-42",
    "vin": "1HGCM82633A004352",
    "make": "Ford",
    "model": "F-150",
    "mileage": 72500,
    "failure_reason": "Steel wheels blocking caliper",
    "failure_notes": "Wheel lock prevented access.",
    "failure_wheels": ["driver_rear", "passenger_rear"],
    "created_at": 1716399000000,
    "updated_at": 1716399900000,
    "latitude": 40.7128,
    "longitude": -74.006,
    "geo_hash": "dr5reg",
    "wheel_lock_key_location": "Trunk",
    "vehicle_location": "Spot 4",
    "tire_make": "Michelin",
    "tire_model": "Defender",
    "tire_year": 2020,
    "tire_size": "225/45R17",
    "deleted_at": null
  },
  "photos": [
    {
      "id": "photo-uuid",
      "wheel_location": "driver_front",
      "status": "scored",
      "score": 2,
      "reason": "Brakes may need replacement; manual check recommended",
      "classification": 2,
      "classification_text": "CHECK",
      "classification_mm": 5.5,
      "confidence": 0.91,
      "target_distance_mm": 72.5,
      "distance_message": "Measured 72.5 mm; frame=1280x720, candidates=2",
      "retake_attempts": 0,
      "output_gcs_url": "gs://bucket/path/image_processed.jpg",
      "created_at": 1716399300000,
      "deleted_at": null
    }
  ],
  "wheel_metadata": [
    {
      "wheel_location": "driver_front",
      "brake_lining_mm": null,
      "outer_pad_mm": 6.5,
      "inner_pad_mm": 4.0,
      "outer_tread_mm": 6.35,
      "center_tread_mm": 5.56,
      "inner_tread_mm": 4.76,
      "is_invalid": false,
      "created_at": 1716399800000,
      "updated_at": 1716399900000
    }
  ]
}
```

Nullable fields may be sent as `null`:

```json
{
  "license_plate": null,
  "identifier": null,
  "vin": null,
  "make": null,
  "model": null,
  "mileage": null,
  "failure_reason": null,
  "failure_notes": null,
  "latitude": null,
  "longitude": null,
  "geo_hash": null,
  "wheel_lock_key_location": null,
  "vehicle_location": null,
  "tire_make": null,
  "tire_model": null,
  "tire_year": null,
  "tire_size": null,
  "score": null,
  "reason": null,
  "classification": null,
  "classification_text": null,
  "classification_mm": null,
  "confidence": null,
  "target_distance_mm": null,
  "output_gcs_url": null,
  "brake_lining_mm": null,
  "outer_pad_mm": null,
  "inner_pad_mm": null
}
```

`distance_message` is non-null and is included for every photo. It records the
laser-analysis result, failure reason, or why distance analysis was not attempted.
`retake_attempts` is the number of earlier captures for the same session and
wheel; older locally stored rows are inferred from capture order during sync.

Boolean fields such as `is_invalid` should be sent as `true` or `false`.

When present, `failure_reason` is one of:

```json
[
  "Steel wheels blocking caliper",
  "Wheel spokes blocking caliper",
  "BrakeWise is unable to fit",
  "Drum brakes",
  "No viewing window",
  "Other"
]
```

Values are sent exactly as the app shows them. Before 2026-12-07 the list was
lowercase (`"access blocked at rim (steelies)"`, `"access blocked at rim (not
steelies)"`, `"access blocked inside rim"`, `"no viewing window (drum
brakes)"`, `"no viewing window (not drum brakes)"`, `"other"`); older reports
keep those values. `failure_wheels` (Phase 35) lists the wheels
the issue affects, as `wheel_location` values; it is `[]` when none are chosen.

`failure_notes` is optional free-form technician text. Both failure fields are
sent as `null` when no failure report was entered.

`outer_pad_mm` and `inner_pad_mm` (Phase 35) are the measured outer and inner
brake pad thickness for that wheel, in mm (0–20, one decimal place), matching
the web dashboard's Outer / Inner pad measurements. `brake_lining_mm` is the
legacy single per-wheel value: the app no longer writes it, but older
inspections may still carry one.

`wheel_lock_key_location` and `vehicle_location` (added in Phase 35) are
optional free-form technician text, e.g. `"Trunk"` and `"Spot 4"`.

`tire_make`, `tire_model` and `tire_size` (Phase 35) are optional free-form
text, entered once per inspection in Tires mode; `tire_size` is uppercased
(e.g. `"225/45R17"`). `tire_year` is an optional 4-digit integer.

The app has no finalize step, so a session may be posted while the inspection
is still in progress and posted again as it changes. The endpoint must upsert
by `session.id`.

A completed failure report may contain no photos. In that case, the app still
posts the session and sends `"photos": []` so the failure is not lost.

### Success Response

The app only requires any 2xx response. The response body is currently ignored.

Recommended response:

```http
HTTP/1.1 200 OK
Content-Type: application/json
```

```json
{
  "success": true
}
```

### Error Response

Any non-2xx response is treated as a sync failure. The app will retry the
session on a future sync cycle.

Recommended response:

```http
HTTP/1.1 400 Bad Request
Content-Type: application/json
```

```json
{
  "error": "Invalid metadata payload"
}
```

## POST /api/mobile/notes

Ad-hoc inspection notes (Phase 36). Unlike `/process` and `/metadata`, this
goes to the **web dashboard server** (`EXPO_PUBLIC_APP_API_BASE_URL`), which
stores the note in BigQuery `metadata.inspection_notes` (the same table as
dashboard notes, `source = 'mobile'`) and its photo, unscored, in GCS at
`gs://<NOTES_BUCKET>/notes/<session_id>/<note_id>/<photo_id>.jpg`.

### Request

```http
POST /api/mobile/notes
Content-Type: multipart/form-data
```

| Part | Required | Value |
|------|----------|-------|
| `noteId` | yes | Device-generated UUID. The server upserts by it, so retries are safe. |
| `sessionId` | yes | Inspection session UUID (`sessions.id`). |
| `deviceId` | yes | `DeviceInfo.getUniqueId()`; must be a registered device. |
| `createdAt` | yes | ISO-8601 time the note was saved on the device. |
| `note` | no* | Note text, 1–4000 characters after trimming. |
| `photo` | no* | JPEG file named `<photoId>.jpg` (UUID). At most 1 per note today, ≤ 10 MB; repeat the part for more photos once the limit is raised. |

\* At least one of `note` or `photo` is required.

### Success Response

`201 Created`

```json
{
  "noteId": "11111111-1111-4111-8111-111111111111",
  "photos": [
    {
      "photoId": "33333333-3333-4333-8333-333333333333",
      "gcsUri": "gs://ati-brake-inspection-data/notes/<session_id>/<note_id>/<photo_id>.jpg"
    }
  ]
}
```

A retry of a note the server already stored returns `201` with the same body
and does not change the stored row (a dashboard edit is never overwritten).

### Error Response

Plain-text body. `400` invalid fields or photo, `403` unknown device, `413`
photo or request too large. Within one upload the app retries network errors, `5xx`
and `429` (3 attempts with backoff). If that still fails, the note is marked
failed and is not sent again until the tech taps **Retry upload** on it.

## Authentication

No authentication is currently sent by the mobile app for these endpoints.
`/api/mobile/notes` only checks that `deviceId` is a registered device.
