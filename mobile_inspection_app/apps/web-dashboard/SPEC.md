# Business Rules Specification

These are the domain rules currently encoded in `src/types.ts` and `src/components/Dashboard.tsx`. This document is the source of truth for `src/shared/domain.ts`.

---

## Brake Pad Status

A wheel's brake status is derived from its measured pad thickness in millimeters.

| Condition | Status | Display Label |
|---|---|---|
| `mm < 4` | `REPLACE` | "REPLACE NOW" |
| `4 ≤ mm ≤ 7` | `CHECK` | "REPLACE SOON" |
| `mm > 7` | `PASS` | "PASS" |
| no measurement | `N/A` | "N/A" |
| measurement present but model is not confident | `CHECK IMAGE` | "CHECK IMAGE" |

`REPLACE` and `CHECK` display labels are intentionally more alarming than the raw status names. "REPLACE NOW" and "REPLACE SOON" are customer-facing; raw status values (`REPLACE`, `CHECK`) are used internally for logic and CSS class names.

---

## Wheel Confidence and Uncertainty

A wheel classification is considered **uncertain** when:
- `confidence` is `null`, or
- `score` is `null`, or
- the scoring service's `classificationText` is `"Uncertain"` (gate confidence below the model's threshold) or `"Cutoff"` (pad cut off by the frame), or
- for a single pad, `<side>_cut_off` is `true`

The two strings are a contract with the scoring service (brake-inspection repo); they live only in `SCORING_*_TEXT` in `packages/shared/src/brakeScoring.ts`.

An uncertain wheel may still have a `classificationMm` value, but it is treated as unreliable. When a wheel is uncertain, its status badge is shown in **gray** rather than the normal status color.

A wheel with `classificationMm = null` has no measurement at all — this is distinct from having a measurement with low confidence.

---

## Axle Status

Each vehicle has two axles (front, rear). Each axle has two wheels: driver-side and passenger-side.

The effective status of an axle is determined as follows, in priority order:

1. If neither wheel on the axle exists → `N/A`
2. If neither wheel has a `classificationMm` value → `CHECK IMAGE`
3. Among wheels that **do** have a `classificationMm`:
   - Prefer **certain** wheels (non-null confidence and score)
   - If no certain wheels exist, fall back to uncertain wheels
   - Among the candidate wheels, pick the one with the **worst** status (lowest mm, i.e. most worn)
4. The axle takes the status of that worst wheel

The axle status is shown as a badge on the car diagram in the inspection row.

---

## Best Wheel (Worst Condition)

When identifying which wheel on an axle represents the worst condition, use the **lowest `score`** value. Score is a continuous model output where lower = more worn. This is used to select which wheel image to show as the representative for an axle.

---

## Wheel Status Override Display

A wheel's image badge normally shows its own derived status. However, if the **axle effective status** differs from the wheel's individual status, the badge shows the axle status instead, with a visual indicator that the recommendation comes from the other wheel on that axle.

---

## Axle Layout

Wheels are organized into axles by their `location` field:

| Location string | Axle | Side |
|---|---|---|
| `driver_front` | front | driver |
| `passenger_front` | front | passenger |
| `driver_rear` | rear | driver |
| `passenger_rear` | rear | passenger |

An inspection record may have 1–4 wheels. Missing wheels are treated as absent (not as `N/A`).

---

## Display Name Formatting

Wheel location strings use underscore-separated lowercase. Display names are title-cased with spaces:

- `driver_front` → "Driver Front"
- `passenger_rear` → "Passenger Rear"

---

## CSS Class Names

Status values map to CSS class names by lowercasing and replacing spaces with hyphens:

- `PASS` → `pass`
- `CHECK` → `check`
- `REPLACE` → `replace`
- `N/A` → `n/a`
- `CHECK IMAGE` → `check-image`

---

## Review / Audit Trail

An inspection session can be marked as "Reviewed with Customer." This is a one-way action — once reviewed, it cannot be un-reviewed through the UI.

- Review is recorded server-side with the unique session GUID and the session's original `createdAt` timestamp.
- The server is idempotent: submitting a review for an already-reviewed session returns the original review timestamp without creating a duplicate record.
- `reviewedAt` is shown as a date in the UI once set.

---

## Demo Device

Device ID `DEMO` is a special case that returns a hardcoded set of customer vehicle IDs rather than querying live data. This allows demonstration without a real device.

---

## Out of Scope for `domain.ts`

The following are *not* business rules and belong elsewhere:

- How inspections are fetched from BigQuery (server concern)
- How images are proxied or cached (server concern)
- React component structure and rendering (client concern)
- Shop access control / device ID resolution (server concern)
- Date range filtering parameters (API contract)
