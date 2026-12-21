import { searchNames } from "../utils/searchNames";

/**
 * The usual places a wheel lock key is kept, suggested in the wheel lock key
 * location field. They're only suggestions: the field takes any text.
 */
export const WHEEL_LOCK_KEY_LOCATIONS = [
  "Trunk",
  "Cup holder",
  "Passenger’s seat",
  "Driver’s seat",
  "Spare tire",
  "Glove box",
  "Passenger floor",
  "Driver door pocket",
  "Passenger door pocket",
  "Backseat",
  "Center console",
] as const;

/** The usual places matching what's typed (searchNames). */
export function searchWheelLockKeyLocations(query: string): { id: number; name: string }[] {
  return searchNames(WHEEL_LOCK_KEY_LOCATIONS, query);
}
