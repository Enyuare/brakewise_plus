import type { TireScanResult } from "../services/vehicleScan";

/** What a reviewed tire scan fills in, as field text; null where it read nothing. */
export interface ScannedTireFields {
  make: string | null;
  model: string | null;
  size: string | null;
  year: string | null;
}

/**
 * A tire scan fills make, model and size (with the load index / speed
 * rating, e.g. "225/45ZR17 94W"), and the year when it read the DOT date.
 * A rating read without a size goes with the size already entered, in place
 * of its rating ("225/45R17 94W" + "95H" -> "225/45R17 95H"), or on its own
 * for the tech to add the size to; it never replaces a size.
 */
export function tireFieldsFromScan(
  result: TireScanResult,
  enteredSize: string,
): ScannedTireFields {
  const sizeWithoutRating = enteredSize.trim().replace(/\s*\d{2,3}[A-Z]$/i, "");
  const size = [result.size ?? sizeWithoutRating, result.loadSpeed]
    .filter(Boolean)
    .join(" ");
  return {
    make: result.brand,
    model: result.model,
    size: size || null,
    year: result.dot?.year != null ? String(result.dot.year) : null,
  };
}
