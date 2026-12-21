# Phase 04: Camera Provider + Vision Fallback

**Goal:** Refactor camera access behind a provider interface and add Vision Camera as the default.

**Log:** `logs/04-camera-provider-vision-fallback.md`

---

## Tasks

- [x] Define a `CameraProvider` interface for app-facing operations
- [x] Refactor `services/camera.ts` to delegate to a selected provider
- [x] Keep the existing UVC attempt as one provider (even if unusable on current hardware)
- [x] Add a Vision Camera provider using `react-native-vision-camera`
- [x] Default to Vision Camera provider; make provider selection configurable
- [x] Implement capture -> filesystem save -> return URI/metadata
- [x] **Tests**: Manual verification on Android device

---

## Verification

```bash
# Run on device
npm run android
```

Manual:
- Capture uses the back camera and saves a photo.
- Photo appears in session and photo detail.
- Provider can be swapped without UI changes.

---

## Commit

```
refactor: add camera provider interface with vision fallback
```

---

## Notes

Reference `docs/ARCHITECTURE.md` for:
- Camera provider abstraction
- Capture flow and data model
