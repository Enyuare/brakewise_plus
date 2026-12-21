/**
 * Database types for Vehicle Photo Scoring App
 * Based on the PRD data model
 */

// Score values: 1 = Poor, 2 = Fair, 3 = Good
export type ScoreValue = -1 | 1 | 2 | 3;

// Wheel locations: driver/passenger and front/rear
export type WheelLocation =
  | "driver_front"
  | "passenger_front"
  | "driver_rear"
  | "passenger_rear";

/**
 * Photo status as discriminated union types.
 * State machine: uploading → scored | failed
 */

interface PhotoBase {
  id: string; // UUID (local)
  sessionId: string;
  localUri: string;
  createdAt: number; // Unix timestamp
  wheelLocation?: WheelLocation;
  outputGcsUrl?: string | null;
  classification?: number | null;
  classificationText?: string | null;
  classificationMm?: number | null;
  confidence?: number | null;
}

export interface UploadingPhoto extends PhotoBase {
  status: "uploading";
}

export interface ScoredPhoto extends PhotoBase {
  status: "scored";
  score: ScoreValue;
  reason: string;
}

export interface FailedPhoto extends PhotoBase {
  status: "failed";
  error: string;
}

export interface UnavailablePhoto extends PhotoBase {
  status: "unavailable";
  error: string;
}

export interface RetakePhoto extends PhotoBase {
  status: "retake";
  retakeAttempts: number;
}

export interface UnprocessablePhoto extends PhotoBase {
  status: "unprocessable";
  retakeAttempts?: number;
}

export type Photo =
  | UploadingPhoto
  | ScoredPhoto
  | FailedPhoto
  | UnavailablePhoto
  | RetakePhoto
  | UnprocessablePhoto;

export type PhotoStatus = Photo["status"];

/**
 * Input for creating a new photo
 */
export interface CreatePhotoInput {
  sessionId: string;
  localUri: string;
  wheelLocation?: WheelLocation;
}

/**
 * Result from the scoring API
 */
export interface ScoringResult {
  score: ScoreValue;
  reason: string;
  classification: number | null;
  classificationText: string | null;
  classificationMm: number | null;
  confidence: number | null;
  outputGcsUrl?: string | null;
}

/**
 * Error from the scoring API
 */
export interface ScoringError {
  error: string;
}
