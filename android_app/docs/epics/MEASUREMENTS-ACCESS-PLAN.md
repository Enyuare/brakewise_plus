# Measurement Access & Mobile Parity — Implementation Plan

Status: **Steps 1–3 implemented.**

**Correction to Step 3, applied during implementation**: 3.1 originally proposed two routes (`/customer-config/shop`, `/customer-config/device`), each independently validating. That was rejected in review — there is **one** route (`/api/customer-config`, unchanged from before), which checks `shopId` first, then `deviceId`, and dispatches to the matching function; if neither is present it returns 400 with `{ error: "deviceId or shopId required" }`. The two functions (`resolveCustomerConfigForShop`/`resolveCustomerConfigForDevice`) are implemented exactly as originally planned — only the route layer changed. See 3.1 below for the actual shipped shape.

**Changes since revision 2**: reorganized around three sequential steps instead of three topics. Steps 1–2 are a same-day patch release with zero shared-code refactors; Step 3 is the full release that supersedes Step 1's temporary default and does the BigQuery/refactor work from revision 2.

| Step | Ships | Scope |
|---|---|---|
| 1 | Patch (today) | One-line mm display on the photo screen + flip the default customer to DEALER |
| 2 | Patch (today) | Editable session identifier |
| 3 | Full release (later) | Real `has_access` from BigQuery, shared display-logic refactor, `ServiceShopStatus` 3-tier collapse |

---

## Step 1 — ShowMm on the photo screen (one-line change) + default to DEALER

Two small, independent changes. Neither touches `packages/shared`.

### 1.1 Show the mm value on `photo/[photoId].tsx`

No refactor, no new shared fields — `display.showMm`, `display.isUncertain`, and `photo.classificationMm` all already exist today. Add one conditional block to the existing "scored" rendering, right after the Result row:

```tsx
{display?.showMm && photo.classificationMm != null && !display.isUncertain && (
  <Text className="text-sm text-brand-text-secondary mb-4">
    ~{photo.classificationMm.toFixed(1)} mm
  </Text>
)}
```

No actual-mm (`wheel_metadata`), no disclaimer footnotes, no "no estimate available" fallback copy — that richer version is Step 3, and it will replace this block with the shared `estimatedMmText` field once that exists.

### 1.2 Default customer to DEALER instead of SERVICE_SHOP

Today, every fallback path returns `SERVICE_SHOP_DEFAULT` (`showMm: false`), so 1.1 would never actually render anything for any real device — none of the real device/shop IDs are in the hardcoded map, so they all fall through to `SERVICE_SHOP_DEFAULT`. To make mm visible today, the fallback needs to become `DEALER_DEFAULT` (`showMm: true`) — a values-unchanged swap of *which* existing constant is referenced, not a refactor:

| File | Change |
|---|---|
| `apps/mobile-inspection/context/CustomerConfigContext.ts` | `createContext<CustomerConfig>(SERVICE_SHOP_DEFAULT)` → `createContext<CustomerConfig>(DEALER_DEFAULT)` |
| `apps/mobile-inspection/app/_layout.tsx` | `useState<CustomerConfig>(SERVICE_SHOP_DEFAULT)` → `useState<CustomerConfig>(DEALER_DEFAULT)` |
| `apps/mobile-inspection/services/appConfig.ts` | All three fallback returns (`!response.ok`, invalid shape, `catch`) → `DEALER_DEFAULT` |
| `apps/web-dashboard/src/server/routes/customerConfig.ts` | `resolveCustomerConfig`'s two fallbacks (`if (!id)`, `.get(id) ??`) → `DEALER_DEFAULT` |

`SERVICE_SHOP_DEFAULT`/`DEALER_DEFAULT` themselves are **not redefined** — same values as today. Only the reference at each fallback site changes. The one explicit map entry that intentionally points a specific known ID at `SERVICE_SHOP_DEFAULT` stays untouched.

