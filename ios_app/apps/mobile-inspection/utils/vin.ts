import { isVinCheckDigitValid, isVinFormatValid } from "@brakewise/shared";

/** Normalizes VIN input for validation and storage. */
export function normalizeVin(vin: string): string {
  return vin.trim().toUpperCase();
}

/** VINs must be 17 letters or numbers, never I, O or Q. */
export function isValidVin(vin: string): boolean {
  return isVinFormatValid(normalizeVin(vin));
}

/**
 * Whether a well-formed VIN's check digit (position 9) matches. Manual entry
 * only warns on a mismatch, since some imports don't carry a valid one.
 */
export function hasValidVinCheckDigit(vin: string): boolean {
  return isVinCheckDigitValid(normalizeVin(vin));
}
