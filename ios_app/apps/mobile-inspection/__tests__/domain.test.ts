import {
  classificationMmToStatus,
  classificationMmToServiceShopStatus,
  classifyTreadDepthMeasurements,
  classifyTreadDepthMinimum,
  classifyTreadDepthMm,
  classifyTreadDepthThirtySeconds,
  convertMmToThirtySeconds,
  convertThirtySecondsToMm,
  getWheelDisplayResult,
  getMeasurementMessages,
  isUntrustedScoringText,
  isWheelUncertain,
  SCORING_CUTOFF_TEXT,
  SCORING_UNCERTAIN_TEXT,
} from "@brakewise/shared";

describe("tread-depth classification", () => {
  it("converts millimeters to the nearest whole thirty-second of an inch", () => {
    expect(convertMmToThirtySeconds(25.4)).toBe(32);
    expect(convertMmToThirtySeconds(8)).toBe(10);
    expect(convertMmToThirtySeconds(3.175)).toBe(4);
  });

  it("converts manual thirty-second-inch readings to millimeters", () => {
    expect(convertThirtySecondsToMm(32)).toBeCloseTo(25.4);
    expect(convertThirtySecondsToMm(8)).toBeCloseTo(6.35);
    expect(convertThirtySecondsToMm(3.5)).toBeCloseTo(2.778125);
  });

  it("classifies tread depth using the 4/32 and 8/32 boundaries", () => {
    expect(classifyTreadDepthThirtySeconds(3)).toEqual({
      thirtySeconds: 3,
      rating: "Inspect",
      color: "red",
    });
    expect(classifyTreadDepthThirtySeconds(4)).toEqual({
      thirtySeconds: 4,
      rating: "Attention",
      color: "yellow",
    });
    expect(classifyTreadDepthThirtySeconds(7.99).rating).toBe("Attention");
    expect(classifyTreadDepthThirtySeconds(8)).toEqual({
      thirtySeconds: 8,
      rating: "Good",
      color: "green",
    });
  });

  it("classifies millimeters only after converting them to thirty-seconds", () => {
    expect(classifyTreadDepthMm(2).thirtySeconds).toBe(3);
    expect(classifyTreadDepthMm(2).rating).toBe("Inspect");
    expect(classifyTreadDepthMm(8).rating).toBe("Good");
  });

  it("uses the lowest of the three tread measurements", () => {
    expect(classifyTreadDepthMeasurements(4, 2, 8)).toEqual({
      thirtySeconds: 2,
      rating: "Inspect",
      color: "red",
      position: "center",
    });
  });
});

// Covers @brakewise/shared's domain logic via mobile's existing jest setup —
// packages/shared has no test runner of its own yet.
describe("classificationMmToServiceShopStatus (derived from classificationMmToStatus)", () => {
  it("returns N/A for null", () => {
    expect(classificationMmToServiceShopStatus(null)).toBe("N/A");
  });

  it("mirrors classificationMmToStatus's thresholds exactly: REPLACE→RED, CHECK→YELLOW, PASS→GREEN", () => {
    const cases = [0, 3.9, 4, 5, 7, 7.1, 10];
    for (const mm of cases) {
      const wheelStatus = classificationMmToStatus(mm);
      const serviceShopStatus = classificationMmToServiceShopStatus(mm);
      const expected =
        wheelStatus === "REPLACE" ? "RED" : wheelStatus === "CHECK" ? "YELLOW" : "GREEN";
      expect(serviceShopStatus).toBe(expected);
    }
  });

  it("returns RED below 4, YELLOW from 4 to 7 inclusive, GREEN above 7", () => {
    expect(classificationMmToServiceShopStatus(3.9)).toBe("RED");
    expect(classificationMmToServiceShopStatus(4)).toBe("YELLOW");
    expect(classificationMmToServiceShopStatus(7)).toBe("YELLOW");
    expect(classificationMmToServiceShopStatus(7.1)).toBe("GREEN");
  });
});

describe("getWheelDisplayResult", () => {
  const certainInput = { mm: 5.34, confidence: 0.9, modelScore: 0.9 };

  it("computes estimatedMmText only when showMm is true and the reading is certain", () => {
    const shown = getWheelDisplayResult({
      ...certainInput,
      customer: { type: "DEALER", showMm: true },
    });
    expect(shown.estimatedMmText).toBe("~5.3 mm");
    expect(shown.roundedMmText).toBe("5 mm");
    expect(shown.pill.label).toBe("Attention");

    const hidden = getWheelDisplayResult({
      ...certainInput,
      customer: { type: "SERVICE_SHOP", showMm: false },
    });
    expect(hidden.estimatedMmText).toBeNull();
    expect(hidden.roundedMmText).toBeNull();
    expect(hidden.pill.label).toBe("Attention");
  });

  it("keeps the pill unaffected by showMm — access only gates the raw mm text", () => {
    const shown = getWheelDisplayResult({
      ...certainInput,
      customer: { type: "DEALER", showMm: true },
    });
    const hidden = getWheelDisplayResult({
      ...certainInput,
      customer: { type: "DEALER", showMm: false },
    });
    expect(hidden.pill).toEqual(shown.pill);
  });

  it("never produces estimatedMmText for an uncertain reading, even with showMm true", () => {
    const result = getWheelDisplayResult({
      mm: 5.3,
      confidence: null,
      modelScore: 0.9,
      customer: { type: "DEALER", showMm: true },
    });
    expect(result.estimatedMmText).toBeNull();
    expect(result.isUncertain).toBe(true);
  });
});

