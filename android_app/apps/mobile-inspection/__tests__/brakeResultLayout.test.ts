import {
  BRAKE_RESULT_COLORS,
  DEALER_DEFAULT,
  brakeResultWidth,
  BRAKE_RESULT_MAX_ZOOM,
  BRAKE_RESULT_UNZOOMED,
  clampBrakeResultView,
  layoutBrakeResultViewer,
  zoomBrakeResultView,
  SERVICE_SHOP_DEFAULT,
  brakeResultLabels,
  buildBrakeAnnotations,
  classificationMmToRangeText,
  describeBrakeAnnotations,
  layoutBrakeResult,
  parseBrakeComponentPoints,
  parseBrakeResultReadings,
  type BrakeResultBubble,
  type BrakeResultLeader,
  type BrakeResultReadings,
} from "@brakewise/shared";
import {
  BRAKE_SCORING_MOCK,
  BRAKE_SCORING_MOCK_IMAGE_SIZE,
} from "@brakewise/shared/fixtures/brakeScoringMock";

const { width: IMAGE_WIDTH, height: IMAGE_HEIGHT } =
  BRAKE_SCORING_MOCK_IMAGE_SIZE;
const MOCK_READINGS = parseBrakeResultReadings(BRAKE_SCORING_MOCK)!;
const FRAME = 600;

function layoutFor(readings: BrakeResultReadings, customer = DEALER_DEFAULT) {
  return layoutBrakeResult({
    imageWidth: IMAGE_WIDTH,
    imageHeight: IMAGE_HEIGHT,
    annotations: buildBrakeAnnotations(readings, customer),
  });
}

function overlaps(a: BrakeResultBubble, b: BrakeResultBubble): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width;
}

// The rotor found in two places: either side of the pads
const TWO_ROTORS: BrakeResultReadings = {
  ...MOCK_READINGS,
  coordinates: { ...MOCK_READINGS.coordinates, rotor_2: [600, 260] },
};

// Leaders end at the middle of their bubble's caret: its top-center under
// the photo, its right-middle beside it.
function leadersInto(
  layout: { leaders: BrakeResultLeader[] },
  bubble: BrakeResultBubble
): BrakeResultLeader[] {
  const [x, y] =
    bubble.caret.side === "top"
      ? [bubble.x + bubble.width / 2, bubble.y]
      : [bubble.x + bubble.width, bubble.y + bubble.height / 2];
  return layout.leaders.filter((leader) => {
    const end = leader.points[leader.points.length - 1]!;
    return Math.abs(end[0] - x) < 0.5 && Math.abs(end[1] - y) < 0.5;
  });
}

describe("classificationMmToRangeText", () => {
  it("bands the estimate with the status thresholds", () => {
    expect(classificationMmToRangeText(3.9, false)).toBe("< 4 mm");
    expect(classificationMmToRangeText(4, false)).toBe("4 to 7 mm");
    expect(classificationMmToRangeText(7, false)).toBe("4 to 7 mm");
    expect(classificationMmToRangeText(7.1, false)).toBe("> 7 mm");
  });

  it("has no range without a certain measurement", () => {
    expect(classificationMmToRangeText(null, false)).toBeNull();
    expect(classificationMmToRangeText(5, true)).toBeNull();
  });
});

describe("parseBrakeComponentPoints", () => {
  it("keeps only known parts with a pair of finite numbers", () => {
    expect(
      parseBrakeComponentPoints({
        inner_pad: [1, 2],
        outer_pad: [1, "2"],
        rotor_1: [1, 2, 3],
        rotor_2: null,
        bogus: [5, 6],
      })
    ).toEqual({ inner_pad: [1, 2] });
  });

  it("returns null when nothing usable is present", () => {
    expect(parseBrakeComponentPoints(null)).toBeNull();
    expect(parseBrakeComponentPoints("[1,2]")).toBeNull();
    expect(parseBrakeComponentPoints({ inner_pad: null })).toBeNull();
  });
});

