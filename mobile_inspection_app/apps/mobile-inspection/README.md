# Inspection Bay Brakes

BrakeWise app for service technicians to capture brake-related vehicle photos, upload them for automated scoring, and review results. Android uses the production external USB/UVC borescope path; iOS is validated on iPad (the binary is universal; iPhone support is planned) — the app prefers a connected UVC external camera on compatible hardware and falls back to the built-in back camera.

**Minimum OS:** iOS/iPadOS 16.4 and Android 7.0 (API 24). See `docs/DEVICE_SUPPORT.md` for the full device range.

**Supported iOS capture hardware:** iPad Pro (2021 / M1 and later) and iPad with A16 chip or later, running iPadOS 17+. These models have the USB bandwidth required for the UVC borescope camera. Other iPads and iPhones fall back to the built-in back camera.

## Prerequisites

- **Node.js** 18+ (recommend using [nvm](https://github.com/nvm-sh/nvm))
- **Java JDK** 17 (required for Android builds)
- **Android SDK** with build-tools and platform-tools (recommend Android Studio: https://developer.android.com/studio)
- **ADB** (Android Debug Bridge) for device installation

### Android SDK Setup

#### Linux

1. Install Android Studio or the standalone SDK command-line tools
2. Set environment variables:
   ```bash
   export ANDROID_HOME=$HOME/Android/Sdk
   export PATH=$PATH:$ANDROID_HOME/platform-tools
   export PATH=$PATH:$ANDROID_HOME/build-tools/<version>
   ```
3. Accept licenses: `sdkmanager --licenses`

#### macOS with Homebrew

Install Android Studio and JDK 17:

```bash
brew install --cask android-studio
brew install --cask temurin@17
```

Open Android Studio once and complete the setup wizard, or install the SDK pieces from **Android Studio -> Settings -> Languages & Frameworks -> Android SDK**. Use the default macOS SDK location:

```text
~/Library/Android/sdk
```

Install at least:

- Android SDK Platform
- Android SDK Platform-Tools
- Android SDK Build-Tools
- Android SDK Command-line Tools

Then add these environment variables to your shell config, such as `~/.zshrc` or `~/.zprofile`:

```bash
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
```

Reload your shell config and verify the tools:

```bash
source ~/.zshrc
java -version
adb version
echo $ANDROID_HOME
```

If `~/Library/Android/sdk` does not exist yet, open Android Studio and let it install the Android SDK before setting `ANDROID_HOME`.

## Installation

```bash
# Clone the repository
git clone <repo-url>
cd brakewise

# Install all monorepo dependencies and link workspaces
bun install
```

## Development

### Running Tests

```bash
# Run unit tests
bun run test:mobile

# Run linter
bun run lint:mobile
```

### Development Server (Expo Go)

```bash
bun run start:mobile
```

This starts the Metro bundler. Scan the QR code with Expo Go app on your device.

**Note:** Some native features (camera) require a development build, not Expo Go.

You can also run commands from this app directory when needed:

```bash
cd apps/mobile-inspection
bun expo start
bun run build:ios
bun run build:android
```

## Building for Android

### Development Build

***Note:*** Recommend using Release Builds. The process for debugging Expo apps is resource intensive due to overhead of the local server components and emulator.

### Native Project

```bash
bun run build:android
```

This generates `apps/mobile-inspection/android`. Open that directory in Android Studio to build or install on a local device.

## Building for iOS

Local iOS builds require full Xcode. If `xcodebuild -version` reports that the active developer directory is `/Library/Developer/CommandLineTools`, switch to Xcode first:

```bash
xcode-select -p
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
xcodebuild -version
```

### Development Build (Metro / debug server required)

```bash
# Generate native project files and install CocoaPods
bun run build:ios

# Open the workspace in Xcode
xed apps/mobile-inspection/ios/BrakeWise.xcworkspace
```

Select your target device at the top and click Run (⌘R). The app connects back to a running Metro server (`bun run start:mobile`), so Metro must be running during use.

### Production Build (standalone — no debug server)

Use this to test the actual release bundle on device before App Store submission.

**Prerequisites:**
- Xcode 26 or later (`xcodebuild -version` to confirm, download from the Mac App Store if needed)
- Device registered in your Apple Developer account (Xcode → Window → Devices and Simulators → add device, or connect and trust it; Xcode will register it automatically when you build)
- Active Apple Developer membership

**Steps:**

```bash
# Generate native project files and install CocoaPods
bun run build:ios

# Open the workspace in Xcode
xed apps/mobile-inspection/ios/BrakeWise.xcworkspace
```

1. Select your physical iPad from the device menu at the top of the Xcode window (not a simulator, and not an iPhone — iOS support is iPad-only).
2. Switch to a Release build using **one of these two methods:**

   **Option A — Run in Release (quickest):**
   - In the Mac menu bar: **Product → Scheme → Edit Scheme** (⌘<). This is different from the "Signing & Capabilities" tab inside Xcode — you want the menu bar item.
   - Select **Run** in the left sidebar of the dialog that appears.
   - Change **Build Configuration** from `Debug` to `Release`.
   - Close the dialog, then click **Run** (⌘R).

   **Option B — Archive and install (recommended; mirrors the App Store process):**
   - In the Mac menu bar: **Product → Archive**. Xcode must have a physical device or "Any iOS Device (arm64)" selected, not a simulator.
   - When it finishes, Xcode Organizer opens automatically.
   - Click **Distribute App → Development → Next** through the prompts to export a signed IPA.
   - Drag the exported IPA onto your device in **Window → Devices and Simulators**.

3. Once installed, disconnect from Xcode and use the app normally — it runs fully standalone with no Metro connection required.

> The installed app uses your **development** code-signing certificate (not the App Store distribution certificate), so it will expire after ~7 days. That is normal for pre-submission device testing.

### App Store Archive and Upload

After passing device testing, build the submission artifact:

1. In Xcode, revert the scheme back to `Debug` for everyday development, or keep a separate archive scheme.
2. **Product → Archive** (⇧⌘B via the Archive action, or via the Product menu). Xcode must have a physical device or "Any iOS Device" selected — not a simulator.
3. When the archive completes, **Xcode Organizer** opens automatically.
4. Select the archive and click **Validate App** — fix any issues before uploading.
5. Click **Distribute App → App Store Connect → Upload** to send the build to App Store Connect.
6. In App Store Connect, go to **TestFlight** (optional extended testing) or directly to the submission form to complete privacy labels, screenshots, review notes, and the privacy-policy URL.

## Deployment (EAS)

**Run every command in this section from `apps/mobile-inspection/`, not the repo root.** This is a monorepo — `apps/mobile-inspection/app.json` and `apps/mobile-inspection/eas.json` are the real project config (real `expo.extra.eas.projectId`, real build profiles). If `eas` is invoked from the repo root instead, it won't find them — and instead of erroring, it silently scaffolds a brand-new, disconnected project there (its own throwaway `app.json` + `eas.json`, with a different project ID and none of this app's build settings). Builds run that way look like they're using this project but aren't, and any fix made in `apps/mobile-inspection/eas.json` won't apply to them. If you ever find stray `app.json`/`eas.json` files at the repo root, delete them.

Uses [Expo Application Services (EAS)](https://expo.dev) for cloud builds and OTA updates on the `preview` and `production` channels. Requires `eas-cli`:

```bash
npm install -g eas-cli
eas login
```

### Initial Device Setup

For first-time installation on a device (e.g. shipping to a customer), install via ADB before shipping:

```bash
adb install -r <path-to-apk>
```

To get the APK, run an EAS build (see below) and download it from the expo.dev build link.

### EAS Build — Full Native Build

Use when native code has changed (plugins, new native packages, `app.json` plugin config):

```bash
# Commit all changes first — EAS builds from git
git add -A && git commit -m "your message"

eas build --platform android --profile preview
eas build --platform ios --profile preview

eas build --platform android --profile production
eas build --platform ios --profile production
```

EAS builds on Expo's cloud servers and outputs a shareable install link on expo.dev.

**Installing on a Zebra TC21 (no SIM/Google account):**
1. Open Chrome on the device
2. Tap the address bar
3. Scan the expo.dev build QR code using the Zebra's hardware trigger
4. DataWedge types the URL into the address bar — press Enter to download

### EAS Update — JS-Only OTA Update

Use for JS/TS-only changes (no native code touched). Silent and automatic — no user action required. Preview updates go to Android preview builds and iOS TestFlight builds built with the `preview` profile; production updates go to App Store/production builds built with the `production` profile.

```bash
# Commit all changes first
git add -A && git commit -m "your message"

eas update --channel preview --platform ios --message "description of change"
eas update --channel preview --platform android --message "description of change"

eas update --channel production --platform ios --message "description of change"
eas update --channel production --platform android --message "description of change"
```

The app checks for updates on launch, downloads in the background, and applies on the next open (two opens required after publishing).

**When to use which:**

| Change type | Command |
|---|---|
| JS/TS only | `eas update --channel preview --platform ios` or `eas update --channel production --platform ios` for iOS; use `--platform android` for Android |
| Native plugins, packages, app.json | `eas build` |

### Troubleshooting

**A fix in `eas.json` doesn't seem to take effect, or the same error keeps coming back unchanged**

Check that the command was actually run from `apps/mobile-inspection/`. From the repo root, `eas` can't find this app's config and will silently create a disconnected stand-in project instead (see the warning at the top of this section) — so any real fix you make here never gets used. Confirm which project a build belongs to via the `expo.extra.eas.projectId` in `app.json` (`f539d290-b15f-43df-873c-51a1a864015a` is the real one), and delete any stray root-level `app.json`/`eas.json` if you find them.

**`error: lockfile had changes, but lockfile is frozen` during `eas build`**

EAS defaults to an old Bun version (`1.0.x`) for its install step unless a build profile says otherwise, but this repo's `bun.lock` is written in the text-based format introduced in Bun 1.2+ (check your version with `bun --version`; this repo currently uses `1.3.0`). The old Bun on EAS's build image can't work with that format and fails `bun install --frozen-lockfile`, even though nothing is actually wrong with the lockfile.

Fixed by pinning `"bun"` to the local version in every build profile in `apps/mobile-inspection/eas.json`:

```json
"build": {
  "preview": {
    "bun": "1.3.0",
    ...
  }
}
```

If this comes back after upgrading Bun locally, update the pinned version in `eas.json` to match your new `bun --version`.

If pinning the version doesn't fix it, the more general cause of this error is a `bun.lock` that's actually out of sync with a `package.json` — confirm with `bun install` locally (no `--frozen-lockfile`); if it reports changes, commit the updated `bun.lock` before building (EAS builds from git, not your working directory, so an uncommitted lockfile update won't help).

## Project Structure

```
app/                 # Expo Router screens
components/          # Reusable UI components
db/                  # SQLite + Drizzle ORM
  schema.ts          # Table definitions
  index.ts           # Database initialization
  queries.ts         # CRUD operations
services/            # Business logic (camera, api)
docs/                # Architecture documentation
phases/              # Implementation phase specs
logs/                # Phase implementation logs
__tests__/           # Jest unit tests
```

## Documentation

- `docs/ARCHITECTURE.md` - System design and data models
- `docs/API_CONTRACT.md` - Backend endpoint request/response contract
- `docs/APP_STORE_SUBMISSION.md` - App Review notes, privacy labels, and manual gate checklist
- `docs/DEVICE_SUPPORT.md` - Supported OS/device range and build toolchain
- `STATUS.md` - Current development status
- `CLAUDE.md` - AI assistant instructions

## Tech Stack

- **Framework:** React Native 0.86 via Expo SDK 57 (React 19.2, TypeScript 6, Hermes v1)
- **Navigation:** Expo Router (file-based)
- **Styling:** NativeWind (Tailwind CSS)
- **Database:** expo-sqlite + Drizzle ORM
- **Camera:** Android UVC provider; iOS Vision Camera provider with external-camera preference and back-camera fallback
- **Testing:** Jest + jest-expo + React Native Testing Library
