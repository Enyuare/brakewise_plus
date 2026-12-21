import { NativeModules, Platform } from "react-native";

export interface LaserDistanceResult {
  targetDistanceMm: number | null;
  distanceMessage: string;
  valid: boolean;
  confidence: number;
  uncertaintyMm: number | null;
  reasonIfInvalid: string | null;
  warnings: string[];
  calibrationSource: string;
  toolUid: string | null;
  frameWidthPx: number | null;
  frameHeightPx: number | null;
  candidateCount: number | null;
  duPx: number | null;
  dvPx: number | null;
  separationPx: number | null;
  zGapMm: number | null;
}

interface NativeLaserDistanceResult {
  targetDistanceMm?: number | null;
  valid?: boolean;
  confidence?: number;
  uncertaintyMm?: number | null;
  reasonIfInvalid?: string | null;
  warnings?: string[];
  calibrationSource?: string;
  toolUid?: string | null;
  frameWidthPx?: number | null;
  frameHeightPx?: number | null;
  candidateCount?: number | null;
  duPx?: number | null;
  dvPx?: number | null;
  separationPx?: number | null;
  zGapMm?: number | null;
}

interface NativeLaserDistanceModule {
  analyzeLaserPhoto(uri: string): Promise<NativeLaserDistanceResult>;
}

export interface LaserDistanceService {
  isAvailable(): boolean;
  analyzePhoto(uri: string): Promise<LaserDistanceResult>;
}

const MAX_DISTANCE_MESSAGE_LENGTH = 500;

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatNumber(value: number | null, digits = 1): string | null {
  return value === null ? null : value.toFixed(digits);
}

function buildDistanceMessage(
  result: NativeLaserDistanceResult,
  targetDistanceMm: number | null,
): string {
  const frameWidthPx = finiteNumber(result.frameWidthPx);
  const frameHeightPx = finiteNumber(result.frameHeightPx);
  const candidateCount = finiteNumber(result.candidateCount);
  const duPx = finiteNumber(result.duPx);
  const dvPx = finiteNumber(result.dvPx);
  const separationPx = finiteNumber(result.separationPx);
  const confidence = finiteNumber(result.confidence);
  const uncertaintyMm = finiteNumber(result.uncertaintyMm);

  const outcome =
    targetDistanceMm === null
      ? `No distance: ${result.reasonIfInvalid ?? "native analysis returned no finite depth"}`
      : `Measured ${targetDistanceMm.toFixed(1)} mm`;
  const details = [
    frameWidthPx !== null && frameHeightPx !== null
      ? `frame=${frameWidthPx}x${frameHeightPx}`
      : null,
    candidateCount !== null ? `candidates=${candidateCount}` : null,
    formatNumber(duPx) !== null ? `du=${formatNumber(duPx)}px` : null,
    formatNumber(dvPx) !== null ? `dv=${formatNumber(dvPx)}px` : null,
    formatNumber(separationPx) !== null
      ? `separation=${formatNumber(separationPx)}px`
      : null,
    confidence !== null ? `confidence=${confidence.toFixed(2)}` : null,
    uncertaintyMm !== null
      ? `uncertainty=${uncertaintyMm.toFixed(1)}mm`
      : null,
    result.valid === false && targetDistanceMm !== null
      ? "native_valid=false"
      : null,
    `calibration=${result.calibrationSource ?? "unknown"}`,
    result.warnings?.length
      ? `warning=${result.warnings.slice(0, 2).join("; ")}`
      : null,
  ].filter((value): value is string => value !== null);

  const message = `${outcome}; ${details.join(", ")}`;
  return message.length <= MAX_DISTANCE_MESSAGE_LENGTH
    ? message
    : `${message.slice(0, MAX_DISTANCE_MESSAGE_LENGTH - 3)}...`;
}

export function createLaserDistanceService(
  nativeModule: NativeLaserDistanceModule | undefined,
  platform: string,
): LaserDistanceService {
  return {
    isAvailable(): boolean {
      return platform === "android" && nativeModule !== undefined;
    },

    async analyzePhoto(uri: string): Promise<LaserDistanceResult> {
      if (platform !== "android" || !nativeModule) {
        throw new Error("Native laser distance analysis is unavailable");
      }

      const result = await nativeModule.analyzeLaserPhoto(uri);
      // The native estimator only emits targetDistanceMm when it has a numeric
      // solution. Do not discard that solution behind a second status flag.
      const targetDistanceMm = finiteNumber(result.targetDistanceMm);
      const frameWidthPx = finiteNumber(result.frameWidthPx);
      const frameHeightPx = finiteNumber(result.frameHeightPx);
      const candidateCount = finiteNumber(result.candidateCount);
      const duPx = finiteNumber(result.duPx);
      const dvPx = finiteNumber(result.dvPx);
      const separationPx = finiteNumber(result.separationPx);
      const zGapMm = finiteNumber(result.zGapMm);

      return {
        targetDistanceMm,
        distanceMessage: buildDistanceMessage(result, targetDistanceMm),
        valid: targetDistanceMm !== null,
        confidence:
          typeof result.confidence === "number" &&
          Number.isFinite(result.confidence)
            ? result.confidence
            : 0,
        uncertaintyMm:
          typeof result.uncertaintyMm === "number" &&
          Number.isFinite(result.uncertaintyMm)
            ? result.uncertaintyMm
            : null,
        reasonIfInvalid:
          typeof result.reasonIfInvalid === "string"
            ? result.reasonIfInvalid
            : null,
        warnings: Array.isArray(result.warnings) ? result.warnings : [],
        calibrationSource: result.calibrationSource ?? "unknown",
        toolUid: result.toolUid ?? null,
        frameWidthPx,
        frameHeightPx,
        candidateCount,
        duPx,
        dvPx,
        separationPx,
        zGapMm,
      };
    },
  };
}

const nativeModule = NativeModules
  .TreadDepthMidiModule as NativeLaserDistanceModule | undefined;

export const laserDistanceService = createLaserDistanceService(
  nativeModule,
  Platform.OS,
);
