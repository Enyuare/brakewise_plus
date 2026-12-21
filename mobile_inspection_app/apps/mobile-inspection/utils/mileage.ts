/** Longest odometer reading accepted, in digits (9,999,999). */
const MAX_MILEAGE_DIGITS = 7;

/** Keep only digits from mileage input: whole numbers, no sign or decimals. */
export function sanitizeMileageInput(text: string): string {
  return text.replace(/\D/g, "").slice(0, MAX_MILEAGE_DIGITS);
}

/** Digits typed into a mileage field as a number, or null when empty. */
export function parseMileage(digits: string): number | null {
  return digits ? Number(digits) : null;
}

/** Mileage for an input's value, as plain digits, e.g. "48210". */
export function mileageToInput(mileage: number | null | undefined): string {
  return mileage != null ? String(Math.round(mileage)) : "";
}

/** Display form shown once editing is done, e.g. "48,210" (no unit). */
export function formatMileage(digits: string): string {
  if (!digits) return "";
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
