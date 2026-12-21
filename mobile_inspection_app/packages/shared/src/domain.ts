import type { CustomerConfig } from "./customer";
import { isCutoffScoringText, isUntrustedScoringText } from "./brakeScoring";

// Not trusted readings: "CUTOFF" when the scoring service says the pad is cut off
// (frame edge / no plate), "CHECK IMAGE" for any other untrusted reading.
export type ServiceShopStatus = "GREEN" | "YELLOW" | "RED" | "N/A" | "CHECK IMAGE" | "CUTOFF";

export type WheelStatus = "PASS" | "CHECK" | "REPLACE" | "N/A" | "CHECK IMAGE" | "CUTOFF";

export type PillColor = "green" | "yellow" | "red" | "gray";

export type TreadDepthRating = "Inspect" | "Attention" | "Good";
export type TreadPosition = "outer" | "center" | "inner";

export interface TreadDepthClassification {
  thirtySeconds: number;
  rating: TreadDepthRating;
  color: Exclude<PillColor, "gray">;
}

export interface TreadDepthMinimumClassification
  extends TreadDepthClassification {
  position: TreadPosition;
}

/** Converts millimeters to the nearest whole 1/32 inch used by tread gauges. */
export function convertMmToThirtySeconds(mm: number): number {
  return Math.round((mm * 32) / 25.4);
}

/** Converts a tread-gauge reading in 1/32 inch to millimeters for storage. */
export function convertThirtySecondsToMm(thirtySeconds: number): number {
  return (thirtySeconds * 25.4) / 32;
}

export function classifyTreadDepthThirtySeconds(
  thirtySeconds: number,
): TreadDepthClassification {
  if (thirtySeconds < 4) {
    return { thirtySeconds, rating: "Inspect", color: "red" };
  }
  if (thirtySeconds < 8) {
    return { thirtySeconds, rating: "Attention", color: "yellow" };
  }
  return { thirtySeconds, rating: "Good", color: "green" };
}

export function classifyTreadDepthMm(mm: number): TreadDepthClassification {
  return classifyTreadDepthThirtySeconds(convertMmToThirtySeconds(mm));
}

/**
 * Classifies a wheel by its shallowest groove among the readings entered so
 * far (values in 1/32 inch; missing grooves are skipped). One reading is the
 * result on its own. Returns null when no groove has a reading yet.
 */
export function classifyTreadDepthMinimum(
  readings: Partial<Record<TreadPosition, number | null>>,
): TreadDepthMinimumClassification | null {
  const positions: TreadPosition[] = ["outer", "center", "inner"];
  let minimum: { position: TreadPosition; thirtySeconds: number } | null = null;
  for (const position of positions) {
    const thirtySeconds = readings[position];
    if (thirtySeconds == null) continue;
    if (!minimum || thirtySeconds < minimum.thirtySeconds) {
      minimum = { position, thirtySeconds };
    }
  }
  return minimum
    ? {
        ...classifyTreadDepthThirtySeconds(minimum.thirtySeconds),
        position: minimum.position,
      }
    : null;
}

export function classifyTreadDepthMeasurements(
  outerThirtySeconds: number,
  centerThirtySeconds: number,
  innerThirtySeconds: number,
): TreadDepthMinimumClassification {
  return classifyTreadDepthMinimum({
    outer: outerThirtySeconds,
    center: centerThirtySeconds,
    inner: innerThirtySeconds,
  })!;
}

export interface PillStyle {
  label: string;     // "Good" | "Attention" | "Inspect" | "N/A" | "Check Image" | "Cutoff"
  color: PillColor;  // semantic token — each platform maps to CSS / NativeWind class
}

export interface WheelDisplayResult {
  isUncertain: boolean;
  dealerStatus: WheelStatus;
  serviceShopStatus: ServiceShopStatus;
  pill: PillStyle;
  showMm: boolean;
  estimatedMmText: string | null; // "~5.3 mm", pre-rounded; null when showMm is false or there's no certain measurement
  roundedMmText: string | null; // "5 mm", nearest whole mm for compact result pills
}

