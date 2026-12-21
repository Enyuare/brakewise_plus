# Phase 28: Medium / Polish

**Goal:** Reviewer-facing polish and production-observability improvements that
aren't hard blockers but raise quality. Track 2 of the consolidated review.

**Source of record:** `CLAUDE-REPORT.md` (Track 2). Task IDs (T12–T16) match it.

**Log:** `logs/28-polish.md`

---

## Tasks

### T12 — Support/contact surface

Add or verify a support/contact section in the app's About/Privacy surface. Add an
App Store metadata support URL.

### T13 — Photo detail still uses a fixed height

`app/photo/[photoId].tsx:125-129` renders `height: 256` with `contentFit="contain"`,
despite the intended dynamic aspect ratio / 16:9 behavior.

**Do:** finish that task — use `onLoad` dimensions, or `aspectRatio: 16/9`.

### T14 — Make Expo Updates Android-only

OTA is for Android (sideloaded/EAS) only; iOS ships via the App Store and should
not rely on OTA. `app.json:78-80` currently enables Updates globally.

**Do:** gate it to Android — cleanest via a dynamic `app.config.js` that only sets
`updates`/`runtimeVersion` when the build platform is Android (at minimum, never
publish an iOS update branch). Removes the Apple OTA-governance concern entirely.

### T15 — Logging hygiene / no crash reporting

Heavy `console.log`/`console.error` across `services/api.ts`, `services/sync.ts`,
the camera providers. `api.ts:100` logs `"[api] uploadAndScore - stub"` plus the
**license plate and file URI** every upload (stale "stub" wording + a privacy
leak). No crash/error reporting exists, so the empty catches (T16) hide production
failures.

**Do:** add a tiny `logger` util that no-ops in production (and scrubs
identifiers), route through it, fix the stale "stub" message, and consider
Sentry/Bugsnag.

### T16 — Empty catch blocks swallow errors

`db/index.ts` migration `try/catch {}` (e.g. `:65-69`, repeated) can hide real
SQLite errors (disk full, corruption), not just "column exists";
`app/_layout.tsx:42-44,47` swallows task-registration and sync errors.

**Do:** log through the logger and handle real failures. Prefer replacing the
best-effort migration catches with managed migration behavior where practical.

---

## Verification (per change)

```bash
npm test
npm run lint
npx tsc --noEmit
```
