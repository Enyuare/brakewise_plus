/**
 * Database Queries
 *
 * CRUD operations for sessions and photos.
 */

import { eq, desc, isNull, and, sql, like, inArray } from "drizzle-orm";
import { db } from "./index";
import {
  sessions,
  photos,
  vehicleMakes,
  vehicleModels,
  notes,
  notePhotos,
} from "./schema";
import type {
  Session,
  Photo,
  VehicleMake,
  VehicleModel,
  Note,
  NotePhoto,
} from "./schema";
import type { BrakeResultReadings } from "@brakewise/shared";
import { UNKNOWN_LICENSE_PLATE } from "../utils/licensePlate";

// ============================================================================
// Sessions
// ============================================================================

/** Session fields that New Inspection may leave out (stored as null). */
type OptionalSessionField =
  | "wheelLockKeyLocation"
  | "vehicleLocation"
  | "tireMake"
  | "tireModel"
  | "tireYear"
  | "tireSize";

export type NewSession = Omit<
  Session,
  | "deletedAt"
  | "isComplete"
  | "lastSyncedAt"
  | "latitude"
  | "longitude"
  | "geoHash"
  | "failureReason"
  | "failureNotes"
  | "failureWheels"
  | OptionalSessionField
> &
  Partial<Pick<Session, OptionalSessionField>>;

export function createSession(
  session: NewSession,
  location?: { latitude: number; longitude: number; geoHash: string },
): Session {
  const result = db
    .insert(sessions)
    .values({
      ...session,
      licensePlate: session.licensePlate?.trim() || UNKNOWN_LICENSE_PLATE,
      deletedAt: null,
      isComplete: 0,
      failureReason: null,
      failureNotes: null,
      failureWheels: null,
      wheelLockKeyLocation: session.wheelLockKeyLocation ?? null,
      vehicleLocation: session.vehicleLocation ?? null,
      tireMake: session.tireMake ?? null,
      tireModel: session.tireModel ?? null,
      tireYear: session.tireYear ?? null,
      tireSize: session.tireSize ?? null,
      latitude: location?.latitude ?? null,
      longitude: location?.longitude ?? null,
      geoHash: location?.geoHash ?? null,
    })
    .returning()
    .get();
  return result;
}

// ============================================================================
// Vehicle Makes
// ============================================================================

export function searchVehicleMakes(query: string): VehicleMake[] {
  return db
    .select()
    .from(vehicleMakes)
    .where(like(vehicleMakes.name, `%${query}%`))
    .all();
}

export function searchVehicleModels(
  query: string,
  make?: string,
): VehicleModel[] {
  const modelMatch = like(vehicleModels.name, `%${query}%`);
  const makeName = make?.trim();

  return db
    .select()
    .from(vehicleModels)
    .where(
      makeName
        ? and(modelMatch, like(vehicleModels.make, makeName))
        : modelMatch,
    )
    .all();
}

export function getSessionById(id: string): Session | undefined {
  return db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, id), isNull(sessions.deletedAt)))
    .get();
}

export function getAllSessions(): Session[] {
  return db
    .select()
    .from(sessions)
    .where(isNull(sessions.deletedAt))
    .orderBy(desc(sessions.createdAt))
    .all();
}

export function updateSession(
  id: string,
  updates: Partial<
    Pick<
      Session,
      | "licensePlate"
      | "identifier"
      | "vin"
      | "make"
      | "model"
      | "year"
      | "mileage"
      | "failureReason"
      | "failureNotes"
      | "failureWheels"
      | "wheelLockKeyLocation"
      | "vehicleLocation"
      | "tireMake"
      | "tireModel"
      | "tireYear"
      | "tireSize"
      | "updatedAt"
    >
  >
): Session | undefined {
  const sanitizedUpdates =
    "licensePlate" in updates
      ? {
          ...updates,
          licensePlate: updates.licensePlate?.trim() || UNKNOWN_LICENSE_PLATE,
        }
      : updates;

  const result = db
    .update(sessions)
    .set(sanitizedUpdates)
    .where(eq(sessions.id, id))
    .returning()
    .get();
  return result;
}

