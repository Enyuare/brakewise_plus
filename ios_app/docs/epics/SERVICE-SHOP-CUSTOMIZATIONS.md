# Service Shop Customizations

---

## Shared Package (`packages/shared`)

The monorepo already declares `packages/*` as a workspace alongside `apps/*`. Shared business logic lives in `packages/shared` so the distinction between "deployable app" and "library" is clear in the workspace layout.

```
packages/
└── shared/
    ├── package.json        # name: "@brakewise/shared"
    ├── tsconfig.json
    └── src/
        ├── customer.ts     # CustomerType, CustomerConfig, SERVICE_SHOP_DEFAULT
        ├── domain.ts       # WheelStatus, classification, display/result adapter
        └── index.ts        # barrel re-export
```

Both apps add `"@brakewise/shared": "workspace:*"` to their `dependencies`.

---

### `src/customer.ts`

Types and the safe default only. No hardcoded ID map — that lives server-side.

```ts
export type CustomerType = "DEALER" | "SERVICE_SHOP";

export interface CustomerConfig {
  type: CustomerType;
  showMm: boolean;  // whether raw mm values are shown anywhere in the UI
}

// Used when the server is unreachable or returns an unknown ID.
// SERVICE_SHOP is the conservative default: less information shown is
// safer than accidentally surfacing dealer-mode detail to a service shop.
export const SERVICE_SHOP_DEFAULT: CustomerConfig = {
  type: "SERVICE_SHOP",
  showMm: false,
};
```

---

### `src/domain.ts`

Types and the single classification-to-display adapter. No CSS or NativeWind class names.

```ts
export type ServiceShopStatus =
  | "GREEN" | "YELLOW_GREEN" | "YELLOW" | "YELLOW_RED" | "RED"
  | "N/A" | "CHECK IMAGE";

export type WheelStatus = "PASS" | "CHECK" | "REPLACE" | "N/A" | "CHECK IMAGE";

export type PillColor = "green" | "lime" | "yellow" | "orange" | "red" | "gray";

export interface PillStyle {
  label: string;     // "INSPECT" | "NORMAL" (service shop) or "REPLACE NOW" | "PASS" | etc (dealer)
  color: PillColor;  // semantic token — each platform maps to CSS / NativeWind class
}

export interface WheelDisplayResult {
  isUncertain: boolean;
  dealerStatus: WheelStatus;
  serviceShopStatus: ServiceShopStatus;
  pill: PillStyle;
  showMm: boolean;
}

// Canonical uncertainty rule, used by both platforms.
// confidence: model confidence value (both platforms — PhotoBase.confidence / WheelInspection.confidence)
// modelScore: continuous model output score, NOT the 1/2/3 tier
//   web → WheelInspection.score
//   mobile → PhotoBase.classification
export function isWheelUncertain(
  confidence: number | null | undefined,
  modelScore: number | null | undefined
): boolean {
  return confidence == null || modelScore == null;
}

// ≤3.5 → RED, >3.5–≤5 → YELLOW_RED, >5–≤6 → YELLOW, >6–<7 → YELLOW_GREEN, ≥7 → GREEN
export function classificationMmToServiceShopStatus(mm: number | null): ServiceShopStatus { ... }
export function classificationMmToStatus(mm: number | null): WheelStatus { ... }

export function getWheelDisplayResult(input: {
  mm: number | null | undefined;
  confidence: number | null | undefined;
  modelScore: number | null | undefined; // web WheelInspection.score; mobile Photo.classification
  customer: CustomerConfig;
}): WheelDisplayResult { ... }

// Optional thin wrapper only if a call site already has a precomputed uncertainty value.
export function getPillStyleFromStatus(
  mm: number | null,
  isUncertain: boolean,
  customer: CustomerConfig
): PillStyle { ... }
```

Classification rules:

| mm range | ServiceShopStatus | Label | Color token |
|---|---|---|---|
| null | N/A | N/A | gray |
| uncertain (confidence null) | CHECK IMAGE | CHECK IMAGE | gray |
| ≤ 3.5 | RED | INSPECT | red |
| > 3.5 – ≤ 5 | YELLOW_RED | INSPECT | orange |
| > 5 – ≤ 6 | YELLOW | NORMAL | yellow |
| > 6 – < 7 | YELLOW_GREEN | NORMAL | lime |
| ≥ 7 | GREEN | NORMAL | green |