**Important consequence, not a mobile-only change**: `resolveCustomerConfig` is the same function behind both `/api/customer-config` (mobile, by `deviceId`) and `/api/access/:shopId` (web, by `shopId`) — that's exactly the "one ambiguous function" shape flagged as bad design last round, and it's *why* it can't be cleanly scoped to mobile-only without doing part of the Step 3 split early. Flipping its fallback therefore also flips the default for any web shop not in the hardcoded map: web's `InspectionRow.tsx`/`WheelModal.tsx` mm-tooltip code is already shipped and already keys off `customerConfig.showMm`, so it will start showing mm tooltips for those shops too, with no web code changes. If you want Step 1 scoped to mobile only, the shop/device split would need to move up from Step 3 into Step 1 — let me know if that's worth doing now instead of accepting the shared side effect.

**This is deliberately temporary.** Step 3 replaces `resolveCustomerConfig` entirely with `resolveCustomerConfigForShop`/`resolveCustomerConfigForDevice`, which compute `showMm` from real `has_access` data and fail closed (`showMm: false`) on lookup failure — the opposite default from Step 1. Step 3 also reverts the three mobile-local fallback sites (1.2's context/layout/appConfig changes) back to `SERVICE_SHOP_DEFAULT`, since "can't reach the config server at all" should fail closed once real access control exists, not fail open. Worth a one-line comment at each swapped site noting it's temporary pending the real access-control work, since `DEALER_DEFAULT` as a blanket fallback isn't self-explanatory otherwise.

**Correction after first test pass**: swapping the *server's* fallback alone doesn't actually make mm visible on a real device, because that code only takes effect once `apps/web-dashboard` is redeployed — the mobile app's `getCustomerConfig()` fetch hits the already-running Cloud Run service, which still returns the old `SERVICE_SHOP_DEFAULT` (or an explicit `SERVICE_SHOP_DEFAULT` map entry) and overwrites the client's local `DEALER_DEFAULT` the moment the fetch succeeds. Depending on a deploy defeats the point of a same-day patch, so `getCustomerConfig()` in `appConfig.ts` now forces `showMm: true` on whatever the server returns (`{ ...data, showMm: true }`), keeping `type` server-driven so DEALER/SERVICE_SHOP pill vocabulary is unaffected. The server-side fallback swap is left in place as harmless forward-looking groundwork, but it is not what's actually fixing mobile's display today — the client-side force is.

### Testing (before moving on)

- Manual: launch mobile, view a scored photo, confirm the mm line now renders.
- `PhotoDetail.test.tsx`: currently doesn't mock `CustomerConfigContext` at all. Add a case wrapping the component in `CustomerConfigContext.Provider` with `showMm: true` (mm renders) and one with `showMm: false` (mm does not render) — don't rely on the ambient default for coverage, since that default is exactly what Step 3 will later change.

---

## Step 2 — Allow identifier edits

Unchanged from the last round of review — no feedback on this part, and it has no dependency on Step 1 or Step 3 (pure local SQLite/UI state).

### 2.1 Current gap

`session/[sessionId].tsx` displays `session.identifier || session.licensePlate || "No ID"` as the primary heading, but the only wired-up edit affordance (`isEditingPlate`/`editedPlate`/`handleStartEditPlate`/`handleSavePlate`) always targets `licensePlate` — tapping the heading edits the wrong field whenever `identifier` is what's actually shown. `identifier` is otherwise write-once, set only in `create-session.tsx`.

`updateSession`'s type signature already includes `identifier` (`Partial<Pick<Session, "licensePlate" | "identifier" | "make" | "updatedAt">>`), so **no schema or query-layer change is needed** — only the screen's state/UI.

### 2.2 Planned change

Generalize the single-field edit state to track *which* field is being edited:

```tsx
type EditableField = "identifier" | "licensePlate";
const [editingField, setEditingField] = useState<EditableField | null>(null);
const [editedValue, setEditedValue] = useState("");
const editInputRef = useRef<TextInput>(null);

const startEdit = (field: EditableField) => {
  setEditedValue((field === "identifier" ? session?.identifier : session?.licensePlate) ?? "");
  setEditingField(field);
  setTimeout(() => editInputRef.current?.focus(), 100);
};

const saveEdit = () => {
  if (!session || !sessionId || !editingField) return;
  const trimmed = editedValue.trim();
  const value = editingField === "licensePlate" ? trimmed.toUpperCase() : trimmed;
  if (value && value !== session[editingField]) {
    updateSession(sessionId, { [editingField]: value, updatedAt: Date.now() });
    setSession({ ...session, [editingField]: value });
  }
  setEditingField(null);
};

const headingField: EditableField = session.identifier ? "identifier" : "licensePlate";
```

Heading tap starts editing whichever field it's currently displaying (`headingField`); the license-plate subheading (shown today only when both fields are set) becomes its own small tappable target for `licensePlate` specifically, so a tech can still fix a mis-scanned plate once an identifier exists.

### 2.3 Casing — do not reuse license plate's uppercase rule

License plate forces `.toUpperCase()`. `identifier`'s only existing input (`create-session.tsx`) has no `autoCapitalize` prop and no case-forcing on save — free-form text. The plan above branches on `editingField` so identifier edits preserve whatever case the tech types.

### Open questions

- **"No ID" default**: when neither field is set, the plan above defaults the heading tap to start a `licensePlate` edit (today's exact behavior, unchanged). Alternative: default to `identifier` instead, since it's the modern/primary field per `create-session.tsx`.
- **Validation on edit**: `create-session.tsx` requires `identifier.trim().length >= 2` at creation. The plan mirrors license-plate editing's looser rule (save if non-empty and changed, no minimum length). Keep it loose, or re-enforce the 2-character minimum on edit too?

### Testing (before moving on)

- New test file for `session/[sessionId].tsx` following `PhotoDetail.test.tsx`'s render+mock pattern (mock `expo-router`, `db/queries`) — no existing test covers this screen. Cover: tapping the heading when `identifier` is set edits `identifier`; tapping it when only `licensePlate` is set edits `licensePlate`; tapping the plate subheading edits `licensePlate` even when `identifier` is primary.

---

## Step 3 — Refactors, real BigQuery access data, and everything else

Full release, no rush. Supersedes Step 1's temporary default.

### 3.1 `resolveCustomerConfig` → two explicit functions, two routes

Replaces the single ambiguous function/route entirely (not incrementally — this is a full replacement of what Step 1 touched).

```ts
// apps/web-dashboard/src/server/routes/customerConfig.ts
const CUSTOMER_TYPE_BY_ID = new Map<string, CustomerType>([
  ["e2e170db-af25-4cfb-abcc-bd3b624ff287", "SERVICE_SHOP"],
  ["a11d84e5-cea3-465e-a3c0-9e2eaf3a055a", "DEALER"],
  ["08dd5455-ccf8-4c24-86a7-953b1a25875f", "DEALER"],
]);

function resolveCustomerType(id: string): CustomerType {
  return CUSTOMER_TYPE_BY_ID.get(id) ?? "SERVICE_SHOP";
}

export async function resolveCustomerConfigForShop(shopId: string): Promise<CustomerConfig> {
  const type = resolveCustomerType(shopId);
  let showMm = false;
  try {
    showMm = await getMeasurementsAccessByShopId(shopId);
  } catch (error) {
    console.error("[customerConfig] measurements_access lookup failed for shop:", error);
  }
  return { type, showMm };
}

export async function resolveCustomerConfigForDevice(deviceId: string): Promise<CustomerConfig> {
  const type = resolveCustomerType(deviceId);
  let showMm = false;
  try {
    showMm = await getMeasurementsAccessByDeviceId(deviceId);
  } catch (error) {
    console.error("[customerConfig] measurements_access lookup failed for device:", error);
  }
  return { type, showMm };
}
```

**As shipped**: one route, not two. It checks `shopId` first, then `deviceId`, and dispatches to the matching function — no rejection of "both provided" (shopId simply wins if somehow both are sent), and 400 only when neither is present:

```ts
route.get("/customer-config", async (c) => {
  const shopId = c.req.query("shopId");
  const deviceId = c.req.query("deviceId");

  if (shopId) {
    return c.json(await resolveCustomerConfigForShop(shopId) satisfies CustomerConfig);
  }
  if (deviceId) {
    return c.json(await resolveCustomerConfigForDevice(deviceId) satisfies CustomerConfig);
  }
  return c.json({ error: "deviceId or shopId required" }, 400);
});
```

This replaces the same `/api/customer-config` path that already existed pre-Step-3 — mobile's fetch URL (`/api/customer-config?deviceId=...`) didn't need to change.

Call sites:
- `access.ts`: `await resolveCustomerConfigForShop(shopId)`.
- `appConfig.ts`, `_layout.tsx`, `CustomerConfigContext.ts`: reverted the three Step-1 fallback references from `DEALER_DEFAULT` back to `SERVICE_SHOP_DEFAULT` — see the callout in 1.2. Real access control exists now, so "can't reach the server" fails closed again.

New BigQuery queries in `apps/web-dashboard/src/server/queries.ts` (same `bq` client/style as `getShopDevices`/`getShopLogo`):

```ts
interface AccessRow { has_access: boolean; }

export async function getMeasurementsAccessByShopId(shopId: string): Promise<boolean> {
  const [rows] = await bq.query({
    query: `
      SELECT ma.has_access
      FROM \`ati-inspections.dataform_intermediate.measurements_access\` ma
      JOIN \`ati-inspections.dataform_intermediate.customers\` c ON c.name = ma.customer_name
      WHERE c.shop_id = @shop_id
      LIMIT 1
    `,
    params: { shop_id: shopId },
  });
  return (rows as AccessRow[])[0]?.has_access ?? false;
}