describe("parseBrakeResultReadings", () => {
  it("reads per-pad results and part locations from scoring metadata", () => {
    expect(MOCK_READINGS.inner).toEqual({
      mm: BRAKE_SCORING_MOCK.inner_classification_mm,
      confidence: BRAKE_SCORING_MOCK.inner_confidence,
      modelScore: BRAKE_SCORING_MOCK.inner_classification,
      classificationText: BRAKE_SCORING_MOCK.inner_classification_text,
      cutOff: false,
    });
    expect(MOCK_READINGS.coordinates.rotor_2).toBeUndefined();
    expect(MOCK_READINGS.coordinates.outer_pad).toEqual([325.9, 236.2]);
  });

  it("is null for metadata from before the per-pad model", () => {
    expect(
      parseBrakeResultReadings({ classification_mm: 5, confidence: 0.9 })
    ).toBeNull();
  });
});

describe("buildBrakeAnnotations", () => {
  it("shows status, range and estimate for dealers", () => {
    const annotations = buildBrakeAnnotations(MOCK_READINGS, DEALER_DEFAULT);

    expect(
      annotations.map(({ key, statusLabel, rangeText, estimateText }) => ({
        key,
        statusLabel,
        rangeText,
        estimateText,
      }))
    ).toEqual([
      {
        key: "inner_pad",
        statusLabel: "Attention",
        rangeText: "4 to 7 mm",
        estimateText: "~6.2 mm",
      },
      {
        key: "outer_pad",
        statusLabel: "Attention",
        rangeText: "4 to 7 mm",
        estimateText: "~5.2 mm",
      },
      {
        key: "rotor",
        statusLabel: null,
        rangeText: null,
        estimateText: null,
      },
    ]);
  });

  it("shows the range but not the estimate for service shops", () => {
    const annotations = buildBrakeAnnotations(
      MOCK_READINGS,
      SERVICE_SHOP_DEFAULT
    );

    expect(annotations[0]).toMatchObject({
      rangeText: "4 to 7 mm",
      estimateText: null,
    });
  });

  it("marks a pad without confidence as Check Image with no range", () => {
    const annotations = buildBrakeAnnotations(
      {
        ...MOCK_READINGS,
        outer: { ...MOCK_READINGS.outer, confidence: null },
      },
      DEALER_DEFAULT
    );

    expect(annotations[1]).toMatchObject({
      key: "outer_pad",
      statusLabel: "Check Image",
      color: "gray",
      rangeText: null,
    });
  });

  it.each([
    ["the scoring service says Uncertain", { classificationText: "Uncertain" }, "Check Image"],
    ["the scoring service says Cutoff", { classificationText: "Cutoff" }, "Cutoff"],
    ["the pad is flagged cut off", { cutOff: true }, "Cutoff"],
  ])("marks a pad untrusted when %s, despite a confidence", (_, verdict, label) => {
    const annotations = buildBrakeAnnotations(
      {
        ...MOCK_READINGS,
        outer: { ...MOCK_READINGS.outer, ...verdict },
      },
      DEALER_DEFAULT
    );

    expect(annotations[0]).toMatchObject({ key: "inner_pad", statusLabel: "Attention" });
    expect(annotations[1]).toMatchObject({
      key: "outer_pad",
      statusLabel: label,
      color: "gray",
      rangeText: null,
      estimateText: null,
    });
  });

  it("reads per-pad text and cut-off flags from scoring metadata", () => {
    const readings = parseBrakeResultReadings({
      ...BRAKE_SCORING_MOCK,
      inner_classification_text: "Uncertain",
      outer_classification_text: "Cutoff",
      outer_cut_off: true,
    });

    expect(readings?.inner).toMatchObject({ classificationText: "Uncertain", cutOff: false });
    expect(readings?.outer).toMatchObject({ classificationText: "Cutoff", cutOff: true });
  });

  it("makes one Rotor annotation with a point for each rotor found", () => {
    const annotations = buildBrakeAnnotations(TWO_ROTORS, DEALER_DEFAULT);
    const rotors = annotations.filter((a) => a.title === "Rotor");

    expect(rotors).toHaveLength(1);
    expect(rotors[0]).toMatchObject({
      key: "rotor",
      points: [
        { key: "rotor_1", x: MOCK_READINGS.coordinates.rotor_1![0] },
        { key: "rotor_2", x: 600, y: 260 },
      ],
    });
    // Read out once, like the single-rotor result
    expect(describeBrakeAnnotations(annotations)).toBe(
      describeBrakeAnnotations(buildBrakeAnnotations(MOCK_READINGS, DEALER_DEFAULT))
    );
  });

  it("summarizes the result for screen readers", () => {
    expect(
      describeBrakeAnnotations(
        buildBrakeAnnotations(MOCK_READINGS, DEALER_DEFAULT)
      )
    ).toBe(
      "Inner Pad: Attention, 4 to 7 mm, ~6.2 mm. Outer Pad: Attention, 4 to 7 mm, ~5.2 mm. Rotor."
    );
  });
});

