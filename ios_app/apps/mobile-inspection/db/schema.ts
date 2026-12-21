/**
 * Drizzle ORM Schema Definitions
 *
 * This file contains the SQLite table definitions for:
 * - sessions: Stores vehicle inspection sessions
 * - photos: Stores photo metadata and scoring results
 * - wheel_metadata: Stores per-wheel manual measurements
 * - notes / note_photos: Ad-hoc tech notes on an inspection, each with
 *   optional photos (one per note today; the separate table allows more)
 */

import {
  sqliteTable,
  text,
  integer,
  index,
  real,
  unique,
} from "drizzle-orm/sqlite-core";

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(), // UUID
    licensePlate: text("license_plate"),
    identifier: text("identifier"),
    vin: text("vin"),
    make: text("make"),
    model: text("model"),
    year: integer("year"),
    mileage: real("mileage"),
    failureReason: text("failure_reason"),
    failureNotes: text("failure_notes"),
    failureWheels: text("failure_wheels"), // JSON array of wheel locations
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    deletedAt: integer("deleted_at"),
    isComplete: integer("is_complete").default(0),
    lastSyncedAt: integer("last_synced_at"),
    latitude: real("latitude"),
    longitude: real("longitude"),
    geoHash: text("geo_hash"),
    wheelLockKeyLocation: text("wheel_lock_key_location"),
    vehicleLocation: text("vehicle_location"),
    tireMake: text("tire_make"),
    tireModel: text("tire_model"),
    tireYear: integer("tire_year"),
    tireSize: text("tire_size"),
  },
  (table) => [index("sessions_license_plate_idx").on(table.licensePlate)],
);

export const vehicleMakes = sqliteTable("vehicle_makes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
});

export const vehicleModels = sqliteTable(
  "vehicle_models",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    make: text("make").notNull(),
    name: text("name").notNull(),
  },
  (table) => [
    unique("vehicle_model_make_name_unique_idx").on(table.make, table.name),
  ],
);

export const photos = sqliteTable(
  "photos",
  {
    id: text("id").primaryKey(), // UUID
    sessionId: text("session_id").notNull(),
    wheelLocation: text("wheel_location").notNull(), //driver_front | driver_rear | passenger_front | passenger_rear
    localUri: text("local_uri").notNull(),
    outputGcsUrl: text("output_gcs_url"), // GCS URL of processed image from scoring API
    classification: real("classification"), // Raw classification value from scoring API
    classificationText: text("classification_text"), // Raw label from scoring API
    classificationMm: real("classification_mm"), // Brake measurement in mm from scoring API
    confidence: real("confidence"), // Raw confidence from scoring API
    // Per-pad results from scoring API (each pad classified on its own)
    innerClassification: real("inner_classification"),
    innerClassificationMm: real("inner_classification_mm"),
    innerConfidence: real("inner_confidence"),
    // Scoring service's verdict per pad: "Uncertain" / "Cutoff" mean don't trust the mm
    innerClassificationText: text("inner_classification_text"),
    innerCutOff: integer("inner_cut_off", { mode: "boolean" }),
    outerClassification: real("outer_classification"),
    outerClassificationMm: real("outer_classification_mm"),
    outerConfidence: real("outer_confidence"),
    outerClassificationText: text("outer_classification_text"),
    outerCutOff: integer("outer_cut_off", { mode: "boolean" }),
    // JSON BrakeComponentPoints: part centres [x, y] in local_uri's pixels
    componentCoordinates: text("component_coordinates"),
    // Set when the per-pad result above came from re-running the scoring
    // service later (photos scored before the per-pad model), not from the
    // capture-time score. Also marks that re-analysis was tried, so a photo
    // where no parts were found isn't sent again. Never bumps updatedAt: a
    // re-analysis is display-only and must not re-sync the session.
    reanalyzedAt: integer("reanalyzed_at"),
    targetDistanceMm: real("target_distance_mm"), // Laser-triangulated camera-to-target distance
    distanceMessage: text("distance_message")
      .notNull()
      .default("Distance unavailable: captured before laser diagnostics."),
    status: text("status").notNull(), // "uploading" | "scored" | "failed" | "unavailable" | "retake" | "unprocessable"
    score: integer("score"),
    reason: text("reason"),
    error: text("error"),
    retakeAttempts: integer("retake_attempts").default(0), // Number of prior captures/retakes for this wheel
    createdAt: integer("created_at").notNull(),
    // Bumped by every photo mutation. Sync compares this against the session's
    // last_synced_at, so in-place changes (scoring, retries) re-dirty the session.
    updatedAt: integer("updated_at").notNull().default(0),
    deletedAt: integer("deleted_at"),
  },
  (table) => [
    index("photos_session_id_idx").on(table.sessionId),
    index("photos_wheel_location_idx").on(table.wheelLocation),
  ]
);

export const wheelMetadata = sqliteTable(
  "wheel_metadata",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sessionId: text("session_id").notNull(),
    wheelLocation: text("wheel_location").notNull(), // "driver_front" | "passenger_front" | "driver_rear" | "passenger_rear"
    brakeLiningMm: real("brake_lining_mm"), // legacy single value; no longer written
    outerPadMm: real("outer_pad_mm"),
    innerPadMm: real("inner_pad_mm"),
    outerTreadMm: real("outer_tread_mm"),
    centerTreadMm: real("center_tread_mm"),
    innerTreadMm: real("inner_tread_mm"),
    isInvalid: integer("is_invalid").default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    unique("session_wheel_unique_idx").on(table.sessionId, table.wheelLocation),
  ]
);

export const notes = sqliteTable(
  "notes",
  {
    id: text("id").primaryKey(), // UUID, generated on device; server upserts by it
    sessionId: text("session_id").notNull(),
    body: text("body"), // Optional when the note has a photo
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    deletedAt: integer("deleted_at"),
    syncedAt: integer("synced_at"), // Set once POST /api/mobile/notes succeeds
    syncError: text("sync_error"), // Last failure reason; never contains PII
  },
  (table) => [index("notes_session_id_idx").on(table.sessionId)],
);

export const notePhotos = sqliteTable(
  "note_photos",
  {
    id: text("id").primaryKey(), // UUID; also the GCS object name
    noteId: text("note_id").notNull(),
    localUri: text("local_uri").notNull(),
    gcsUri: text("gcs_uri"), // gs:// URI returned by the server after sync
    createdAt: integer("created_at").notNull(),
    deletedAt: integer("deleted_at"),
  },
  (table) => [index("note_photos_note_id_idx").on(table.noteId)],
);

export type Session = typeof sessions.$inferSelect;
export type Photo = typeof photos.$inferSelect;
export type WheelMetadata = typeof wheelMetadata.$inferSelect;
export type InsertWheelMetadata = typeof wheelMetadata.$inferInsert;
export type VehicleMake = typeof vehicleMakes.$inferSelect;
export type VehicleModel = typeof vehicleModels.$inferSelect;
export type Note = typeof notes.$inferSelect;
export type NotePhoto = typeof notePhotos.$inferSelect;
