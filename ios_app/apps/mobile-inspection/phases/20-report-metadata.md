# Phase 21: Report Metadata

**Goal:** Add wheel-level metadata entry via a modal accessible from the Complete Session screen. Metadata is optional and stored in a new DB table.

**Log:** `logs/20-report-metadata.md`

---

## Background

The Complete Session screen currently shows inspection results with no way to record supplemental context (e.g., per-wheel measurements). This phase adds that capability without changing the core inspection workflow.

---

## Data Model

### New Tables

#### `wheel_metadata`
One row per wheel per session. Anchored by `(session_id, wheel_location)` for durability across retakes.

```sql
id               INTEGER PRIMARY KEY AUTOINCREMENT
session_id       TEXT NOT NULL    -- FK → sessions.id
wheel_location   TEXT NOT NULL    -- "driver_front" | "passenger_front" | "driver_rear" | "passenger_rear"
brake_lining_mm  REAL             -- float, nullable
created_at       INTEGER NOT NULL
updated_at       INTEGER NOT NULL
```

Unique constraint: `(session_id, wheel_location)`.

---

## Tasks

### Task 1: DB Schema

- [ ] Add Drizzle schema definitions to `db/schema.ts`:
  - `wheel_metadata`
- [ ] Add `CREATE TABLE IF NOT EXISTS` statement to `initializeDatabase()` in `db/index.ts`
- [ ] Add `ALTER TABLE` migration stubs (empty for now — table is new)

### Task 2: DB Queries

Add to `db/queries.ts` (or a new `db/metadata-queries.ts`):

- `getWheelMetadataForSession(sessionId: string): WheelMetadata[]`
- `upsertWheelMetadata(data: UpsertWheelMetadata): WheelMetadata`

Upsert behavior: insert if no row exists for the key, update if it does.

### Task 3: Metadata Modal Screen

New screen: `app/session/metadata.tsx`

- Route params: `sessionId`
- Full-screen modal (matches existing modal style in the app)
- Stack header title: "Add Measurements"

**Layout (scrollable):**

1. **Wheels section** — simply four rows for each wheel (Driver Front, Passenger Front, Driver Rear, Passenger Rear):
   - Wheel name as label
   - Numeric input (`keyboardType="decimal-pad"`) for measurement in mm
   - Validation: Allow any float between 0 and 20.

2. **Action buttons** at bottom:
   - "Save Report" → saves metadata → `router.replace("/")`
   - "Start New Inspection" → saves metadata → `router.replace("/create-session")`

Behavior:
- Load existing metadata on mount (pre-populate fields if already saved)
- Save is triggered by action buttons only (no auto-save)
- Empty fields are saved as `null` (not empty string)

### Task 4: Wire Up Complete Session Screen

Modify `app/session/complete-session.tsx`:

- Add **"Add Measurements"** button between the wheel result cards and the existing action buttons
  - Navigates to `app/session/metadata.tsx?sessionId=...`
  - If metadata already exists for this session, button label changes to **"Edit Measurements"**

- Intercept existing **"Save Report"** and **"Start New Inspection"** buttons:
  - Instead of navigating directly, show an intermediate inline prompt (small card or bottom-anchored banner) with:
    - Message: "Would you like to add measurements before finishing?"
    - **"Add Measurements"** → navigate to metadata modal
    - **"Skip"** → continue with original navigation target

  The intermediate prompt appears once per button press; if the user previously saved metadata (i.e. `wheel_metadata` row exists), skip the prompt and navigate directly.

### Task 5: Tests

- [ ] Unit test `upsertWheelMetadata` — insert path and update path

---

## Files Created/Modified

| File | Action |
|------|--------|
| `db/schema.ts` | Add 1 new table definition + inferred types |
| `db/index.ts` | Add CREATE TABLE statement |
| `db/queries.ts` or `db/metadata-queries.ts` | Add metadata query functions |
| `app/session/metadata.tsx` | New — metadata entry modal |
| `app/session/complete-session.tsx` | Add "Add Measurements/Edit Measurements" button + intercept flow |
| `docs/ARCHITECTURE.md` | Update Data Model section with new table |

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

Manual:
- Open Complete Session screen → tap "Save Report" → confirm intermediate prompt appears
- Tap "Skip" → confirm navigates to Sessions list with no metadata saved
- Tap "Add Measurements" → confirm metadata modal opens
- Enter wheel metadata for 2 of 4 wheels (values between 0 and 20) → tap "Save Report"
- Confirm rows in `wheel_metadata` for only the 2 filled wheels
- Attempt to enter value > 20 or < 0 and confirm validation prevents saving
- Re-open Complete Session screen → tap "Edit Measurements" → confirm fields pre-populated
- Confirm "Save Report" on metadata screen navigates to Sessions list
- Confirm "Start New Inspection" on metadata screen opens create-session
- Confirm prompt is skipped when metadata already exists

---

## Commit

```
feat: report metadata modal with wheel measurements
```
