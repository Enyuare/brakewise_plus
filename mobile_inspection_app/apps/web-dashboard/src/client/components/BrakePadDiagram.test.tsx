import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { BRAKE_RESULT_COLORS, type PillColor } from "@brakewise/shared";
import { BrakePadDiagram, PAD_THICKNESS } from "./BrakePadDiagram";

const COLORS: PillColor[] = ["green", "yellow", "red", "gray"];
const LABELS: Record<PillColor, string> = { green: "Good", yellow: "Attention", red: "Inspect", gray: "Check Image" };

describe("BrakePadDiagram", () => {
  for (const outer of COLORS) {
    for (const inner of COLORS) {
      test(`outer ${outer}, inner ${inner}`, () => {
        const markup = renderToStaticMarkup(
          <BrakePadDiagram
            outer={{ label: LABELS[outer], color: outer }}
            inner={{ label: LABELS[inner], color: inner }}
          />,
        );
        // Outer pad first, then inner: each with its own status color and thickness
        const pads = [...markup.matchAll(/data-pad="(\w+)"[^>]*width="(\d+)"[^>]*fill="([^"]+)"/g)]
          .map(([, side, width, fill]) => ({ side, width: Number(width), fill }));
        expect(pads).toEqual([
          { side: "outer", width: PAD_THICKNESS[outer], fill: BRAKE_RESULT_COLORS.status[outer] },
          { side: "inner", width: PAD_THICKNESS[inner], fill: BRAKE_RESULT_COLORS.status[inner] },
        ]);
        expect(markup).toContain(`Outer pad: ${LABELS[outer]}. Inner pad: ${LABELS[inner]}.`);
      });
    }
  }

  test("worn pads draw thinner", () => {
    expect(PAD_THICKNESS.green).toBeGreaterThan(PAD_THICKNESS.yellow);
    expect(PAD_THICKNESS.yellow).toBeGreaterThan(PAD_THICKNESS.red);
  });

  test("unknown pads are gray Check Image", () => {
    const markup = renderToStaticMarkup(<BrakePadDiagram outer={null} inner={null} />);
    expect(markup).toContain("Outer pad: Check Image. Inner pad: Check Image.");
  });
});
