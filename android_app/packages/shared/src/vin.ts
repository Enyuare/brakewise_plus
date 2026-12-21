// VIN rules used by the mobile app. The scoring service (ATIinc/brake-inspection,
// app/vehicle_scan.py) keeps a Python copy; both test suites use the same VINs.
// Callers normalize (trim + uppercase) before calling these.

// 17 characters; I, O and Q are never used in any VIN (ISO 3779).
const VIN_FORMAT = /^[A-HJ-NPR-Z0-9]{17}$/;

// Transliteration values and position weights for the North American
// check digit (49 CFR 565.15).
const TRANSLITERATION: Record<string, number> = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
  J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9,
  S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

export function isVinFormatValid(vin: string): boolean {
  return VIN_FORMAT.test(vin);
}

/** Expected check digit (position 9) for a well-formed VIN, or null. */
export function computeVinCheckDigit(vin: string): string | null {
  if (!isVinFormatValid(vin)) return null;

  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const char = vin.charAt(i);
    const value = /\d/.test(char) ? Number(char) : TRANSLITERATION[char];
    if (value === undefined) return null;
    sum += value * (WEIGHTS[i] ?? 0);
  }
  const remainder = sum % 11;
  return remainder === 10 ? "X" : String(remainder);
}

/**
 * True when position 9 matches the computed check digit. Required on North
 * American vehicles; some imports (e.g. European-market) may not satisfy it.
 */
export function isVinCheckDigitValid(vin: string): boolean {
  const expected = computeVinCheckDigit(vin);
  return expected !== null && vin.charAt(8) === expected;
}
