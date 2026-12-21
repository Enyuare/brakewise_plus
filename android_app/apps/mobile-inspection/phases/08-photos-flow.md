# Phase 08: Wire Up Photos Flow

**Goal:** Connect SessionDetail and PhotoDetail screens to the database, display actual captured photos.

**Log:** `logs/08-photos-flow.md`

---

## Tasks

### SessionDetail (`app/session/[sessionId].tsx`)

- [ ] Remove all stub photo data - photos should only come from database
- [ ] Load session from database by ID
- [ ] Load photos for session from database, grouped by wheel location
- [ ] Update `WheelPhotoButton` to display the actual captured photo image (not camera icon/emoji)
- [ ] Four wheel capture buttons, one per wheel position (DF, PF, DR, PR)
- [ ] Tapping a wheel with no photo navigates to capture flow
- [ ] Tapping a wheel with a photo navigates to PhotoDetail

### PhotoDetail (`app/photo/[photoId].tsx`)

- [ ] Remove all stub photo data - load from database
- [ ] Display the actual photo image (not placeholder)
- [ ] Show photo status, score, reason, error as appropriate
- [ ] Add "Retake Photo" button that navigates to capture flow (same as pressing WheelButton from SessionDetail)
  - Pass `sessionId` and `wheelLocation` params to `/capture`
  - This allows user to replace a photo for a wheel position
- [ ] Retry button for failed uploads

### General

- [ ] Add loading and error states to both screens
- [ ] Implement photo count badge on SessionListItem
- [ ] Connect camera capture to create database records with wheel position
- [ ] **Tests**: Photo creation and retrieval

---

## Verification

```bash
# Run tests
npm test

# Run lint
npm run lint

# Build and install
npx expo prebuild --clean
cd android && ./gradlew assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```

Manual:
- Create a session, tap a wheel button to capture a photo
- Confirm photo appears in the wheel button (actual image, not icon)
- Tap the wheel button again to open PhotoDetail
- Confirm PhotoDetail shows the actual photo image
- Tap "Retake Photo" to capture a new photo for that wheel
- Confirm the new photo replaces the old one
- Reload app and confirm photos persist

---

## Commit

```
feat: wire photo flows to db
```

---

## Notes

Reference `docs/ARCHITECTURE.md` for:
- Photo model and state machine
- Wheel locations: `driver_front`, `passenger_front`, `driver_rear`, `passenger_rear`