| WheelStatus (dealer) | Label | Color token |
|---|---|---|
| REPLACE | REPLACE NOW | red |
| CHECK | REPLACE SOON | yellow |
| PASS | PASS | green |
| N/A | N/A | gray |
| CHECK IMAGE | CHECK IMAGE | gray |

---

### What stays app-local

- Axle aggregation (`axleEffectiveStatus`, `buildAxles`, `bestWheel`) — web only
- `getPrettyWheelName`, `statusVm`, `axleStatusVm`, `axleStatusClass` — web only
- Platform color maps (CSS, NativeWind) — each app
- `WheelInspection`, `InspectionRecord`, `Axle` models — web only
- `ScoreValue`, `PhotoStatus`, `Photo` types — mobile only

---

## Web-Dashboard Server

### New endpoint: `GET /api/customer-config`

A single endpoint hosted by the web-dashboard Bun server and used by both apps. Mobile calls with `deviceId`, web calls with `shopId`. Both query the same lookup table; both get back a `CustomerConfig` JSON object.

No scoring/model backend changes are part of this iteration. Mobile continues to call the existing model API for `/process` and `/metadata`; it calls the web-dashboard server only for app/customer configuration.

```
GET /api/customer-config?shopId=xxx      # web
GET /api/customer-config?deviceId=xxx   # mobile
```

Response:

```json
{ "type": "SERVICE_SHOP", "showMm": false }
```

**Initial implementation:** hardcoded map in `server/routes/customerConfig.ts`. No new BigQuery table needed yet.

```ts
// apps/web-dashboard/src/server/routes/customerConfig.ts

import type { CustomerConfig } from "@brakewise/shared";
import { SERVICE_SHOP_DEFAULT } from "@brakewise/shared";

const DEALER_CONFIG: CustomerConfig = { type: "DEALER", showMm: true };

const CUSTOMER_CONFIG_BY_ID = new Map<string, CustomerConfig>([
  ["e2e170db-af25-4cfb-abcc-bd3b624ff287", SERVICE_SHOP_DEFAULT],
  // Known dealer IDs are explicitly allowlisted.
  // ["dealer-customer-id", DEALER_CONFIG],
]);

export function resolveCustomerConfig(id: string | null | undefined): CustomerConfig {
  if (!id) return SERVICE_SHOP_DEFAULT;
  return CUSTOMER_CONFIG_BY_ID.get(id) ?? SERVICE_SHOP_DEFAULT;
}
```

**Default:** any unknown ID returns `SERVICE_SHOP_DEFAULT`. If the server itself is unreachable, clients fall back to `SERVICE_SHOP_DEFAULT` independently.

**Future migration:** replace the hardcoded map with a BigQuery or config-store lookup when the customer list grows. The endpoint contract and client code don't change.

---

## Web Dashboard

### Config fetch at page load

The web app already calls `GET /api/access/:shopId` before rendering anything. The simplest approach is to **extend that response** to include `CustomerConfig` alongside the existing access payload — one round trip, no extra latency.

```ts
// server/routes/access.ts — extend response
{
  device_ids: ["..."],
  customerConfig: { type: "SERVICE_SHOP", showMm: false }
}
```

`App.tsx` (or `hooks.ts`) stores `customerConfig` in React state when the access response arrives. It's available for all rendering from that point — no per-component fetch.

If the access call fails, `SERVICE_SHOP_DEFAULT` is used.

---

### Component changes

`customerConfig` is resolved once in `App.tsx` / `hooks.ts` and passed as a prop starting at `Dashboard` → `InspectionRow` → `WheelImage` / `WheelModal`. No component calls the endpoint directly.

