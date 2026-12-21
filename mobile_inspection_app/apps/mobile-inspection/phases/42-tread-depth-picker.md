# Phase 42: Tread Depth Picker

**Goal:** Techs pick each groove's tread depth from a wheel, like the Apple
Timer app, instead of typing it on a number pad.

**Log:** logs/42-tread-depth-picker.md

---

## Design Decisions

- **Layout:** the Outer / Center / Inner fields look as before (`FieldCard`,
  the card style pulled out of `LabeledInput`). Tapping one highlights its
  groove and opens a bottom sheet (`TreadDepthSheet`) with one wheel and
  three buttons (2026-12-04, user's request):
  - **Apply To All** gives all three grooves the depth on the wheel, then
    finishes like Done (2026-12-07, user's request). Disabled while the
    wheel is on "—". On a tool reading's own row it copies the reading's
    exact mm.
  - **Next** saves the row the wheel is on and moves the sheet to the next
    empty groove to the right, left to right as the fields appear, cycling
    back to the leftmost (2026-12-07, user's request): Outer → Center →
    Inner on driver wheels, Inner → Center → Outer on passenger wheels.
    Hidden when no other groove is empty. The tool then fills the groove
    Next moved to, as Next also moves the selection. The tool's own
    hands-free order stays Outer → Center → Inner.
  - **Done** closes the sheet, then goes back to the previous screen (the
    session; 2026-12-07, user's request). The backdrop and Android back only
    close the sheet.
- **Values:** "—" (not measured), then whole 32nds from 0 to 32. A depth saves
  as soon as the wheel comes to rest (no Save button, as before); Done, Next
  and Apply To All use the row the wheel was on if it was still spinning. Opening and closing
  without picking saves nothing, so a tool reading's finer mm value is kept.
- **Unit in one place:** `TREAD_DEPTH_SCALE` in `utils/treadDepth.ts` (values,
  suffix, spoken unit, mm conversion). US and Canadian shops both measure in
  32nds. A metric scale later is a new `TreadDepthScale`; if it varies by shop,
  choose it from `CustomerConfig`. Storage and sync stay in mm, so the
  dashboard and Dataform are unaffected.
- **Wheel built in-house, JS only** (`components/WheelPicker.tsx`): no
  third-party picker (decided 2026-12-04). iOS's wheel is `UIPickerView`;
  Android's counterpart (`NumberPicker`) has no maintained React Native wrapper,
  and `@expo/ui`'s wheel is a dropdown on Android. The wheel is a `ScrollView`
  snapping to rows (each platform's own scroll physics), with rows tilted and
  faded by core `Animated` on the native driver. No new dependency or native
  code, so it ships by OTA. No haptics (needs a native module).
- **Accessibility:** the wheel is `adjustable` (swipe up/down steps one row),
  as VoiceOver treats `UIPickerView`.
- **Tread tool:** unchanged flow. A reading fills the selected groove and
  closes an open picker. A 0 mm reading now counts as filled when looking for
  the first empty groove.

## Tasks

- [x] `TREAD_DEPTH_SCALE`, `treadMmToScaleValue`, `formatTreadDepth(mm)`; typed-input helpers removed
- [x] `WheelPicker`, `FieldCard` + `PickerField`, `TreadDepthSheet`
- [x] Tread screen: depths kept in mm, picker fields and sheet, plain `ScrollView`
- [x] Tests: `WheelPicker`, `treadDepth`, `TreadDepth`
- [x] Sheet buttons: Apply To All, Next (to the next empty groove), Done
- [x] Next goes left to right in the fields' on-screen order, cycling
- [x] Done and Apply To All go back to the previous screen once the sheet has slid away

### Before shipping
- [x] Device QA on both platforms: works and looks right (user, 2026-12-04)
- [x] Tread tool's automatic flow checked in code and tests; fixed a picker-closing race (log, 2026-12-04)
- [ ] Device check of the new sheet buttons (Apply To All, Next, Done) on both platforms, including a small phone (three buttons in one row); Next left to right on a driver and a passenger wheel; Done and Apply To All land on the session with the new depths showing
- [ ] With the tool plugged in on a device: hands-free Outer → Center → Inner, and a reading while the sheet is open closes it and fills that groove
- [ ] OTA (JS only, runtime 1.3.1)