export async function getMeasurementsAccessByDeviceId(deviceId: string): Promise<boolean> {
  const [rows] = await bq.query({
    query: `
      SELECT ma.has_access
      FROM \`ati-inspections.dataform_intermediate.measurements_access\` ma
      JOIN \`ati-inspections.dataform_intermediate.customers\` c ON c.name = ma.customer_name
      JOIN \`ati-inspections.dataform_intermediate.devices\` ad ON ad.customer_id = c.shop_id
      WHERE ad.device_id = @device_id
      LIMIT 1
    `,
    params: { device_id: deviceId },
  });
  return (rows as AccessRow[])[0]?.has_access ?? false;
}
```

**Not verified against the live schema** — no authenticated `bq`/`gcloud` session in this environment. Worth a `bq show` on `customers`/`measurements_access` before writing code.

**Rollout risk**: defaulting unresolvable customers to `showMm: false` means any existing customer not yet in `measurements_access` loses mm visibility (a real regression, not just a new gate) the moment this ships — worth confirming table coverage first. This risk didn't exist under Step 1's temporary DEALER default, which is part of why Step 1 is a reasonable stopgap rather than rushing this step.

### 3.2 `ServiceShopStatus` consolidates to three tiers

Previously-unmentioned customer request, now folded in: `GREEN | YELLOW_GREEN | YELLOW | YELLOW_RED | RED` → `GREEN | YELLOW | RED` (`N/A`/`CHECK IMAGE` untouched — different concept, not a color tier). Same mm breakpoints; 3.5 and 6 stop being their own tiers and merge into the neighboring one:

```ts
// packages/shared/src/domain.ts
export type ServiceShopStatus = "GREEN" | "YELLOW" | "RED" | "N/A" | "CHECK IMAGE";

