import { ARC_SWEEP_DEGREES, arcAspectRatio, arcGuidePath } from "../utils/arcGuide";

/** The path's points, as [x, y] pairs. */
function points(path: string): number[][] {
  const commands = path.match(/[MLA][^MLAZ]*/g) ?? [];
  return commands.map((command) => {
    const numbers = command.slice(1).trim().split(/\s+/).map(Number);
    return numbers.slice(-2);
  });
}

describe("arcGuide", () => {
  it("gives each field its own band, wider for longer values", () => {
    // 60 degrees around, the inner edge 80% of the outer radius.
    expect(arcAspectRatio(60)).toBeCloseTo(3.255, 2);
    expect(ARC_SWEEP_DEGREES.brand).toBeGreaterThan(ARC_SWEEP_DEGREES.loadSpeed);
  });

  it.each(Object.entries(ARC_SWEEP_DEGREES))(
    "fills its box (%s): the outer arc's ends on the sides, the inner arc's on the bottom",
    (_, degrees) => {
      const width = 300;
      const height = width / arcAspectRatio(degrees);
      const [start, outerEnd, innerStart, innerEnd] = points(arcGuidePath(width, degrees));
      expect(start[0]).toBeCloseTo(0);
      expect(outerEnd[0]).toBeCloseTo(width);
      expect(start[1]).toBeCloseTo(outerEnd[1]);
      expect(innerStart[1]).toBeCloseTo(height);
      expect(innerEnd[1]).toBeCloseTo(height);
    },
  );

  it.each(Object.entries(ARC_SWEEP_DEGREES))(
    "keeps a stroke inside its box when inset by half of it (%s)",
    (_, degrees) => {
      const width = 300;
      const height = width / arcAspectRatio(degrees);
      const stroke = 3;
      const [start, outerEnd, innerStart, innerEnd] = points(
        arcGuidePath(width, degrees, stroke / 2),
      );
      // The ends are straight edges, so the round-joined stroke reaches
      // stroke / 2 past them in every direction.
      for (const [x, y] of [start, outerEnd, innerStart, innerEnd]) {
        expect(x - stroke / 2).toBeGreaterThanOrEqual(-1e-9);
        expect(x + stroke / 2).toBeLessThanOrEqual(width + 1e-9);
        expect(y + stroke / 2).toBeLessThanOrEqual(height + 1e-9);
      }
      // The end edges sit stroke / 2 in from the band's own radial ends.
      const radius = width / (2 * Math.sin((degrees * Math.PI) / 360));
      const half = (degrees * Math.PI) / 360;
      for (const [x, y] of [start, innerEnd]) {
        // Distance from the left end's radial line, positive into the band.
        const distance = (x - width / 2) * Math.cos(half) - (y - radius) * Math.sin(half);
        expect(distance).toBeCloseTo(stroke / 2);
      }
    },
  );
});
