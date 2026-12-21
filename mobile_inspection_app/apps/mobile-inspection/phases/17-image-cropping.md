# Phase 17: Image Cropping

**Goal:** Crop captured images to 16:9 aspect ratio with optional right-side cropping to remove camera obstructions.

**Log:** `logs/17-image-cropping.md`

---

## Background

The Vividia borescope camera may have physical obstructions (plastic housing) visible in the frame. Additionally, standardizing the aspect ratio to 16:9 ensures consistent image dimensions for the scoring API.

---

## Tasks

### 1. Add Image Manipulation Dependency

- [x] Install `expo-image-manipulator` package

**Command:**
```bash
npx expo install expo-image-manipulator
```

### 2. Implement Cropping in Capture Screen

- [x] Add `cropTo16x9()` function to crop images after capture
- [x] Use known UVC resolution (1280x704) as fallback dimensions
- [x] Apply cropping before saving to database
- [x] Configurable right-side crop percentage (currently 0%)

**Files:**
- `app/capture.tsx`

---

## Implementation Details

### Cropping Logic

```typescript
// Configurable constants
const TARGET_ASPECT_RATIO = 16 / 9;
const RIGHT_CROP_PERCENT = 0.0; // Set to 0.1 for 10% right crop
const UVC_SIDE_CAMERA_WIDTH = 1280;
const UVC_SIDE_CAMERA_HEIGHT = 704;
```

The `cropTo16x9()` function:
1. Removes `RIGHT_CROP_PERCENT` from the right side (to exclude camera plastic)
2. Calculates target height for 16:9 aspect ratio
3. Centers the crop vertically
4. Uses `expo-image-manipulator` to perform the crop

### Dimension Resolution

Image dimensions are obtained in order of preference:
1. From `PhotoResult.width/height` (if camera provides them)
2. From known UVC side camera resolution (1280x704)

---

## Configuration

To adjust the right-side crop (e.g., if camera plastic becomes visible again):

```typescript
// In app/capture.tsx
const RIGHT_CROP_PERCENT = 0.1; // 10% crop from right side
```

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

### Manual Testing

- [ ] Capture a photo with UVC camera
- [ ] Verify image is cropped to 16:9 aspect ratio
- [ ] Verify cropped image displays correctly in session view
- [ ] Verify cropped image is sent to API and scored correctly

---

## Commit

```
feat: add 16:9 image cropping at capture time

- Install expo-image-manipulator
- Add cropTo16x9() function with configurable right-side crop
- Use known UVC resolution (1280x704) for dimension fallback
- Crop images before saving to ensure consistent aspect ratio
```