describe("layoutBrakeResult", () => {
  it("orders bubbles left to right by part, below the photo, without overlap", () => {
    const layout = layoutFor(MOCK_READINGS);

    expect(layout.bubbles.map((bubble) => bubble.key)).toEqual([
      "outer_pad",
      "rotor",
      "inner_pad",
    ]);
    for (const bubble of layout.bubbles) {
      expect(bubble.y).toBeGreaterThanOrEqual(FRAME);
      expect(bubble.x).toBeGreaterThanOrEqual(0);
      expect(bubble.x + bubble.width).toBeLessThanOrEqual(layout.width);
    }
    layout.bubbles.forEach((bubble, index) => {
      const next = layout.bubbles[index + 1];
      if (next) expect(overlaps(bubble, next)).toBe(false);
    });
    expect(layout.height).toBeGreaterThan(FRAME);
  });

  it("runs each leader from its marker to the top of its bubble's column", () => {
    const layout = layoutFor(MOCK_READINGS);

    expect(layout.leaders).toHaveLength(layout.bubbles.length);
    for (const bubble of layout.bubbles) {
      const [leader] = leadersInto(layout, bubble);
      const centerX = bubble.x + bubble.width / 2;
      const [, edge, end] = leader!.points;

      expect(edge).toEqual([expect.closeTo(centerX, 0), FRAME]);
      expect(end![0]).toBeCloseTo(centerX, 0);
      expect(end![1]).toBeLessThanOrEqual(bubble.y);
    }
  });

  it("keeps every marker inside the photo frame", () => {
    const layout = layoutFor(MOCK_READINGS);

    for (const marker of layout.markers) {
      expect(marker.cx).toBeGreaterThan(0);
      expect(marker.cx).toBeLessThan(FRAME);
      expect(marker.cy).toBeGreaterThan(0);
      expect(marker.cy).toBeLessThan(FRAME);
    }
    // Cover crop: the photo fills the frame's height.
    expect(layout.photo.height).toBeCloseTo(FRAME, 0);
  });

  it("zooms out when the parts are spread wider than the frame", () => {
    const layout = layoutFor({
      ...MOCK_READINGS,
      coordinates: { outer_pad: [10, 300], inner_pad: [1014, 300] },
    });

    for (const marker of layout.markers) {
      expect(marker.cx).toBeGreaterThanOrEqual(40 - 0.1);
      expect(marker.cx).toBeLessThanOrEqual(FRAME - 40 + 0.1);
    }
    expect(layout.photo.width).toBeLessThanOrEqual(FRAME);
  });

  it("draws one Rotor bubble with a leader from each rotor", () => {
    const layout = layoutFor(TWO_ROTORS);
    const rotor = layout.bubbles.find((b) => b.key === "rotor")!;

    expect(layout.bubbles.map((b) => b.title.text)).toEqual([
      "Outer Pad",
      "Rotor",
      "Inner Pad",
    ]);
    expect(layout.markers.map((m) => m.key).sort()).toEqual([
      "inner_pad",
      "outer_pad",
      "rotor_1",
      "rotor_2",
    ]);
    // Both leaders meet at the photo's edge and enter the bubble as one
    const leaders = leadersInto(layout, rotor);
    expect(leaders.map((l) => l.key).sort()).toEqual(["rotor_1", "rotor_2"]);
    expect(leaders[0]!.points.slice(1)).toEqual(leaders[1]!.points.slice(1));
    // Still three columns: no smaller type than with one rotor
    expect(rotor.title.fontSize).toBe(
      layoutFor(MOCK_READINGS).bubbles[0]!.title.fontSize
    );
  });

  it("draws white bubbles outlined and badged in the status color", () => {
    const yellow = BRAKE_RESULT_COLORS.status.yellow;
    const layout = layoutFor(MOCK_READINGS);
    const outerPad = layout.bubbles.find((b) => b.key === "outer_pad")!;

    expect(outerPad).toMatchObject({
      fill: BRAKE_RESULT_COLORS.white,
      borderColor: yellow,
    });
    expect(outerPad.badge).toMatchObject({
      text: "ATTENTION",
      background: yellow,
      textColor: BRAKE_RESULT_COLORS.white,
    });
    expect(layout.leaders.find((l) => l.key === "outer_pad")).toMatchObject({
      color: yellow,
      outline: null,
    });
    expect(layout.markers.find((m) => m.key === "outer_pad")!.outline).toBeNull();
  });

  it("draws gray parts white with a thin dark outline", () => {
    const layout = layoutFor(MOCK_READINGS);
    const outline = { color: BRAKE_RESULT_COLORS.outline, width: 1.5 };
    const rotor = layout.bubbles.find((b) => b.key === "rotor")!;
    const pad = layout.bubbles.find((b) => b.key === "outer_pad")!;

    expect(rotor).toMatchObject({
      fill: BRAKE_RESULT_COLORS.white,
      borderColor: outline.color,
      borderWidth: outline.width,
    });
    expect(layout.leaders.find((l) => l.key === "rotor_1")).toMatchObject({
      color: BRAKE_RESULT_COLORS.white,
      outline,
    });
    expect(layout.markers.find((m) => m.key === "rotor_1")).toMatchObject({
      color: BRAKE_RESULT_COLORS.white,
      outline,
    });
    // The thinner border doesn't move the caret: its corners stay on the
    // bubble's outer edge, as on a status bubble
    expect(rotor.caret.y - rotor.y).toBe(pad.caret.y - pad.y);
  });

  it("sizes every bubble to the widest content, with a squarer pill", () => {
    const layout = layoutFor(MOCK_READINGS);
    const [first, ...rest] = layout.bubbles;

    for (const bubble of rest) {
      expect(bubble.width).toBe(first!.width);
      expect(bubble.height).toBe(first!.height);
    }
    // Hugs the content: narrower than its share of the 600-unit row
    const columnWidth = (600 - 16 * 2 - 12 * 2) / 3;
    expect(first!.width).toBeLessThan(columnWidth);
    // Title, gap and pill fill the height inside the border and padding
    const badge = layout.bubbles.find((b) => b.badge)!.badge!;
    expect(badge.radius).toBeLessThan(first!.radius);
    // A longer status widens every bubble to fit it
    const checkImage = layoutFor({
      ...MOCK_READINGS,
      outer: { ...MOCK_READINGS.outer, confidence: null },
    });
    expect(checkImage.bubbles[0]!.width).toBeGreaterThan(first!.width);
  });

  it("sizes bubbles from measured label widths when given", () => {
    const annotations = buildBrakeAnnotations(MOCK_READINGS, DEALER_DEFAULT);
    const layout = (
      textWidth?: (text: string, kind: "title" | "pill") => number
    ) =>
      layoutBrakeResult({
        imageWidth: IMAGE_WIDTH,
        imageHeight: IMAGE_HEIGHT,
        annotations,
        textWidth,
      });
    // A device font 20% wider than the estimate widens every bubble to fit
    const wider = layout(
      (text, kind) => text.length * (kind === "title" ? 0.62 : 0.74) * 1.2
    );
    expect(wider.bubbles[0]!.width).toBeGreaterThan(layout().bubbles[0]!.width);
  });

  it("shrinks bubble text, never hides it, when a label can't fit", () => {
    const textWidth = (text: string) => text.length * 1.5; // very wide font
    const layout = layoutBrakeResult({
      imageWidth: IMAGE_WIDTH,
      imageHeight: IMAGE_HEIGHT,
      annotations: buildBrakeAnnotations(MOCK_READINGS, DEALER_DEFAULT),
      textWidth,
    });
    const columnWidth = (600 - 16 * 2 - 12 * 2) / 3;

    for (const bubble of layout.bubbles) {
      expect(bubble.width).toBeLessThanOrEqual(columnWidth + 0.1);
      const inner = bubble.width - 2 * (bubble.borderWidth + bubble.paddingX);
      expect(
        textWidth(bubble.title.text) * bubble.title.fontSize
      ).toBeLessThanOrEqual(inner + 0.5);
      if (bubble.badge) {
        expect(
          textWidth(bubble.badge.text) * bubble.badge.fontSize +
            2 * bubble.badge.paddingX
        ).toBeLessThanOrEqual(inner + 0.5);
      }
    }
    expect(layout.bubbles[0]!.title.fontSize).toBeLessThan(24);
  });

  it("starts every title at the same height, pill or not", () => {
    const layout = layoutFor(MOCK_READINGS);
    const rotor = layout.bubbles.find((b) => b.key === "rotor")!;
    const pad = layout.bubbles.find((b) => b.key === "outer_pad")!;

    expect(rotor.badge).toBeNull();
    expect(rotor.y).toBe(pad.y);
    // The rotor's thinner border is made up in padding
    expect(rotor.borderWidth).toBeLessThan(pad.borderWidth);
    expect(rotor.borderWidth + rotor.paddingY).toBe(pad.borderWidth + pad.paddingY);
    expect(rotor.borderWidth + rotor.paddingX).toBe(pad.borderWidth + pad.paddingX);
    expect(rotor.title.fontSize).toBe(pad.title.fontSize);
  });

  it("writes details in dark ink for the light gray surface", () => {
    const [range, estimate] = layoutFor(MOCK_READINGS).details[0]!.lines;

    expect(range!.color).toBe(BRAKE_RESULT_COLORS.ink);
    expect(estimate!.color).toBe(BRAKE_RESULT_COLORS.inkMuted);
  });

  it("lists range and dealer estimate under each pad, nothing under the rotor", () => {
    const layout = layoutFor(MOCK_READINGS);

    expect(
      layout.details.map((detail) => [
        detail.key,
        detail.lines.map((line) => line.text),
      ])
    ).toEqual([
      ["outer_pad", ["4 to 7 mm", "~5.2 mm"]],
      ["inner_pad", ["4 to 7 mm", "~6.2 mm"]],
    ]);
  });

  describe("pinned to the leading edge (web)", () => {
    const leadingLayout = () =>
      layoutBrakeResult({
        imageWidth: IMAGE_WIDTH,
        imageHeight: IMAGE_HEIGHT,
        annotations: buildBrakeAnnotations(MOCK_READINGS, DEALER_DEFAULT),
        pinTo: "leading",
      });

    it("stacks bubbles top to bottom beside the photo without overlap", () => {
      const layout = leadingLayout();

      expect(layout.width).toBe(brakeResultWidth("leading"));
      expect(layout.bubbles.map((bubble) => bubble.key)).toEqual([
        "outer_pad",
        "rotor",
        "inner_pad",
      ]);
      const rowBottom = (key: string) => {
        const bubble = layout.bubbles.find((b) => b.key === key)!;
        const detail = layout.details.find((d) => d.key === key);
        return detail
          ? detail.y +
              detail.lines.length *
                detail.lines[0]!.fontSize *
                detail.lines[0]!.lineHeight
          : bubble.y + bubble.height;
      };
      layout.bubbles.forEach((bubble, index) => {
        expect(bubble.x + bubble.width).toBeLessThan(layout.frame.x);
        expect(bubble.y).toBeGreaterThanOrEqual(0);
        expect(rowBottom(bubble.key)).toBeLessThanOrEqual(layout.height);
        const next = layout.bubbles[index + 1];
        if (next) expect(rowBottom(bubble.key)).toBeLessThanOrEqual(next.y);
      });
      for (const marker of layout.markers) {
        expect(marker.cx).toBeGreaterThan(layout.frame.x);
        expect(marker.cx).toBeLessThan(layout.frame.x + FRAME);
      }
    });

    it("runs leaders across the photo's leading edge to each bubble's side", () => {
      const layout = leadingLayout();

      expect(layout.leaders).toHaveLength(layout.bubbles.length);
      for (const bubble of layout.bubbles) {
        const [leader] = leadersInto(layout, bubble);
        const middleY = bubble.y + bubble.height / 2;
        const [, edge, end] = leader!.points;

        expect(edge).toEqual([layout.frame.x, expect.closeTo(middleY, 0)]);
        expect(end![0]).toBeGreaterThanOrEqual(bubble.x + bubble.width);
        expect(end![1]).toBeCloseTo(middleY, 0);
        expect(bubble.caret?.side).toBe("right");
      }
    });

    it("leads both rotors into one Rotor bubble beside the photo", () => {
      const layout = layoutBrakeResult({
        imageWidth: IMAGE_WIDTH,
        imageHeight: IMAGE_HEIGHT,
        annotations: buildBrakeAnnotations(TWO_ROTORS, DEALER_DEFAULT),
        pinTo: "leading",
      });
      const rotor = layout.bubbles.find((b) => b.key === "rotor")!;

      expect(layout.bubbles).toHaveLength(3);
      const leaders = leadersInto(layout, rotor);
      expect(leaders.map((l) => l.key).sort()).toEqual(["rotor_1", "rotor_2"]);
      expect(leaders[0]!.points[1]).toEqual([
        layout.frame.x,
        expect.closeTo(rotor.y + rotor.height / 2, 0),
      ]);
      expect(leaders[0]!.points.slice(1)).toEqual(leaders[1]!.points.slice(1));
    });

    it("keeps bottom pinning for mobile by default", () => {
      const layout = layoutFor(MOCK_READINGS);

      expect(layout.width).toBe(brakeResultWidth("bottom"));
      expect(layout.frame.x).toBe(0);
      expect(layout.bubbles[0]!.caret?.side).toBe("top");
    });
  });
});

