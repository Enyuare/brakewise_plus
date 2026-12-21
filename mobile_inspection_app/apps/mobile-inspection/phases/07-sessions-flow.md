# Phase 07: Wire Up Sessions Flow

**Goal:** Connect SessionsList and CreateSession to the database.

**Log:** `logs/07-sessions-flow.md`

---

## Tasks

- [ ] Replace stub data in SessionsList with database queries
- [ ] Implement CreateSession to save to database
- [ ] Implement DeleteSession as soft delete (`deletedAt`)
- [ ] Add loading and error states to SessionsList
- [ ] Add delete session gesture with confirmation/cancel
- [ ] Implement session search/filter by `licensePlate` and sort by `updatedAt`
- [ ] **Tests**: Sessions CRUD and list behavior

---

## Verification

```bash
# Run app
npm run android
```

Manual:
- Create real sessions, see them in the list, and confirm persistence after reload.

---

## Commit

```
feat: wire sessions list and creation to db
```

---

## Notes

Reference `docs/ARCHITECTURE.md` for:
- Session model
- UI routes
