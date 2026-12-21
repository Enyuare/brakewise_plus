import type { ScoreValue } from "../db/types";

export function deriveScoreValueFromClassificationMm(
  classificationMm: number | null | undefined
): ScoreValue {
  if (
    typeof classificationMm !== "number" ||
    !Number.isFinite(classificationMm)
  ) {
    return -1;
  }

  switch (true) {
    case classificationMm < 4:
      return 1;
    case classificationMm >= 4 && classificationMm <= 7:
      return 2;
    case classificationMm > 7:
      return 3;
    default:
      return -1;
  }
}

export function getDefaultReasonForScore(score: ScoreValue): string {
  switch (score) {
    case 1:
      return "Brakes likely need replacement";
    case 2:
      return "Brakes may need replacement; manual check recommended";
    case 3:
      return "Brakes do not need replacement.";
    default:
      return "";
  }
}
