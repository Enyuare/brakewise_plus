# Phase 42 Implementation Log

## 2026-12-04 - Claude

Branch `feat/tread-depth-picker` (from `main`).

- `utils/treadDepth.ts`: `TreadDepthScale` / `THIRTY_SECONDS_SCALE` (0–32) / `TREAD_DEPTH_SCALE`, `treadMmToScaleValue`, `formatTreadDepth(mm)`. Removed `sanitizeTreadInput`, `parseTreadInput`, `treadMmToInput`, `treadInputToThirtySeconds`, `MAX_TREAD_THIRTY_SECONDS` (only the tread screen used them).
- `components/WheelPicker.tsx`: `Animated.ScrollView`, `snapToInterval`, `decelerationRate="fast"`. The scroll handler is created once (`Animated.event`, native driver); row interpolations are memoized. A row is selected on `onMomentumScrollEnd`, on `onScrollEndDrag` when no momentum starts within 120 ms, on a tap, and on screen-reader increment/decrement. `onIndexChanging` fires when the centered row changes mid-scroll. The opening row is scrolled to on first layout, since Android doesn't reliably apply `contentOffset`.
- `components/LabeledInput.tsx`: `FieldCard` extracted (same markup); `LabeledInput` = `FieldCard` + `TextInput`. New `PickerField` = `Pressable` `FieldCard` + text.
- `components/TreadDepthSheet.tsx`: transparent `Modal`, backdrop fade + sheet slide (native driver), Done / backdrop / Android back close it. It saves only rows that differ from the last saved row.
- `app/tread-depth.tsx`: state is `depthsMm` (stored mm; tool readings go in as-is); errors / blur check / "0 to 32" removed; `KeyboardAwareScrollView` → `ScrollView`; the first-empty-groove check uses `== null` so 0 mm counts as filled.

**Verification:** `npm test` 442 passing (41 suites), `npx tsc --noEmit` clean, `npm run lint` 0 errors (3 pre-existing warnings). `expo-doctor` reports the same 3 dependency checks as `main` (no dependency changes here). Not yet run on a device.

## 2026-12-04: Tread tool check

User confirmed the picker works and looks right on both platforms. Then checked the tool's automatic flow (Phase 37 rules) against the new screen:
- Unchanged: `capture.tsx` / `brakeCapture.ts` (lasers, capture button, LED), `brakeWiseDevice.ts`, `services/treadTool.ts`, and both native modules. Only `app/tread-depth.tsx` consumes measurements.
- Still true: Outer is selected when a tool is connected on open (or plugged in later); each reading saves full-precision mm and moves Outer → Center → Inner; with nothing selected, a reading fills the first empty groove and is ignored once all three are filled; an invalid reading shows the notice, which clears on the next reading or a picked depth. The flow needs no touch on the screen, so the sheet never opens.
- Re-subscribing (effect deps `depthsMm`, `selected`) now happens once per settled wheel instead of once per keystroke. On Android, `removeListeners` only decrements a count and never closes the MIDI device; iOS has no `OnStopObserving`.
- Fixed: a tool reading during the sheet's 180 ms closing animation unmounted it, and the animation's finish still called `onClose`, which could close a picker opened right after. The sheet now stops its animation on unmount and calls `onClose` only when the animation finished.
- New tests: a reading that interrupts a settling wheel wins; a reading during the closing animation doesn't close the next picker; picking a depth clears the invalid-reading notice.

**Verification:** `npm test` 445 passing (41 suites), `npx tsc --noEmit` clean, `npm run lint` 0 errors (3 pre-existing warnings).

## 2026-12-04: Sheet buttons

