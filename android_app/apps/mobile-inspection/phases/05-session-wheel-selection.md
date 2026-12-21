# Phase 05: Session Wheel Selection UI

**Goal:** Replace session detail list with wheel-selection UI and car diagram.

**Log:** `logs/05-session-wheel-selection.md`

---

## Tasks

- [x] Update `app/session/[sessionId].tsx` to show four wheel buttons around a top-view car
- [x] Route each wheel button to `/capture` with `sessionId` + `wheel` params
- [x] Add `react-native-svg` + `react-native-svg-transformer` and update `metro.config.js`
- [x] Render the car SVG with off-white fill to match the theme
- [x] **Tests**: Manual verification

---

## Verification

```bash
# Run app
npm run web
```

Manual:
- Open a session, tap each wheel, and confirm capture launches.

---

## Commit

```
feat: add wheel selection session UI
```

---

## Notes

- Completed ahead of Phase 04; ensure wheel param is supported by capture flow when camera provider work lands.
