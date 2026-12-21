/**
 * License Plate Utilities
 *
 * This module provides utilities for license plate normalization and searching.
 * From the PRD: License plate normalization (uppercasing, trimming spaces/dashes)
 * is handled in UI and search logic only and is NOT persisted.
 */

export const UNKNOWN_LICENSE_PLATE = "UNKNOWN";

/**
 * Normalize a license plate string for display and comparison
 *
 * This function:
 * - Converts to uppercase
 * - Removes leading/trailing whitespace
 * - Removes spaces and dashes
 *
 * @param licensePlate - The raw license plate string
 * @returns Normalized license plate string
 */
export function normalizeLicensePlate(licensePlate: string): string {
  return licensePlate.toUpperCase().trim().replace(/[\s-]/g, "");
}

/**
 * Business rule for outbound identity:
 * - Missing plates are stored in SQLite as "UNKNOWN".
 * - "UNKNOWN" is not a real plate and should not leave the app as one.
 * - Prefer a real plate; otherwise use the session identifier.
 */
export function getVehicleIdentifier(
  licensePlate: string | null | undefined,
  identifier: string | null | undefined,
  fallback = ""
): string {
  const plate = licensePlate?.trim();
  if (plate && plate.toUpperCase() !== UNKNOWN_LICENSE_PLATE) {
    return plate;
  }

  const sessionIdentifier = identifier?.trim();
  if (
    sessionIdentifier &&
    sessionIdentifier.toUpperCase() !== UNKNOWN_LICENSE_PLATE
  ) {
    return sessionIdentifier;
  }

  return fallback;
}

/**
 * Format a license plate for display
 *
 * This function:
 * - Converts to uppercase
 * - Trims whitespace
 *
 * Unlike normalizeLicensePlate, this preserves spaces/dashes for readability
 *
 * @param licensePlate - The raw license plate string
 * @returns Formatted license plate string for display
 */
export function formatLicensePlate(licensePlate: string): string {
  return licensePlate.toUpperCase().trim();
}

/**
 * Check if a license plate matches a search query
 *
 * Both the license plate and query are normalized before comparison.
 * This enables searching regardless of spacing or formatting differences.
 *
 * @param licensePlate - The license plate to check
 * @param query - The search query
 * @returns True if the license plate contains the query
 */
export function matchesLicensePlate(
  licensePlate: string,
  query: string
): boolean {
  if (!query || !licensePlate) {
    return false;
  }

  const normalizedPlate = normalizeLicensePlate(licensePlate);
  const normalizedQuery = normalizeLicensePlate(query);

  return normalizedPlate.includes(normalizedQuery);
}

/**
 * Validate that a license plate meets format requirements
 *
 * Rules:
 * - Must be 1-8 characters after normalization
 * - Only letters and numbers allowed
 *
 * @param licensePlate - The license plate to validate
 * @returns True if the license plate is valid
 */
export function isValidLicensePlate(licensePlate: string): boolean {
  const normalized = normalizeLicensePlate(licensePlate);
  return /^[A-Z0-9]{1,8}$/.test(normalized);
}

/**
 * Compare two license plates for equality (normalized)
 *
 * @param plate1 - First license plate
 * @param plate2 - Second license plate
 * @returns True if the license plates are equal after normalization
 */
export function licensePlatesEqual(plate1: string, plate2: string): boolean {
  return normalizeLicensePlate(plate1) === normalizeLicensePlate(plate2);
}