export function softDeleteSession(id: string): Session | undefined {
  const now = Date.now();
  const result = db
    .update(sessions)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(sessions.id, id))
    .returning()
    .get();
  return result;
}

export function markSessionComplete(id: string): void {
  db.update(sessions)
    .set({ isComplete: 1, updatedAt: Date.now() })
    .where(eq(sessions.id, id))
    .run();
}

// ============================================================================
// Photos
// ============================================================================

export type NewPhoto = Pick<
  Photo,
  | "id"
  | "sessionId"
  | "wheelLocation"
  | "localUri"
  | "status"
  | "createdAt"
  | "distanceMessage"
> & {
  targetDistanceMm?: number | null;
  retakeAttempts?: number;
};

type PhotoAnalysisUpdate = Partial<
  Pick<
    Photo,
    | "outputGcsUrl"
    | "classification"
    | "classificationText"
    | "classificationMm"
    | "confidence"
    | "innerClassification"
    | "innerClassificationMm"
    | "innerConfidence"
    | "innerClassificationText"
    | "innerCutOff"
    | "outerClassification"
    | "outerClassificationMm"
    | "outerClassificationText"
    | "outerCutOff"
    | "outerConfidence"
    | "componentCoordinates"
  >
>;

/** Per-pad results and part locations as photo columns (all null when none). */
export function readingColumns(readings: BrakeResultReadings | null) {
  return {
    innerClassification: readings?.inner.modelScore ?? null,
    innerClassificationMm: readings?.inner.mm ?? null,
    innerConfidence: readings?.inner.confidence ?? null,
    innerClassificationText: readings?.inner.classificationText ?? null,
    innerCutOff: readings?.inner.cutOff ?? null,
    outerClassification: readings?.outer.modelScore ?? null,
    outerClassificationMm: readings?.outer.mm ?? null,
    outerConfidence: readings?.outer.confidence ?? null,
    outerClassificationText: readings?.outer.classificationText ?? null,
    outerCutOff: readings?.outer.cutOff ?? null,
    componentCoordinates: readings
      ? JSON.stringify(readings.coordinates)
      : null,
  };
}

// Every scoring outcome (scored, retake, unprocessable) stores the full
// analysis, clearing anything a previous attempt left behind, including a
// re-analysis of an earlier score.
function analysisColumns(analysis: PhotoAnalysisUpdate) {
  return {
    outputGcsUrl: analysis.outputGcsUrl ?? null,
    classification: analysis.classification ?? null,
    classificationText: analysis.classificationText ?? null,
    classificationMm: analysis.classificationMm ?? null,
    confidence: analysis.confidence ?? null,
    innerClassification: analysis.innerClassification ?? null,
    innerClassificationMm: analysis.innerClassificationMm ?? null,
    innerConfidence: analysis.innerConfidence ?? null,
    outerClassification: analysis.outerClassification ?? null,
    outerClassificationMm: analysis.outerClassificationMm ?? null,
    outerConfidence: analysis.outerConfidence ?? null,
    innerClassificationText: analysis.innerClassificationText ?? null,
    innerCutOff: analysis.innerCutOff ?? null,
    outerClassificationText: analysis.outerClassificationText ?? null,
    outerCutOff: analysis.outerCutOff ?? null,
    componentCoordinates: analysis.componentCoordinates ?? null,
    reanalyzedAt: null,
  };
}

export function createPhoto(photo: NewPhoto): Photo {
  const result = db
    .insert(photos)
    .values({
      ...photo,
      ...analysisColumns({}),
      targetDistanceMm: photo.targetDistanceMm ?? null,
      distanceMessage: photo.distanceMessage,
      score: null,
      reason: null,
      error: null,
      retakeAttempts: photo.retakeAttempts ?? 0,
      updatedAt: photo.createdAt,
      deletedAt: null,
    })
    .returning()
    .get();
  return result;
}

