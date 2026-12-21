# Phase 11: UI Refactors

**Goal:** Update visual design to light theme with rounded components and business-appropriate styling.

**Log:** `logs/11-ui-refactors.md`

---

## Tasks

### Theme Refactor
- [ ] Update `tailwind.config.js` with new color palette (light theme)
- [ ] Add border radius utilities for rounded components
- [ ] Update all screens/components to use new theme colors

### Header & Title Updates
- [ ] Update page titles to reflect business domain terminology
- [ ] Review and update AppHeader component styling

### Color Scheme Updates
- [ ] Define new brand colors based on user-provided design
- [ ] Update status colors (uploading, scored, failed)
- [ ] Update score colors (REPLACE, CHECK, PASS)

---

## User Input Required

**Before implementation, the user should provide:**

1. **Design Reference** - One of the following:
   - Example code showing desired color values and styling
   - Mockup/screenshot of desired appearance
   - Color palette specification (hex values)

2. **Business Terminology** - Preferred titles/labels for:
   - App header title
   - Session list screen title
   - Session detail screen title
   - Capture screen title
   - Any other terminology preferences

---

## Files to Modify

- `tailwind.config.js` - Color palette, border radius, theme values
- `app/_layout.tsx` - Header styling if needed
- `components/AppHeader.tsx` - Header component styling
- All screen files in `app/` - Update class names as needed
- All component files in `components/` - Update class names as needed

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
- 
- Visual inspection on device/emulator
- Ensure all screens reflect new theme consistently
- Verify readability and contrast ratios

---

## Commit

```
style: light theme with rounded components and updated branding
```

---

## Notes

This phase requires user input before implementation can begin. Prompt the user to provide design specifications (mockup, example code, or color values) before making changes.
