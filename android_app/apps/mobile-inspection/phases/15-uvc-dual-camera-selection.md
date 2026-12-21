# Phase 15: UVC Dual Camera Selection

**Goal:** Enable selection of the correct camera interface on dual-camera UVC devices (Vividia borescope side view).

**Log:** `logs/15-uvc-dual-camera-selection.md`

---

## Background

The Vividia borescope exposes two cameras (front and side view) as a single USB device. Windows sees 6 "cameras" (2 cameras × 3 resolutions each), but Android's `libausbc` library only sees one USB device via `getDevices()`.

The library operates at the USB device level, not the UVC interface level. However, different video streaming interfaces are exposed as different "preview sizes" through `getAllPreviewSizes()`.

### The Problem

- `UvcCamera.getDevices()` returns only 1 device for the dual-camera borescope
- The default camera (first interface) is the front camera at low resolution
- No way to select the side camera which is needed for brake inspection

### The Solution

The `getAllPreviewSizes()` method returns all available resolutions across all video streaming interfaces. By cycling through these "sizes" with `updateResolution()`, we can switch between the front and side cameras.

For the Vividia borescope:
- **6 preview sizes available** (2 cameras × 3 resolutions)
- **Index 1 (1280x704)** = Side camera at optimal resolution

---

## Tasks

### 1. Add Native Module Methods

- [x] Add `getPreviewSizes()` to `UvcCameraModule` - returns available sizes
- [x] Add `updateResolution(width, height)` to `UvcCameraModule` - changes resolution
- [x] Add `getCurrentResolution()` to `UvcCameraModule` - returns current size
- [x] Add corresponding methods to `UvcCameraView` class
- [x] Import `PreviewSize` class in view

**Files:**
- `plugins/with-usb-camera.js`

### 2. TypeScript Bindings

- [x] Add `PreviewSize` interface
- [x] Add `getPreviewSizes()` function
- [x] Add `updateResolution()` function
- [x] Add `getCurrentResolution()` function

**Files:**
- `services/uvcCamera.ts`

### 3. UI for Testing/Selection

- [x] Add "Switch" button to capture screen (UVC only)
- [x] Display resolution info bar showing available sizes
- [x] Cycle through resolutions on button press
- [x] First press loads sizes, subsequent presses cycle through them

**Files:**
- `app/capture.tsx`

---

## Implementation Details

### Native Methods Added

```kotlin
// UvcCameraModule.kt
@ReactMethod
fun getPreviewSizes(promise: Promise)

@ReactMethod
fun updateResolution(width: Int, height: Int, promise: Promise)

@ReactMethod
fun getCurrentResolution(promise: Promise)

// UvcCameraView.kt
fun getPreviewSizes(): List<PreviewSize>
fun updateResolution(width: Int, height: Int)
fun getCurrentResolution(): Pair<Int, Int>
```

### TypeScript Interface

```typescript
export interface PreviewSize {
  width: number;
  height: number;
}

export async function getPreviewSizes(): Promise<PreviewSize[]>
export async function updateResolution(width: number, height: number): Promise<boolean>
export async function getCurrentResolution(): Promise<PreviewSize | null>
```

### Vividia Borescope Configuration

| Index | Resolution | Camera |
|-------|------------|--------|
| 0 | 640x480 | Front (low) |
| 1 | **1280x704** | **Side (optimal)** |
| 2 | 1920x1056 | Side (high) |
| 3 | 640x352 | Side (low) |
| 4 | 1280x960 | Front (mid) |
| 5 | 1920x1440 | Front (high) |

**Selected: Index 1 (1280x704) - Side camera at optimal resolution**

---

## Future Considerations

The current implementation adds a manual "Switch" button for testing. For production:

1. **Auto-select by resolution**: Could default to 1280x704 if available
2. **Persist selection**: Remember last selected resolution per device
3. **Remove Switch button**: Once correct resolution is hardcoded/auto-detected

For now, the uvcProvider can be updated to request 1280x704 in the `CameraRequest.Builder()` to auto-select the side camera.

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

- [x] Connect Vividia borescope
- [x] Open capture screen
- [x] Tap "Switch" to see available resolutions (should show 6)
- [x] Cycle through resolutions - verify preview changes
- [x] Confirm index 1 (1280x704) shows side camera view
- [x] Capture photo at selected resolution

---

## Commit

```
feat: add UVC dual camera selection via resolution switching

- Add getPreviewSizes/updateResolution native methods
- Add Switch button to capture screen for resolution cycling
- Enables Vividia borescope side camera selection (1280x704)
```

---

## References

- [AndroidUSBCamera library](https://github.com/jiangdongguo/AndroidUSBCamera)
- [libuvc issue #241](https://github.com/libuvc/libuvc/issues/241) - Multiple interfaces on same device
- libausbc exposes multiple UVC interfaces as different preview sizes
