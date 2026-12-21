# Phase 35 Implementation Log

## 2026-11-05 - Claude

**Flow**
- `app/session/[sessionId].tsx` rewritten as the report: finish prompt, Finish button, `BackHandler` and `headerLeft` overrides removed. An unmount cleanup calls `markSessionComplete` then `syncAllDirty().catch(log)`.
- Vehicle fields edit inline; each valid value saves on change (so Back never loses an edit), errors show on blur. The New Inspection identity rule (ID 2+ chars, plate or VIN) is enforced on edit. Timestamping lives in module-level `saveSessionFields` (React Compiler lint flags `Date.now` in render scope).
- Brake pad mm inputs moved from the deleted `metadata.tsx`; 0–20 mm shown inline instead of an `Alert`.
- `app/capture.tsx` returns with `router.back()` instead of replacing with a second session route.
- Deleted `app/session/complete-session.tsx`, `app/session/metadata.tsx`, `components/AppHeader.tsx`, `__tests__/CompleteSession.test.tsx`.

**Styling**
- `tailwind.config.js` `brand-bg` `#DDE1E6`; `_layout.tsx` `contentStyle` uses `BRAKE_RESULT_COLORS.surface`.
- `components/LabeledInput.tsx` is the single input style.
- `WheelButton` / `WheelPhotoButton`: white framed tiles with "Tap to Scan" / "Tap to Measure"; result shown as a pill over the photo instead of a colored border.

**Data / sync**
- `sessions.wheel_lock_key_location`, `sessions.vehicle_location` (schema, CREATE TABLE, logged `ALTER TABLE` migration, `createSession`, `updateSession`, sync payload, `docs/API_CONTRACT.md`).
- `getDirtyCompleteSessions` → `getDirtySessions`, no `is_complete` filter.

**Verification:** `npm test` (229 passing), `npx tsc --noEmit` clean, `npm run lint` 0 errors (4 pre-existing warnings, down from 5).
- Added a pinned Finish footer to the inspection (team request). It calls `router.dismissTo("/")`; completing and syncing stay in the unmount cleanup so Finish and Back behave identically. Wheel card captions are now sized by `captionLayout()` (one or two lines, icon gives way) after "Tap to Measure" was clipped on Android.

## 2026-11-27 - Claude

**Tire details pipeline check** (prompted by tire make/model/size missing from the Kal Tire check-in sheet, a dashboard-only bug)
- Since 2026-11-06, all 17 sessions with tire info carried it unchanged from `metadata/<session>.json` to `dataform_intermediate.inspections`; the app, `/metadata` and Dataform key names line up.
- Found: leaving the inspection while its last photo is still being scored defers that sync (`syncSession` waits for every photo), and nothing retried it until the next app start or background run (15+ min, release builds only). Tire edits and the last photo reached the dashboard late.

**Fix**
- `services/sync.ts`: each pass records the sessions it deferred; `retryDeferredSyncs()` re-runs `syncAllDirty` when one is waiting and does nothing otherwise, so a normal inspection doesn't upload after every photo (each upload rewrites `metadata/<session>.json`, which the Dataform run reads).
- `app/_layout.tsx`: subscribes `retryDeferredSyncs` to `onPhotoStatusChange`, which `processPhoto` emits on every result (scored, retake, unprocessable, unavailable, failed).

**Verification:** `npm test` (373 passing), `npx tsc --noEmit` clean, `npm run lint` 0 errors (3 pre-existing warnings).
