# Phase 15 Implementation Log: UVC Dual Camera Selection

## Session: 2026-02-02

### Problem Discovery

User reported that the Vividia borescope (dual-camera USB device) only showed the front camera in the app. When plugged into Windows, 6 different "cameras" were visible (2 cameras × 3 resolutions), but `UvcCamera.getDevices()` in the app only returned 1 device.

### Investigation

Research into the `libausbc` / AndroidUSBCamera library revealed:
- The library operates at the USB device level, not UVC interface level
- Multiple UVC video streaming interfaces on a single device are exposed through `getAllPreviewSizes()`
- Calling `updateResolution()` with different sizes can switch between interfaces

Key references:
- [libuvc issue #241](https://github.com/libuvc/libuvc/issues/241) - discusses `bInterfaceNumber` for multi-interface devices
- [AndroidUSBCamera README](https://github.com/jiangdongguo/AndroidUSBCamera) - `getAllPreviewSizes()` API

### Implementation

#### 1. Native Module Changes (`plugins/with-usb-camera.js`)

Added to `UvcCameraModule`:
```kotlin
@ReactMethod
fun getPreviewSizes(promise: Promise)

@ReactMethod
fun updateResolution(width: Int, height: Int, promise: Promise)

@ReactMethod
fun getCurrentResolution(promise: Promise)
```

Added to `UvcCameraView`:
```kotlin
fun getPreviewSizes(): List<PreviewSize>
fun updateResolution(width: Int, height: Int)
fun getCurrentResolution(): Pair<Int, Int>
```

#### 2. TypeScript Bindings (`services/uvcCamera.ts`)

```typescript
export interface PreviewSize {
  width: number;
  height: number;
}

export async function getPreviewSizes(): Promise<PreviewSize[]>
export async function updateResolution(width: number, height: number): Promise<boolean>
export async function getCurrentResolution(): Promise<PreviewSize | null>
```

#### 3. Capture Screen UI (`app/capture.tsx`)

Added "Switch" button (UVC only) that:
- First press: loads all available preview sizes
- Subsequent presses: cycles through sizes calling `updateResolution()`
- Displays resolution info bar showing current selection

### Testing Results

User tested on device with Vividia borescope:
- 6 preview sizes were enumerated
- Cycling through sizes visibly changed the camera view
- **Index 1 (1280x704)** confirmed as the side camera at optimal resolution

### Verification

```bash
npm test     # ✅ 2 passed
npm run lint # ✅ Clean
```

Build and device install successful.

### Files Changed

- `plugins/with-usb-camera.js` - Native module methods
- `services/uvcCamera.ts` - TypeScript bindings
- `app/capture.tsx` - Switch button UI

### Next Steps

For production use, consider:
1. Auto-selecting 1280x704 resolution by default for known devices
2. Removing the Switch button once correct resolution is hardcoded
3. Persisting resolution preference per device