describe("brake result zoom", () => {
  const BOX = { width: 400, height: 560 };
  const zoom = (
    view: typeof BRAKE_RESULT_UNZOOMED,
    scale: number,
    focusX: number,
    focusY: number
  ) => zoomBrakeResultView(view, scale, focusX, focusY, BOX.width, BOX.height);

  it("keeps the point under the pinch or tap in place", () => {
    const view = zoom(BRAKE_RESULT_UNZOOMED, 2, 100, 200);

    // Content point (100, 200) still draws at (100, 200)
    expect(view.x + 100 * view.scale).toBeCloseTo(100);
    expect(view.y + 200 * view.scale).toBeCloseTo(200);
  });

  it("stays between 1x and the maximum zoom", () => {
    expect(zoom(BRAKE_RESULT_UNZOOMED, 0.5, 200, 280).scale).toBe(1);
    expect(zoom(BRAKE_RESULT_UNZOOMED, 10, 200, 280).scale).toBe(
      BRAKE_RESULT_MAX_ZOOM
    );
    expect(zoom({ scale: 3, x: -500, y: -600 }, 1, 0, 0)).toEqual(
      BRAKE_RESULT_UNZOOMED
    );
  });

  it("never pans past an edge of the result", () => {
    expect(
      clampBrakeResultView({ scale: 2, x: 50, y: 50 }, BOX.width, BOX.height)
    ).toEqual({ scale: 2, x: 0, y: 0 });
    expect(
      clampBrakeResultView(
        { scale: 2, x: -5000, y: -5000 },
        BOX.width,
        BOX.height
      )
    ).toEqual({ scale: 2, x: -BOX.width, y: -BOX.height });
    // Zooming at a corner keeps that corner pinned
    expect(zoom(BRAKE_RESULT_UNZOOMED, 2, BOX.width, BOX.height)).toEqual({
      scale: 2,
      x: -BOX.width,
      y: -BOX.height,
    });
  });
});

