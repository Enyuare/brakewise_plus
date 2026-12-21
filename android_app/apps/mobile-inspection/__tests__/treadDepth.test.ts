import { convertThirtySecondsToMm } from "@brakewise/shared";

import {
  TREAD_DEPTH_SCALE,
  formatTreadDepth,
  treadMmToScaleValue,
} from "../utils/treadDepth";

describe("tread depth scale", () => {
  it("offers whole 32nds from 0 to 32", () => {
    expect(TREAD_DEPTH_SCALE.values).toEqual(
      Array.from({ length: 33 }, (_, index) => index),
    );
    expect(TREAD_DEPTH_SCALE.unitSuffix).toBe('/32"');
  });

  it("round-trips every value through stored mm", () => {
    for (const value of TREAD_DEPTH_SCALE.values) {
      expect(treadMmToScaleValue(TREAD_DEPTH_SCALE.toMm(value))).toBe(value);
    }
  });

  it("rounds a tool reading to the nearest 32nd", () => {
    // 3.25 mm is 4.09/32.
    expect(treadMmToScaleValue(3.25)).toBe(4);
    expect(treadMmToScaleValue(0.25)).toBe(0);
  });

  it("formats stored mm with the unit, and nothing when not measured", () => {
    expect(formatTreadDepth(convertThirtySecondsToMm(7))).toBe('7/32"');
    expect(formatTreadDepth(0)).toBe('0/32"');
    expect(formatTreadDepth(null)).toBe("");
  });
});
