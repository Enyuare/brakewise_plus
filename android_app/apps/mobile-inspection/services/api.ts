/**
 * API Service for photo upload and scoring
 *
 * This service handles communication with the backend scoring API.
 * For MVP, there is a single endpoint that handles both upload and scoring.
 *
 * See docs/API_CONTRACT.md for the stakeholder-facing request/response
 * contract for /process and /metadata.
 */

import { File, Paths } from "expo-file-system";

import type { Photo } from "../db";
import type { ScoreValue } from "../db/types";
import {
  getPhotoById,
  getSessionById,
  readingColumns,
  updatePhotoStatus,
  updatePhotoScore,
  updatePhotoReanalysis,
  updatePhotoRetake,
  updatePhotoUnavailable,
  updatePhotoUnprocessable,
  getRetakeAttemptsForWheel,
} from "../db/queries";
import { backOff } from "exponential-backoff";
import { emitPhotoStatusChange } from "./photoEvents";
import {
  deriveScoreValueFromClassificationMm,
  getDefaultReasonForScore,
} from "./scoring";
import { getVehicleIdentifier } from "../utils/licensePlate";
import {
  parseBrakeResultReadings,
  parseScoringMetadataHeader,
  type BrakeResultReadings,
} from "@brakewise/shared";

const STAGING_API_BASE_URL =
  "https://brake-inspection-gcloud-staging-236916813399.us-central1.run.app";
const PRODUCTION_API_BASE_URL =
  "https://brake-inspection-gcloud-prod-236916813399.us-central1.run.app";

// Dev builds (JS served by Metro) use staging; release builds use prod.
// EXPO_PUBLIC_API_BASE_URL overrides both, e.g. to test a release APK
// against staging.
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL ??
  (__DEV__ ? STAGING_API_BASE_URL : PRODUCTION_API_BASE_URL);

// Maximum retake attempts before falling back to CHECK status
const MAX_RETAKE_ATTEMPTS = 2;

export interface UploadAndScoreResult {
  score: ScoreValue;
  reason: string;
  classification: number | null;
  classificationText: string | null;
  classificationMm: number | null;
  confidence: number | null;
  // Per-pad results and part locations; null before the per-pad model
  readings: BrakeResultReadings | null;
  outputGcsUrl: string | null;
}

