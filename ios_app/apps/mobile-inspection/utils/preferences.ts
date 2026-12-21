import { Storage } from "expo-sqlite/kv-store";

// Device UI preferences, kept across app restarts. They live in expo-sqlite's
// key-value store, a database of its own, apart from the inspection data.
const BRAKE_PADS_EXPANDED_KEY = "brakePadsExpanded";

/** Whether the Brake Pad Measurements section is open; collapsed until chosen. */
export function loadBrakePadsExpanded(): boolean {
  try {
    return Storage.getItemSync(BRAKE_PADS_EXPANDED_KEY) === "true";
  } catch (error) {
    console.warn("[preferences] Brake pad section state unavailable:", error);
    return false;
  }
}

export function saveBrakePadsExpanded(isExpanded: boolean): void {
  try {
    Storage.setItemSync(BRAKE_PADS_EXPANDED_KEY, String(isExpanded));
  } catch (error) {
    console.warn("[preferences] Brake pad section state not saved:", error);
  }
}
