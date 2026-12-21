# Phase 26 Implementation Log

## 2026-05-28 - Codex

Implemented the source-controlled Phase 26 work:

- Added `app/about-privacy.tsx` and linked it from the home header.
- Switched in-app header branding to `brakewise-logo.png`; kept `ati-logo.png` as the app icon source and regenerated it as a 1024x1024 RGB PNG so expo-doctor accepts it.
- Removed the unused `expo-camera` config plugin and tightened camera/location purpose strings to camera plus when-in-use location.
- Configured `expo-location` with only when-in-use permission and explicitly disabled its always-location plist strings.
- Added an iOS privacy manifest through `ios.privacyManifests`.
- Added `app.config.js` to disable Expo Updates for iOS builds while keeping Android OTA updates.
- Pinned the production iOS EAS build image to Xcode 26.2.
- Removed dead components, hooks, query exports, API types, unused imports, and unused UVC state.
- Removed orphaned template assets.
- Removed direct unused dependencies; kept `expo-constants` and `expo-linking` as direct Expo Router peer dependencies.
- Enabled `noUnusedLocals` and `noUnusedParameters`.
- Aligned Expo SDK patch versions reported by `npx expo install --check`.
- Added App Store review notes/privacy-label checklist in `docs/APP_STORE_SUBMISSION.md`.
- Updated stale iOS "test path" wording in README, STATUS, and camera comments.

Still requires business/submission follow-up:

- Publish and approve the hosted privacy-policy URL.
- Confirm support URL/contact for App Store metadata.
- Complete iPhone and iPad real-device QA.
- Run iOS archive/upload validation in App Store Connect.
- Inspect generated iOS plist/privacy manifest after prebuild/archive.