// Custom error class for HTTP errors (service unavailable)
export class HttpError extends Error {
  constructor(
    message: string,
    public statusCode: number
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/**
 * exponential-backoff `retry` predicate: retry network failures, server
 * errors and rate limiting. Other 4xx responses (e.g. an oversized photo)
 * fail the same way on every attempt.
 */
export function isRetryableError(error: Error): boolean {
  return (
    !(error instanceof HttpError) ||
    error.statusCode >= 500 ||
    error.statusCode === 429
  );
}

export interface UploadMetadata {
  photoId: string;
  sessionId: string;
  licensePlate: string;
  wheelLocation: string;
  timestamp: number;
  targetDistanceMm: number | null;
  distanceMessage: string;
}

// The /process body is the scoring service's annotated image, which the app
// never keeps or shows (Phase 40); stop downloading it once the header is read.
function discardBody(response: Response): void {
  response.body?.cancel().catch((error: unknown) => {
    console.warn("[api] Could not cancel the response body:", error);
  });
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return null;
}

/**
 * Upload a photo and get scoring results
 *
 * @param localUri - Local file URI of the photo
 * @param metadata - Photo metadata for the request
 * @returns Scoring result with derived score and raw scoring metadata
 * @throws Error if upload fails or scoring returns an error
 */
export async function uploadAndScore(
  localUri: string,
  metadata: UploadMetadata
): Promise<UploadAndScoreResult> {
  const formData = new FormData();
  formData.append("file", new File(localUri), `${metadata.photoId}.jpg`);

  // Build URL with query parameters for license plate and wheel location
  const params = new URLSearchParams({
    license: getVehicleIdentifier(metadata.licensePlate, null),
    wheel: metadata.wheelLocation,
  });
  if (
    metadata.targetDistanceMm !== null &&
    Number.isFinite(metadata.targetDistanceMm)
  ) {
    params.set("target_distance_mm", String(metadata.targetDistanceMm));
  }
  params.set("distance_message", metadata.distanceMessage.slice(0, 500));
  const url = `${API_BASE_URL}/process?${params.toString()}`;

  const response = await backOff(
    () =>
      fetch(url, {
        method: "POST",
        body: formData,
      }),
    {
      maxDelay: 5000,
      numOfAttempts: 3,
    }
  );

  if (!response.ok) {
    let errorMessage = "Upload failed";
    try {
      const errorData = await response.json();
      errorMessage = errorData.error || errorMessage;
    } catch {
      errorMessage = `HTTP ${response.status}: ${response.statusText}`;
    }
    // Throw HttpError for HTTP failures so we can distinguish them
    throw new HttpError(errorMessage, response.status);
  }

  // Results are JSON in the metadata header
  const responseMetadata = parseScoringMetadataHeader(
    response.headers.get("metadata"),
  );
  discardBody(response);

  const classification = toFiniteNumber(responseMetadata.classification);
  const classificationText =
    typeof responseMetadata.classification_text === "string"
      ? responseMetadata.classification_text
      : null;
  const classificationMm = toFiniteNumber(responseMetadata.classification_mm);
  const confidence = toFiniteNumber(responseMetadata.confidence);
  const outputGcsUrl =
    typeof responseMetadata.output_gcs_url === "string"
      ? responseMetadata.output_gcs_url
      : null;
  const score = deriveScoreValueFromClassificationMm(classificationMm);

  return {
    score,
    reason: getDefaultReasonForScore(score),
    classification,
    classificationText,
    classificationMm,
    confidence,
    readings: parseBrakeResultReadings(responseMetadata),
    outputGcsUrl,
  };
}

const REANALYSIS_TIMEOUT_MS = 90_000;
const reanalysesInFlight = new Map<string, Promise<void>>();

/**
 * Re-run the scoring service on an older scored photo that has no per-pad
 * result (scored before the per-pad model), so the result can be drawn on
 * the original photo. Display only: `save=false` stores nothing on the
 * server, no license plate is sent, and the recorded result stays as it was
 * (see updatePhotoReanalysis). The outcome is stored, so each photo is sent
 * once; concurrent calls for one photo share a request.
 */
export function reanalyzePhoto(
  photo: Pick<Photo, "id" | "localUri" | "wheelLocation">,
): Promise<void> {
  const inFlight = reanalysesInFlight.get(photo.id);
  if (inFlight) return inFlight;
  const request = runReanalysis(photo).finally(() => {
    reanalysesInFlight.delete(photo.id);
  });
  reanalysesInFlight.set(photo.id, request);
  return request;
}

async function runReanalysis(
  photo: Pick<Photo, "id" | "localUri" | "wheelLocation">,
): Promise<void> {
  const original = new File(photo.localUri);
  if (!original.exists) throw new Error("Photo file is missing");

  // expo/fetch names the upload after the file itself, and photo files are
  // named after the license plate; send a copy named by the photo id.
  const upload = new File(Paths.cache, `reanalyze-${photo.id}.jpg`);
  try {
    try {
      if (upload.exists) upload.delete();
      original.copySync(upload);
    } catch {
      // The file-system error quotes the path, which carries the plate
      throw new Error("Could not prepare the photo for upload");
    }

    const params = new URLSearchParams({
      save: "false",
      wheel: photo.wheelLocation,
    });
    const url = `${API_BASE_URL}/process?${params.toString()}`;
    const formData = new FormData();
    formData.append("file", upload);

    const metadataHeader = await backOff(
      async () => {
        const controller = new AbortController();
        const timeout = setTimeout(
          () => controller.abort(),
          REANALYSIS_TIMEOUT_MS,
        );
        try {
          const response = await fetch(url, {
            method: "POST",
            body: formData,
            signal: controller.signal,
          });
          const header = response.ok ? response.headers.get("metadata") : null;
          discardBody(response);
          if (!response.ok) {
            throw new HttpError(
              `Re-analysis failed: HTTP ${response.status}`,
              response.status,
            );
          }
          return header;
        } finally {
          clearTimeout(timeout);
        }
      },
      {
        maxDelay: 5000,
        numOfAttempts: 2,
        // A timed-out request may still be running on the server; don't stack another.
        retry: (error: Error) =>
          error.name !== "AbortError" && isRetryableError(error),
      },
    );

    const readings = parseBrakeResultReadings(
      parseScoringMetadataHeader(metadataHeader),
    );
    updatePhotoReanalysis(photo.id, readings, Date.now());
  } finally {
    try {
      if (upload.exists) upload.delete();
    } catch (error) {
      console.warn("[api] Could not delete the re-analysis upload copy:", error);
    }
  }
}

/**
 * Callback for photo processing completion
 */
export type ProcessPhotoCallback = (photoId: string, success: boolean) => void;

/**
 * Process a photo: upload and score it
 *
 * This function handles the full lifecycle:
 * 1. Mark photo as uploading
 * 2. Call uploadAndScore API
 * 3. Handle result:
 *    - Score 1-3: Mark as scored
 *    - Score -1: Mark as retake (or unprocessable after max attempts)
 *    - HTTP error: Mark as unavailable
 *    - Other error: Mark as failed
 *
 * @param photoId - ID of the photo to process
 * @param onComplete - Optional callback when processing completes
 */
export async function processPhoto(
  photoId: string,
  onComplete?: ProcessPhotoCallback
): Promise<void> {
  const photo = getPhotoById(photoId);
  if (!photo) {
    console.error("[api] processPhoto: photo not found", photoId);
    onComplete?.(photoId, false);
    return;
  }

  const session = getSessionById(photo.sessionId);
  if (!session) {
    console.error("[api] processPhoto: session not found", photo.sessionId);
    updatePhotoStatus(photoId, "failed", "Session not found");
    emitPhotoStatusChange(photoId);
    onComplete?.(photoId, false);
    return;
  }

  // Mark as uploading
  updatePhotoStatus(photoId, "uploading");

  try {
    const result = await uploadAndScore(photo.localUri, {
      photoId: photo.id,
      sessionId: photo.sessionId,
      licensePlate: getVehicleIdentifier(
        session.licensePlate,
        session.identifier,
        session.vin ?? "",
      ),
      wheelLocation: photo.wheelLocation,
      timestamp: photo.createdAt,
      targetDistanceMm: photo.targetDistanceMm,
      distanceMessage: photo.distanceMessage,
    });
    const analysis = {
      outputGcsUrl: result.outputGcsUrl,
      classification: result.classification,
      classificationText: result.classificationText,
      classificationMm: result.classificationMm,
      confidence: result.confidence,
      ...readingColumns(result.readings),
    };

    // Handle score -1 (missing or invalid brake measurement)
    if (result.score === -1) {
      // Get retake attempts across all photos for this wheel location (including deleted)
      const previousAttempts = getRetakeAttemptsForWheel(
        photo.sessionId,
        photo.wheelLocation
      );
      const newAttempts = previousAttempts + 1;

      if (newAttempts >= MAX_RETAKE_ATTEMPTS) {
        // Mark as unprocessable after max retakes — AI could not score this photo
        updatePhotoUnprocessable(photoId, newAttempts, analysis);
        console.log("[api] processPhoto: max retakes reached");
      } else {
        // Set retake status
        updatePhotoRetake(photoId, newAttempts, analysis);
        console.log("[api] processPhoto: retake needed");
      }
      emitPhotoStatusChange(photoId);
      onComplete?.(photoId, false);
      return;
    }

    // Mark as scored with the GCS URL and results
    updatePhotoScore(photoId, result.score, result.reason, analysis);
    console.log("[api] processPhoto: scored");
    emitPhotoStatusChange(photoId);
    onComplete?.(photoId, true);
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Unknown error";

    // Distinguish HTTP errors from other failures
    if (error instanceof HttpError) {
      updatePhotoUnavailable(photoId, errorMessage);
      console.error("[api] processPhoto: unavailable", photoId, errorMessage);
    } else {
      updatePhotoStatus(photoId, "failed", errorMessage);
      console.error("[api] processPhoto: failed", photoId, errorMessage);
    }

    emitPhotoStatusChange(photoId);
    onComplete?.(photoId, false);
  }
}