export function getPhotoById(id: string): Photo | undefined {
  return db
    .select()
    .from(photos)
    .where(and(eq(photos.id, id), isNull(photos.deletedAt)))
    .get();
}

export function getPhotoBySessionAndWheel(
  sessionId: string,
  wheelLocation: string
): Photo | undefined {
  return db
    .select()
    .from(photos)
    .where(
      and(
        eq(photos.sessionId, sessionId),
        eq(photos.wheelLocation, wheelLocation),
        isNull(photos.deletedAt)
      )
    )
    .orderBy(desc(photos.createdAt))
    .get();
}

export function getPhotoCountBySessionId(sessionId: string): number {
  const result = db
    .select()
    .from(photos)
    .where(and(eq(photos.sessionId, sessionId), isNull(photos.deletedAt)))
    .all();
  return result.length;
}

/**
 * Get the retake count inherited by the next capture for this wheel.
 * Capture history covers successful/manual replacements; the stored maximum
 * preserves AI retake attempts when the same photo was processed repeatedly.
 */
export function getRetakeCountForNewPhoto(
  sessionId: string,
  wheelLocation: string,
): number {
  const previousPhotos = db
    .select({ retakeAttempts: photos.retakeAttempts })
    .from(photos)
    .where(
      and(
        eq(photos.sessionId, sessionId),
        eq(photos.wheelLocation, wheelLocation),
      ),
    )
    .all();

  return previousPhotos.reduce(
    (attempts, photo) => Math.max(attempts, photo.retakeAttempts ?? 0),
    previousPhotos.length,
  );
}

export function softDeletePhotoBySessionAndWheel(
  sessionId: string,
  wheelLocation: string
): void {
  const now = Date.now();
  db.update(photos)
    .set({ deletedAt: now, updatedAt: now })
    .where(
      and(
        eq(photos.sessionId, sessionId),
        eq(photos.wheelLocation, wheelLocation),
        isNull(photos.deletedAt)
      )
    )
    .run();
}

export function updatePhotoStatus(
  id: string,
  status: Photo["status"],
  error?: string
): Photo | undefined {
  const result = db
    .update(photos)
    .set({ status, error: error ?? null, updatedAt: Date.now() })
    .where(eq(photos.id, id))
    .returning()
    .get();
  return result;
}

export function updatePhotoScore(
  id: string,
  score: number,
  reason: string,
  analysis: PhotoAnalysisUpdate = {}
): Photo | undefined {
  const result = db
    .update(photos)
    .set({
      status: "scored",
      score,
      reason,
      error: null,
      updatedAt: Date.now(),
      ...analysisColumns(analysis),
    })
    .where(eq(photos.id, id))
    .returning()
    .get();
  return result;
}

/**
 * Store an on-demand re-analysis of an older scored photo: the per-pad
 * results and part locations only (null readings when no parts were found),
 * stamped with reanalyzedAt. The recorded result (score, overall
 * classification) is untouched, and updatedAt isn't bumped, so the session
 * doesn't re-sync. Only applies while the photo is still a scored photo with
 * no per-pad result; a newer score or an earlier re-analysis wins.
 */
export function updatePhotoReanalysis(
  id: string,
  readings: BrakeResultReadings | null,
  reanalyzedAt: number,
): Photo | undefined {
  return db
    .update(photos)
    .set({ ...readingColumns(readings), reanalyzedAt })
    .where(
      and(
        eq(photos.id, id),
        eq(photos.status, "scored"),
        isNull(photos.componentCoordinates),
        isNull(photos.reanalyzedAt),
      ),
    )
    .returning()
    .get();
}

export function updatePhotoRetake(
  id: string,
  retakeAttempts: number,
  analysis: PhotoAnalysisUpdate = {}
): Photo | undefined {
  const result = db
    .update(photos)
    .set({
      status: "retake",
      score: null,
      reason: null,
      retakeAttempts,
      error: null,
      updatedAt: Date.now(),
      ...analysisColumns(analysis),
    })
    .where(eq(photos.id, id))
    .returning()
    .get();
  return result;
}

