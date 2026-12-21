# Phase 29: Refactors for Readability

**Goal:** Reduce duplication and split monoliths so the codebase is faster for a
new developer (and the user) to grok. Track 4 of the consolidated review.

**Source of record:** `CLAUDE-REPORT.md` (Track 4). Task IDs (T20–T26) match it.

**Log:** `logs/29-readability-refactors.md`

> Keep changes incremental and reviewable (per CLAUDE.md).

---

## Tasks

### T20 — Replace ad-hoc runtime migrations with managed migrations

`db/index.ts:24-214` is a long sequence of `CREATE TABLE` + best-effort
`ALTER TABLE … catch {}`. **Bug:** `CREATE TABLE sessions` still declares
`license_plate TEXT NOT NULL` (`db/index.ts:29`), but the Drizzle schema
(`db/schema.ts:23`) treats it as **nullable**. Fresh installs get a
`NOT NULL` column; this only avoids crashing because `createSession` coalesces
empty plates to `UNKNOWN_LICENSE_PLATE` (`db/queries.ts:35`). Schema and runtime
SQL have drifted.

**Do:** move to Drizzle migrations (or a versioned migration table) so schema, SQL,
and tests stay aligned; add an upgrade-from-old-schema test. Replace broad
best-effort catches with explicit, testable migration behavior.

### T21 — Centralize duplicated status/score/wheel logic

`STATUS_COLORS` / `SCORE_BG_COLORS` / `SCORE_BORDER_COLORS` / `SCORE_LABELS` are
copy-pasted in `components/WheelPhotoButton.tsx:9-34`, `app/photo/[photoId].tsx:19-38`,
`app/session/complete-session.tsx:33-49` (and the now-dead `PhotoListItem.tsx`).
`WHEEL_LABELS` / `WHEELS` arrays are duplicated in `app/capture.tsx:27-32`,
`app/photo/[photoId].tsx:40-45`, `app/session/[sessionId].tsx:33-42`,
`complete-session.tsx:21-29`.

**Do:** extract `constants/inspection.ts` (labels, colors, wheel list) +
`utils/photoStatus.ts` (`isInspected`, display status) and reuse.

### T22 — Split the monolith files

- `app/session/[sessionId].tsx` (445 lines) defines `WheelButton` (52-82) and
  `CarDiagram` (84-102) inline — extract to `components/`, and move data/state into a
  `useSessionDetails` hook.
- `db/queries.ts` (516 lines) — split into `sessionQueries` / `photoQueries` /
  `wheelMetadataQueries`. Also **move the mid-file imports up**: `db/queries.ts:388-389`
  imports `wheelMetadata` and types in the middle of the module.
- `app/session/complete-session.tsx` (367 lines) — break into smaller report blocks.

### T23 — One capture path, not two

`app/capture.tsx:79` creates `cameraRef` and passes it to the preview (`:341`), but
capture actually goes through the **provider-level** `cameraService.takePhoto()`
(`:160`), which reads a module-level `activeCameraRef`. The imperative
`useImperativeHandle` `takePhoto` in both providers (`visionProvider.tsx:97-124`,
`uvcProvider.tsx:138-149`) is therefore **never called** — each provider implements
`takePhoto` twice (the live copy is `visionProvider.tsx:222-247` /
`uvcProvider.tsx:286-296`).

**Do:** pick one path, delete the other, and simplify `CameraPreviewRef`.

### T24 — Consolidate the two parallel type systems

`db/types.ts:20-85` hand-defines `Session` and a `Photo` discriminated union
(`UploadingPhoto`/`ScoredPhoto`/…), plus `CreateSessionInput`, `CreatePhotoInput`,
`ScoringResult`, `ScoringError` — but the app uses the **Drizzle-inferred**
`Session`/`Photo` from `db/schema.ts` (re-exported via `db/index.ts`). Screens import
data types from `../db` while pulling only `ScoreValue`/`WheelLocation`/`PhotoStatus`
from `db/types`.

**Do:** keep the small shared unions (`ScoreValue`/`WheelLocation`/`PhotoStatus`) in
one place, drop the duplicate entity interfaces, so there's a single source of truth
for `Session`/`Photo`.

### T25 — `FormData` `as any` typing *(low priority)*

`services/api.ts:103-107` casts the file object `as any`. Declare a small typed
interface for the RN file-append shape to keep type safety. (Known RN limitation.)

### T26 — License-plate edit UX bug

On session detail, the big tappable header shows
`session.identifier || session.licensePlate` (`[sessionId].tsx:330`), but
`handleStartEditPlate`/`handleSavePlate` (`:213-230`) always seed from and write to
`licensePlate`. For an **identifier-only** session, tapping the (identifier) text
silently edits a *different* field and can create a stray plate.

**Do:** edit the field actually shown, or label the edit control clearly.

---

## Verification (per change)

```bash
npm test
npm run lint
npx tsc --noEmit
```
