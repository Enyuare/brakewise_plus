# Phase 14: Final Testing & Cleanup

**Goal:** Fix edge case bugs discovered during demo testing and validate end-to-end MVP stability.

**Log:** `logs/14-final-testing-cleanup.md`

---

## Tasks

### Bug Fixes from Demo Testing

#### 1. Retake Photo intermittent failure (UVC camera)
- [x] Investigate retake photo flow from `app/photo/[photoId].tsx`
- [x] Issue: Sometimes fails when using UVC camera, error not reproducible
- [x] Check `router.back()` then `router.push()` sequence - may have race condition
- [x] Fix: Changed to `router.replace()` for atomic navigation

#### 2. WheelPhotoButton text hidden by Complete Inspection button
- [x] Issue: Bottom wheel button text sometimes hidden, seems layout-dependent on reload
- [x] May only occur when photo status is "failed" (no colored border like scored photos)
- [x] Fix: Use consistent `border-4` for all statuses (gray-700 for failed, brand-border for uploading)
- [x] Fix: Reduced WheelPhotoButton from w-44 h-44 to w-40 h-40 (container stays w-44)
- [x] Fix: Increased car diagram negative margin from -my-4 to -my-8
- [x] Fix: Added mb-2 to progress box

#### 3. Camera permission request hangs capture workflow
- [x] Issue: After initial permission request on new install, capture screen hangs
- [x] Workaround: Cancel and re-click wheel button
- [x] Fix: Added 500ms delay after permission grant before re-checking camera status

### Final Testing & Cleanup
- [x] Test full flow end-to-end on Android device
- [x] Fix all demo bugs
- [x] Verify layout works across all states

---

## Files to Investigate/Modify

- `app/photo/[photoId].tsx` - retake photo navigation (bug #1)
- `components/WheelPhotoButton.tsx` - add failed status border (bug #2)
- `app/session/[sessionId].tsx` - review layout spacing (bug #2)
- `app/capture.tsx` or camera provider - permission handling (bug #3)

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

Manual Testing Checklist:
- [ ] Fresh install: grant camera permission, verify capture works immediately
- [ ] Retake photo from photo detail screen (both Vision and UVC cameras)
- [ ] Failed photo displays with distinct border, text not hidden
- [ ] Complete full session: create → capture all 4 wheels → complete inspection
- [ ] Inspection report shows accurate summary
- [ ] Save Report returns to sessions list
- [ ] Start New Inspection opens create session
- [ ] Full flow completes within 5 minutes

---

## Commit

```
fix: edge case bugs from demo testing
```

---

## Notes

Reference `docs/ARCHITECTURE.md` for:
- Success criteria
- UX guidelines

Edge cases discovered during live demo - prioritize stability fixes.