export function updatePhotoUnavailable(
  id: string,
  error: string
): Photo | undefined {
  const result = db
    .update(photos)
    .set({
      status: "unavailable",
      error,
      updatedAt: Date.now(),
    })
    .where(eq(photos.id, id))
    .returning()
    .get();
  return result;
}

export function updatePhotoUnprocessable(
  id: string,
  retakeAttempts: number,
  analysis: PhotoAnalysisUpdate = {}
): Photo | undefined {
  const result = db
    .update(photos)
    .set({
      status: "unprocessable",
      score: null,
      reason: null,
      error: null,
      retakeAttempts,
      updatedAt: Date.now(),
      ...analysisColumns(analysis),
    })
    .where(eq(photos.id, id))
    .returning()
    .get();
  return result;
}

/**
 * Get the maximum retake attempts for a wheel location in a session.
 * Includes soft-deleted photos to track attempts across retakes.
 */
export function getRetakeAttemptsForWheel(
  sessionId: string,
  wheelLocation: string
): number {
  // Query all photos (including deleted) for this session+wheel
  const allPhotos = db
    .select()
    .from(photos)
    .where(
      and(
        eq(photos.sessionId, sessionId),
        eq(photos.wheelLocation, wheelLocation)
      )
    )
    .all();

  // Find the maximum retake attempts
  let maxAttempts = 0;
  for (const photo of allPhotos) {
    const attempts = photo.retakeAttempts ?? 0;
    if (attempts > maxAttempts) {
      maxAttempts = attempts;
    }
  }
  return maxAttempts;
}

// ============================================================================
// Wheel Metadata
// ============================================================================

import { wheelMetadata } from "./schema";
import type { WheelMetadata, InsertWheelMetadata } from "./schema";

export function getWheelMetadataForSession(sessionId: string): WheelMetadata[] {
  return db
    .select()
    .from(wheelMetadata)
    .where(eq(wheelMetadata.sessionId, sessionId))
    .all();
}

/**
 * Gets a list of unique wheel locations that have photos for a session,
 * along with any existing metadata for those wheels.
 */
export function getWheelsWithMetadataForSession(sessionId: string): {
  wheelLocation: string;
  metadata: WheelMetadata | null;
}[] {
  // Query all active photos for this session
  const sessionPhotos = db
    .select({
      wheelLocation: photos.wheelLocation,
    })
    .from(photos)
    .where(and(eq(photos.sessionId, sessionId), isNull(photos.deletedAt)))
    .all();

  // Extract unique wheel locations that have photos
  const uniqueWheels = Array.from(
    new Set(sessionPhotos.map((p) => p.wheelLocation))
  );

  // Get all metadata for this session
  const metadataRows = db
    .select()
    .from(wheelMetadata)
    .where(eq(wheelMetadata.sessionId, sessionId))
    .all();

  // Create a map for quick lookup
  const metadataByWheel = new Map<string, WheelMetadata>();
  for (const row of metadataRows) {
    metadataByWheel.set(row.wheelLocation, row);
  }

  // Combine into the required format
  return uniqueWheels.map((wheelLocation) => ({
    wheelLocation,
    metadata: metadataByWheel.get(wheelLocation) || null,
  }));
}

export type UpsertWheelMetadata = Omit<
  InsertWheelMetadata,
  "createdAt" | "updatedAt"
>;