describe("scoring service verdict", () => {
  // These literals are the contract with the brake-inspection repo
  // (app/BrakeClassifier.py, app/BrakeInspection.py). If this test fails,
  // the server's strings were renamed: update both repos together.
  it("matches the strings the scoring service sends", () => {
    expect(SCORING_UNCERTAIN_TEXT).toBe("Uncertain");
    expect(SCORING_CUTOFF_TEXT).toBe("Cutoff");
  });

  it("treats Uncertain and Cutoff as untrusted, ignoring case and spaces", () => {
    expect(isUntrustedScoringText("Uncertain")).toBe(true);
    expect(isUntrustedScoringText(" uncertain ")).toBe(true);
    expect(isUntrustedScoringText("Cutoff")).toBe(true);
    expect(isUntrustedScoringText("CHANGE NOW")).toBe(false);
    expect(isUntrustedScoringText("")).toBe(false);
    expect(isUntrustedScoringText(null)).toBe(false);
    expect(isUntrustedScoringText(undefined)).toBe(false);
  });

  it("makes a reading with a confidence uncertain when the service rejected it", () => {
    expect(isWheelUncertain(0.3, 4.2)).toBe(false);
    expect(isWheelUncertain(0.3, 4.2, { classificationText: "Uncertain" })).toBe(true);
    expect(isWheelUncertain(0.3, 4.2, { classificationText: "Cutoff" })).toBe(true);
    expect(isWheelUncertain(0.9, 4.2, { cutOff: true })).toBe(true);
    expect(isWheelUncertain(0.9, 4.2, { classificationText: "CHANGE SOON", cutOff: false })).toBe(false);
  });

  it("shows Check Image and hides the mm for an Uncertain result", () => {
    const display = getWheelDisplayResult({
      mm: 4.2,
      confidence: 0.3,
      modelScore: 4.2,
      classificationText: "Uncertain",
      customer: { type: "DEALER", showMm: true },
    });

    expect(display.isUncertain).toBe(true);
    expect(display.dealerStatus).toBe("CHECK IMAGE");
    expect(display.estimatedMmText).toBeNull();
  });

  it.each([
    ["the service says Cutoff", { classificationText: "Cutoff" }],
    ["the service says cutoff, any case and spacing", { classificationText: " CUTOFF " }],
    ["the pad is flagged cut off", { cutOff: true }],
  ])("shows Cutoff and hides the mm when %s", (_, verdict) => {
    for (const type of ["DEALER", "SERVICE_SHOP"] as const) {
      const display = getWheelDisplayResult({
        mm: 7.6,
        confidence: 0.09,
        modelScore: 7.6,
        ...verdict,
        customer: { type, showMm: true },
      });

      expect(display.isUncertain).toBe(true);
      expect(display.dealerStatus).toBe("CUTOFF");
      expect(display.serviceShopStatus).toBe("CUTOFF");
      expect(display.pill).toEqual({ label: "Cutoff", color: "gray" });
      expect(display.estimatedMmText).toBeNull();
    }
  });

  it("keeps Check Image for a low-confidence reading that isn't cut off", () => {
    const display = getWheelDisplayResult({
      mm: 3.0,
      confidence: 0.2,
      modelScore: 3.0,
      classificationText: "Uncertain",
      cutOff: false,
      customer: { type: "DEALER", showMm: true },
    });

    expect(display.pill).toEqual({ label: "Check Image", color: "gray" });
  });
});

describe("getMeasurementMessages", () => {
  it("returns footnotes and no unavailable message when a certain measurement is shown", () => {
    const display = getWheelDisplayResult({
      mm: 5.3,
      confidence: 0.9,
      modelScore: 0.9,
      customer: { type: "DEALER", showMm: true },
    });
    const messages = getMeasurementMessages({ mm: 5.3, display });

    expect(messages.hasMeasurement).toBe(true);
    expect(messages.footnotes).toEqual([
      "*Number reflects best estimate from our model.",
      "**Model still in beta testing and may be inaccurate.",
    ]);
    expect(messages.unavailableMessage).toEqual([]);
  });

  it("returns no footnotes but still reports hasMeasurement when showMm is false", () => {
    const display = getWheelDisplayResult({
      mm: 5.3,
      confidence: 0.9,
      modelScore: 0.9,
      customer: { type: "SERVICE_SHOP", showMm: false },
    });
    const messages = getMeasurementMessages({ mm: 5.3, display });

    expect(messages.hasMeasurement).toBe(true);
    expect(messages.footnotes).toEqual([]);
    expect(messages.unavailableMessage).toEqual([]);
  });

  it("returns the unavailable message and no footnotes when the reading is uncertain", () => {
    const display = getWheelDisplayResult({
      mm: 5.3,
      confidence: null,
      modelScore: 0.9,
      customer: { type: "DEALER", showMm: true },
    });
    const messages = getMeasurementMessages({ mm: 5.3, display });

    expect(messages.hasMeasurement).toBe(false);
    expect(messages.footnotes).toEqual([]);
    expect(messages.unavailableMessage).toEqual([
      "No thickness estimate available.",
      "Review with Service Advisor.",
    ]);
  });
});

describe("classifyTreadDepthMinimum", () => {
  it("uses a single reading as the result", () => {
    expect(classifyTreadDepthMinimum({ center: 6 })).toEqual({
      thirtySeconds: 6,
      rating: "Attention",
      color: "yellow",
      position: "center",
    });
  });

  it("uses the shallowest of the readings entered so far", () => {
    expect(
      classifyTreadDepthMinimum({ outer: 9, center: null, inner: 3 }),
    ).toMatchObject({ thirtySeconds: 3, rating: "Inspect", position: "inner" });
  });

  it("returns null with no readings", () => {
    expect(
      classifyTreadDepthMinimum({ outer: null, center: null, inner: null }),
    ).toBeNull();
  });
});
