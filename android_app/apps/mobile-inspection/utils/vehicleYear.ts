/**
 * Keep only digits from year input, capped at 4 characters.
 */
export function sanitizeYearInput(text: string): string {
  return text.replace(/\D/g, "").slice(0, 4);
}

/**
 * Parse a vehicle year. Returns the number only for exactly 4 digits.
 */
export function parseVehicleYear(
  value: string | number | null | undefined,
): number | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return /^\d{4}$/.test(text) ? Number(text) : null;
}

/**
 * Format year/make/model as one display string, e.g. "2019 Toyota Camry".
 * Returns null when none of the parts are present.
 */
export function formatVehicleDescription(vehicle: {
  year?: number | null;
  make?: string | null;
  model?: string | null;
}): string | null {
  const parts = [vehicle.year, vehicle.make?.trim(), vehicle.model?.trim()]
    .filter((part) => part !== null && part !== undefined && part !== "")
    .map(String);
  return parts.length > 0 ? parts.join(" ") : null;
}
