import type { WheelStatus } from '@brakewise/shared';
import type { WheelLocation } from './domain';

export interface WheelInspection {
  location: string;
  label: string;
  status: WheelStatus;
  uncertain: boolean;
  /**
   * False for a wheel measured (tread or pads) without a brake photo, as in a
   * tire-only inspection: it has no brake result, only its readings.
   */
  hasPhoto: boolean;
  /**
   * Original photo (never the scoring service's annotated output); null
   * without a photo, or when the stored path doesn't follow the scoring
   * service's layout.
   */
  imageUrl: string | null;
  classificationMm: number | null;
  classificationText?: string;
  confidence: number | null;
  score: number | null;
  actualMm: number | null;
  outerTreadMm: number | null;
  centerTreadMm: number | null;
  innerTreadMm: number | null;
}

/** Tire details the technician entered once per inspection in the mobile app's Tires mode. */
export interface TireInformation {
  make: string | null;
  model: string | null;
  year: number | null;
  size: string | null;
}

export interface InspectionRecord {
  /** Unique inspection-session GUID used for identity and mutations. */
  sessionId: string;
  /** Customer-facing identifier or license plate shown in the dashboard. */
  customerVehicleId: string;
  /**
   * The Identifier the technician typed in the app; null when left blank.
   * Unlike customerVehicleId, it never falls back to the plate or VIN.
   */
  identifier: string | null;
  licensePlate: string | null;
  vin: string | null;
  make: string | null;
  model: string | null;
  year: number | null;
  mileage: number | null;
  updatedAt: number;
  createdAt: number;
  reviewedAt: string | null;
  /** The technician's reported issue ("Report an issue" in the app); one per inspection. */
  failureReason: string | null;
  failureNotes: string | null;
  /** The wheels the reported issue covers; see getIssueWheels for a report that names none. */
  failureWheels: WheelLocation[];
  tire: TireInformation;
  /** Where the wheel lock key is, entered in the mobile app (e.g. "Trunk"). */
  wheelLockKeyLocation: string | null;
  /** Where the vehicle is parked, entered in the mobile app (e.g. "Spot 4"). */
  vehicleLocation: string | null;
  wheels: WheelInspection[];
}

export interface InspectionNote {
  noteId: string;
  /** Empty for a photo-only note from the mobile app. */
  note: string;
  /** Who wrote it: a shop user on the dashboard or a tech in the mobile app. */
  source: "dashboard" | "mobile";
  /** Signed (or dev-proxied) image URLs; mobile notes carry up to one today. */
  photoUrls: string[];
  createdAt: string;
  updatedAt: string;
}

export const SESSION_PAD_MEASUREMENT_KEYS = [
  "driver_front_outer",
  "driver_front_inner",
  "passenger_front_outer",
  "passenger_front_inner",
  "driver_rear_outer",
  "driver_rear_inner",
  "passenger_rear_outer",
  "passenger_rear_inner",
] as const;

export type SessionPadMeasurementKey = typeof SESSION_PAD_MEASUREMENT_KEYS[number];
export type SessionPadMeasurements = Record<SessionPadMeasurementKey, number | null>;

export interface Axle {
  location: 'front' | 'rear';
  label: string;
  driverWheel: WheelInspection | undefined;
  passengerWheel: WheelInspection | undefined;
  effectiveStatus: WheelStatus;
}

export interface Axles {
  front: Axle;
  rear: Axle;
}