// ≤5 → RED (was: ≤3.5 RED, ≤5 YELLOW_RED)
// <7 → YELLOW (was: ≤6 YELLOW, <7 YELLOW_GREEN)
// ≥7 → GREEN (unchanged)
export function classificationMmToServiceShopStatus(mm: number | null): ServiceShopStatus {
  if (mm == null) return "N/A";
  if (mm <= 5) return "RED";
  if (mm < 7) return "YELLOW";
  return "GREEN";
}

const SERVICE_SHOP_PILL: Record<ServiceShopStatus, PillStyle> = {
  RED: { label: "INSPECT", color: "red" },
  YELLOW: { label: "NORMAL", color: "yellow" },
  GREEN: { label: "NORMAL", color: "green" },
  "N/A": { label: "N/A", color: "gray" },
  "CHECK IMAGE": { label: "CHECK IMAGE", color: "gray" },
};
```

`WheelStatus` (dealer-facing) already had no yellow-green/yellow-red split — untouched.

This makes `orange`/`lime` dead `PillColor` values (grep-confirmed: only ever referenced from the two tiers being removed). Plan removes them from `PillColor`, `PILL_COLOR_CLASS` (web), `PILL_BG`/`PILL_BORDER` (mobile), and `.pill-lime`/`.pill-orange` in `index.css`. **Open question**: keep them defined for a future tier instead of deleting?

### 3.3 Centralize mm rounding in `WheelDisplayResult`

The "logic (rounding, etc)" from the original ask — `.toFixed(1)` and the "is this showable" check currently live inline (slightly differently) in `InspectionRow.tsx`/`WheelModal.tsx`, and don't exist on mobile at all (Step 1 added a temporary inline version). `getWheelDisplayResult` already has everything needed:

```ts
export interface WheelDisplayResult {
  isUncertain: boolean;
  dealerStatus: WheelStatus;
  serviceShopStatus: ServiceShopStatus;
  pill: PillStyle;
  showMm: boolean;
  estimatedMmText: string | null; // NEW — "~5.3 mm", pre-rounded; null when showMm is false or there's no certain measurement
}

