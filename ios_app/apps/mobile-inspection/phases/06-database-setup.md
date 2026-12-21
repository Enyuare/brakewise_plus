# Phase 06: Database Setup (Drizzle + expo-sqlite)

**Goal:** Implement persistent storage for sessions and photos.

**Log:** `logs/06-database-setup.md`

---

## Tasks

- [ ] Install `expo-sqlite` and `drizzle-orm`
- [ ] Define schema in `db/schema.ts` (sessions, photos)
- [ ] Implement database initialization in `db/index.ts`
- [ ] Implement queries in `db/queries.ts`:
  - CRUD for sessions
  - CRUD for photos
  - Status update helpers
- [ ] Add indexes for performance
- [ ] **Tests**: Basic persistence checks (manual or automated)

---

## Verification

```bash
# Run app
npm run android
```

Manual:
- Create sessions and photos via console/test and confirm persistence across reload.

---

## Commit

```
feat: add sqlite + drizzle data layer
```

---

## Notes

Reference `docs/ARCHITECTURE.md` for:
- SQLite schema
- Data model
