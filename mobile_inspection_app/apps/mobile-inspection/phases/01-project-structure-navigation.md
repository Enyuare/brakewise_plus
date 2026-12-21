# Phase 01: Project Structure & Navigation Stubs

**Goal:** Runnable app skeleton with all screens navigable using stub data.

**Log:** `logs/01-project-structure-navigation.md`

---

## Tasks

- [x] Set up file-based routing with Expo Router (stack navigation)
- [x] Create screen files:
  - `app/index.tsx` — SessionsList
  - `app/create-session.tsx` — CreateSession modal
  - `app/session/[sessionId].tsx` — SessionDetail
  - `app/photo/[photoId].tsx` — PhotoDetail
- [x] Create directory structure for supporting modules (`db/`, `services/`, `queue/`, `store/`, `utils/`)
- [x] Add stub data to screens for visual testing
- [x] Update theme constants with industrial dark colors
- [x] Create reusable components: `SessionListItem`, `PhotoListItem`, `CaptureButton`
- [x] **Tests**: Manual verification

---

## Verification

```bash
# Run app
npm run web
```

Manual:
- Navigate all screens and confirm stub data renders.

---

## Commit

```
feat: project structure and navigation stubs
```

---

## Notes

Reference `docs/ARCHITECTURE.md` for:
- Screen list and routes
- File structure