export function getWheelDisplayResult(input: {
  mm: number | null | undefined;
  confidence: number | null | undefined;
  modelScore: number | null | undefined;
  customer: CustomerConfig;
}): WheelDisplayResult {
  const mm = input.mm ?? null;
  const isUncertain = isWheelUncertain(input.confidence, input.modelScore);

  const dealerStatus: WheelStatus =
    mm == null ? "N/A" : isUncertain ? "CHECK IMAGE" : classificationMmToStatus(mm);
  const serviceShopStatus: ServiceShopStatus =
    mm == null ? "N/A" : isUncertain ? "CHECK IMAGE" : classificationMmToServiceShopStatus(mm);
  const pill = input.customer.type === "SERVICE_SHOP" ? SERVICE_SHOP_PILL[serviceShopStatus] : DEALER_PILL[dealerStatus];

  const estimatedMmText = mm != null && !isUncertain && input.customer.showMm ? `~${mm.toFixed(1)} mm` : null;

  return { isUncertain, dealerStatus, serviceShopStatus, pill, showMm: input.customer.showMm, estimatedMmText };
}
```

Pill computation is untouched by `showMm` — it always shows regardless of access, exactly as it works today. Only the raw mm text is gated. (Flagged last round as open question, still open: confirm this is the intended scope before this ships, since it determines whether a `showMm: false` customer sees a colored pass/fail pill or not.)

`hasMeasurement` (data-presence, unrelated to access) stays a local one-liner at each call site (`mm != null && !display.isUncertain`) — not promoted into the shared result.

### 3.4 Web components + mobile photo screen use `estimatedMmText`

`InspectionRow.tsx` / `WheelModal.tsx`: swap inline `.toFixed(1)`/boolean logic for `wheelDisplay.estimatedMmText`. `WheelModal.tsx` also has a stale comment referencing `YELLOW_RED` (3.2) to fix.

`photo/[photoId].tsx`: replace Step 1's inline one-liner with the full block, matching `WheelModal.tsx`'s copy:

```tsx
const hasMeasurement = photo.classificationMm != null && !display.isUncertain;

// ...

