import type { WheelLocation } from "../db/types";
import { WHEEL_LOCATIONS } from "./wheels";

/** Stored and synced exactly as shown in the Report Issue reason list. */
export const FAILURE_REASONS = [
  "Steel wheels blocking caliper",
  "Wheel spokes blocking caliper",
  "BrakeWise is unable to fit",
  "Drum brakes",
  "No viewing window",
  "Other",
] as const;

export type FailureReason = (typeof FAILURE_REASONS)[number];

export function isFailureReason(value: unknown): value is FailureReason {
  return FAILURE_REASONS.includes(value as FailureReason);
}

/** `sessions.failure_wheels` holds a JSON array of wheel locations. */
export function parseFailureWheels(json: string | null | undefined): WheelLocation[] {
  if (!json) return [];
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value)
      ? WHEEL_LOCATIONS.filter((wheel) => value.includes(wheel))
      : [];
  } catch (error) {
    console.warn("[failure] Ignoring unreadable failure_wheels value:", error);
    return [];
  }
}

export function serializeFailureWheels(wheels: WheelLocation[]): string | null {
  return wheels.length > 0 ? JSON.stringify(wheels) : null;
}
