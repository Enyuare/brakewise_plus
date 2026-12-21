// The tire brands and models (product lines) the scoring service's tire scan
// (ATIinc/brake-inspection, app/OCR/data/TireData.py) matches its reads
// against, and the sizes its NHTSA lists give, copied here so the mobile app
// can suggest the same values when a scan can't read them. tireCatalog.json
// is written by scripts/export_tire_catalog.py from that repo's data: rerun
// it when the service's tire lists change.
//
// Imported from "@brakewise/shared/tireCatalog", not the package index, so
// only code that uses it bundles the ~110 KB list.

import catalog from "./tireCatalog.json";

/** The brands a scan looks for, as it spells them (brands.csv). */
export const TIRE_BRANDS: readonly string[] = catalog.brands;

/**
 * Each brand's models, in capitals as a scan returns them. Brands come from
 * NHTSA's tire lists, so they include brands a scan doesn't look for on its
 * own (store and private labels).
 */
export const TIRE_MODELS_BY_BRAND: Readonly<Record<string, readonly string[]>> =
  catalog.models;

/**
 * Tire sizes, spelled as a scan returns them ("225/45ZR17", no P or LT), the
 * sizes the most tire lines come in first. Only the shapes a scan reads:
 * no flotation (31X10.50R15LT) or half-inch truck rim (225/70R19.5) sizes.
 */
export const TIRE_SIZES: readonly string[] = catalog.sizes;
