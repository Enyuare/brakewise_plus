# Phase 44: Tire Make, Model and Size Suggestions

**Goal:** When a tire scan can't read the make, model or size, the tech picks
it from the same brands, models and sizes the scan knows, as they type, like
vehicle make and model on New Inspection. The size also fills in its own
format ("2254517" becomes 225/45R17).

---

## Design Decisions

- **Data copied into the app, not fetched** (2026-12-10, user's choice over a
  backend endpoint plus prefetch: "copy the files into the mobile app for
  now, store in the shared project"). It works offline from the first launch
  and needs no backend change.
- **One compact file:** `packages/shared/src/tireCatalog.json` (~109 KB:
  52 brands, 5,478 models of 526 brands, 685 sizes), exported as
  `@brakewise/shared/tireCatalog`. It isn't in the package's index, so the
  dashboard doesn't bundle it. It isn't the raw files: NHTSA's are 3.3 MB of
  JSONL (grades and complaint counts), Metro can't import JSONL, and the
  name clean-up lives in the backend's Python.
- **Same lists as the scan:** `packages/shared/scripts/export_tire_catalog.py`
  runs the scoring service's own loader (`app/OCR/data/TireData.py` in
  brake-inspection): NHTSA's notes are stripped from line names, each brand
  gets one spelling and duplicates are merged, as in a scan.
  - **Brands** are `brands.csv`, the 52 a scan looks for. NHTSA's own brand
    strings include junk ("Private", "Bias", "HP259").
  - **Models** are every NHTSA line, in capitals as a scan returns them, so a
    picked value reads like a scanned one. The safety-issues list brings in
    store and private labels as brands. Those lines are kept, because a scan
    can return them, but they sort after the listed brands' lines.
  - **Sizes** (added 2026-12-11) are the sizes NHTSA's records give, read by
    the scan's own size rule (`TireParser.tire_size`, checked by
    `TireValidator` with `config/tire_ocr.json`'s limits: width 125–355 and
    aspect 25–85 in steps of 5, rim 13–26") and spelled as a scan returns
    them ("225/45ZR17", no P or LT). They're ordered by how many tire lines
    come in each size, so the common ones come first. Records that say "All
    sizes" add none, and neither do other shapes (31X10.50R15LT, 11R22.5).
    Truck sizes on half-inch rims are skipped: the rule would read
    225/70R19.5 as 225/70R19 (the scan has the same quirk). Sizes aren't
    filtered by the model entered: many records only say "All sizes", so
    a filter would hide real sizes.
- **Refreshing:** the copy is from brake-inspection `72a0ef9`. Rerun the
  script when the service's tire data changes; its `scripts/stage.sh`
  refreshes the NHTSA files before a deploy. The NHTSA files are in Git LFS,
  so run `git lfs pull` in the checkout first:
  `python3 packages/shared/scripts/export_tire_catalog.py ~/Documents/repos/brake-inspection`.
- **Search** (`utils/tireCatalog.ts`): case-insensitive, comparing letters and
  digits only ("as" finds "A/S"). Prefix matches come first, then the listed
  brands' models, then alphabetical.
  - With a make entered, only that brand's models are suggested. If the make
    has no models (or is only part of a name), all models are. This is how the
    scan's `TireLines.of` works.
  - Picking a model with no make entered fills in the make as well.
  - Sizes match from the start only ("225/4", or "2254" before it's
    formatted), in the catalog's order. A P or LT typed first stays on the
    sizes suggested. A whole size, or one with its load index after it,
    gets no suggestions.
- **Size format as it's typed** (`utils/tireSize.ts`, `formatTireSize`):
  the tech can type just the digits; the "/" and "R" go in once the digit
  after each is typed, so backspace works as usual. A typed Z becomes ZR at
  the rim, and a load index typed straight after the rim gets its space
  ("225/45R1794W" is 225/45R17 94W). Other shapes, and edits that leave a
  size half-formed, are only put in capitals, so a flotation size can still
  be typed.
- **Where:**
  - the scan review's Tire Make, Tire Model and Size, in the camera's dark
    style;
  - the inspection screen's Tire Make, Tire Model and Size, where "Enter
    Manually" lands when the scan request fails;
  - the Installed tab's make, model and size.
  - Also (2026-12-11): the inspection screen's vehicle Make and Model get
    the suggestions New Inspection has (the same `searchVehicleMakes` /
    `searchVehicleModels` lookups). A picked model fills an empty make, in
    one save, like a tire model.
  - Also (2026-12-11): Wheel lock key location, on New Inspection and the
    inspection screen, suggests the usual places
    (`constants/wheelLockKeyLocations.ts`, the user's list: Trunk, Cup
    holder, Passenger’s seat, Driver’s seat, Spare tire, Glove box, Passenger
    floor, Driver door pocket, Passenger door pocket, Backseat, Center
    console). The list is short, so all of it shows as soon as the empty
    field is tapped (`minQueryLength={0}`). They're only suggestions: the
    field still takes whatever the tech types, as the user asked.
  - Also (2026-12-11): Vehicle location, on both pages, the same way
    (`constants/vehicleLocations.ts`, the user's list): Front, Rear, Back
    and Side first, then Spot 1 to Spot 25. Both lists search with
    `utils/searchNames.ts` (contains, ignoring case and punctuation; names
    starting with what's typed first, then the list's order).
- **One component:** `VehicleAutocomplete` became `AutocompleteInput`. It
  takes the field props the tire fields need (half-width container, scan
  button, blur, error), and its list closes on blur. The rows are
  `SuggestionList`, in a light or a dark tone, shared with the scan review.
- **Lists scroll** (2026-12-11, asked for after the first cut showed only 4):
  `SuggestionList` holds up to 50 matches (`MAX_SUGGESTIONS`) in a nested
  `ScrollView`. About four rows show, the next one cut off, and the rest
  scroll. Past 50, typing more narrows faster than scrolling, and rendering
  hundreds of rows per keystroke would lag. This applies to every list,
  New Inspection's vehicle lists included (on iPad those used to show 6
  rows in a box that fit about 4).
