# Phase 20: API JSON Request Body

**Goal:** Extend the `POST /process` API call in `services/api.ts` to include a JSON-serialized metadata field in the multipart form body containing all available session and photo data from the DB.

**Log:** `logs/20-api-json-body.md`

---

## Background

The current `uploadAndScore` call sends only a file and two query params (`license`, `wheel`). The backend needs richer context — session and photo row data — to support future features (audit logging, metadata-based routing, etc.). Since the request must remain `multipart/form-data` to carry the image file, the JSON is appended as an additional form field rather than a separate body.

The query params (`license`, `wheel`) are intentionally kept as-is. The JSON field will duplicate that data; this is desired.

---

## Request Shape

No changes to the URL or query params:

```
POST /process?license=<plate>&wheel=<location>
Content-Type: multipart/form-data
```

New form field appended alongside the existing `file` field:

| Field | Type | Description |
|-------|------|-------------|
| `file` | binary | JPEG image (unchanged) |
| `metadata` | string (JSON) | Serialized session + photo DB data (see below) |

### `metadata` JSON Structure

```jsonc
{
  "session": {
    "id": "uuid",
    "licensePlate": "ABC123",
    "createdAt": 1700000000,
    "updatedAt": 1700000001
  },
  "photo": {
    "id": "uuid",
    "sessionId": "uuid",
    "wheelLocation": "driver_front",
    "status": "uploading",
    "score": null,
    "reason": null,
    "error": null,
    "retakeAttempts": 0,
    "createdAt": 1700000000
  }
}
```

Fields excluded: `localUri`, `processedUri` (local device paths, not meaningful to server), `deletedAt` (soft-delete internals).

---

## Tasks

### Task 1: Update `uploadAndScore` signature

In `services/api.ts`, extend the `UploadMetadata` interface (or add a new parameter) to carry the full DB `Session` and `Photo` objects alongside the existing fields.

Preferred approach: add optional `session` and `photo` properties to `UploadMetadata`:

```ts
import type { Session, Photo } from "../db/schema";

export interface UploadMetadata {
  photoId: string;
  sessionId: string;
  licensePlate: string;
  wheelLocation: string;
  timestamp: number;
  session: Session;
  photo: Photo;
}
```

### Task 2: Build and append JSON metadata field

Inside `uploadAndScore`, after the `file` field is appended, build and append the `metadata` field:

```ts
const metadataPayload = {
  session: {
    id: metadata.session.id,
    licensePlate: metadata.session.licensePlate,
    createdAt: metadata.session.createdAt,
    updatedAt: metadata.session.updatedAt,
  },
  photo: {
    id: metadata.photo.id,
    sessionId: metadata.photo.sessionId,
    wheelLocation: metadata.photo.wheelLocation,
    status: metadata.photo.status,
    score: metadata.photo.score,
    reason: metadata.photo.reason,
    error: metadata.photo.error,
    retakeAttempts: metadata.photo.retakeAttempts,
    createdAt: metadata.photo.createdAt,
  },
};
formData.append("metadata", JSON.stringify(metadataPayload));
```

### Task 3: Pass full objects from `processPhoto`

In `processPhoto`, update the `uploadAndScore` call to include the full `session` and `photo` objects:

```ts
const result = await uploadAndScore(photo.localUri, {
  photoId: photo.id,
  sessionId: photo.sessionId,
  licensePlate: session.licensePlate,
  wheelLocation: photo.wheelLocation,
  timestamp: photo.createdAt,
  session,
  photo,
});
```

### Task 4: Tests

Add/update tests in `__tests__/`:

- `api.test.ts` — verify that `FormData.append` is called with `"metadata"` and a valid JSON string containing `session` and `photo` fields
- Confirm `license` and `wheel` query params are still present in the URL (unchanged)

---

## Files Modified

| File | Change |
|------|--------|
| `services/api.ts` | Extend `UploadMetadata`, build JSON payload, append `metadata` form field |
| `__tests__/api.test.ts` | Add test for metadata form field presence and structure |

---

## Verification

```bash
npm test
npm run lint
```

Manual (with backend logs or Charles Proxy):
- Capture a photo and confirm the `POST /process` request body includes a `metadata` field
- Parse the `metadata` field and verify `session.licensePlate` and `photo.wheelLocation` match the inspection

---

## Commit

```
feat: include full session and photo DB data as JSON metadata field in API upload request
```
