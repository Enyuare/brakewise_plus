import { captionLayout } from "../components/WheelButton";
import type { LayoutSize } from "../constants/layout";

const CASES: [LayoutSize, number][] = [
  ["small", 56],
  ["small", 70],
  ["small", 82],
  ["small", 96],
  ["medium", 100],
  ["medium", 119],
  ["medium", 140],
  ["large", 187],
  ["large", 220],
];

describe("captionLayout", () => {
  it.each(CASES)(
    "fits the icon and caption inside a %s %idp card",
    (size, tileSize) => {
      for (const text of ["Tap to Measure", "Tap to Scan"]) {
        const layout = captionLayout(text, tileSize, size);
        const used =
          layout.iconSize + layout.gap + layout.lines * layout.lineHeight;
        expect(used).toBeLessThanOrEqual(tileSize - 8);
        expect(layout.fontSize).toBeGreaterThanOrEqual(9);
        expect(layout.iconSize).toBeGreaterThan(tileSize * 0.3);
      }
    },
  );

  it("keeps a roomy card on one line at full size", () => {
    expect(captionLayout("Tap to Measure", 220, "large")).toMatchObject({
      lines: 1,
      fontSize: 18,
    });
  });

  it("wraps onto two lines when one line would be too small", () => {
    expect(captionLayout("Tap to Measure", 70, "small").lines).toBe(2);
  });
});
