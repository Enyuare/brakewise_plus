# Phase 25: Image Display Fixes

## Goal

Original phase scope covered three image display problems. As of 2026-04-08, Tasks 1 and 2 are complete. The remaining work in this phase is Tasks 3 and 4:

1. **Session screen** — wheel photo thumbnails crop/cut off the right side of photos (`contentFit="cover"` in `WheelPhotoButton`)
2. **Photo detail screen** — same cropping issue when viewing a single photo
3. **Capture screen** — camera preview is skewed because the USB camera produces 1280×704 landscape frames shown in a portrait container; fix by rotating the preview and saved image 90° in native code, then updating the capture UI for landscape use

---

## Background

The Vividia USB borescope camera outputs frames at 1280×704 (landscape). The phone is held in portrait. This causes:

- **Session/Photo screens**: Images shown with `contentFit="cover"` (or insufficient height) clip the right side of landscape photos that are wider than their containers.
- **Capture screen**: The live preview stretches a landscape feed into a portrait `flex-1` container, skewing the image. The fix is to rotate the native camera 90° so the user holds the phone landscape (maximizing real estate), then display the preview at its natural width without distortion.

---

## Tasks

### Task 1 — Fix session screen photo thumbnails

**Status:** Complete

**File:** `components/WheelPhotoButton.tsx`

**Problem:** The `Image` inside `WheelPhotoButton` uses `contentFit="cover"`, which fills the square container and crops the sides of landscape photos.

**Fix:**
- Update thumbnail image fit so the full photo is visible inside the square container
- The container aspect ratio (square) will show letterbox bars on top/bottom — this is acceptable and correct

**Test:** Build and install APK. On session screen, photos should show the full brake image, not cropped.

---

### Task 2 — Fix photo detail screen

**Status:** Complete

**File:** `app/photo/[photoId].tsx`

**Problem:** The `Image` uses `contentFit="contain"` already, but is constrained to a fixed `height: 256`. For landscape photos this is fine, but the processed image (annotated by the API) may have different dimensions and still clips visually due to fixed height and container constraints.

**Fix:**
- Remove the fixed `height: 256` and instead derive height dynamically from image aspect ratio using `onLoad` to get dimensions, then set `height = containerWidth / aspectRatio`
- Keep `contentFit="contain"` (already correct)
- If dynamic sizing is complex, use `aspectRatio: 16/9` as a reasonable default since all captured photos target 16:9

**Test:** Build and install APK. Photo detail screen should show full image at natural aspect ratio.

---

### Task 3 — Rotate camera output 90° in native UVC plugin

**Status:** Cancelled

**File:** `plugins/with-usb-camera.js` (inside `generateUvcCameraView()`)

**Problem:** The camera produces NV21 frames at 1280×704 (landscape). The JPEG is saved as-is, producing a landscape image that requires the phone to be in landscape to view correctly. Currently the preview `AspectRatioSurfaceView` is also in landscape orientation inside a portrait container, causing the skewed appearance.

**Fix — saved image rotation:**
- In `onPreviewData`, after compressing the NV21 to JPEG, use Android `Matrix` + `BitmapFactory` to decode the JPEG, rotate it 90°, and re-encode it before writing to disk
- This produces a 704×1280 portrait JPEG — correct orientation for landscape phone viewing
- Update `lastCaptureWidth` / `lastCaptureHeight` to reflect the rotated dimensions (swap width/height)

**Fix — live preview rotation:**
- After `addView(surfaceView)` in `setupView()`, set `surfaceView.rotation = 90f` and update layout params so the rotated surface fills the container correctly
- Alternatively, wrap `surfaceView` in a container that handles the rotation and sizing

**Note:** The rotation direction (90° CW vs CCW) should be confirmed on device. Plan for 90° clockwise (camera points left, user holds phone landscape with top to the right).

**Test:** Build and install APK. On capture screen, the live preview should show the brake image upright when the phone is held in landscape orientation. The saved photo should also be upright.

---

### Task 4 — Update capture screen layout for landscape use

**Status:** Cancelled

**File:** `app/capture.tsx`

**Problem:** After task 3, the preview is a portrait-sized image (704×1280) shown in a landscape phone. The current UI has Cancel on left and the capture button floated to the right — this needs to be centered for landscape use. Also the preview should fill the width of the container (not stretch to fill height).

**Fix:**
- In the camera preview container (`<View className="flex-1">`), constrain the `PreviewComponent` to fill width but use natural aspect ratio (704/1280 ≈ 0.55) — use `aspectRatio` style or `resizeMode` at the surface level if supported
- In the capture controls bar, change `justify-between` to `justify-center` (or `justify-around`) so the capture button is centered; move Cancel to be a floating overlay or below the button
- The instruction text and controls bar layout should still work on both small and normal screen sizes

**Test:** Build and install APK. With phone in landscape: preview shows upright brake image filling the screen width; capture button is centered and easy to tap with one hand.

---

## Verification Checklist

After all tasks:

```bash
npm test
npm run lint
npx expo prebuild --clean
cd android && ./gradlew assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```

- [x] Session screen: wheel thumbnails show full image (no right-side clipping)
- [x] Photo detail: image shows at natural aspect ratio
- [c] Capture screen (landscape): live preview is upright and fills screen width
- [c] Capture screen: capture button is centered
- [c] Saved photo (viewed in session/photo screens): upright orientation

---

## Order of Implementation

Tasks 1 and 2 are complete.  
Tasks 3 and 4 require a native rebuild (`expo prebuild + gradlew assembleRelease`).

Implement and test the remaining work in order: 3 → 4.