describe("layoutBrakeResultViewer", () => {
  const annotations = buildBrakeAnnotations(MOCK_READINGS, DEALER_DEFAULT);
  const viewer = (
    view = BRAKE_RESULT_UNZOOMED,
    pinTo: "bottom" | "leading" = "bottom"
  ) =>
    layoutBrakeResultViewer({
      width: 700,
      height: 1300,
      imageWidth: IMAGE_WIDTH,
      imageHeight: IMAGE_HEIGHT,
      annotations,
      pinTo,
      view,
    });

  it("pins the inline-sized bubbles to the bottom, under the photo", () => {
    const layout = viewer();
    const inline = layoutFor(MOCK_READINGS);

    expect(layout.bubbles.map((bubble) => bubble.key)).toEqual([
      "outer_pad",
      "rotor",
      "inner_pad",
    ]);
    layout.bubbles.forEach((bubble, index) => {
      expect(bubble.width).toBe(inline.bubbles[index]!.width);
      expect(bubble.height).toBe(inline.bubbles[index]!.height);
      expect(bubble.y).toBeGreaterThan(layout.region.y + layout.region.height);
    });
    for (const detail of layout.details) {
      const bottom =
        detail.y +
        detail.lines.length *
          detail.lines[0]!.fontSize *
          detail.lines[0]!.lineHeight;
      expect(bottom).toBeLessThanOrEqual(layout.height);
    }
  });

  it("fits the whole photo in the space above the bubbles", () => {
    const { photo, region } = viewer();

    expect(photo.x).toBeGreaterThanOrEqual(region.x - 0.1);
    expect(photo.y).toBeGreaterThanOrEqual(region.y - 0.1);
    expect(photo.x + photo.width).toBeLessThanOrEqual(
      region.x + region.width + 0.1
    );
    expect(photo.y + photo.height).toBeLessThanOrEqual(
      region.y + region.height + 0.1
    );
    // The viewer's photo is larger than the inline one
    expect(photo.width).toBeGreaterThan(layoutFor(MOCK_READINGS).frame.width);
  });

  it("moves markers and leaders with the zoom while bubbles stay put", () => {
    const unzoomed = viewer();
    const { region, content } = unzoomed;
    // Zoom around the photo's center, as the viewers' buttons do
    const zoomed = viewer(
      zoomBrakeResultView(
        BRAKE_RESULT_UNZOOMED,
        2,
        content.x + content.width / 2,
        content.y + content.height / 2,
        region.width,
        region.height,
        content
      )
    );

    expect(zoomed.bubbles).toEqual(unzoomed.bubbles);
    expect(zoomed.photo.width).toBeCloseTo(unzoomed.photo.width * 2, 0);
    const rotor = (layout: typeof zoomed) =>
      layout.markers.find((marker) => marker.key === "rotor_1")!;
    expect(rotor(zoomed).cx).not.toBe(rotor(unzoomed).cx);
    const leader = zoomed.leaders.find((l) => l.key === "rotor_1")!;
    expect(leader.points[1]![1]).toBeCloseTo(region.y + region.height, 0);
  });

  it("keeps a letterboxed photo in view while zooming and panning", () => {
    const { region, content } = viewer();
    // The unzoomed photo is centered, with spare space above and below
    expect(content.y).toBeGreaterThan(0);
    expect(content.y).toBeCloseTo(
      region.height - (content.y + content.height),
      5
    );

    const zoomed = zoomBrakeResultView(
      BRAKE_RESULT_UNZOOMED,
      2,
      content.x + content.width / 2,
      content.y + content.height / 2,
      region.width,
      region.height,
      content
    );
    // Still smaller than the region vertically: it stays fully inside
    const top = zoomed.y + zoomed.scale * content.y;
    const bottom = top + zoomed.scale * content.height;
    expect(top).toBeGreaterThanOrEqual(-0.001);
    expect(bottom).toBeLessThanOrEqual(region.height + 0.001);
    // Wider than the region horizontally: it covers it, no gap at an edge
    const panned = clampBrakeResultView(
      { ...zoomed, x: 10_000 },
      region.width,
      region.height,
      content
    );
    expect(panned.x + panned.scale * content.x).toBeCloseTo(0, 5);
  });

  it("drops the marker and leader of a part zoomed out of view", () => {
    const { region } = viewer();
    // Zoom into the top-left corner: the inner pad (lower right) leaves view
    const zoomed = viewer(
      zoomBrakeResultView(
        BRAKE_RESULT_UNZOOMED,
        4,
        0,
        0,
        region.width,
        region.height
      )
    );

    expect(zoomed.markers.map((marker) => marker.key)).not.toContain(
      "inner_pad"
    );
    expect(zoomed.leaders.map((leader) => leader.key)).not.toContain(
      "inner_pad"
    );
    expect(zoomed.bubbles.map((bubble) => bubble.key)).toContain("inner_pad");
  });

  it("drops only the leader of a rotor zoomed out of view", () => {
    // Second rotor in the photo's top-right corner, far from the first
    const readings: BrakeResultReadings = {
      ...MOCK_READINGS,
      coordinates: { ...MOCK_READINGS.coordinates, rotor_2: [1000, 20] },
    };
    const twoRotors = (view = BRAKE_RESULT_UNZOOMED) =>
      layoutBrakeResultViewer({
        width: 700,
        height: 1300,
        imageWidth: IMAGE_WIDTH,
        imageHeight: IMAGE_HEIGHT,
        annotations: buildBrakeAnnotations(readings, DEALER_DEFAULT),
        view,
      });
    const unzoomed = twoRotors();
    const { region, content } = unzoomed;
    // Zoom into the top-right corner: the first rotor leaves view
    const zoomed = twoRotors(
      zoomBrakeResultView(
        BRAKE_RESULT_UNZOOMED,
        BRAKE_RESULT_MAX_ZOOM,
        content.x + content.width,
        content.y,
        region.width,
        region.height,
        content
      )
    );

    expect(unzoomed.leaders.map((l) => l.key)).toEqual(
      expect.arrayContaining(["rotor_1", "rotor_2"])
    );
    expect(zoomed.markers.map((m) => m.key)).toContain("rotor_2");
    expect(zoomed.markers.map((m) => m.key)).not.toContain("rotor_1");
    expect(zoomed.leaders.map((l) => l.key)).toContain("rotor_2");
    expect(zoomed.leaders.map((l) => l.key)).not.toContain("rotor_1");
    expect(zoomed.bubbles.map((b) => b.key)).toContain("rotor");
  });

  it("stacks bubbles along the leading edge on web", () => {
    const layout = viewer(BRAKE_RESULT_UNZOOMED, "leading");

    for (const bubble of layout.bubbles) {
      expect(bubble.x + bubble.width).toBeLessThan(layout.region.x);
      expect(bubble.caret.side).toBe("right");
    }
    for (const leader of layout.leaders) {
      expect(leader.points[1]![0]).toBe(layout.region.x);
    }
  });
});

describe("brakeResultLabels", () => {
  it("lists each label once, so renderer keys stay unique", () => {
    const readings: BrakeResultReadings = {
      ...MOCK_READINGS,
      coordinates: {
        ...MOCK_READINGS.coordinates,
        rotor_1: [100, 100],
        rotor_2: [200, 200],
      },
    };

    const labels = brakeResultLabels(
      buildBrakeAnnotations(readings, DEALER_DEFAULT),
    );
    const ids = labels.map(({ kind, text }) => `${kind}:${text}`);

    expect(ids.filter((id) => id === "title:Rotor")).toHaveLength(1);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
