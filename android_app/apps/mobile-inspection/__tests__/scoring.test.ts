import {
  deriveScoreValueFromClassificationMm,
  getDefaultReasonForScore,
} from "../services/scoring";

describe("scoring helpers", () => {
  describe("deriveScoreValueFromClassificationMm", () => {
    it("returns 1 when classification_mm is below 4", () => {
      expect(deriveScoreValueFromClassificationMm(3.99)).toBe(1);
    });

    it("returns 2 when classification_mm is between 4 and 7 inclusive", () => {
      expect(deriveScoreValueFromClassificationMm(4)).toBe(2);
      expect(deriveScoreValueFromClassificationMm(6.8)).toBe(2);
      expect(deriveScoreValueFromClassificationMm(7)).toBe(2);
    });

    it("returns 3 when classification_mm is above 7", () => {
      expect(deriveScoreValueFromClassificationMm(7.01)).toBe(3);
    });

    it("returns -1 when classification_mm is missing or invalid", () => {
      expect(deriveScoreValueFromClassificationMm(null)).toBe(-1);
      expect(deriveScoreValueFromClassificationMm(undefined)).toBe(-1);
      expect(deriveScoreValueFromClassificationMm(Number.NaN)).toBe(-1);
    });
  });

  describe("getDefaultReasonForScore", () => {
    it("returns the expected message for each score bucket", () => {
      expect(getDefaultReasonForScore(1)).toBe(
        "Brakes likely need replacement"
      );
      expect(getDefaultReasonForScore(2)).toBe(
        "Brakes may need replacement; manual check recommended"
      );
      expect(getDefaultReasonForScore(3)).toBe(
        "Brakes do not need replacement."
      );
      expect(getDefaultReasonForScore(-1)).toBe("");
    });
  });
});
