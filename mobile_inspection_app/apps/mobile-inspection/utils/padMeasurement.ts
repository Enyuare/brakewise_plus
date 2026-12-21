/** Thickest brake pad accepted, in mm. */
export const MAX_PAD_MM = 20;

/**
 * Keep a pad thickness to digits and one decimal place (0.1 mm, as on the web
 * dashboard). A comma from some keyboards counts as the decimal point.
 */
export function sanitizePadInput(text: string): string {
  const [whole = "", ...rest] = text.replace(/,/g, ".").replace(/[^\d.]/g, "").split(".");
  const digits = whole.slice(0, 2);
  return rest.length > 0 ? `${digits}.${rest.join("").slice(0, 1)}` : digits;
}

/** Display form once editing is done, e.g. "5.5 mm". */
export function formatPadMm(value: string): string {
  return value ? `${value.replace(/\.$/, "")} mm` : "";
}

/** Stored mm as an input value, e.g. "5.5". */
export function padMmToInput(mm: number | null | undefined): string {
  return mm != null ? String(Math.round(mm * 10) / 10) : "";
}

/** Typed mm to a stored value: null when empty, undefined when over the max. */
export function parsePadInput(value: string): number | null | undefined {
  if (!value || value === ".") return null;
  const mm = Number(value);
  return mm <= MAX_PAD_MM ? mm : undefined;
}