/** The scoring service's own verdict on a result (overall or one pad). */
export interface ScoringVerdict {
  // classification_text / <side>_classification_text; "Uncertain" and "Cutoff"
  // mean don't trust the mm (see SCORING_*_TEXT in brakeScoring.ts)
  classificationText?: string | null;
  // <side>_cut_off; only sent per pad
  cutOff?: boolean | null;
}

// Canonical uncertainty rule, used by both platforms.
// confidence: model confidence value (both platforms — PhotoBase.confidence / WheelInspection.confidence)
// modelScore: continuous model output score, NOT the 1/2/3 tier
//   web → WheelInspection.score
//   mobile → PhotoBase.classification
// verdict: the scoring service's classification text and cut-off flag. The raw
//   confidence is sent even when it falls below the model's gate threshold, so
//   the text is what says the reading was rejected.
export function isWheelUncertain(
  confidence: number | null | undefined,
  modelScore: number | null | undefined,
  verdict: ScoringVerdict = {},
): boolean {
  return (
    confidence == null ||
    modelScore == null ||
    verdict.cutOff === true ||
    isUntrustedScoringText(verdict.classificationText)
  );
}

/**
 * True when the scoring service says the pad (or, for an overall result, every
 * pad) is cut off: shown as "Cutoff" rather than "Check Image".
 */
export function isCutOffVerdict(verdict: ScoringVerdict = {}): boolean {
  return verdict.cutOff === true || isCutoffScoringText(verdict.classificationText);
}

/** Status of a reading the app does not trust: Cutoff when cut off, else Check Image. */
function untrustedStatus(verdict: ScoringVerdict): "CUTOFF" | "CHECK IMAGE" {
  return isCutOffVerdict(verdict) ? "CUTOFF" : "CHECK IMAGE";
}

// Derived from classificationMmToStatus so the two scales can never drift —
// REPLACE→RED, CHECK→YELLOW, PASS→GREEN. classificationMmToStatus never
// actually returns "CHECK IMAGE" / "CUTOFF" (those are applied by callers based on
// uncertainty, not mm), but the case is handled explicitly rather than
// falling through, so a future change to that function can't silently get
// mapped to the wrong tier here.
export function classificationMmToServiceShopStatus(mm: number | null): ServiceShopStatus {
  const wheelStatus = classificationMmToStatus(mm);

  switch (wheelStatus) {
    case "N/A":
      return "N/A";
    case "REPLACE":
      return "RED";
    case "CHECK":
      return "YELLOW";
    case "PASS":
      return "GREEN";
    case "CHECK IMAGE":
      return "CHECK IMAGE";
    case "CUTOFF":
      return "CUTOFF";
  }
}

// Pad thickness bands shared by the status and the range text so they can't drift.
export const BRAKE_REPLACE_BELOW_MM = 4;
export const BRAKE_CHECK_UP_TO_MM = 7;

export function classificationMmToStatus(mm: number | null): WheelStatus {
  if (mm == null) return "N/A";
  if (mm < BRAKE_REPLACE_BELOW_MM) return "REPLACE";
  if (mm <= BRAKE_CHECK_UP_TO_MM) return "CHECK";
  return "PASS";
}

/** Thickness band for a status, e.g. "4 to 7 mm"; null without a certain measurement. */
export function classificationMmToRangeText(
  mm: number | null | undefined,
  isUncertain: boolean,
): string | null {
  if (mm == null || isUncertain) return null;
  switch (classificationMmToStatus(mm)) {
    case "REPLACE":
      return `< ${BRAKE_REPLACE_BELOW_MM} mm`;
    case "CHECK":
      return `${BRAKE_REPLACE_BELOW_MM} to ${BRAKE_CHECK_UP_TO_MM} mm`;
    case "PASS":
      return `> ${BRAKE_CHECK_UP_TO_MM} mm`;
    default:
      return null;
  }
}

