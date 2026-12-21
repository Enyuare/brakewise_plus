# iOS Expo Camera Provider - Implementation Log

## 2026-05-19

### Summary

Added an iOS camera test path that keeps Android on the existing UVC provider and routes iOS to the internal-device provider.

### Changes

- `services/camera.ts` now selects `uvc` on Android and `vision` on iOS.
- `services/camera/visionProvider.tsx` now uses Expo Camera `CameraView` with `facing="back"` and `mode="picture"`.
- Added `expo-camera` and its config plugin with `recordAudioAndroid: false`.
- Updated README and architecture docs to describe platform-based camera selection.
- Added a Jest test covering Android/iOS provider selection.

### Verification

- `npm test -- --runInBand` - 24 tests passing
- `npm run lint` - clean
- `npx tsc --noEmit` - clean
