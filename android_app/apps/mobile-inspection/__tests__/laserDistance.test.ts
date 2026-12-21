import { createLaserDistanceService } from "../services/laserDistance";

describe("laserDistanceService", () => {
  it("reports availability only for an Android native module", () => {
    const nativeModule = { analyzeLaserPhoto: jest.fn() };

    expect(createLaserDistanceService(nativeModule, "android").isAvailable()).toBe(
      true,
    );
    expect(createLaserDistanceService(nativeModule, "ios").isAvailable()).toBe(
      false,
    );
    expect(createLaserDistanceService(undefined, "android").isAvailable()).toBe(
      false,
    );
  });

  it("returns a finite valid native distance", async () => {
    const nativeModule = {
      analyzeLaserPhoto: jest.fn().mockResolvedValue({
        targetDistanceMm: 72.5,
        valid: true,
        confidence: 0.9,
        uncertaintyMm: 1.2,
        warnings: [],
        calibrationSource: "field calibration",
        toolUid: "ABC123",
        frameWidthPx: 1280,
        frameHeightPx: 720,
        candidateCount: 2,
        duPx: 54.2,
        dvPx: 76.1,
        separationPx: 93.4,
        zGapMm: 72.5,
      }),
    };
    const service = createLaserDistanceService(nativeModule, "android");

    await expect(service.analyzePhoto("file:///laser.jpg")).resolves.toEqual({
      targetDistanceMm: 72.5,
      distanceMessage:
        "Measured 72.5 mm; frame=1280x720, candidates=2, du=54.2px, dv=76.1px, separation=93.4px, confidence=0.90, uncertainty=1.2mm, calibration=field calibration",
      valid: true,
      confidence: 0.9,
      uncertaintyMm: 1.2,
      reasonIfInvalid: null,
      warnings: [],
      calibrationSource: "field calibration",
      toolUid: "ABC123",
      frameWidthPx: 1280,
      frameHeightPx: 720,
      candidateCount: 2,
      duPx: 54.2,
      dvPx: 76.1,
      separationPx: 93.4,
      zGapMm: 72.5,
    });
  });

  it("keeps a finite native distance even if the redundant valid flag is false", async () => {
    const nativeModule = {
      analyzeLaserPhoto: jest.fn().mockResolvedValue({
        targetDistanceMm: 72.5,
        valid: false,
        calibrationSource: "factory",
      }),
    };
    const service = createLaserDistanceService(nativeModule, "android");

    await expect(service.analyzePhoto("file:///laser.jpg")).resolves.toEqual(
      expect.objectContaining({
        targetDistanceMm: 72.5,
        valid: true,
        distanceMessage: expect.stringContaining("native_valid=false"),
      }),
    );
  });

  it("records native failure diagnostics when no finite distance exists", async () => {
    const nativeModule = {
      analyzeLaserPhoto: jest.fn().mockResolvedValue({
        targetDistanceMm: Number.NaN,
        valid: false,
        reasonIfInvalid: "only 1 laser candidate detected",
        candidateCount: 1,
        frameWidthPx: 1280,
        frameHeightPx: 720,
        calibrationSource: "factory",
      }),
    };
    const service = createLaserDistanceService(nativeModule, "android");

    await expect(service.analyzePhoto("file:///laser.jpg")).resolves.toEqual(
      expect.objectContaining({
        targetDistanceMm: null,
        valid: false,
        distanceMessage:
          "No distance: only 1 laser candidate detected; frame=1280x720, candidates=1, calibration=factory",
      }),
    );
  });
});