| File | Change |
|---|---|
| `src/shared/customer.ts` | **Deleted** — types live in `@brakewise/shared` |
| `src/shared/models.ts` | Import `WheelStatus` from `@brakewise/shared`; keep web-only models local |
| `src/shared/domain.ts` | Re-export shared types/functions; add `PILL_COLOR_CLASS`; keep web-only axle functions; add `getAxleDisplayResult` helper |
| `src/server/routes/access.ts` | Extend response to include `customerConfig` from `resolveCustomerConfig` |
| `src/server/routes/customerConfig.ts` | **New** — `resolveCustomerConfig` with hardcoded map |
| `src/index.css` | Add 6 `pill-*` color classes |
| `src/client/App.tsx` / `hooks.ts` | Store `customerConfig` from access response; pass to `Dashboard` |
| `src/client/components/Dashboard.tsx` | Accept and forward `customerConfig` |
| `src/client/components/InspectionRow.tsx` | Accept `customerConfig`; use `getAxleDisplayResult` + `PILL_COLOR_CLASS` for axle badges; gate mm tooltip on `showMm` |
| `src/client/components/WheelImage.tsx` | Accept `customerConfig`; use `getWheelDisplayResult` + `PILL_COLOR_CLASS` for wheel badge |
| `src/client/components/WheelModal.tsx` | Accept `customerConfig`; use `getWheelDisplayResult` + `PILL_COLOR_CLASS`; gate estimated/actual mm copy on `showMm` |

**Web platform color map** (in `src/shared/domain.ts`):

```ts
export const PILL_COLOR_CLASS: Record<PillColor, string> = {
  green: "pill-green", lime: "pill-lime", yellow: "pill-yellow",
  orange: "pill-orange", red: "pill-red", gray: "pill-gray",
};
```

CSS classes added to `src/index.css`:

| PillColor | CSS class | Hex |
|---|---|---|
| green | `pill-green` | `#4CAF50` |
| lime | `pill-lime` | `#8BC34A` |
| yellow | `pill-yellow` | `#FFC107` |
| orange | `pill-orange` | `#FF9800` |
| red | `pill-red` | `#F44336` |
| gray | `pill-gray` | `#808080` |

**Axle badge display:** keep axle aggregation web-local, but do not make components reconstruct the representative-wheel rule. Add a web helper next to the existing axle functions:

```ts
export function getAxleDisplayResult(
  axle: Axle,
  customer: CustomerConfig
): WheelDisplayResult { ... }
```

`getAxleDisplayResult` selects the same representative wheel that drives `axleEffectiveStatus` and passes that wheel's `classificationMm`, `confidence`, and continuous `score` into `getWheelDisplayResult`. If no representative wheel exists, it returns the shared `N/A` / gray display result. This keeps axle display conversion in one web-only helper instead of duplicating it across `InspectionRow`, `WheelImage`, and `WheelModal`.

**Uncertainty alignment:** no scoring/model backend changes are needed. Components should use `getWheelDisplayResult({ mm, confidence, modelScore, customer })` directly from the raw fields already present on `WheelInspection`. Existing server-computed `wheel.uncertain` can remain for legacy axle logic until that logic is cleaned up, but new display code should not depend on `classificationText === "Uncertain"`.

**mm visibility:** `customerConfig.showMm` gates all raw measurement display in customer-facing web UI, including the wheel-card hover tooltip and the modal estimated/actual mm text. It is not involved in pill logic.

---

## Mobile Inspection

### Config fetch at app startup

Mobile fetches `CustomerConfig` once when the app launches, caches it in memory for the app process, and uses the cached value for everything thereafter. No new storage library is needed.

**Device ID source:** `react-native-device-info` `getUniqueId()`, matching the existing sync implementation.

**Config API base URL:** add a new mobile constant/env-backed value for the web-dashboard Bun server:

```ts
// services/api.ts or services/appConfig.ts
export const APP_API_BASE_URL =
  process.env.EXPO_PUBLIC_APP_API_BASE_URL ?? "https://<web-dashboard-host>";

// TODO: Eventually merge APP_API_BASE_URL and API_BASE_URL by routing all
// mobile traffic through the app Bun server. The Bun server can then proxy
// model requests to the model endpoint and own config/auth/routing in one place.
```

`API_BASE_URL` remains the model/scoring API base URL for `/process` and `/metadata` in this iteration. `APP_API_BASE_URL` is only for app/backend endpoints such as customer config.

---

### Caching strategy

```
App launch
    │
    ├─ getCustomerConfig()
    │       │
    │       ├─ Process cache hit → use it
    │       │
    │       └─ Cache miss
    │             ├─ DeviceInfo.getUniqueId()
    │             ├─ GET {APP_API_BASE_URL}/api/customer-config?deviceId=xxx
    │             ├─ Validate response shape
    │             └─ Cache result in module memory
    │
    └─ Fetch failure / invalid response → use SERVICE_SHOP_DEFAULT
```

