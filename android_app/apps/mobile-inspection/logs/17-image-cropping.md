# Phase 17: Image Cropping - Implementation Log

## 2026-02-03

### Session Start
- User requested image cropping to 16:9 aspect ratio
- Original requirement included 10% right-side crop to remove camera plastic
- User later removed the plastic, set crop to 0% but kept logic for future use

### Implementation

#### 1. Dependency Installation
- Installed `expo-image-manipulator` via `npx expo install expo-image-manipulator`

#### 2. Capture Screen Updates (`app/capture.tsx`)

Added constants:
```typescript
const TARGET_ASPECT_RATIO = 16 / 9;
const RIGHT_CROP_PERCENT = 0.0;
const UVC_SIDE_CAMERA_WIDTH = 1280;
const UVC_SIDE_CAMERA_HEIGHT = 704;
```

Added `cropTo16x9()` function:
- Accepts URI and image dimensions
- Calculates crop region for 16:9 aspect ratio
- Optionally removes right side (configurable percentage)
- Centers crop vertically
- Returns cropped image URI

Updated `handleCapture()`:
- Gets dimensions from result or uses known UVC resolution
- Applies cropping before saving to database

### Design Decisions

1. **Known resolution fallback**: Used hardcoded 1280x704 (from Phase 15) instead of `getCurrentResolution()` which may not work reliably

2. **Configurable crop**: Kept `RIGHT_CROP_PERCENT` as a constant so it can be easily adjusted if camera obstructions return

3. **Crop at capture time**: Ensures user sees the same image that gets sent to the API

### Verification
- Tests passing (2/2)
- Lint passing

### Status
Complete

### Files Modified
- `app/capture.tsx` - Added cropping logic and constants
- `package.json` - Added expo-image-manipulator dependency