{display?.estimatedMmText && (
  <View className="mt-4 pt-4 border-t border-brand-border">
    <Text className="text-base text-brand-text">
      Estimated Pad Thickness: {display.estimatedMmText}
      {actualMm != null && <Text> · Actual: {actualMm} mm</Text>}
    </Text>
    <Text className="text-xs text-brand-text-secondary mt-1">*Number reflects best estimate from our model.</Text>
    <Text className="text-xs text-brand-text-secondary">**Model still in beta testing and may be inaccurate.</Text>
  </View>
)}
{display && !hasMeasurement && (
  <View className="mt-4 pt-4 border-t border-brand-border">
    <Text className="text-base text-brand-text-secondary">No thickness estimate available. Review with Service Advisor.</Text>
  </View>
)}
```

`actualMm` needs the session's `wheel_metadata` row for this wheel — `getWheelMetadataForSession(sessionId)` already exists in `db/queries.ts`; simplest path is calling it in `loadPhoto` and filtering client-side by `photo.wheelLocation`.

### 3.4a Follow-up: shared disclaimer messages + `classificationMmToServiceShopStatus` fix

Two corrections made after the initial Step 3 implementation:

- The disclaimer/footnote copy ("*Number reflects best estimate...", "**Model still in beta testing...", "No thickness estimate available. Review with Service Advisor.") was still duplicated across `InspectionRow.tsx`, `WheelModal.tsx`, and the new mobile block. Added `getMeasurementMessages({ mm, display })` to `packages/shared/src/domain.ts`, returning `{ hasMeasurement, footnotes: string[], unavailableMessage: string[] }` — each platform renders these strings in its own markup (View/Text vs div/p), but the wording and the "which message applies" decision are now defined once.
- `classificationMmToServiceShopStatus` was refactored to derive from `classificationMmToStatus` (REPLACE→RED, CHECK→YELLOW, PASS→GREEN) instead of an independently-thresholded scale, so the two can't drift — this also changed the actual mm boundaries from the original 5/7 collapse to 4/7, matching `classificationMmToStatus` exactly. The switch handles `"CHECK IMAGE"` explicitly (pass-through) even though it's unreachable in practice — every call site (`getWheelDisplayResult`, `getPillStyleFromStatus`) applies uncertainty via an external ternary *before* calling this function, so it never actually receives a value that would need to produce "CHECK IMAGE" itself. Confirmed via a full-repo grep of `CHECK IMAGE` usage.

### 3.5 What stays platform-local

- Axle aggregation (`axleEffectiveStatus`, `buildAxles`, `getAxleDisplayResult`, `isOverridden`) — web-only.
- Exact copy/wording, layout — centralizing the rounding/visibility *decision* is in scope, prose is not.
- `getPillStyleFromStatus` — still zero call sites anywhere in the repo (grep-confirmed). Left as-is.

### File-by-file summary (Step 3 only)

| File | Change |
|---|---|
| `apps/web-dashboard/src/server/queries.ts` | Add `getMeasurementsAccessByShopId`, `getMeasurementsAccessByDeviceId` |
| `apps/web-dashboard/src/server/routes/customerConfig.ts` | Replace `resolveCustomerConfig` with the two functions + `CUSTOMER_TYPE_BY_ID`; replace `/customer-config` with `/customer-config/shop` + `/customer-config/device` |
| `apps/web-dashboard/src/server/routes/access.ts` | `await resolveCustomerConfigForShop(shopId)` |
| `apps/mobile-inspection/services/appConfig.ts` | Fetch URL → `/api/customer-config/device?deviceId=...`; revert fallbacks to `SERVICE_SHOP_DEFAULT` |
| `apps/mobile-inspection/app/_layout.tsx`, `context/CustomerConfigContext.ts` | Revert to `SERVICE_SHOP_DEFAULT` |
| `packages/shared/src/domain.ts` | `ServiceShopStatus` collapse; `estimatedMmText` on `WheelDisplayResult`; remove `lime`/`orange` from `PillColor` |
| `apps/web-dashboard/src/shared/domain.ts`, `index.css` | Drop `lime`/`orange` from `PILL_COLOR_CLASS` and `.pill-*` CSS |
| `apps/mobile-inspection/constants/pillColors.ts` | Drop `lime`/`orange` from `PILL_BG`/`PILL_BORDER` |
| `apps/web-dashboard/src/client/components/InspectionRow.tsx`, `WheelModal.tsx` | Use `estimatedMmText`; fix stale comment |
| `apps/mobile-inspection/app/photo/[photoId].tsx` | Replace Step 1's one-liner with the full block (actual mm, disclaimers, fallback copy) |
| `apps/mobile-inspection/db/queries.ts` | Possibly a single-wheel metadata getter (or filter `getWheelMetadataForSession` client-side) |

No changes needed to: DB schema (mobile or BigQuery), sync payloads, `/process`/`/metadata` scoring endpoints, `WheelImage.tsx`/`WheelPhotoButton.tsx`/`complete-session.tsx` (inherit `estimatedMmText` for free), `WheelStatus`/`DEALER_PILL`/`classificationMmToStatus` (dealer side untouched by 3.2).

### Testing

- `packages/shared` — no existing test suite; worth adding one given it's the single source of truth for mm rounding/visibility and the 3-tier mapping.
- `apps/web-dashboard` — no test runner/script exists in `package.json` today; recommend a manual pass (both `showMm: true`/`false`, plus the two new routes' 400 cases).

### Rollout checklist

- [ ] Confirm `dataform_intermediate.customers`/`.measurements_access` column names against the live schema (`bq show`).
- [ ] Confirm `measurements_access` coverage for all current customers before relying on the fail-closed default.
- [ ] Manually verify both apps with a known `showMm: true` and `showMm: false` customer/device before merging.
- [x] Step-1 "temporary default" comments removed as part of the revert in 3.1.