Config is fixed for the lifetime of the app process. It is only re-evaluated on the next cold app launch. No persistent cache, no AsyncStorage, no SQLite table, no background refresh, and no mid-session config changes.

**Why no persistent cache:** this is a tiny server-owned config value, and the safe fallback is service-shop mode. A process-level cache keeps the implementation simple and avoids adding a dependency or schema surface.

---

### React Context for config

To avoid prop-drilling `customerConfig` through every screen, expose it via a React Context initialized in the root `_layout.tsx`:

```ts
// context/CustomerConfigContext.ts  (new)
import { createContext, useContext } from "react";
import { SERVICE_SHOP_DEFAULT, type CustomerConfig } from "@brakewise/shared";

export const CustomerConfigContext = createContext<CustomerConfig>(SERVICE_SHOP_DEFAULT);
export const useCustomerConfig = () => useContext(CustomerConfigContext);
```

```ts
// app/_layout.tsx — on mount:
// 1. Initialize context with SERVICE_SHOP_DEFAULT
// 2. Call getCustomerConfig()
// 3. Update context when the request succeeds
// 4. Leave SERVICE_SHOP_DEFAULT in place on failure
```

Components call `useCustomerConfig()` — no prop threading needed.

---

### Platform color map (mobile)

```ts
// constants/pillColors.ts  (new)
import type { PillColor } from "@brakewise/shared";

export const PILL_BG: Record<PillColor, string> = {
  green: "bg-score-good", lime: "bg-lime-500", yellow: "bg-score-fair",
  orange: "bg-orange-500", red: "bg-score-poor", gray: "bg-gray-500",
};

export const PILL_BORDER: Record<PillColor, string> = {
  green: "border-score-good", lime: "border-lime-500", yellow: "border-score-fair",
  orange: "border-orange-500", red: "border-score-poor", gray: "border-gray-500",
};
```

Update `tailwind.config.js` so NativeWind sees classes defined in constants:

```js
content: [
  "./app/**/*.{js,jsx,ts,tsx}",
  "./components/**/*.{js,jsx,ts,tsx}",
  "./constants/**/*.{js,jsx,ts,tsx}",
],
```

---

### Component changes

`photo.classificationMm`, `photo.confidence`, and `photo.classification` are already available on the local `Photo` row. The mobile app currently applies **no uncertainty check** — a photo with `confidence === null` can show a colored result today. This is the gap being closed.

Use the shared display/result adapter at call sites:

```ts
import { getWheelDisplayResult } from "@brakewise/shared";

const display = getWheelDisplayResult({
  mm: photo.classificationMm,
  confidence: photo.confidence,
  modelScore: photo.classification,
  customer: customerConfig,
});
```

A photo with `classificationMm` present but `confidence === null` or `classification === null` will now correctly show gray "CHECK IMAGE" instead of a colored pill. This is display/result logic only; no scoring/model backend changes are needed.

| File | Change |
|---|---|
| `packages/shared/` | **New** — types, `WheelStatus`, `SERVICE_SHOP_DEFAULT`, `isWheelUncertain`, classification functions, `getWheelDisplayResult` |
| `services/appConfig.ts` or `services/customerConfig.ts` | **New** — `APP_API_BASE_URL`, `getCustomerConfig()` with process-level cache and `DeviceInfo.getUniqueId()` |
| `context/CustomerConfigContext.ts` | **New** — Context + `useCustomerConfig` hook |
| `constants/pillColors.ts` | **New** — `PILL_BG`, `PILL_BORDER` NativeWind class maps |
| `tailwind.config.js` | Include `./constants/**/*.{js,jsx,ts,tsx}` in `content` |
| `app/_layout.tsx` | Initialize default context; fetch config once; update context on success |
| `components/WheelPhotoButton.tsx` | Call `useCustomerConfig()`; remove local score color/label maps; call `getWheelDisplayResult` |
| `app/photo/[photoId].tsx` | Call `useCustomerConfig()`; remove local score color/label maps; call `getWheelDisplayResult` |
| `app/session/complete-session.tsx` | Call `useCustomerConfig()`; use `getWheelDisplayResult` for per-wheel and overall report labels/colors |
| `app/session/[sessionId].tsx` | No pill logic changes; no prop additions needed (context handles it) |

No DB schema changes. No new dependencies. No changes to capture, sync payloads, `/process`, `/metadata`, or scoring/model backend behavior.
