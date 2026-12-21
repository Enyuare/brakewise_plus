import { WHEEL_LOCATIONS, type WheelLocation } from "../shared/domain";
import type { TireInformation } from "../shared/models";

// Groups `dataform_intermediate.inspections` rows into inspections. Kept free
// of GCP clients so it can be tested on its own (queries.ts runs the query).
//
// Dataform writes one row per wheel that has a live brake photo or a
// wheel_metadata entry (tread / pad readings), or a single wheel_location NULL
// row for a session with neither. Session columns repeat on every row. The
// table is incremental and never deletes, so a row an earlier sync wrote can
// outlive the session's current shape (e.g. the session-only row written
// before any wheel was measured) and carry stale session values.

/** A `dataform_intermediate.inspections` row as queryInspections selects it. */
export interface InspectionRow {
  session_id: string;
  customer_vehicle_id: string;
  session_identifier: string | null;
  license_plate: string | null;
  vin: string | null;
  make: string | null;
  model: string | null;
  year: number | null;
  mileage: number | null;
  updated_at: number;
  wheel_location: string | null;
  classification_mm: number | null;
  classification_text: string | null;
  confidence: number | null;
  score: number | null;
  output_gcs_url: string | null;
  created_at: number;
  brake_lining_mm: number | null;
  outer_pad_mm: number | null;
  inner_pad_mm: number | null;
  outer_tread_mm: number | null;
  center_tread_mm: number | null;
  inner_tread_mm: number | null;
  reviewed_at_ms: number | null;
  failure_reason: string | null;
  failure_notes: string | null;
  /** The app's `failure_wheels` list; read with parseFailureWheels. */
  failure_wheels: unknown;
  tire_make: string | null;
  tire_model: string | null;
  tire_year: number | null;
  tire_size: string | null;
  wheel_lock_key_location: string | null;
  vehicle_location: string | null;
}

export interface SessionWheelData {
  model_mm: number | null;
  /** The scoring service's output URI; null for a wheel measured without a brake photo. */
  gcsUri: string | null;
  classificationText: string | null;
  score: number | null;
  confidence: number | null;
  createdAt: number;
  actual_mm: number | null;
  outerTreadMm: number | null;
  centerTreadMm: number | null;
  innerTreadMm: number | null;
}

/** The values every row of a session repeats; taken from its newest sync. */
interface SessionFields {
  customerVehicleId: string;
  identifier: string | null;
  licensePlate: string | null;
  vin: string | null;
  make: string | null;
  model: string | null;
  year: number | null;
  mileage: number | null;
  updatedAt: number;
  failureReason: string | null;
  failureNotes: string | null;
  failureWheels: WheelLocation[];
  tire: TireInformation;
  wheelLockKeyLocation: string | null;
  vehicleLocation: string | null;
}

export interface SessionEntry extends SessionFields {
  maxCreatedAt: number;
  reviewedAt: string | null;
  wheels: Map<string, SessionWheelData>;
}

const MEASUREMENT_COLUMNS = [
  "brake_lining_mm",
  "outer_pad_mm",
  "inner_pad_mm",
  "outer_tread_mm",
  "center_tread_mm",
  "inner_tread_mm",
] as const satisfies readonly (keyof InspectionRow)[];

/** A wheel with a brake photo, or one measured (tread or pads) without one. */
function isWheelRow(row: InspectionRow): boolean {
  return Boolean(row.output_gcs_url) || MEASUREMENT_COLUMNS.some(column => row[column] != null);
}

/**
 * The wheels a reported issue covers. The app sends a list of wheel
 * locations; accepts it as an array (a repeated column) or as JSON text, and
 * drops anything that isn't a wheel location.
 */
export function parseFailureWheels(value: unknown): WheelLocation[] {
  let list = value;
  if (typeof value === "string") {
    try {
      list = JSON.parse(value);
    } catch {
      console.warn("[inspections] Ignoring failure_wheels that isn't JSON:", value);
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const locations = new Set(list.filter((item): item is WheelLocation => WHEEL_LOCATIONS.includes(item)));
  return WHEEL_LOCATIONS.filter(location => locations.has(location));
}

function sessionFields(row: InspectionRow): SessionFields {
  return {
    customerVehicleId: row.customer_vehicle_id,
    identifier: row.session_identifier,
    licensePlate: row.license_plate,
    vin: row.vin,
    make: row.make,
    model: row.model,
    year: row.year,
    mileage: row.mileage,
    updatedAt: row.updated_at,
    failureReason: row.failure_reason,
    failureNotes: row.failure_notes,
    failureWheels: parseFailureWheels(row.failure_wheels),
    tire: { make: row.tire_make, model: row.tire_model, year: row.tire_year, size: row.tire_size },
    wheelLockKeyLocation: row.wheel_lock_key_location,
    vehicleLocation: row.vehicle_location,
  };
}

/** Inspections by session id, in the order their first rows appear. */
export function groupInspectionRows(rows: InspectionRow[]): Map<string, SessionEntry> {
  const sessions = new Map<string, SessionEntry>();
  for (const row of rows) {
    let session = sessions.get(row.session_id);
    if (!session) {
      session = {
        ...sessionFields(row),
        maxCreatedAt: row.created_at,
        reviewedAt: row.reviewed_at_ms != null ? new Date(Number(row.reviewed_at_ms)).toISOString() : null,
        wheels: new Map(),
      };
      sessions.set(row.session_id, session);
    } else {
      if (row.created_at > session.maxCreatedAt) session.maxCreatedAt = row.created_at;
      // The newest sync's values win, including a value the tech cleared, so
      // a stale row can't bring back an old one
      if (row.updated_at > session.updatedAt) Object.assign(session, sessionFields(row));
    }

    const location = row.wheel_location;
    if (!location || !isWheelRow(row)) continue;
    const existing = session.wheels.get(location);
    if (!existing || row.created_at > existing.createdAt) {
      session.wheels.set(location, {
        model_mm: row.classification_mm,
        gcsUri: row.output_gcs_url || null,
        classificationText: row.classification_text,
        score: row.score,
        confidence: row.confidence,
        createdAt: row.created_at,
        actual_mm: row.brake_lining_mm,
        outerTreadMm: row.outer_tread_mm,
        centerTreadMm: row.center_tread_mm,
        innerTreadMm: row.inner_tread_mm,
      });
    }
  }
  return sessions;
}