export function upsertWheelMetadata(data: UpsertWheelMetadata): WheelMetadata {
  const now = Date.now();
  const updateValues: Partial<InsertWheelMetadata> = { updatedAt: now };

  // Only update fields supplied by the caller. Brake and tread measurements
  // share this row and must not erase each other during independent workflows.
  if (data.brakeLiningMm !== undefined) {
    updateValues.brakeLiningMm = data.brakeLiningMm;
  }
  if (data.outerPadMm !== undefined) {
    updateValues.outerPadMm = data.outerPadMm;
  }
  if (data.innerPadMm !== undefined) {
    updateValues.innerPadMm = data.innerPadMm;
  }
  if (data.outerTreadMm !== undefined) {
    updateValues.outerTreadMm = data.outerTreadMm;
  }
  if (data.centerTreadMm !== undefined) {
    updateValues.centerTreadMm = data.centerTreadMm;
  }
  if (data.innerTreadMm !== undefined) {
    updateValues.innerTreadMm = data.innerTreadMm;
  }
  if (data.isInvalid !== undefined) {
    updateValues.isInvalid = data.isInvalid;
  }

  return db
    .insert(wheelMetadata)
    .values({
      ...data,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [wheelMetadata.sessionId, wheelMetadata.wheelLocation],
      set: updateValues,
    })
    .returning()
    .get();
}

// ============================================================================
// Sync
// ============================================================================

/**
 * Sessions with changes not yet pushed to /metadata. There is no finalize
 * step: the inspection screen is the report, so any session syncs once dirty.
 */
export function getDirtySessions(): Session[] {
  return db.all(sql`
    SELECT DISTINCT
      s.id AS id,
      s.license_plate AS licensePlate,
      s.identifier AS identifier,
      s.vin AS vin,
      s.make AS make,
      s.model AS model,
      s.year AS year,
      s.mileage AS mileage,
      s.failure_reason AS failureReason,
      s.failure_notes AS failureNotes,
      s.failure_wheels AS failureWheels,
      s.created_at AS createdAt,
      s.updated_at AS updatedAt,
      s.deleted_at AS deletedAt,
      s.is_complete AS isComplete,
      s.last_synced_at AS lastSyncedAt,
      s.latitude AS latitude,
      s.longitude AS longitude,
      s.geo_hash AS geoHash,
      s.wheel_lock_key_location AS wheelLockKeyLocation,
      s.vehicle_location AS vehicleLocation,
      s.tire_make AS tireMake,
      s.tire_model AS tireModel,
      s.tire_year AS tireYear,
      s.tire_size AS tireSize
    FROM sessions s
    LEFT JOIN photos p ON p.session_id = s.id
      AND p.deleted_at IS NULL
    LEFT JOIN wheel_metadata wm ON wm.session_id = s.id
    WHERE s.deleted_at IS NULL
      AND (
        s.last_synced_at IS NULL
        OR s.updated_at > s.last_synced_at
        OR p.updated_at > s.last_synced_at
        OR wm.updated_at > s.last_synced_at
      )
  `) as Session[];
}

export function getPhotosForSync(sessionId: string): Photo[] {
  return db
    .select()
    .from(photos)
    .where(eq(photos.sessionId, sessionId))
    .orderBy(photos.createdAt)
    .all();
}

export function markSessionSynced(id: string, syncedAt: number): void {
  db.update(sessions)
    .set({ lastSyncedAt: syncedAt })
    .where(eq(sessions.id, id))
    .run();
}

/**
 * Release photos left "uploading" by a process that died mid-processing.
 * Nothing is in flight after a restart, so these would otherwise block their
 * session from ever syncing. "failed" gives the user the Retry action.
 * Call once at startup, before the first sync pass.
 */
export function releaseOrphanedUploads(): void {
  db.update(photos)
    .set({
      status: "failed",
      error: "Processing was interrupted. Retry to score this photo.",
      updatedAt: Date.now(),
    })
    .where(eq(photos.status, "uploading"))
    .run();
}

// ============================================================================
// Notes
// ============================================================================

export type NoteWithPhotos = Note & { photos: NotePhoto[] };

function attachPhotos(noteRows: Note[]): NoteWithPhotos[] {
  if (noteRows.length === 0) return [];
  const photoRows = db
    .select()
    .from(notePhotos)
    .where(
      and(
        inArray(
          notePhotos.noteId,
          noteRows.map((note) => note.id),
        ),
        isNull(notePhotos.deletedAt),
      ),
    )
    .orderBy(notePhotos.createdAt)
    .all();
  return noteRows.map((note) => ({
    ...note,
    photos: photoRows.filter((photo) => photo.noteId === note.id),
  }));
}

