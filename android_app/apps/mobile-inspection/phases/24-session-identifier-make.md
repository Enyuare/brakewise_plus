# Phase 24: Session Identifier & Vehicle Make

**Goal:** Extend session creation with two new fields — a generic Identifier and an optional vehicle Make — replacing the license-plate-only requirement. A new `vehicle_makes` lookup table provides autocomplete data.

**Log:** `logs/24-session-identifier-make.md`

---

## Background

Currently, `create-session` requires a license plate (1-8 alphanumeric characters). Users need a more flexible identifier (customer ID, internal vehicle number, etc.) alongside or instead of the license plate. They also want to optionally record the vehicle make (Toyota, Honda, etc.) with fuzzy autocomplete.

---

## Design Decisions

- **Identifier OR License required, not both.** The user must fill in at least one of `identifier` or `licensePlate`. Make is always optional.
- **Identifier is freeform.** Minimum 2 characters, no format restriction beyond that. Label hint: "Customer or Vehicle internal Id".
- **Make uses fuzzy autocomplete.** After 2+ characters, the input filters the `vehicle_makes` table using case-insensitive substring/fuzzy matching. Re-filters on every keystroke (including backspace). User can select from the dropdown or type freely.
- **`vehicle_makes` table.** A new lookup table seeded with a hardcoded INSERT of common makes. This makes it easy to update the list later (via migration or in-app admin). No foreign key constraint — the session stores the make as free text.
- **New columns on `sessions`.** `identifier TEXT` (nullable) and `make TEXT` (nullable). Both synced to the `/metadata` endpoint.
- **Validation change.** `licensePlate` becomes nullable in the schema. Validation requires `identifier.length >= 2 OR isValidLicensePlate(licensePlate)`.

---

## Data Model

### New Table: `vehicle_makes`

```sql
CREATE TABLE vehicle_makes (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  name  TEXT NOT NULL UNIQUE
);
```

Seeded with common makes via INSERT (see Task 1).

### Schema Changes: `sessions`

```sql
ALTER TABLE sessions ADD COLUMN identifier TEXT;    -- nullable, freeform, min 2 chars
ALTER TABLE sessions ADD COLUMN make TEXT;           -- nullable, freeform (from autocomplete)
```

`license_plate` changes from `NOT NULL` to nullable.

---

## Sync Payload Changes

The sync payload (`services/sync.ts`) adds `identifier` and `make` fields to the session object sent to `/metadata`.

---

## Tasks

### Task 1: Database Schema & Migration

1. Add `identifier TEXT` and `make TEXT` columns to `sessions` table in `db/schema.ts`.
2. Make `licensePlate` nullable in the Drizzle schema.
3. Create the `vehicle_makes` table in `db/schema.ts`.
4. Seed `vehicle_makes` with common makes in `db/index.ts` initialization:
   Acura, Alfa Romeo, Aston Martin, Audi, Bentley, BMW, Buick, Cadillac, Chevrolet, Chrysler, Dodge, Ferrari, Fiat, Ford, Genesis, GMC, Honda, Hyundai, Infiniti, Jaguar, Jeep, Kia, Lamborghini, Land Rover, Lexus, Lincoln, Lucid, Maserati, Mazda, McLaren, Mercedes-Benz, Mini, Mitsubishi, Nissan, Polestar, Porsche, Ram, Rivian, Rolls-Royce, Subaru, Tesla, Toyota, Volkswagen, Volvo
5. Add a query to search `vehicle_makes` by partial name match (case-insensitive).

### Task 2: Create-Session UI Updates

1. Add Identifier text input above License Plate.
   - Label: "Identifier" with hint "(Customer or Vehicle internal Id)"
   - No format restriction, minimum 2 characters.
2. Add Make text input with autocomplete dropdown.
   - Triggers after 2+ characters typed.
   - Re-filters on every change (including backspace).
   - Fuzzy/substring match against `vehicle_makes` table.
   - User can select a suggestion or keep typing freely.
   - Optional field — no validation required.
3. Update validation: require Identifier (>= 2 chars) OR valid License Plate, but not both.
4. Update `handleCreate` to pass `identifier` and `make` to `createSession()`.

### Task 3: Query & Sync Updates

1. Update `createSession()` in `db/queries.ts` to accept and insert `identifier` and `make`.
2. Update sync payload in `services/sync.ts` to include `identifier` and `make`.
3. Update any types/interfaces that reference session fields.

### Task 4: Tests

1. Update existing session creation tests for new field requirements.
2. Add tests for validation logic (identifier OR license, not both required).
3. Add tests for `vehicle_makes` query (fuzzy search).

---

## UI Mockup (text)

```
┌─────────────────────────────────┐
│  Cars                           │
│  New Car Brake Inspection       │
│                                 │
│  Identifier                     │
│  (Customer or Vehicle internal Id) │
│  ┌─────────────────────────────┐│
│  │                             ││
│  └─────────────────────────────┘│
│                                 │
│  License Plate                  │
│  ┌─────────────────────────────┐│
│  │                             ││
│  └─────────────────────────────┘│
│                                 │
│  Make (optional)                │
│  ┌─────────────────────────────┐│
│  │ Toy                         ││
│  └─────────────────────────────┘│
│  ┌─────────────────────────────┐│
│  │ Toyota                    ✓ ││
│  └─────────────────────────────┘│
│                                 │
│  * Identifier or License Plate  │
│    is required                  │
│                                 │
│  [Cancel]  [Start Inspection]   │
└─────────────────────────────────┘
```

---

## Out of Scope

- Admin UI for managing vehicle makes (future phase).
- Make as a required field.
- Foreign key constraint between sessions.make and vehicle_makes.name.
