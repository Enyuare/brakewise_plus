import * as Crypto from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";

import {
  createPhoto,
  getRetakeCountForNewPhoto,
  getSessionById,
  softDeletePhotoBySessionAndWheel,
} from "../db/queries";
import { processPhoto } from "./api";
import { getVehicleIdentifier } from "../utils/licensePlate";
import type { AcceptedCapture } from "./brakeCapture";

const photosDirectory = new Directory(Paths.document, "photos");

/**
 * Delete the scoring service's annotated images that older app versions
 * saved next to each photo (`<photo>_processed.jpg`). They are no longer
 * kept or shown (Phase 40). Runs once, on the launch that drops their
 * database column.
 */
export function deleteLegacyProcessedImages(): void {
  if (!photosDirectory.exists) return;
  let deleted = 0;
  let failed = 0;
  for (const entry of photosDirectory.list()) {
    if (!(entry instanceof File) || !/_processed\.jpg$/i.test(entry.name)) {
      continue;
    }
    try {
      entry.delete();
      deleted += 1;
    } catch {
      // Counted and reported below. Not logged: file-system errors quote the
      // path, and photo file names carry the license plate.
      failed += 1;
    }
  }
  const summary = `[photos] Deleted ${deleted} annotated image(s), ${failed} failed`;
  if (failed > 0) console.warn(summary);
  else console.log(summary);
}

function sanitizeForFilename(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
}

function moveToPhotoLibrary(
  uri: string,
  vehicleIdentifier: string,
  wheelLocation: string,
  timestamp: number,
): string {
  if (!photosDirectory.exists) photosDirectory.create();

  const vehicle = sanitizeForFilename(vehicleIdentifier.toUpperCase());
  const filename = `${vehicle}_${wheelLocation}_${timestamp}.jpg`;
  const sourceFile = new File(uri);
  const destinationFile = new File(photosDirectory, filename);
  sourceFile.moveSync(destinationFile);
  return destinationFile.uri;
}

export function persistCapturedPhoto(
  sessionId: string,
  wheelLocation: string,
  capture: AcceptedCapture,
): string {
  const session = getSessionById(sessionId);
  const vehicleIdentifier = getVehicleIdentifier(
    session?.licensePlate,
    session?.identifier,
    session?.vin?.trim() || "UNIDENTIFIED",
  );
  const createdAt = Date.now();
  const localUri = moveToPhotoLibrary(
    capture.photo.uri,
    vehicleIdentifier,
    wheelLocation,
    createdAt,
  );
  const retakeAttempts = getRetakeCountForNewPhoto(sessionId, wheelLocation);

  softDeletePhotoBySessionAndWheel(sessionId, wheelLocation);

  const photoId = Crypto.randomUUID();
  createPhoto({
    id: photoId,
    sessionId,
    wheelLocation,
    localUri,
    status: "uploading",
    createdAt,
    targetDistanceMm: capture.targetDistanceMm,
    distanceMessage: capture.distanceMessage,
    retakeAttempts,
  });

  processPhoto(photoId).catch((error) => {
    console.error("[capture] Photo processing failed:", error);
  });

  return photoId;
}