export function createNote(
  note: Pick<Note, "id" | "sessionId" | "body" | "createdAt">,
): Note {
  return db
    .insert(notes)
    .values({ ...note, updatedAt: note.createdAt })
    .returning()
    .get();
}

/** Live notes for an inspection, newest first, with their photos. */
export function getNotesForSession(sessionId: string): NoteWithPhotos[] {
  const noteRows = db
    .select()
    .from(notes)
    .where(and(eq(notes.sessionId, sessionId), isNull(notes.deletedAt)))
    .orderBy(desc(notes.createdAt))
    .all();
  return attachPhotos(noteRows);
}

/** Live notes not yet accepted by the server, oldest first. */
/**
 * Notes waiting to upload. A failed upload (sync_error set) is not retried
 * automatically; the tech retries it from the notes list (clearNoteSyncError).
 */
export function getPendingNotes(): NoteWithPhotos[] {
  const noteRows = db
    .select()
    .from(notes)
    .where(
      and(
        isNull(notes.syncedAt),
        isNull(notes.deletedAt),
        isNull(notes.syncError),
      ),
    )
    .orderBy(notes.createdAt)
    .all();
  return attachPhotos(noteRows);
}

export function markNoteSynced(
  noteId: string,
  syncedAt: number,
  photoGcsUris: Record<string, string>,
): void {
  // Photos first: if the app dies in between, the note stays pending and the
  // idempotent server upsert simply runs again.
  for (const [photoId, gcsUri] of Object.entries(photoGcsUris)) {
    db.update(notePhotos)
      .set({ gcsUri })
      .where(eq(notePhotos.id, photoId))
      .run();
  }
  db.update(notes)
    .set({ syncedAt, syncError: null })
    .where(eq(notes.id, noteId))
    .run();
}

export function markNoteSyncFailed(noteId: string, syncError: string): void {
  db.update(notes)
    .set({ syncError, updatedAt: Date.now() })
    .where(eq(notes.id, noteId))
    .run();
}

/** Queue a failed note for upload again. */
export function clearNoteSyncError(noteId: string): void {
  db.update(notes)
    .set({ syncError: null, updatedAt: Date.now() })
    .where(eq(notes.id, noteId))
    .run();
}

export function softDeleteNote(noteId: string): void {
  const now = Date.now();
  db.update(notes)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(notes.id, noteId))
    .run();
}

export function getNotePhotos(noteId: string): NotePhoto[] {
  return db
    .select()
    .from(notePhotos)
    .where(and(eq(notePhotos.noteId, noteId), isNull(notePhotos.deletedAt)))
    .orderBy(notePhotos.createdAt)
    .all();
}

export function createNotePhoto(
  photo: Pick<NotePhoto, "id" | "noteId" | "localUri" | "createdAt">,
): NotePhoto {
  return db.insert(notePhotos).values(photo).returning().get();
}

/**
 * Remove a note's photo rows and return them so the caller can delete the
 * files. Only used for unsynced notes (drafts, retakes, deleting a pending
 * note), so nothing on the server references these rows.
 */
export function deleteNotePhotos(noteId: string): NotePhoto[] {
  return db
    .delete(notePhotos)
    .where(eq(notePhotos.noteId, noteId))
    .returning()
    .all();
}

/**
 * Remove photos whose note was never saved (a draft abandoned when the app
 * was killed) and return them so the caller can delete the files. Call once
 * at startup, when no note draft can be open.
 */
export function deleteOrphanNotePhotos(): NotePhoto[] {
  return db
    .delete(notePhotos)
    .where(
      sql`${notePhotos.noteId} NOT IN (SELECT ${notes.id} FROM ${notes})`,
    )
    .returning()
    .all();
}