User asked for Apply To All, Next and Done in the sheet: Apply To All and Done close it; Next goes to the next empty groove and isn't shown when none is empty.
- `TreadDepthSheet`: a footer row of three buttons (same style as `ReportIssueSheet`'s footer); Done moved there from the header. New props `onApplyToAll(mm)` and `onNext?()` (left out = Next hidden).
- Next keeps the sheet (and its `Modal`) mounted: the screen no longer keys the sheet by groove. The sheet resets its wheel state when `positionLabel` changes (state adjusted during render) and keys the `WheelPicker` by groove, so it starts on that groove's depth.
- The centered row is now state, so Apply To All can be disabled on "—". It re-renders only when the centered row changes; the wheel's animation stays on the native driver.
- "Saved row" ref replaced by comparing with `depthMm`: a row stands for the saved depth when it's the saved depth's own row, so a tool reading's exact mm is kept on open/close and copied by Apply To All.
- `app/tread-depth.tsx`: `nextEmptyPosition()` (Outer → Center → Inner, wrapping, skipping the current groove); Next calls `openPicker`, so the selection (and the tool's target) moves with it. `saveDepth(position, mm)` became `saveDepths(partial)`, one upsert for Apply To All; `upsertWheelMetadata` skips undefined fields.
- New tests (7): Next mid-spin saves and moves on; Next skips filled grooves and wraps, and is hidden when none is empty; Apply To All mid-spin saves all three in one upsert and closes; Apply To All disabled on "—"; Apply To All copies a tool reading's exact mm; a reading fills the groove Next moved to.

**Verification:** `npm test` 452 passing (41 suites), `npx tsc --noEmit` clean, `npm run lint` 0 errors (3 pre-existing warnings).

## 2026-12-07: Done goes back

User asked that Done return to the previous screen.
- `TreadDepthSheet`: new `onDone`, called once the sheet has slid away after Done (same save-the-centered-row step first). The backdrop, Android back and Apply To All still call `onClose` and keep the tech on the tread screen.
- `app/tread-depth.tsx`: `onDone` clears `pickerPosition` (so the transparent `Modal` doesn't cover the screen below during the pop) and calls `router.back()`. Both entry points (session `push`; capture-complete `replace`) have the session screen below, which reloads wheel metadata in `useFocusEffect`.
- A tool reading during Done's 180 ms slide-away unmounts the sheet first, so `onDone` isn't called and the tech stays to see the reading (asserted in the existing race test).
- New test: Done goes back only after the slide-away, with one save; the backdrop and Apply To All tests assert no navigation.

**Verification:** `npm test` 453 passing (41 suites), `npx tsc --noEmit` clean, `npm run lint` 0 errors (3 pre-existing warnings).

## 2026-12-07: Apply To All goes back too

User asked that Apply To All also act as Done. After saving all three grooves (one upsert), the sheet now slides away and calls `onDone`, which goes back to the session. `onClose` is left for the backdrop and Android back. The Apply To All test now expects the navigation, after the slide-away; the disabled-on-"—" test checks a tap neither saves nor navigates.

**Verification:** `npm test` 453 passing (41 suites), `npx tsc --noEmit` clean, `npm run lint` 0 errors (3 pre-existing warnings).

## 2026-12-07: Next goes left to right

User asked that Next follow the fields left to right: Inner → Center → Outer when Inner is on the left (passenger wheels), Outer → Center → Inner when Outer is on the left (driver wheels), and from any field go to the one on its right, cycling back to the left.
- `nextEmptyPosition()` now takes the screen's `visiblePositionOrder` instead of the tool's `POSITION_ORDER`. It still skips grooves that already have a depth, and Next stays hidden when no other groove is empty (the earlier request). The tool's hands-free order is unchanged.
- New tests: on a passenger wheel, Center → Outer → (cycle) Inner → Center; on a driver wheel, Center → Inner → (cycle) Outer.
- Flaky test fixed: "keeps the row the wheel was on when Done is tapped mid-spin" failed 2 runs in 3 in the full suite. Jest has no native animation driver, so the sheet's slide-away runs in JS, and the first close in the file took ~0.5–1 s, past `waitFor`'s 1 s default under parallel load. The waits on the sheet closing now use `SHEET_CLOSE_WAIT` (5 s). On a device the native driver runs the animation, so the app itself isn't slow.

**Verification:** `npm test` 455 passing (41 suites), 5 full runs in a row; `npx tsc --noEmit` clean; `npm run lint` 0 errors (3 pre-existing warnings).
