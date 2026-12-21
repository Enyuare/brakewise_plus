import { BRAKE_RESULT_COLORS } from "./brakeResult";
import { classifyTreadDepthMinimum, type TreadPosition } from "./domain";

export const TREAD_POSITION_LABELS: Record<TreadPosition, string> = {
  outer: "Outer",
  center: "Center",
  inner: "Inner",
};

export const TREAD_MIRRORED_POSITION: Record<TreadPosition, TreadPosition> = {
  outer: "inner",
  center: "center",
  inner: "outer",
};

export const TREAD_POSITION_ORDER: TreadPosition[] = [
  "outer",
  "center",
  "inner",
];

/** Tread readings in 1/32 inch; missing grooves are null or absent. */
export type TreadReadings = Partial<Record<TreadPosition, number | null>>;

// Shared geometry for the minimal top-down tire, drawn by the React Native and
// web renderers with their own SVG elements. The body runs past the bottom of
// the viewBox, so the tire reads as cut off (about a quarter hidden).
export const TREAD_TIRE_ARTWORK = {
  viewBox: "0 0 200 230",
  aspectRatio: 200 / 230,
  body: { x: 20, y: 10, width: 160, height: 290, rx: 34 },
  groove: { y: 10, width: 18, height: 290 },
  colors: {
    body: "#2A2E33",
    groove: "#4A5056", // every groove except the shallowest measured one
    highlight: "#00AEEF", // the groove being measured
  },
} as const;

// Groove center lines, left to right, before mirroring for passenger wheels
const TREAD_GROOVE_CENTER_X: Record<TreadPosition, number> = {
  outer: 53,
  center: 100,
  inner: 147,
};

export interface TreadGrooveArtwork {
  position: TreadPosition;
  x: number;
  /** Status color on the shallowest measured groove; gray on the others. */
  fill: string;
  highlighted: boolean;
}

/**
 * The three grooves to draw. Only one is colored: the shallowest measured
 * groove, in the tire's status color (the same minimum rule that rates the
 * tire). The rest stay gray. Outer sits on the left for driver wheels and on
 * the right for passenger wheels, matching how the tech stands at the tire.
 */
export function getTreadGrooveArtwork({
  readings,
  passengerSide,
  highlightedPosition,
}: {
  readings: TreadReadings;
  passengerSide: boolean;
  highlightedPosition?: TreadPosition | null;
}): TreadGrooveArtwork[] {
  const minimum = classifyTreadDepthMinimum(readings);
  return TREAD_POSITION_ORDER.map((position) => {
    return {
      position,
      x:
        TREAD_GROOVE_CENTER_X[passengerSide ? TREAD_MIRRORED_POSITION[position] : position] -
        TREAD_TIRE_ARTWORK.groove.width / 2,
      fill:
        minimum?.position === position
          ? BRAKE_RESULT_COLORS.status[minimum.color]
          : TREAD_TIRE_ARTWORK.colors.groove,
      highlighted: position === highlightedPosition,
    };
  });
}

/** Screen-reader description of the tire graphic. */
export function describeTreadTire({
  highlightedPosition,
  passengerSide,
}: {
  highlightedPosition?: TreadPosition | null;
  passengerSide: boolean;
}): string {
  return `Top view of a tire with three measurement grooves. ${
    highlightedPosition
      ? `${TREAD_POSITION_LABELS[highlightedPosition]} groove is highlighted. `
      : ""
  }Outer is on the ${passengerSide ? "right" : "left"}.`;
}

export interface TreadOrientationLabel {
  arrow: string;
  title: string;
  detail: string;
}

/**
 * Which side of the tire graphic faces the car. Outer (away from the car) is
 * on the left for driver wheels and on the right for passenger wheels.
 */
export function getTreadOrientation(passengerSide: boolean): {
  left: TreadOrientationLabel;
  right: TreadOrientationLabel;
} {
  const away = { title: "Away", detail: "from car" };
  const toward = { title: "Toward", detail: "the car" };
  return passengerSide
    ? { left: { arrow: "←", ...toward }, right: { arrow: "→", ...away } }
    : { left: { arrow: "←", ...away }, right: { arrow: "→", ...toward } };
}
