# Phase 09: Upload & API Integration - Log

## Summary

Simplified photo capture flow and implemented fire-and-forget upload with scoring API.

## Changes

### Camera UX Fix
- **`services/camera/visionProvider.tsx`**: Removed `expo-media-library` integration entirely
  - No more "Allow ATI Inspections to modify this photo?" prompt
  - Photos saved only to app's document directory
  - `savePhoto()` is now synchronous
  - `requestPermissions()` only requests camera permission
  - `getStatus()` no longer checks media library permissions

### Simplified Photo States
- **`db/types.ts`**: Removed `QueuedPhoto` interface and `queued` status
  - Photo union now: `UploadingPhoto | ScoredPhoto | FailedPhoto`
  - State machine: `uploading → scored | failed`

- **`db/schema.ts`**: Updated status comment

- **`db/queries.ts`**: Removed `getNextQueuedPhoto()`, renamed section to "Status Helpers"

- **`store/photos.ts`**: 
  - Removed `queued` case from switch
  - Removed queue-related functions (`hasPendingPhotos`, `getNextPendingPhoto`)
  - `createPhoto()` now starts with `status: "uploading"`

- **UI Components**: Removed `queued` from STATUS_COLORS in:
  - `components/PhotoListItem.tsx`
  - `components/WheelPhotoButton.tsx`
  - `app/photo/[photoId].tsx`

- **`tailwind.config.js`**: Removed `status-queued` color

- **`docs/ARCHITECTURE.md`**: Updated to reflect fire-and-forget model, removed queue worker references

- Deleted `queue/` directory (unused stubs)

### API Service (implemented by user)
- **`services/api.ts`**: 
  - `uploadAndScore()` - multipart/form-data upload to `/process` endpoint
  - `processPhoto()` - full lifecycle: upload, parse response, update DB
  - Exponential backoff retry (3 attempts via `exponential-backoff` package)
  - Parses `metadata` header containing JSON with `classification` field

### Real-time Status Updates
- **`services/photoEvents.ts`** (new): Simple event emitter for photo status changes
  - `onPhotoStatusChange(listener)` - subscribe to changes
  - `emitPhotoStatusChange(photoId)` - emit when status changes

- **`app/session/[sessionId].tsx`**: 
  - Subscribes to photo events
  - Auto-reloads photos when any status changes

- **`app/photo/[photoId].tsx`**: 
  - Subscribes to photo events for current photo
  - Implements retry button with loading state
  - Auto-updates when status changes

### Capture Flow
- **`app/capture.tsx`**: Photos created with `status: "uploading"`, calls `processPhoto()` fire-and-forget

## Testing

- `npm test` - 2/2 passing
- `npm run lint` - clean
- Manual testing on device confirmed:
  - Photo capture → immediate "UPLOADING" status
  - Status auto-updates to "SCORED" or "FAILED"
  - Retry button works for failed photos

## Commit

```
feat: fire-and-forget upload with scoring api
```
