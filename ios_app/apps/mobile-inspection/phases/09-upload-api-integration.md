# Phase 09: Upload & API Integration

**Goal:** Simplify photo capture flow and implement fire-and-forget upload with scoring API.

**Log:** `logs/09-upload-api-integration.md`

---

## Background

The original queue worker design assumed photos could pile up faster than uploads. In practice, the technician workflow (capture photo → walk to next wheel → capture) provides natural 30+ second gaps between photos. A full FIFO queue worker is unnecessary complexity.

**New approach:** Fire-and-forget upload immediately after capture, with manual retry for failures.

---

## Tasks

### Camera UX Fix
- [ ] Remove media library save prompt in `visionProvider.tsx`
  - The "Allow ATI Inspections to modify this photo?" prompt is unnecessary
  - Photos are already saved to app's document directory
  - Media library save should be silent or removed entirely

### Simplify Photo States
- [ ] Update `db/types.ts`: Remove `queued` status
  - New states: `uploading` | `scored` | `failed`
  - Remove `QueuedPhoto` type
- [ ] Update `db/schema.ts` if needed
- [ ] Update any code referencing `queued` status

### API Service
- [ ] Implement `services/api.ts`:
  - `uploadAndScore(photo, session)` function
  - `multipart/form-data` upload to `/process` endpoint
  - Parse success response: `{ score, reason }`
  - Parse error response: HTTP 400 with error message
- [ ] Add `EXPO_PUBLIC_API_BASE_URL` to environment config

### Fire-and-Forget Upload
- [ ] After photo capture (in capture flow), immediately:
  - Insert photo with `status: "uploading"`
  - Call `uploadAndScore()` async (don't await navigation)
  - On success: update to `scored` with score/reason
  - On failure: update to `failed` with error message

### Manual Retry
- [ ] Wire retry button in `PhotoDetail` for failed photos
  - Set status to `uploading`
  - Call `uploadAndScore()` again

### Tests
- [ ] API request/response handling
- [ ] Status transitions: uploading → scored, uploading → failed
- [ ] Retry flow

---

## Verification

```bash
npm test
npm run lint

# Build and install
npx expo prebuild --clean
cd android && ./gradlew assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```

Manual:
- Capture photo → no "modify photo" prompt appears
- Photo status shows "Uploading" immediately after capture
- Status updates to "Scored" or "Failed" when API responds
- Retry button works for failed photos

---

## Commit

```
feat: fire-and-forget upload with scoring api
```

---

## Notes

Reference `docs/ARCHITECTURE.md` for:
- API contract (`POST /process`)
- Photo data model
- Environment configuration
