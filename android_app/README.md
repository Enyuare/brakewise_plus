# BrakeWise Monorepo

Welcome to the **BrakeWise** monorepo! This repository houses the entire BrakeWise ecosystem, unified under a high-performance **Bun**-powered monorepo structure. By bringing all components of the codebase together, we streamline our dependency management, enable seamless code sharing, and unify testing and deployment pipelines.

## Project Overview

BrakeWise is a comprehensive brake inspection and reporting system. It consists of three primary components:

1. **`apps/mobile-inspection`** (Technician Mobile App)
   - **What it is:** A React Native mobile app (via Expo SDK 57 / React Native 0.86) built specifically for service technicians.
   - **Functionality:** Allows technicians to create sessions, capture tire/brake photos using a USB borescope (or built-in camera), soft-delete bad takes, and receive real-time, AI-powered brake pad thickness measurements (scoring) from the backend.
   - **Core Tech:** React Native, Expo Router, NativeWind (Tailwind CSS), expo-sqlite + Drizzle ORM, custom UVC camera drivers (Android) & Vision Camera (iOS).

2. **`apps/web-dashboard`** (Customer Portal & Server)
   - **What it is:** A lightweight customer dashboard served by Bun on Google Cloud Run, backed by Google BigQuery.
   - **Functionality:** Provides a secure, unguessable GUID-based URL for each shop to view their aggregate brake inspection reports, interactive status tables, and the original inspection photos with the brake result drawn on them.
   - **Core Tech:** Bun (`Bun.serve`), React 19 + TypeScript (static build), Google BigQuery (JSON-backed GCS tables), Docker, Google Cloud Run.

3. **`packages/shared`** (Shared Business Logic & Types)
   - **What it is:** A shared, platform-agnostic TypeScript package containing cross platform domain types, configuration schemas, mathematical scoring thresholds, and state machine transitions.
   - **Benefit:** Eliminates duplication between the native app and the web dashboard (e.g., ensuring measurement-to-status calculations match perfectly on both devices).

---

## Monorepo Layout

```text
brakewise/
├── package.json              # Monorepo root configuration (Bun workspaces)
├── bunfig.toml               # Bun configuration
├── README.md                 # This file
├── ARCHITECTURE.md           # Monorepo architecture & shared core guide
├── apps/
│   ├── mobile-inspection/    # Mobile app (technician portal)
│   └── web-dashboard/        # Customer web dashboard
└── packages/
    └── shared/                 # Shared TypeScript models, logic & scoring rules
```

---

## Getting Started & Commands

This repository uses **Bun Workspaces** for lightning-fast package management and unified scripts execution. You can install all dependencies and run workspace scripts directly from the monorepo root.

### 1. Install Dependencies

Installs all dependencies across all apps and packages inside the monorepo and links workspaces:
```bash
bun install
```

### 2. Workspace Scripts

Use the following commands from the root directory to run, build, or test specific apps inside the monorepo.

#### **Web Dashboard (`apps/web-dashboard`)**

- **Start Development Server** (with hot-reloading for server & client):
  ```bash
  bun run dev:web
  ```
- **Build Production Assets** (compiles & bundles static frontend):
  ```bash
  bun run build:web
  ```
- **Run Production Server**:
  ```bash
  bun run start:web
  ```

#### **Mobile Inspection (`apps/mobile-inspection`)**

- **Start Development Server (Metro Bundler)**:
  ```bash
  bun run start:mobile
  ```
- **Build Android Native Project**:
  ```bash
  bun run build:android
  ```
- **Build iOS Native Project for Xcode**:
  ```bash
  bun run build:ios
  ```
- **Run Unit Tests**:
  ```bash
  bun run test:mobile
  ```
- **Run Linter**:
  ```bash
  bun run lint:mobile
  ```

For local iOS builds, make sure macOS is using full Xcode, not only Command Line Tools:

```bash
xcode-select -p
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
```

After `bun run build:ios`, open `apps/mobile-inspection/ios/BrakeWise.xcworkspace` in Xcode to install on a local device.

---

## Technical Documentation

For details on the monorepo design, core business rules refactoring, and step-by-step migration guide, please refer to:
- **[apps/mobile-inspection/README.md](./apps/mobile-inspection/README.md)** — Mobile app deep-dive.
- **[apps/web-dashboard/README.md](./apps/web-dashboard/README.md)** — Dashboard deep-dive.
