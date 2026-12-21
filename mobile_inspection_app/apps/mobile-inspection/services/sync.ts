/**
 * Background Sync Service
 *
 * Pushes dirty session data (sessions, photos metadata, wheel measurements)
 * to the /metadata cloud endpoint for analytics, then pending inspection
 * notes to the dashboard server (services/notes.ts). Device SQLite is source of truth;
 * cloud DB is a read-only aggregate.
 */

import DeviceInfo from "react-native-device-info";

import {
  getDirtySessions,
  getPhotosForSync,
  getWheelMetadataForSession,
  markSessionSynced,
} from "../db/queries";
import type { Session, Photo, WheelMetadata } from "../db/schema";
import { UNKNOWN_LICENSE_PLATE } from "../utils/licensePlate";
import { API_BASE_URL } from "./api";
import { syncPendingNotes } from "./notes";
import { parseFailureWheels } from "../constants/failureReasons";

// ============================================================================
// Types
// ============================================================================

export interface SyncPhotoPayload {
  id: string;
  wheel_location: string;
  status: string;
  score: number | null;
  reason: string | null;
  classification: number | null;
  classification_text: string | null;
  classification_mm: number | null;
  confidence: number | null;
  target_distance_mm: number | null;
  distance_message: string;
  retake_attempts: number;
  output_gcs_url: string | null;
  created_at: number;
  deleted_at: number | null;
}

export interface SyncWheelMetadataPayload {
  wheel_location: string;
  brake_lining_mm: number | null;
  outer_pad_mm: number | null;
  inner_pad_mm: number | null;
  outer_tread_mm: number | null;
  center_tread_mm: number | null;
  inner_tread_mm: number | null;
  is_invalid: boolean;
  created_at: number;
  updated_at: number;
}

export interface SyncPayload {
  device_id: string;
  synced_at: number;
  session: {
    id: string;
    license_plate: string | null;
    identifier: string | null;
    vin: string | null;
    make: string | null;
    model: string | null;
    year: number | null;
    mileage: number | null;
    failure_reason: string | null;
    failure_notes: string | null;
    failure_wheels: string[];
    created_at: number;
    updated_at: number;
    latitude: number | null;
    longitude: number | null;
    geo_hash: string | null;
    wheel_lock_key_location: string | null;
    vehicle_location: string | null;
    tire_make: string | null;
    tire_model: string | null;
    tire_year: number | null;
    tire_size: string | null;
    deleted_at: number | null;
  };
  photos: SyncPhotoPayload[];
  wheel_metadata: SyncWheelMetadataPayload[];
}

// ============================================================================
// Payload Builder
// ============================================================================

export function buildSyncPayload(
  session: Session,
  photos: Photo[],
  wheelMetadata: WheelMetadata[],
  deviceId: string,
  syncedAt: number
): SyncPayload {
  const licensePlate = session.licensePlate?.trim();
  const priorCapturesByWheel = new Map<string, number>();

  return {
    device_id: deviceId,
    synced_at: syncedAt,
    session: {
      id: session.id,
      license_plate:
        licensePlate && licensePlate.toUpperCase() !== UNKNOWN_LICENSE_PLATE
          ? licensePlate
          : null,
      identifier: session.identifier ?? null,
      vin: session.vin ?? null,
      make: session.make ?? null,
      model: session.model ?? null,
      year: session.year ?? null,
      mileage: session.mileage ?? null,
      failure_reason: session.failureReason ?? null,
      failure_notes: session.failureNotes ?? null,
      failure_wheels: parseFailureWheels(session.failureWheels),
      created_at: session.createdAt,
      updated_at: session.updatedAt,
      latitude: session.latitude ?? null,
      longitude: session.longitude ?? null,
      geo_hash: session.geoHash ?? null,
      wheel_lock_key_location: session.wheelLockKeyLocation ?? null,
      vehicle_location: session.vehicleLocation ?? null,
      tire_make: session.tireMake ?? null,
      tire_model: session.tireModel ?? null,
      tire_year: session.tireYear ?? null,
      tire_size: session.tireSize ?? null,
      deleted_at: session.deletedAt ?? null,
    },
    photos: photos.map((p) => {
      const priorCaptures = priorCapturesByWheel.get(p.wheelLocation) ?? 0;
      priorCapturesByWheel.set(p.wheelLocation, priorCaptures + 1);

      return {
        id: p.id,
        wheel_location: p.wheelLocation,
        status: p.status,
        score: p.score ?? null,
        reason: p.reason ?? null,
        classification: p.classification ?? null,
        classification_text: p.classificationText ?? null,
        classification_mm: p.classificationMm ?? null,
        confidence: p.confidence ?? null,
        target_distance_mm: p.targetDistanceMm ?? null,
        distance_message: p.distanceMessage,
        // Older app versions reset successful/manual replacement captures to
        // zero. Infer their minimum count from capture order while preserving
        // larger AI-retake counts already stored on the row.
        retake_attempts: Math.max(p.retakeAttempts ?? 0, priorCaptures),
        output_gcs_url: p.outputGcsUrl ?? null,
        created_at: p.createdAt,
        deleted_at: p.deletedAt ?? null,
      };
    }),
    wheel_metadata: wheelMetadata.map((wm) => ({
      wheel_location: wm.wheelLocation,
      brake_lining_mm: wm.brakeLiningMm ?? null,
      outer_pad_mm: wm.outerPadMm ?? null,
      inner_pad_mm: wm.innerPadMm ?? null,
      outer_tread_mm: wm.outerTreadMm ?? null,
      center_tread_mm: wm.centerTreadMm ?? null,
      inner_tread_mm: wm.innerTreadMm ?? null,
      is_invalid: wm.isInvalid === 1,
      created_at: wm.createdAt,
      updated_at: wm.updatedAt,
    })),
  };
}

