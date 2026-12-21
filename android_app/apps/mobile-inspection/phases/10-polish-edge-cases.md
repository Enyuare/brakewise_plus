# Phase 10: UX Polish

**Goal:** Improve UI layout, navigation, and scoring display for production use.

**Log:** `logs/10-polish-edge-cases.md`

---

## Tasks

### Layout & Sizing
- [ ] Increase wheel button size by 30-40% in `[sessionId].tsx` and `WheelPhotoButton.tsx`
- [ ] Reduce car icon size by 10-20% in `[sessionId].tsx`
- [ ] Update color scheme to be more user-friendly

### Navigation Fixes
- [ ] Fix back button bug: after capture/photo view, back button requires 3+ clicks
  - Audit navigation stack in `capture.tsx` and `[sessionId].tsx`
  - Ensure `router.replace()` vs `router.push()` used correctly

### New Features
- [ ] Add "Complete Inspection" button to `[sessionId].tsx`
  - Positioned at bottom of screen
  - Navigates to new completion/summary screen
- [ ] Convert `create-session.tsx` to modal overlay
  - User should still see header behind modal
- [ ] Add instruction text to capture screen
  - Between camera feed and capture button
  - Text: "Walk to {wheel_location} and take a photo of the brake"

### Scoring Display Changes
- [ ] Replace score numbers with action labels:
  - Score 3 → "PASS" (green)
  - Score 2 → "CHECK" (yellow)  
  - Score 1 → "REPLACE" (red)
- [ ] Update `[photoId].tsx`: Remove numeric score, show PASS/CHECK/REPLACE
- [ ] Update `WheelPhotoButton.tsx`: Remove "SCORED" text, show PASS/CHECK/REPLACE

---

## Files to Modify

- `app/session/[sessionId].tsx` - wheel sizing, car icon, complete button
- `app/capture.tsx` - instruction text
- `app/photo/[photoId].tsx` - scoring display
- `app/create-session.tsx` - convert to modal
- `components/WheelPhotoButton.tsx` - sizing, scoring display
- `tailwind.config.js` - color scheme updates (if needed)
- New: `app/complete.tsx` or `app/session/[sessionId]/complete.tsx` - completion screen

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
- Wheel buttons are larger and car icon is smaller
- Back navigation works correctly (single tap returns to previous screen)
- "Complete Inspection" button visible and navigates correctly
- Create session appears as modal with header visible
- Capture screen shows wheel location instruction
- Scored photos show PASS/CHECK/REPLACE instead of numeric scores

---

## Commit

```
feat: ux polish - sizing, navigation, scoring labels
```
