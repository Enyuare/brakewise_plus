# Phase 43: Installed Tires (Proof of Concept)

**Goal:** Some customers want the tread depths and details of the **new tires
being installed**, so an inspection has both the old (current) and the new
tires. Not every inspection needs it. Four designs were compared behind a row
of pills (2026-12-08, user's request); **the Installed tab (design B) was
picked on 2026-12-09** and the others, the pills and the sample data were
removed. Data is still device-only until the backend work below.

---

## Scope (decided 2026-12-08)

- **Mobile app only.** The dashboard and Dataform come after a design is
  picked. The Kal Tire check-in sheet already prints a blank "Installed
  Tires" column (`apps/web-dashboard/src/client/components/ClipboardForm.tsx`),
  the natural place for this data later.
- **UI only.** The new tires are saved on the device, so they survive leaving
  and reopening an inspection, but they are **not synced** and nothing on the
  backend changes.
- **Always all four wheels:** one make / model / DOT year / size for the new
  set, and Outer / Center / Inner tread for each wheel.

## How to try it

Always on (2026-12-09): the `EXPO_PUBLIC_INSTALLED_TIRES_POC` flag was
removed at the user's request, so every build and update with this code shows
the "+ Installed" button.

## The Installed tab

- The switcher starts as **Brakes · Tires**, with a quiet **+ Installed**
  button beside it: a plain plus and the word "Installed", no border or fill,
  like "Report an issue"; only the plus where the switcher is narrow.
- Tapping it adds an **Installed** tab and opens it: the wheel diagram and
  "Installed Tire Information". The tab stays for that inspection.
- Tap a wheel: the tread screen for the new tire (tire graphic, tread tool,
  picker).
- The details (Make, Model with its own tire scan, DOT Year, Size) follow the
  current tires' rules: DOT year is 4 digits, size is uppercased. "Same as
  current tires" copies make, model, DOT year and size where the current
  tires have them.
- **Remove installed tires** takes the tab away again, asking first if
  anything was entered.

## Designs compared (2026-12-08)

| Pill | Where | Tread entry |
|---|---|---|
| A · Section | "Add installed tires" under Tire Information opens an Installed Tires section with a grid of every groove | Each field opens the tread picker |
| **B · Tab (picked)** | The Installed tab above | Tap a wheel: the tread screen |
| C · Compare | Tire Information becomes a Current \| Installed table, like the Kal Tire sheet | Tap a cell: the tread screen |
| D · Quick | A "New tires installed" checkbox; one depth for all four tires | One picker fills all 12 grooves |

The other designs were removed before the first commit.

## Design Decisions

- **Picked: B · Tab (2026-12-09, user).** Changes made with the pick:
  - The pills, sample data, Clear and designs A, C and D were removed.
  - "+ Installed" is a plain plus (no circle) and the word "Installed".
  - "Same as current tires" copies DOT year too.
  - Tread tiles (every wheel tile, current and installed): the tire is the same
    size measured or not, and the status pill sits over its bottom, like the
    brake pill over a photo, instead of pushing the tire up.
  - Wheel names above the tiles are centered (tread and brake tiles).
- **Stored apart from the inspection:** one JSON value per inspection in
  expo-sqlite's key-value store (`installedTires:<sessionId>`,
  `utils/installedTires.ts`), the store `utils/preferences.ts` already uses.
  No inspection-database column or sync change, so dropping the proof of
  concept leaves no schema behind. Tread is kept in mm like `wheel_metadata`.
  Deleting an inspection does not remove its value (proof of concept only).
- **Tread screen reused:** `app/tread-depth.tsx` takes `tireSet=installed`
  and then loads and saves the new tire instead of `wheel_metadata`. The
  picker, Next / Apply To All and the tread tool work unchanged.
- **Shared tire scan rule:** the size / load-speed merge moved to
  `utils/tireScan.ts` (`tireFieldsFromScan`), used by both scans.
- **One wheel list:** `WHEEL_LOCATIONS` is now exported from
  `constants/wheels.ts` (the copy in `constants/failureReasons.ts` uses it).
- **Field layout constants:** `FIELD_GAP`, `HALF_FIELD_STYLE` and
  `FIELD_ROW_STYLE` moved from the inspection screen to `constants/layout.ts`.
- **RN core only** (`components/installed-tires/`), no new dependency.

## Over the air

**The Installed tab as it is: yes.** It is JS / TS only: no package, plugin,
`app.json` or native module change, so the runtime stays **1.3.1** and an
`eas update` reaches every 1.3.1 build. With the flag gone, **any update
made from this code shows the Installed tab to every tech**, while what they
enter stays on the device and never reaches the dashboard. Until the backend
below exists, publish only to an internal channel, one platform at a time.
Example, for the Android staging APK (which also has the staging tire scan):

```bash
eas update --branch preview-staging --platform android
```

An iPad needs the `preview` channel or a dev build: `preview-staging` is
Android only.

**The real feature later: the app side is still OTA, but the backend has to go first.**
1. Check `ati-inspections.metadata.app_data` (the BigQuery table over the
   scoring service's `/metadata` JSON). The scoring service stores the
   payload as is, so new fields are accepted. But if the table's schema
   rejects unknown values, new fields could break queries.
2. App, by OTA:
   - new SQLite columns or a table, added the existing way (`CREATE … IF NOT
     EXISTS` / `ALTER TABLE ADD COLUMN` in `db/index.ts`, additive only)
   - new session columns also listed in `getDirtySessions()`
     (`db/queries.ts`)
   - the new fields in the `/metadata` payload (`services/sync.ts`)
3. Dataform `inspections.sqlx` (and its copy in `apps/web-dashboard/sql/`).
4. Dashboard: the inspection card, and the Kal Tire "Installed Tires" column.

Not reachable by OTA:
- devices on binaries older than 1.3.1
- any native dependency
- `app.json` / plugin changes
- changes to the tread-tool native modules

`.env.local` points `EXPO_PUBLIC_API_BASE_URL` at staging, so a production
OTA must override it.

## Tasks

- [x] Installed tires store (key-value, per inspection); flag added, then removed (2026-12-09)
- [x] Designs A–D behind pills, then design B picked and the rest removed
- [x] Tread screen for an installed tire; shared tire scan rule
- [x] Tests: `installedTires`, `tireScan`, `SessionDetail` (Installed tab), `TreadDepth` (installed tire), `WheelButton` (tile tire size)
- [ ] Device check (`npx expo start`, dev build):
  - iPad portrait + landscape and a small phone: "+ Installed" beside two
    tabs, and the three tabs once added, fit
  - the tread tool on an installed tire
  - after force-quit: the tab and entries are kept
- [x] Team picks a design: **B · Tab** (2026-12-09)
- [ ] OTA to an internal channel, if wanted (user's OK first)