// ============================================================================
// Sync Engine
// ============================================================================

let isSyncing = false;
let rerunRequested = false;
// Sessions the latest sync pass held back because a photo was still
// processing. Nothing else re-syncs them until the next app start or
// background run, so a photo reaching its result retries them
// (retryDeferredSyncs).
const deferredSessionIds = new Set<string>();

async function syncSession(
  session: Session,
  deviceId: string
): Promise<boolean> {
  const syncedAt = Date.now();
  const photos = getPhotosForSync(session.id);

  // Only upload a snapshot once every photo has reached a terminal state.
  // Testing the rows we just read — rather than filtering in the dirty query —
  // keeps this race-free: a capture started after the dirty query ran still
  // shows up here, so a partial snapshot is never sent or acknowledged.
  if (photos.some((p) => p.deletedAt === null && p.status === "uploading")) {
    console.log("[sync] Photos still processing, deferring session");
    deferredSessionIds.add(session.id);
    return false;
  }

  const wheelMetadata = getWheelMetadataForSession(session.id);
  const payload = buildSyncPayload(
    session,
    photos,
    wheelMetadata,
    deviceId,
    syncedAt
  );

  try {
    const response = await fetch(`${API_BASE_URL}/metadata`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      console.error(`[sync] Session sync failed: HTTP ${response.status}`);
      return false;
    }

    markSessionSynced(session.id, syncedAt);
    console.log("[sync] Session synced");
    return true;
  } catch (error) {
    console.error("[sync] Error syncing session:", error);
    return false;
  }
}

async function runSyncPass(): Promise<void> {
  // Each pass rechecks every dirty session, so it records its own deferrals
  deferredSessionIds.clear();
  const dirtySessions = getDirtySessions();

  if (dirtySessions.length === 0) {
    return;
  }

  console.log(`[sync] Syncing ${dirtySessions.length} session(s)`);
  const deviceId = await DeviceInfo.getUniqueId();

  let synced = 0;
  for (const session of dirtySessions) {
    const success = await syncSession(session, deviceId);
    if (success) synced++;
  }

  console.log(`[sync] Done: ${synced}/${dirtySessions.length} synced`);
}

/**
 * Called whenever a photo reaches a result. Re-syncs the sessions the latest
 * pass deferred for a photo still processing: a tech who leaves an inspection
 * while its last photo is being scored would otherwise hold back that photo
 * and their latest edits (e.g. tire details) until the next app start or
 * background run. Does nothing when no session is waiting, so a normal
 * inspection doesn't upload after every photo.
 */
export function retryDeferredSyncs(): Promise<void> {
  if (deferredSessionIds.size === 0) return Promise.resolve();
  return syncAllDirty().catch((error) => {
    console.error("[sync] Retry after photo processing failed:", error);
  });
}

export async function syncAllDirty(): Promise<void> {
  if (isSyncing) {
    // Work finished during the active run stays dirty, so rescan once that run
    // ends rather than dropping this request until the next sync trigger.
    rerunRequested = true;
    console.log("[sync] Already in progress, queued a rescan");
    return;
  }

  isSyncing = true;
  try {
    do {
      rerunRequested = false;
      await runSyncPass();
    } while (rerunRequested);
    // Notes go to the dashboard server, independent of /metadata.
    await syncPendingNotes();
  } catch (error) {
    console.error("[sync] Unexpected error:", error);
  } finally {
    isSyncing = false;
  }
}
