import { searchNames } from "../utils/searchNames";

/** Spots numbered 1 to this. */
const SPOT_COUNT = 25;

/**
 * Where the vehicle is, suggested in the vehicle location field: where it
 * sits around the shop first, then the numbered spots. They're only
 * suggestions: the field takes any text.
 */
export const VEHICLE_LOCATIONS: readonly string[] = [
  "Front",
  "Rear",
  "Back",
  "Side",
  ...Array.from({ length: SPOT_COUNT }, (_, index) => `Spot ${index + 1}`),
];

/** The usual vehicle locations matching what's typed (searchNames). */
export function searchVehicleLocations(query: string): { id: number; name: string }[] {
  return searchNames(VEHICLE_LOCATIONS, query);
}