const DEALER_PILL: Record<WheelStatus, PillStyle> = {
  REPLACE: { label: "Inspect", color: "red" },
  CHECK: { label: "Attention", color: "yellow" },
  PASS: { label: "Good", color: "green" },
  "N/A": { label: "N/A", color: "gray" },
  "CHECK IMAGE": { label: "Check Image", color: "gray" },
  CUTOFF: { label: "Cutoff", color: "gray" },
};

const SERVICE_SHOP_PILL: Record<ServiceShopStatus, PillStyle> = {
  RED: { label: "Inspect", color: "red" },
  YELLOW: { label: "Attention", color: "yellow" },
  GREEN: { label: "Good", color: "green" },
  "N/A": { label: "N/A", color: "gray" },
  "CHECK IMAGE": { label: "Check Image", color: "gray" },
  CUTOFF: { label: "Cutoff", color: "gray" },
};

export function getWheelDisplayResult(input: {
  mm: number | null | undefined;
  confidence: number | null | undefined;
  modelScore: number | null | undefined; // web WheelInspection.score; mobile Photo.classification
  customer: CustomerConfig;
} & ScoringVerdict): WheelDisplayResult {
  const mm = input.mm ?? null;
  const isUncertain = isWheelUncertain(input.confidence, input.modelScore, input);

  const dealerStatus: WheelStatus =
    mm == null ? "N/A" : isUncertain ? untrustedStatus(input) : classificationMmToStatus(mm);
  const serviceShopStatus: ServiceShopStatus =
    mm == null ? "N/A" : isUncertain ? untrustedStatus(input) : classificationMmToServiceShopStatus(mm);

  const pill =
    input.customer.type === "SERVICE_SHOP"
      ? SERVICE_SHOP_PILL[serviceShopStatus]
      : DEALER_PILL[dealerStatus];

  const estimatedMmText =
    mm != null && !isUncertain && input.customer.showMm ? `~${mm.toFixed(1)} mm` : null;
  const roundedMmText =
    mm != null && !isUncertain && input.customer.showMm
      ? `${Math.round(mm)} mm`
      : null;

  return {
    isUncertain,
    dealerStatus,
    serviceShopStatus,
    pill,
    showMm: input.customer.showMm,
    estimatedMmText,
    roundedMmText,
  };
}

export interface MeasurementMessages {
  hasMeasurement: boolean;
  footnotes: string[];          // shown alongside a visible estimate
  unavailableMessage: string[]; // shown instead when there's no usable measurement; empty when hasMeasurement is true
}

// Centralizes the disclaimer copy shared by every measurement display (web's
// InspectionRow tooltip and WheelModal, mobile's photo detail screen) — each
// platform renders these strings in its own markup (View/Text vs div/p), but
// the wording and the "which message applies" decision live in one place.
export function getMeasurementMessages(input: {
  mm: number | null | undefined;
  display: Pick<WheelDisplayResult, "estimatedMmText" | "isUncertain">;
}): MeasurementMessages {
  const mm = input.mm ?? null;
  const hasMeasurement = mm != null && !input.display.isUncertain;

  return {
    hasMeasurement,
    footnotes: input.display.estimatedMmText
      ? [
          "*Number reflects best estimate from our model.",
          "**Model still in beta testing and may be inaccurate.",
        ]
      : [],
    unavailableMessage: hasMeasurement
      ? []
      : ["No thickness estimate available.", "Review with Service Advisor."],
  };
}

// Optional thin wrapper only if a call site already has a precomputed uncertainty value.
export function getPillStyleFromStatus(
  mm: number | null,
  isUncertain: boolean,
  customer: CustomerConfig,
  verdict: ScoringVerdict = {},
): PillStyle {
  if (customer.type === "SERVICE_SHOP") {
    const status: ServiceShopStatus =
      mm == null ? "N/A" : isUncertain ? untrustedStatus(verdict) : classificationMmToServiceShopStatus(mm);
    return SERVICE_SHOP_PILL[status];
  }
  const status: WheelStatus =
    mm == null ? "N/A" : isUncertain ? untrustedStatus(verdict) : classificationMmToStatus(mm);
  return DEALER_PILL[status];
}
