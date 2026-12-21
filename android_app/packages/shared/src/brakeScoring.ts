// Response shape of the scoring service's /process endpoint (per-pad model).
// Single shared definition so mobile and web stop hand-rolling their own.

// ---------------------------------------------------------------------------
// CROSS-REPO CONTRACT — strings the scoring service writes into
// `classification_text` / `<side>_classification_text`. They must match the
// brake-inspection repo exactly (compared trimmed and case-insensitively):
//
//   "Uncertain" — app/BrakeClassifier.py `classification_text()` (gate confidence
//                 below gate_params.gate_threshold, or no prediction), and the
//                 "0"/"-1" entries of `classes` in config/classifier-config-*.json
//                 (written by CONFIG in scripts/train_classifier_with_segmenter.py).
//   "Cutoff"    — app/BrakeInspection.py (pad cut off by the frame / no plate;
//                 for the overall result, every detected pad was cut off).
//
// Renaming either on the server without updating this list makes the app treat
// those results as certain measurements. Every other text (the class names,
// e.g. "CHANGE NOW") is ignored here: the app derives status from mm itself.
// ---------------------------------------------------------------------------
export const SCORING_UNCERTAIN_TEXT = "Uncertain";
export const SCORING_CUTOFF_TEXT = "Cutoff";

const UNTRUSTED_SCORING_TEXTS = [SCORING_UNCERTAIN_TEXT, SCORING_CUTOFF_TEXT].map(
  (text) => text.toLowerCase(),
);

/**
 * True when the scoring service labelled a result as not to be trusted
 * ("Uncertain" or "Cutoff"). Null/empty text (results scored before the
 * service sent it) is not a verdict, so it returns false.
 */
export function isUntrustedScoringText(text: string | null | undefined): boolean {
  if (typeof text !== "string") return false;
  return UNTRUSTED_SCORING_TEXTS.includes(text.trim().toLowerCase());
}

/** True when the scoring service labelled a result "Cutoff" (pad cut off by the frame / no plate). */
export function isCutoffScoringText(text: string | null | undefined): boolean {
  if (typeof text !== "string") return false;
  return text.trim().toLowerCase() === SCORING_CUTOFF_TEXT.toLowerCase();
}

export type BrakeComponentKey =
  | "inner_pad"
  | "outer_pad"
  | "rotor_1"
  | "rotor_2"
  | "inner_plate"
  | "outer_plate";

/** Pixel coordinates [x, y] in the original (unannotated) image. */
export type BrakeComponentPoint = [number, number];

export interface BrakeScoringResponse {
  filename: string;
  output_filename: string;
  location: string;
  license: string;
  wheel: string;
  timestamp: string;

  // Overall result: the thinnest trusted pad (not cut off, gate passed); with
  // none trusted, the thinnest pad that isn't cut off, so the text is
  // "Uncertain"; "Cutoff" when every pad is cut off. Chosen by the scoring
  // service (select_wheel_pad in app/BrakeInspection.py); the apps never
  // pick between pads themselves.
  classification: number | null;
  classification_text: string | null;
  classification_mm: number | null;
  confidence: number | null;
  features: Record<string, number>;
  confidence_components: Record<string, number>;
  uncertainty_reason: string | null;

  // Per-pad results
  inner_classification: number | null;
  inner_classification_text: string | null;
  inner_classification_mm: number | null;
  inner_confidence: number | null;
  inner_features: Record<string, number>;
  inner_confidence_components: Record<string, number>;
  inner_uncertainty_reason: string | null;
  // Pad looks cut off ("frame_edge" | "no_plate"); its text is then "Cutoff"
  inner_cut_off: boolean | null;
  inner_cut_off_reason: string | null;

  outer_classification: number | null;
  outer_classification_text: string | null;
  outer_classification_mm: number | null;
  outer_confidence: number | null;
  outer_features: Record<string, number>;
  outer_confidence_components: Record<string, number>;
  outer_uncertainty_reason: string | null;
  outer_cut_off: boolean | null;
  outer_cut_off_reason: string | null;

  component_coordinates: Record<BrakeComponentKey, BrakeComponentPoint | null>;

  content_type: string;
  size: number;
  saved_to_gcs: boolean;
  input_gcs_url: string | null;
  output_gcs_url: string | null;
}

export type BrakeComponentPoints = Partial<
  Record<BrakeComponentKey, BrakeComponentPoint | null>
>;

const BRAKE_COMPONENT_KEYS: BrakeComponentKey[] = [
  "inner_pad",
  "outer_pad",
  "rotor_1",
  "rotor_2",
  "inner_plate",
  "outer_plate",
];

/**
 * Validates untrusted component_coordinates (response header or stored JSON).
 * Keeps only known keys whose value is a pair of finite numbers; returns null
 * when nothing usable is present.
 */
export function parseBrakeComponentPoints(
  value: unknown,
): BrakeComponentPoints | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const points: BrakeComponentPoints = {};
  let found = false;
  for (const key of BRAKE_COMPONENT_KEYS) {
    const point = record[key];
    if (
      Array.isArray(point) &&
      point.length === 2 &&
      point.every((n) => typeof n === "number" && Number.isFinite(n))
    ) {
      points[key] = [point[0], point[1]];
      found = true;
    }
  }
  return found ? points : null;
}