- **Lists float** (2026-12-11, user's request): a list is drawn over the
  fields and sections below its field instead of pushing them down.
  - **Not with zIndex on the field.** The first version raised the field's
    container with `zIndex` while its list showed. On the New Architecture
    that changes the native views around the focused input: a layout-only
    view becomes a real one, and the differ reorders siblings by `zIndex`.
    The input is taken out of the window and put back, loses focus, and the
    keyboard closed as soon as it opened (reported on device).
  - **A floating layer instead** (`components/FloatingLayer.tsx`): a field
    renders `<FloatUnder anchorRef>`, which draws nothing in place and
    shows the list in its scroll view's layer: the scroll content's last
    child, absolutely placed under the field (`measureLayout` against the
    content, synchronous on Fabric), on top of everything and scrolling
    with the content. The field's own views never change.
    `KeyboardAwareScrollView` hosts the layer for the screens: it scrolls an
    open list above the keyboard (when the keyboard opens, too) and adds
    the list's height below the content, so the last fields' lists can get
    there. The scan review uses `FloatingLayerScrollView`.
  - **Touches go to the list too** (2026-12-11, reported: scrolling near
    the end of the vehicle location list closed the keyboard). Reproduced
    on the Android emulator: a drag that started where the list covered
    the Start Inspection button scrolled the page instead of the list.
    Android hands a touch to raised views first, and NativeWind's
    `shadow-*` classes raise views on Android (`shadow-sm` is elevation 1:
    every field card, the Start Inspection button), so the list, drawn on
    top but not raised, lost those touches. The layer now has an
    elevation (8, above the screens' shadows; no background, so no shadow
    of its own). The list also keeps every touch that starts on it: its
    container takes the ones no row takes (border, scroll bar, the space
    past the last row as it bounces) and doesn't give them to the page,
    whose tap-outside rule closes the keyboard, and its scroll view never
    closes the keyboard (`keyboardShouldPersistTaps="always"`). The
    keyboard closing itself didn't reproduce on Android, before or after;
    still to check on iPhone/iPad.
  - A list that would only repeat the field's value exactly isn't shown
    (tapping Make that says "Toyota" doesn't offer "Toyota").
- **Inputs keep their descenders** (2026-12-11): every `TextInput` sets its
  font size with `text-[16px]`-style classes. `text-base`, `text-lg` and
  `text-4xl` also set a line height, which clips the bottom of g, y and p in
  a single-line input (iOS especially). Text elsewhere keeps the usual
  classes.
- **Saving a picked model with its make:** on the inspection screen, the pick
  saves both in one update (`applyScannedFields`). Two `handleFieldChange`
  calls in one tick would each spread a stale `session` and `drafts`. Installed
  tires read storage on every save, so two saves in a row are fine there.

## Tasks

- [x] `export_tire_catalog.py`, `tireCatalog.json` (brake-inspection `72a0ef9`), `@brakewise/shared/tireCatalog`
- [x] `utils/tireCatalog.ts`: `searchTireBrands`, `searchTireModels`
- [x] `AutocompleteInput` (from `VehicleAutocomplete`), `SuggestionList`
- [x] Suggestions on the scan review, the inspection screen and the Installed tab
- [x] Tests: `tireCatalog`, `ScanModal`, `SessionDetail`
- [x] Sizes in the catalog (`TIRE_SIZES`), `searchTireSizes`, `formatTireSize`, on all three size fields
- [x] Tests: `tireSize`, plus size cases in `tireCatalog`, `ScanModal`, `SessionDetail`
- [x] Suggestion lists scroll (up to 50); vehicle Make/Model suggestions on the inspection screen
- [x] Wheel lock key location suggestions on New Inspection and the inspection screen (free text kept)
- [x] Vehicle location suggestions on both pages (Front, Rear, Back, Side, Spot 1–25; free text kept)
- [x] Suggestion lists float over the UI below; inputs' line heights dropped so descenders aren't clipped

### Before shipping
- [ ] Device check on both platforms:
  - tapping a suggestion with the keyboard open fills the field, rather than only closing the keyboard;
  - the list in a half-width column is readable on a small phone;
  - the review's list isn't hidden behind the keyboard on Android;
  - typing a size's digits puts the "/" and "R" in without the cursor
    jumping or characters doubling, and backspace takes them off (Android
    keyboards especially);
  - a list scrolls on its own, not the screen behind it (Android's nested
    scrolling), and a row tapped after scrolling is picked;
  - scrolling a list to its end and on past it, from anywhere on the list
    (over the field cards and the Start Inspection button under it too),
    scrolls the list and keeps the keyboard up; tapping outside the field
    and list still closes it;
  - tapping a field that suggests keeps the keyboard up (the reported bug),
    on both platforms and in the scan review;
  - a list floats over everything below it, including the next section and,
    on iPad in landscape, the column row below; the last fields' lists
    (Size, Installed size, Wheel lock key location on New Inspection)
    scroll fully above the keyboard;
  - g, y and p show in full in every input (fields, search, notes, scan
    review).
- [ ] OTA (JS only)
