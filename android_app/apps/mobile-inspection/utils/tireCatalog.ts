/**
 * Suggestions for the tire make, model and size fields, from the brands and
 * models the tire scan matches its reads against and the sizes NHTSA's tire
 * lists give (the scoring service's lists, copied into @brakewise/shared).
 * They fill in what a scan couldn't read, spelled the way a scan would have.
 */

import {
  TIRE_BRANDS,
  TIRE_MODELS_BY_BRAND,
  TIRE_SIZES,
} from "@brakewise/shared/tireCatalog";

// Names are compared as the scan compares them: letters and digits only.
import { comparable } from "./searchNames";

export interface TireBrandSuggestion {
  id: number;
  name: string;
}

export interface TireModelSuggestion {
  id: number;
  name: string;
  brand: string;
}

export interface TireSizeSuggestion {
  id: number;
  name: string;
}


interface Searchable {
  /** `comparable` of the name. */
  key: string;
  name: string;
  /** Its brand is one a scan looks for (not a store or private label). */
  isListedBrand: boolean;
}

const LISTED_BRAND_KEYS = new Set(TIRE_BRANDS.map(comparable));

const BRANDS: (TireBrandSuggestion & Searchable)[] = TIRE_BRANDS.map((name, id) => ({
  id,
  name,
  key: comparable(name),
  isListedBrand: true,
}));

const MODELS: (TireModelSuggestion & Searchable)[] = Object.entries(TIRE_MODELS_BY_BRAND)
  .flatMap(([brand, names]) => names.map((name) => ({ brand, name })))
  .map(({ brand, name }, id) => ({
    id,
    name,
    brand,
    key: comparable(name),
    isListedBrand: LISTED_BRAND_KEYS.has(comparable(brand)),
  }));

const MODELS_BY_BRAND_KEY = new Map<string, typeof MODELS>();
for (const model of MODELS) {
  const brandKey = comparable(model.brand);
  const brandModels = MODELS_BY_BRAND_KEY.get(brandKey);
  if (brandModels) brandModels.push(model);
  else MODELS_BY_BRAND_KEY.set(brandKey, [model]);
}

/**
 * The entries whose name contains `query`: names starting with it first,
 * then those of the brands a scan looks for, then alphabetical.
 */
function search<T extends Searchable>(entries: readonly T[], query: string): T[] {
  const wanted = comparable(query);
  if (!wanted) return [];
  const startsWith = (entry: T) => entry.key.startsWith(wanted);
  return entries
    .filter((entry) => entry.key.includes(wanted))
    .sort(
      (a, b) =>
        Number(startsWith(b)) - Number(startsWith(a)) ||
        Number(b.isListedBrand) - Number(a.isListedBrand) ||
        a.name.localeCompare(b.name),
    );
}

/** Tire brands whose name contains `query` (case, spaces and punctuation ignored). */
export function searchTireBrands(query: string): TireBrandSuggestion[] {
  return search(BRANDS, query).map(({ id, name }) => ({ id, name }));
}

/**
 * Tire models whose name contains `query`. With `brand` set to a brand that
 * has models, only that brand's; otherwise every brand's (like the scan,
 * which tries a brand's own lines when it has any).
 */
export function searchTireModels(query: string, brand?: string | null): TireModelSuggestion[] {
  const own = MODELS_BY_BRAND_KEY.get(comparable(brand ?? ""));
  return search(own ?? MODELS, query).map(({ id, name, brand: modelBrand }) => ({
    id,
    name,
    brand: modelBrand,
  }));
}

const SIZES = TIRE_SIZES.map((name, id) => ({ id, name, key: comparable(name) }));

/**
 * Tire sizes that start with `query` ("225/4", or "2254" before it's
 * formatted), the sizes the most tire lines come in first. A P or LT typed
 * first stays on the sizes suggested. None once the size is whole: it would
 * only suggest itself, and a load index / speed rating typed after it
 * matches none.
 */
export function searchTireSizes(query: string): TireSizeSuggestion[] {
  const [, prefix = "", wanted] = /^(P|LT)?(.*)$/.exec(comparable(query)) ?? [];
  if (!wanted) return [];
  return SIZES.filter(({ key }) => key.startsWith(wanted) && key !== wanted).map(
    ({ id, name }) => ({ id, name: prefix + name }),
  );
}
