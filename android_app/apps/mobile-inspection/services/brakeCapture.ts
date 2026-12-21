import { File } from "expo-file-system";

import type { BrakeWiseModel } from "./brakeWiseDevice";
import { cameraService, type CameraProvider, type PhotoResult } from "./camera";
import {
  laserDistanceService,
  type LaserDistanceResult,
} from "./laserDistance";
import { treadToolService } from "./treadTool";

const CLEAN_FRAME_SETTLE_COUNT = 2;
const LASER_OFF_TIMEOUT_MS = 1_000;
const MANUAL_DISTANCE_MESSAGE =
  "Distance not attempted: BrakeWise captured without a laser tool.";
const BRAKEWISE_PLUS_DISTANCE_MESSAGE =
  "Distance not attempted: BrakeWise Plus has no laser.";

export interface AcceptedCapture {
  status: "accepted";
  photo: PhotoResult;
  targetDistanceMm: number | null;
  distanceMessage: string;
}

export interface RetakeCapture {
  status: "retake";
  reason: string;
}

export type BrakeCaptureResult = AcceptedCapture | RetakeCapture;

type CaptureLaserAnalysis = Pick<
  LaserDistanceResult,
  "targetDistanceMm" | "distanceMessage" | "candidateCount"
>;

function deleteTemporaryPhoto(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch (error) {
    console.warn("[capture] Could not delete temporary laser photo:", error);
  }
}

function laserAnalysisErrorMessage(error: unknown): string {
  const detail = error instanceof Error ? error.message : "unknown native error";
  return `Distance analysis failed: ${detail}`.slice(0, 500);
}

function hasUsableLaserDistance(analysis: CaptureLaserAnalysis): boolean {
  return (
    analysis.targetDistanceMm !== null &&
    analysis.candidateCount !== null &&
    analysis.candidateCount >= 2
  );
}

async function turnLasersOff(isLaserOff: () => boolean): Promise<void> {
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt++) {
    const offEvent = treadToolService.waitForLasersOff(
      LASER_OFF_TIMEOUT_MS,
    );
    treadToolService.requestLasersOff();

    try {
      await offEvent;
      return;
    } catch (error) {
      if (isLaserOff()) return;
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Could not confirm that the tool lasers turned off");
}

/** One photo from `camera`, with no distance (no laser on this device). */
export async function captureWithoutLaser(
  camera: Pick<CameraProvider, "takePhoto">,
  model: BrakeWiseModel,
): Promise<AcceptedCapture> {
  return {
    status: "accepted",
    photo: await camera.takePhoto(),
    targetDistanceMm: null,
    distanceMessage:
      model === "BrakeWisePlus"
        ? BRAKEWISE_PLUS_DISTANCE_MESSAGE
        : MANUAL_DISTANCE_MESSAGE,
  };
}

export async function captureWithLaser(
  isLaserOff: () => boolean,
): Promise<BrakeCaptureResult> {
  const laserPhoto = await cameraService.takePhoto();
  const laserAnalysis = laserDistanceService
    .analyzePhoto(laserPhoto.uri)
    .then<CaptureLaserAnalysis>((analysis) => ({
      targetDistanceMm: analysis.targetDistanceMm,
      distanceMessage: analysis.distanceMessage,
      candidateCount: analysis.candidateCount,
    }))
    .catch<CaptureLaserAnalysis>((error) => {
      console.warn("[capture] Laser distance analysis failed:", error);
      return {
        targetDistanceMm: null,
        distanceMessage: laserAnalysisErrorMessage(error),
        candidateCount: null,
      };
    });

  try {
    await turnLasersOff(isLaserOff);
    const analysis = await laserAnalysis;

    if (!hasUsableLaserDistance(analysis)) {
      console.warn(
        "[capture] Laser distance rejected; retake required:",
        analysis.distanceMessage,
      );
      return { status: "retake", reason: analysis.distanceMessage };
    }

    await cameraService.waitForPreviewFrames(CLEAN_FRAME_SETTLE_COUNT);
    return {
      status: "accepted",
      photo: await cameraService.takePhoto(),
      targetDistanceMm: analysis.targetDistanceMm,
      distanceMessage: analysis.distanceMessage,
    };
  } finally {
    await laserAnalysis;
    deleteTemporaryPhoto(laserPhoto.uri);
  }
}
