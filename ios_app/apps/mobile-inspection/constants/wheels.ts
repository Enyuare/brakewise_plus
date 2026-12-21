import type { WheelLocation } from "../db/types";

/** Every wheel, in reading order: fronts, then rears; driver side first. */
export const WHEEL_LOCATIONS: readonly WheelLocation[] = [
  "driver_front",
  "passenger_front",
  "driver_rear",
  "passenger_rear",
];

export const WHEEL_LABELS: Record<string, string> = {
  driver_front: "Driver Front",
  passenger_front: "Passenger Front",
  driver_rear: "Driver Rear",
  passenger_rear: "Passenger Rear",
};

export const WHEEL_ABBREVIATIONS: Record<string, string> = {
  driver_front: "DF",
  passenger_front: "PF",
  driver_rear: "DR",
  passenger_rear: "PR",
};
