import {
  SESSION_PAD_MEASUREMENT_KEYS,
  type SessionPadMeasurementKey,
  type SessionPadMeasurements,
} from "./models";

// Brake pad measurements entered on the dashboard (outer + inner per wheel),
// shared by every editor so parsing and validation can't drift.

export const PAD_MEASUREMENT_ROWS: Array<{
  location: string;
  label: string;
  outer: SessionPadMeasurementKey;
  inner: SessionPadMeasurementKey;
}> = [
  { location: "driver_front", label: "Driver Front", outer: "driver_front_outer", inner: "driver_front_inner" },
  { location: "passenger_front", label: "Passenger Front", outer: "passenger_front_outer", inner: "passenger_front_inner" },
  { location: "driver_rear", label: "Driver Rear", outer: "driver_rear_outer", inner: "driver_rear_inner" },
  { location: "passenger_rear", label: "Passenger Rear", outer: "passenger_rear_outer", inner: "passenger_rear_inner" },
];

export type PadMeasurementInputs = Record<SessionPadMeasurementKey, string>;

export function emptyPadMeasurementInputs(): PadMeasurementInputs {
  return Object.fromEntries(
    SESSION_PAD_MEASUREMENT_KEYS.map(key => [key, ""]),
  ) as PadMeasurementInputs;
}

export function measurementsToInputs(measurements: SessionPadMeasurements): PadMeasurementInputs {
  return Object.fromEntries(
    SESSION_PAD_MEASUREMENT_KEYS.map(key => [
      key,
      measurements[key] == null ? "" : String(measurements[key]),
    ]),
  ) as PadMeasurementInputs;
}

/** One input's value: null when empty, undefined when it isn't a non-negative number. */
export function parsePadMeasurementInput(input: string): number | null | undefined {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const measurement = Number(trimmed);
  return Number.isFinite(measurement) && measurement >= 0 ? measurement : undefined;
}

/** All inputs as measurements; null when any input is invalid. */
export function inputsToMeasurements(inputs: PadMeasurementInputs): SessionPadMeasurements | null {
  const measurements = {} as SessionPadMeasurements;
  for (const key of SESSION_PAD_MEASUREMENT_KEYS) {
    const measurement = parsePadMeasurementInput(inputs[key]);
    if (measurement === undefined) return null;
    measurements[key] = measurement;
  }
  return measurements;
}

/** Pad thickness the mobile app synced for one wheel (mm). */
export interface MobileWheelPads {
  wheelLocation: string;
  outerPadMm: number | null;
  innerPadMm: number | null;
}

/**
 * The pad measurements to show: a value saved on the dashboard wins, otherwise
 * the value the technician entered in the mobile app. Neither source records
 * when it was edited, so dashboard entries are treated as the correction.
 */
export function mergePadMeasurements(
  dashboard: SessionPadMeasurements,
  mobile: MobileWheelPads[],
): SessionPadMeasurements {
  const merged = { ...dashboard };
  for (const row of PAD_MEASUREMENT_ROWS) {
    const wheel = mobile.find(item => item.wheelLocation === row.location);
    merged[row.outer] ??= wheel?.outerPadMm ?? null;
    merged[row.inner] ??= wheel?.innerPadMm ?? null;
  }
  return merged;
}
