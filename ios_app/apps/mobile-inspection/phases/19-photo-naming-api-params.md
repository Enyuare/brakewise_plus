# Phase 19: Photo Naming & API Query Parameters

**Goal:** Standardize photo filenames with meaningful identifiers and add query parameters to the scoring API endpoint.

**Log:** `logs/19-photo-naming-api-params.md`

---

## Background

Currently, photos are saved with generic timestamp-based names. Adding license plate and wheel location to filenames makes them easier to identify in the filesystem. Additionally, the scoring API should receive context about which vehicle and wheel position is being inspected.

---

## Tasks

### 1. Update Photo Naming Convention

- [ ] Update `visionProvider.tsx` to accept naming parameters
- [ ] Update `uvcProvider.tsx` to accept naming parameters
- [ ] Update capture flow to pass license plate and wheel location
- [ ] New filename format: `{licensePlate}_{wheelLocation}_{timestamp}.jpg`
- [ ] Example: `ABC123_passenger_front_1706976543210.jpg`

**Files:**
- `services/camera/types.ts`
- `services/camera/visionProvider.tsx`
- `services/camera/uvcProvider.tsx`
- `app/capture.tsx`

### 2. Update Processed Image Naming

- [ ] Update `services/api.ts` to use same naming convention for processed images
- [ ] Processed filename: `{licensePlate}_{wheelLocation}_{timestamp}_processed.jpg`

**Files:**
- `services/api.ts`

### 3. Add API Query Parameters

- [ ] Update `uploadAndScore()` to include query parameters
- [ ] Endpoint change: `/process` => `/process?licenseNumber={plate}&wheel={location}`
- [ ] URL-encode license plate value for special characters

**Files:**
- `services/api.ts`

---

## Implementation Details

### Filename Format

```
Original:  ABC123_driver_front_1706976543210.jpg
Processed: ABC123_driver_front_1706976543210_processed.jpg
```

### API Endpoint

```
Before: POST /process
After:  POST /process?licenseNumber=ABC123&wheel=driver_front
```

### Camera Service Changes

Update `PhotoResult` or capture flow to include naming context:

```typescript
interface CaptureOptions {
  licensePlate: string;
  wheelLocation: string;
}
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

- [ ] Capture a photo and verify filename includes license plate and wheel
- [ ] Check API request includes query parameters (via logs or network inspection)
- [ ] Verify processed image filename matches convention
- [ ] Test with license plates containing special characters (spaces, etc.)

---

## Commit

```
feat: add license plate and wheel to photo names and API params

- Rename photos to {licensePlate}_{wheelLocation}_{timestamp}.jpg
- Add licenseNumber and wheel query params to /process endpoint
- Apply same naming to processed images from API response
```
