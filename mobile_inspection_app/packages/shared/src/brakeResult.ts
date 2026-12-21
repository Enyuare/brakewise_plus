import {
  parseBrakeComponentPoints,
  type BrakeComponentKey,
  type BrakeComponentPoints,
} from "./brakeScoring";
import type { CustomerConfig } from "./customer";
import {
  classificationMmToRangeText,
  getWheelDisplayResult,
  type PillColor,
} from "./domain";

// Brake inspection result ("white surface" design): the photo with part
// markers, and white result bubbles pinned outside the photo on the light
// gray result surface — below the photo on mobile, along its leading edge on
// web. Everything is laid out here in design units so both apps draw the
// same thing; renderers only scale by containerWidth / layout.width.

export const BRAKE_RESULT_WIDTH = 600;
const FRAME_SIZE = 600; // square photo frame
const POINT_MARGIN = 40; // keep markers this far inside the frame
const ROW_INSET = 16;
const COLUMN_GAP = 12;
const ROW_OFFSET = 32; // bubble row starts this far below the photo's bottom edge
// Bubbles hug their content: the widest title or status pill sets the width
// of every bubble, and the height is just title + pill.
const BUBBLE_PADDING_X = 12; // inside the border
const BUBBLE_PADDING_Y = 8;
const BUBBLE_GAP = 6; // title ↔ pill
const BUBBLE_RADIUS = 10;
const TITLE_SIZE = 24;
const PILL_SIZE = 18;
const PILL_PADDING_X = 10;
const PILL_PADDING_TOP = 4;
const PILL_PADDING_BOTTOM = 3;
const PILL_RADIUS = 4; // squarer than the bubble
const PILL_LETTER_SPACING = 0.02; // em
const TEXT_LINE_HEIGHT = 1.15;
// Fallback text widths per character for the bold system fonts, used until a
// renderer supplies real measurements (see BrakeResultTextWidth).
const TITLE_CHAR_WIDTH = 0.62; // em, mixed case
const PILL_CHAR_WIDTH = 0.72; // em, uppercase
const DETAILS_GAP = 12;
const DETAIL_FONT_SIZE = 21;
const DETAIL_LINE_HEIGHT = 1.3;
const BOTTOM_PADDING = 24;
const RING_RADIUS = 12;
const RING_GAP = 15; // leaders start this far from the point, clear of the ring
const DOT_RADIUS = 5;
const STROKE_WIDTH = 4;
const OUTLINE_WIDTH = 1.5; // dark edge around white parts
const CARET_SIZE = 18;
const CARET_OFFSET = 13;
// Leading layout (web): bubbles stack in a column left of the photo.
const LEADING_COLUMN_WIDTH = 180;
const LEADING_GAP = 40; // between the bubble column and the photo
const LEADING_ROW_GAP = 20;

export const BRAKE_RESULT_COLORS = {
  status: {
    // Pastel status palette (dashboard style C), shared by web and mobile.
    // Mobile's tailwind score-* colors must match these.
    green: "#3BCC42",
    yellow: "#FFCC2B",
    red: "#F75151",
    gray: "#90A4AE",
  } as Record<PillColor, string>,
  // Light gray the result is drawn on (the screen / modal behind it); dark
  // enough that white borders and lines stay visible off the photo.
  surface: "#DDE1E6",
  // Thin edge around white parts (rotor, Check Image, N/A) so their markers,
  // leaders and bubbles stand out on the light surface and bright photos.
  outline: "#4B5563",
  photoBackground: "#2A2626", // letterboxing inside the photo frame
  ink: "#111111",
  inkMuted: "#374151",
  white: "#FFFFFF",
};

export type BrakePartKey = "inner_pad" | "outer_pad" | "rotor";

// The parts that get a result bubble, each with the component points the
// model may find it at. The rotor can be found in two places; it still gets
// one bubble, with a marker and leader at each. Plates are located by the
// model but not labeled.
const LABELED_PARTS: {
  key: BrakePartKey;
  title: string;
  components: BrakeComponentKey[];
}[] = [
  { key: "inner_pad", title: "Inner Pad", components: ["inner_pad"] },
  { key: "outer_pad", title: "Outer Pad", components: ["outer_pad"] },
  { key: "rotor", title: "Rotor", components: ["rotor_1", "rotor_2"] },
];

// ---------------------------------------------------------------------------
// Readings → annotations

export interface PadReading {
  mm: number | null;
  confidence: number | null;
  modelScore: number | null; // continuous model output, as getWheelDisplayResult expects
  classificationText: string | null; // <side>_classification_text: "Uncertain" / "Cutoff" mark it untrusted
  cutOff: boolean | null; // <side>_cut_off
}

export interface BrakeResultReadings {
  inner: PadReading;
  outer: PadReading;
  coordinates: BrakeComponentPoints;
}

// Numbers in scoring metadata may arrive as strings.
function toFiniteNumber(value: unknown): number | null {
  const number =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : null;
}

function toText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

// Python's json.dumps writes true/false; tolerate "true"/"false" strings too.
function toBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

// Older photos have no stored per-pad result; opening one re-runs the scoring
// service on demand. These label that state on mobile and web.
export const BRAKE_RESULT_ANALYZING_LABEL = "Analyzing photo…";
export const BRAKE_RESULT_REANALYZED_NOTE = "Re-analyzed with the current model";

/**
 * The /process `metadata` response header as an object. Throws on a missing
 * or malformed header without echoing it: it carries the license plate
 * (inside the GCS URLs), so it must not reach logs or stored errors.
 */
export function parseScoringMetadataHeader(
  header: string | null,
): Record<string, unknown> {
  if (!header) throw new Error("Missing metadata header");
  let metadata: unknown;
  try {
    metadata = JSON.parse(header);
  } catch {
    throw new Error("Invalid metadata header");
  }
  if (
    typeof metadata !== "object" ||
    metadata === null ||
    Array.isArray(metadata)
  ) {
    throw new Error("Invalid metadata header");
  }
  return metadata as Record<string, unknown>;
}

/**
 * Per-pad readings from scoring metadata (the /process `metadata` header, or
 * the metadata JSON the scoring service saves next to its output image).
 * Null when the metadata has no part locations, e.g. scored before the
 * per-pad model.
 */
export function parseBrakeResultReadings(
  metadata: unknown,
): BrakeResultReadings | null {
  if (typeof metadata !== "object" || metadata === null) return null;
  const fields = metadata as Record<string, unknown>;
  const coordinates = parseBrakeComponentPoints(fields.component_coordinates);
  if (!coordinates) return null;
  const pad = (side: "inner" | "outer"): PadReading => ({
    mm: toFiniteNumber(fields[`${side}_classification_mm`]),
    confidence: toFiniteNumber(fields[`${side}_confidence`]),
    modelScore: toFiniteNumber(fields[`${side}_classification`]),
    classificationText: toText(fields[`${side}_classification_text`]),
    cutOff: toBoolean(fields[`${side}_cut_off`]),
  });
  return { inner: pad("inner"), outer: pad("outer"), coordinates };
}

export interface BrakeAnnotationPoint {
  key: BrakeComponentKey;
  x: number; // photo pixels
  y: number;
}

export interface BrakeAnnotation {
  key: BrakePartKey;
  points: BrakeAnnotationPoint[]; // where the part was found, at least one
  title: string;
  color: PillColor;
  statusLabel: string | null; // "Good" | "Attention" | "Inspect" | "Check Image" | "N/A"
  rangeText: string | null; // "4 to 7 mm"
  estimateText: string | null; // "~5.2 mm", only when the customer shows mm
}

/**
 * The result bubbles for a brake photo. `displayResult` turns a pad reading
 * into its status; a platform passes its own when it words a status
 * differently (the web dashboard shows "N/A" as "Check Image").
 */
export function buildBrakeAnnotations(
  readings: BrakeResultReadings,
  customer: CustomerConfig,
  displayResult: typeof getWheelDisplayResult = getWheelDisplayResult,
): BrakeAnnotation[] {
  return LABELED_PARTS.flatMap(({ key, title, components }): BrakeAnnotation[] => {
    const points = components.flatMap((component): BrakeAnnotationPoint[] => {
      const point = readings.coordinates[component];
      return point ? [{ key: component, x: point[0], y: point[1] }] : [];
    });
    if (points.length === 0) return [];
    const base = { key, points, title };

    if (key === "inner_pad" || key === "outer_pad") {
      const reading = key === "inner_pad" ? readings.inner : readings.outer;
      const display = displayResult({ ...reading, customer });
      return [
        {
          ...base,
          color: display.pill.color,
          statusLabel: display.pill.label,
          rangeText: classificationMmToRangeText(
            reading.mm,
            display.isUncertain,
          ),
          estimateText: display.estimatedMmText,
        },
      ];
    }

    return [
      {
        ...base,
        color: "gray",
        statusLabel: null,
        rangeText: null,
        estimateText: null,
      },
    ];
  });
}

/** One-line summary for screen readers, identical on both platforms. */
export function describeBrakeAnnotations(annotations: BrakeAnnotation[]): string {
  return annotations
    .map((annotation) => {
      const detail = [
        annotation.statusLabel,
        annotation.rangeText,
        annotation.estimateText,
      ]
        .filter(Boolean)
        .join(", ");
      return detail ? `${annotation.title}: ${detail}.` : `${annotation.title}.`;
    })
    .join(" ");
}

// ---------------------------------------------------------------------------
// Layout

// Drawn under a white marker or leader: the same shape in `color`, `width`
// wider on every side, so a thin dark edge shows around it. An outlined
// leader's last segment is drawn again over its bubble, so the line runs into
// the caret through its border instead of being cut off by it.
export interface BrakeResultOutline {
  color: string;
  width: number;
}

export interface BrakeResultMarker {
  key: string;
  cx: number;
  cy: number;
  ringRadius: number;
  dotRadius: number;
  strokeWidth: number;
  color: string;
  outline: BrakeResultOutline | null;
}

export interface BrakeResultLeader {
  key: string;
  points: [number, number][];
  strokeWidth: number;
  color: string;
  outline: BrakeResultOutline | null;
}

export interface BrakeResultBadge {
  text: string; // already uppercased
  fontSize: number;
  lineHeight: number; // multiple of fontSize
  letterSpacing: number; // em
  textColor: string;
  background: string;
  paddingX: number;
  paddingTop: number;
  paddingBottom: number;
  radius: number;
}

export interface BrakeResultBubble {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  fill: string;
  borderColor: string;
  borderWidth: number;
  // Inside the border; the pill spans the padded width. Border + padding is
  // the same in every bubble, so titles line up whatever the border width.
  paddingX: number;
  paddingY: number;
  gap: number; // title ↔ pill
  // Rotated square on the bubble's top (pinned to bottom) or right (pinned to
  // leading) edge; x/y place the unrotated square. Its borders on that side
  // continue the bubble outline.
  caret: { x: number; y: number; size: number; side: "top" | "right" };
  title: { text: string; fontSize: number; lineHeight: number; color: string };
  badge: BrakeResultBadge | null;
}

export interface BrakeResultDetailLine {
  text: string;
  fontSize: number;
  lineHeight: number;
  bold: boolean;
  color: string;
}

export interface BrakeResultDetails {
  key: string;
  x: number;
  y: number;
  width: number;
  lines: BrakeResultDetailLine[];
}

export interface BrakeResultLayout {
  width: number;
  height: number;
  frame: { x: number; y: number; width: number; height: number };
  // Where the photo sits; may extend past the frame, which clips it.
  photo: { x: number; y: number; width: number; height: number };
  frameBackground: string;
  markers: BrakeResultMarker[];
  leaders: BrakeResultLeader[];
  bubbles: BrakeResultBubble[];
  details: BrakeResultDetails[];
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

// Cover-fit the photo in the square frame, centered on the detected parts.
// Zooms out (letterboxing) only when the parts are spread wider than the frame.
function placePhoto(
  imageWidth: number,
  imageHeight: number,
  annotations: BrakeAnnotation[],
) {
  const points = annotations.flatMap((annotation) => annotation.points);
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = xs.length ? Math.min(...xs) : imageWidth / 2;
  const maxX = xs.length ? Math.max(...xs) : imageWidth / 2;
  const minY = ys.length ? Math.min(...ys) : imageHeight / 2;
  const maxY = ys.length ? Math.max(...ys) : imageHeight / 2;
  const usable = FRAME_SIZE - POINT_MARGIN * 2;

  const scale = Math.min(
    Math.max(FRAME_SIZE / imageWidth, FRAME_SIZE / imageHeight),
    maxX > minX ? usable / (maxX - minX) : Infinity,
    maxY > minY ? usable / (maxY - minY) : Infinity,
  );
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  const offset = (size: number, center: number) =>
    size <= FRAME_SIZE
      ? (FRAME_SIZE - size) / 2
      : Math.min(0, Math.max(FRAME_SIZE - size, FRAME_SIZE / 2 - center * scale));

  return {
    scale,
    x: offset(width, (minX + maxX) / 2),
    y: offset(height, (minY + maxY) / 2),
    width,
    height,
  };
}

// Status parts use their color; gray parts (rotor, Check Image, N/A) use
// white with a thin dark outline, which stays visible on both the photo and
// the gray surface.
function accentColor(annotation: BrakeAnnotation): string {
  return annotation.color === "gray"
    ? BRAKE_RESULT_COLORS.white
    : BRAKE_RESULT_COLORS.status[annotation.color];
}

function outlineFor(annotation: BrakeAnnotation): BrakeResultOutline | null {
  return annotation.color === "gray"
    ? { color: BRAKE_RESULT_COLORS.outline, width: OUTLINE_WIDTH }
    : null;
}

/**
 * Width of a label in em (its width at font size 1), including the pill's
 * letter spacing. Renderers pass real measurements so labels never clip;
 * without one, a generous per-character estimate is used.
 */
export type BrakeResultTextWidth = (
  text: string,
  kind: "title" | "pill",
) => number;

export const estimateBrakeResultTextWidth: BrakeResultTextWidth = (
  text,
  kind,
) =>
  text.length *
  (kind === "title" ? TITLE_CHAR_WIDTH : PILL_CHAR_WIDTH + PILL_LETTER_SPACING);

/**
 * The distinct texts a renderer should measure for `textWidth`, each once.
 * Width depends only on text and kind, so parts that share a label (two
 * pads can both read "ATTENTION") share one entry;
 * `${kind}:${text}` is therefore a unique key.
 */
export function brakeResultLabels(
  annotations: BrakeAnnotation[],
): { text: string; kind: "title" | "pill" }[] {
  const labels = annotations.flatMap((annotation) => [
    { text: annotation.title, kind: "title" as const },
    ...(annotation.statusLabel
      ? [{ text: annotation.statusLabel.toUpperCase(), kind: "pill" as const }]
      : []),
  ]);
  const seen = new Set<string>();
  return labels.filter(({ text, kind }) => {
    const id = `${kind}:${text}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function badgeFor(
  annotation: BrakeAnnotation,
  size: BubbleSize,
): BrakeResultBadge | null {
  if (!annotation.statusLabel) return null;
  return {
    text: annotation.statusLabel.toUpperCase(),
    fontSize: round1(size.pillSize),
    lineHeight: TEXT_LINE_HEIGHT,
    letterSpacing: PILL_LETTER_SPACING,
    textColor: BRAKE_RESULT_COLORS.white,
    background: BRAKE_RESULT_COLORS.status[annotation.color],
    paddingX: PILL_PADDING_X,
    paddingTop: PILL_PADDING_TOP,
    paddingBottom: PILL_PADDING_BOTTOM,
    radius: PILL_RADIUS,
  };
}

interface BubbleSize {
  width: number;
  height: number;
  titleSize: number;
  pillSize: number;
}

// One size for every bubble: wide enough for the widest title or pill, tall
// enough for title + pill, with no spare padding. Showing every label in full
// comes first: when the widest one can't fit in `maxWidth`, all bubble text
// shrinks together until it does.
function bubbleSize(
  annotations: BrakeAnnotation[],
  maxWidth: number,
  textWidth: BrakeResultTextWidth,
): BubbleSize {
  const chrome = (BUBBLE_PADDING_X + STROKE_WIDTH) * 2;
  const contentWidth = (fontScale: number) =>
    Math.max(
      0,
      ...annotations.map((annotation) =>
        Math.max(
          textWidth(annotation.title, "title") * TITLE_SIZE * fontScale,
          annotation.statusLabel
            ? textWidth(annotation.statusLabel.toUpperCase(), "pill") *
                PILL_SIZE *
                fontScale +
                PILL_PADDING_X * 2
            : 0,
        ),
      ),
    );
  // Text scales with the font but pill padding doesn't, so solve for the
  // font scale that fits instead of scaling the whole width
  const needed = contentWidth(1);
  let fontScale = 1;
  if (needed + chrome > maxWidth && needed > 0) {
    const fixed = contentWidth(0);
    fontScale = Math.max(0, (maxWidth - chrome - fixed) / (needed - fixed));
  }
  const titleSize = TITLE_SIZE * fontScale;
  const pillSize = PILL_SIZE * fontScale;
  const hasPill = annotations.some((annotation) => annotation.statusLabel);
  return {
    width: Math.min(maxWidth, Math.ceil(contentWidth(fontScale) + chrome)),
    height:
      (BUBBLE_PADDING_Y + STROKE_WIDTH) * 2 +
      titleSize * TEXT_LINE_HEIGHT +
      (hasPill
        ? BUBBLE_GAP +
          pillSize * TEXT_LINE_HEIGHT +
          PILL_PADDING_TOP +
          PILL_PADDING_BOTTOM
        : 0),
    titleSize,
    pillSize,
  };
}

/** Which edge of the photo the result bubbles are pinned to. */
export type BrakeResultEdge = "bottom" | "leading";

/** Design-unit width of the whole result, known before the photo loads. */
export function brakeResultWidth(pinTo: BrakeResultEdge = "bottom"): number {
  return pinTo === "leading"
    ? ROW_INSET + LEADING_COLUMN_WIDTH + LEADING_GAP + FRAME_SIZE
    : BRAKE_RESULT_WIDTH;
}

function detailLines(annotation: BrakeAnnotation): BrakeResultDetailLine[] {
  const lines: BrakeResultDetailLine[] = [];
  if (annotation.rangeText) {
    lines.push({
      text: annotation.rangeText,
      fontSize: DETAIL_FONT_SIZE,
      lineHeight: DETAIL_LINE_HEIGHT,
      bold: true,
      color: BRAKE_RESULT_COLORS.ink,
    });
  }
  if (annotation.estimateText) {
    lines.push({
      text: annotation.estimateText,
      fontSize: DETAIL_FONT_SIZE,
      lineHeight: DETAIL_LINE_HEIGHT,
      bold: false,
      color: BRAKE_RESULT_COLORS.inkMuted,
    });
  }
  return lines;
}

const DETAIL_LINE_SIZE = DETAIL_FONT_SIZE * DETAIL_LINE_HEIGHT;

// Stacks leading-edge rows: each starts level with its marker, then is pushed
// down past the row above and back up to end by `bottom` when it fits.
// Returns where the last row ends.
function stackRows(
  rows: { markerY: number; height: number; top: number }[],
  bottom: number,
  bubbleHeight: number,
): number {
  let nextTop = ROW_INSET;
  for (const row of rows) {
    row.top = Math.max(row.markerY - bubbleHeight / 2, nextTop);
    nextTop = row.top + row.height + LEADING_ROW_GAP;
  }
  const last = rows[rows.length - 1];
  let bottomLimit = Math.max(bottom, last ? last.top + last.height : 0);
  for (const row of [...rows].reverse()) {
    row.top = Math.min(row.top, bottomLimit - row.height);
    bottomLimit = row.top - LEADING_ROW_GAP;
  }
  return last ? last.top + last.height : 0;
}

interface BrakeResultPart {
  markers: BrakeResultMarker[];
  leaders: BrakeResultLeader[];
  bubble: BrakeResultBubble;
  details: BrakeResultDetails | null;
  bottom: number; // lowest point of the bubble and its details
}

// A part's point on screen (design units), keyed by its component
interface ScreenPoint {
  key: string;
  x: number;
  y: number;
}

// One labeled part: a marker and leader at each of its points, all leading
// into one bubble, and the details under it. `points` holds only the points
// in view (the viewer's photo can be zoomed past some or all of them).
function layoutPart(input: {
  annotation: BrakeAnnotation;
  lines: BrakeResultDetailLine[];
  points: ScreenPoint[];
  bubbleX: number;
  bubbleY: number;
  size: BubbleSize;
  leading: boolean;
  edge: [number, number];
}): BrakeResultPart {
  const { annotation, lines, bubbleX, bubbleY, size, leading, edge } = input;
  const key = annotation.key;
  const color = accentColor(annotation);
  const outline = outlineFor(annotation);
  const centerX = bubbleX + size.width / 2;
  const middleY = bubbleY + size.height / 2;
  const right = bubbleX + size.width;
  // A white bubble's white border would vanish into its fill: it gets a thin
  // outline-colored border instead, padded out to the same content position.
  const borderWidth = outline ? outline.width : STROKE_WIDTH;
  const extraPadding = STROKE_WIDTH - borderWidth;

  const markers = input.points.map(
    ({ key: pointKey, x, y }): BrakeResultMarker => ({
      key: pointKey,
      cx: round1(x),
      cy: round1(y),
      ringRadius: RING_RADIUS,
      dotRadius: DOT_RADIUS,
      strokeWidth: STROKE_WIDTH,
      color,
      outline,
    }),
  );
  // Leader: ring edge → the photo's edge → straight to the bubble, ending at
  // the middle of its caret, past the caret's border, so an outlined leader
  // drawn over its bubble opens that border and the outlines join. A part's
  // leaders share the last two points, so they meet at the photo's edge and
  // enter the bubble as one line.
  const end: [number, number] = leading
    ? [right, middleY]
    : [centerX, bubbleY];
  const leaders = input.points.map(
    ({ key: pointKey, x, y }): BrakeResultLeader => {
      const dx = edge[0] - x;
      const dy = edge[1] - y;
      const length = Math.hypot(dx, dy) || 1;
      return {
        key: pointKey,
        points: [
          [round1(x + (dx / length) * RING_GAP), round1(y + (dy / length) * RING_GAP)],
          [round1(edge[0]), round1(edge[1])],
          [round1(end[0]), round1(end[1])],
        ],
        strokeWidth: STROKE_WIDTH,
        color,
        outline,
      };
    },
  );

  const bubble: BrakeResultBubble = {
    key,
    x: round1(bubbleX),
    y: round1(bubbleY),
    width: round1(size.width),
    height: round1(size.height),
    radius: BUBBLE_RADIUS,
    fill: BRAKE_RESULT_COLORS.white,
    borderColor: outline ? outline.color : color,
    borderWidth,
    paddingX: BUBBLE_PADDING_X + extraPadding,
    paddingY: BUBBLE_PADDING_Y + extraPadding,
    gap: BUBBLE_GAP,
    // The caret's corners sit on the bubble's outer edge, whatever the
    // border width, so its edges meet the bubble's border.
    caret: leading
      ? {
          x: round1(right - STROKE_WIDTH + CARET_OFFSET - CARET_SIZE),
          y: round1(middleY - CARET_SIZE / 2),
          size: CARET_SIZE,
          side: "right",
        }
      : {
          x: round1(centerX - CARET_SIZE / 2),
          y: round1(bubbleY + STROKE_WIDTH - CARET_OFFSET),
          size: CARET_SIZE,
          side: "top",
        },
    title: {
      text: annotation.title,
      fontSize: round1(size.titleSize),
      lineHeight: TEXT_LINE_HEIGHT,
      color: BRAKE_RESULT_COLORS.ink,
    },
    badge: badgeFor(annotation, size),
  };

  const detailsY = bubbleY + size.height + DETAILS_GAP;
  // Details line up with the bubble's content
  const detailsX = bubbleX + STROKE_WIDTH + BUBBLE_PADDING_X;
  return {
    markers,
    leaders,
    bubble,
    details: lines.length
      ? {
          key,
          x: round1(detailsX),
          y: round1(detailsY),
          width: round1(right - detailsX),
          lines,
        }
      : null,
    bottom: lines.length
      ? detailsY + lines.length * DETAIL_LINE_SIZE
      : bubbleY + size.height,
  };
}

function addPart(
  layout: Pick<BrakeResultLayout, "markers" | "leaders" | "bubbles" | "details">,
  part: BrakeResultPart,
) {
  layout.markers.push(...part.markers);
  layout.leaders.push(...part.leaders);
  layout.bubbles.push(part.bubble);
  if (part.details) layout.details.push(part.details);
}

// Bubble x positions: a row centered under the photo (`rowX` is where the
// 600-unit row starts), or a column aligned to the photo side beside it.
function bubbleXs(
  count: number,
  size: BubbleSize,
  leading: boolean,
  rowX: number,
): number[] {
  if (leading) {
    return Array.from(
      { length: count },
      () => ROW_INSET + LEADING_COLUMN_WIDTH - size.width,
    );
  }
  const rowWidth = count * size.width + (count - 1) * COLUMN_GAP;
  const start = rowX + (BRAKE_RESULT_WIDTH - rowWidth) / 2;
  return Array.from(
    { length: count },
    (_, index) => start + index * (size.width + COLUMN_GAP),
  );
}

// Widest a bubble may get: its column under the photo, or the column beside it
function maxBubbleWidth(count: number, leading: boolean): number {
  return leading
    ? LEADING_COLUMN_WIDTH
    : (BRAKE_RESULT_WIDTH - ROW_INSET * 2 - COLUMN_GAP * (count - 1)) / count;
}

// The middle of a part's points: where its bubble goes in the row or column
function centerOf(points: { x: number; y: number }[]): { x: number; y: number } {
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
  };
}

export function layoutBrakeResult(input: {
  imageWidth: number;
  imageHeight: number;
  annotations: BrakeAnnotation[];
  pinTo?: BrakeResultEdge;
  textWidth?: BrakeResultTextWidth;
}): BrakeResultLayout {
  const leading = input.pinTo === "leading";
  const width = brakeResultWidth(input.pinTo);
  const frameX = width - FRAME_SIZE;
  const photo = placePhoto(input.imageWidth, input.imageHeight, input.annotations);

  // Bubbles follow the markers: left to right under the photo, top to
  // bottom beside it. A part found in more than one place goes by the
  // middle of its points.
  const items = input.annotations
    .map((annotation) => {
      const points: ScreenPoint[] = annotation.points.map((point) => ({
        key: point.key,
        x: frameX + photo.x + point.x * photo.scale,
        y: photo.y + point.y * photo.scale,
      }));
      return {
        annotation,
        points,
        ...centerOf(points),
        lines: detailLines(annotation),
        top: 0,
        height: 0,
        markerY: 0,
      };
    })
    .sort((a, b) => (leading ? a.y - b.y : a.x - b.x));

  const count = Math.max(items.length, 1);
  const size = bubbleSize(
    input.annotations,
    maxBubbleWidth(count, leading),
    input.textWidth ?? estimateBrakeResultTextWidth,
  );
  const xs = bubbleXs(items.length, size, leading, 0);

  // Beside the photo, the bubble column can outgrow it; center the photo
  // vertically against the column so the result reads as one block.
  let frameY = 0;
  if (leading) {
    for (const item of items) {
      item.markerY = item.y;
      item.height =
        size.height +
        (item.lines.length ? DETAILS_GAP + item.lines.length * DETAIL_LINE_SIZE : 0);
    }
    const columnBottom = stackRows(items, FRAME_SIZE - ROW_INSET, size.height);
    frameY = Math.max(0, (columnBottom + BOTTOM_PADDING - FRAME_SIZE) / 2);
    if (frameY > 0) {
      for (const item of items) {
        item.y += frameY;
        item.markerY = item.y;
        for (const point of item.points) point.y += frameY;
      }
      stackRows(items, frameY + FRAME_SIZE - ROW_INSET, size.height);
    }
  }

  const layout: BrakeResultLayout = {
    width,
    height: 0,
    frame: { x: frameX, y: round1(frameY), width: FRAME_SIZE, height: FRAME_SIZE },
    photo: {
      x: round1(frameX + photo.x),
      y: round1(frameY + photo.y),
      width: round1(photo.width),
      height: round1(photo.height),
    },
    frameBackground: BRAKE_RESULT_COLORS.photoBackground,
    markers: [],
    leaders: [],
    bubbles: [],
    details: [],
  };

  let contentBottom = 0;

  items.forEach((item, index) => {
    const bubbleX = xs[index]!;
    const bubbleY = leading ? item.top : FRAME_SIZE + ROW_OFFSET;
    const part = layoutPart({
      annotation: item.annotation,
      lines: item.lines,
      points: item.points,
      bubbleX,
      bubbleY,
      size,
      leading,
      // The photo's edge the leader crosses, level with / above its bubble
      edge: leading
        ? [frameX, bubbleY + size.height / 2]
        : [bubbleX + size.width / 2, FRAME_SIZE],
    });
    addPart(layout, part);
    contentBottom = Math.max(contentBottom, part.bottom);
  });

  layout.height = round1(
    Math.max(
      leading ? frameY * 2 + FRAME_SIZE : 0,
      (items.length ? contentBottom : FRAME_SIZE) + BOTTOM_PADDING,
    ),
  );

  return layout;
}

// ---------------------------------------------------------------------------
// Full-screen viewer: opened by tapping the result. The bubbles keep their
// size and stay pinned (bottom on mobile, leading edge on web); the photo
// fills the rest of the screen and can be zoomed and panned, with markers and
// leaders following it. Everything is in design units: renderers pass the
// screen size divided by their unit size (the inline result's scale, so
// bubbles look the same size in both places).

export const BRAKE_RESULT_MAX_ZOOM = 4;
export const BRAKE_RESULT_TAP_ZOOM = 2.5; // double tap / double click

/** Zoom of the photo inside its region: scale, then offset (top-left origin). */
export interface BrakeResultView {
  scale: number;
  x: number;
  y: number;
}

export const BRAKE_RESULT_UNZOOMED: BrakeResultView = { scale: 1, x: 0, y: 0 };

/** Where the photo sits in its region before zoom (region-relative). */
export interface BrakeResultContent {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Limits panning of the zoomed photo (`content`, default: the whole
 * `width` × `height` region). Per axis: while the zoomed photo is smaller than
 * the region it stays fully inside; once larger, it must cover the region.
 */
export function clampBrakeResultView(
  view: BrakeResultView,
  width: number,
  height: number,
  content: BrakeResultContent = { x: 0, y: 0, width, height },
): BrakeResultView {
  const scale = Math.min(Math.max(view.scale, 1), BRAKE_RESULT_MAX_ZOOM);
  const axis = (offset: number, start: number, size: number, space: number) => {
    const from = offset + scale * start;
    const span = scale * size;
    const [min, max] = span <= space ? [0, space - span] : [space - span, 0];
    return Math.min(max, Math.max(min, from)) - scale * start;
  };
  return {
    scale,
    x: axis(view.x, content.x, content.width, width),
    y: axis(view.y, content.y, content.height, height),
  };
}

/** Zooms to `scale` keeping the point under (focusX, focusY) in place. */
export function zoomBrakeResultView(
  view: BrakeResultView,
  scale: number,
  focusX: number,
  focusY: number,
  width: number,
  height: number,
  content?: BrakeResultContent,
): BrakeResultView {
  const next = Math.min(Math.max(scale, 1), BRAKE_RESULT_MAX_ZOOM);
  const ratio = next / view.scale;
  return clampBrakeResultView(
    {
      scale: next,
      x: focusX - (focusX - view.x) * ratio,
      y: focusY - (focusY - view.y) * ratio,
    },
    width,
    height,
    content,
  );
}

export interface BrakeResultViewerLayout {
  width: number;
  height: number;
  // The photo's area of the screen; zoom (`view`) is relative to it and it
  // clips the photo, markers and the photo end of the leaders.
  region: { x: number; y: number; width: number; height: number };
  // Where the photo draws (zoom applied); may extend past the region
  photo: { x: number; y: number; width: number; height: number };
  // The unzoomed photo inside the region: pass to the zoom functions
  content: BrakeResultContent;
  markers: BrakeResultMarker[];
  leaders: BrakeResultLeader[];
  bubbles: BrakeResultBubble[];
  details: BrakeResultDetails[];
}

export function layoutBrakeResultViewer(input: {
  width: number; // screen size in design units
  height: number;
  imageWidth: number;
  imageHeight: number;
  annotations: BrakeAnnotation[];
  pinTo?: BrakeResultEdge;
  view?: BrakeResultView;
  textWidth?: BrakeResultTextWidth;
}): BrakeResultViewerLayout {
  const { width, height, annotations } = input;
  const leading = input.pinTo === "leading";
  const view = input.view ?? BRAKE_RESULT_UNZOOMED;
  const lines = annotations.map(detailLines);

  // Bubbles: the same size, row (bottom) or column (leading) as inline
  const count = Math.max(annotations.length, 1);
  const size = bubbleSize(
    annotations,
    maxBubbleWidth(count, leading),
    input.textWidth ?? estimateBrakeResultTextWidth,
  );
  const rowsHeight = (index: number) =>
    size.height +
    ((lines[index]?.length ?? 0) > 0
      ? DETAILS_GAP + (lines[index]?.length ?? 0) * DETAIL_LINE_SIZE
      : 0);
  // Fixed bubble order (by the middle of the unzoomed points), so bubbles
  // don't reshuffle while the photo moves.
  const order = annotations
    .map((annotation, index) => ({
      annotation,
      index,
      center: centerOf(annotation.points),
    }))
    .sort((a, b) => (leading ? a.center.y - b.center.y : a.center.x - b.center.x));

  let region: BrakeResultViewerLayout["region"];
  const slots: { x: number; y: number }[] = [];
  if (leading) {
    const total =
      order.reduce((sum, { index }) => sum + rowsHeight(index), 0) +
      LEADING_ROW_GAP * (count - 1);
    const xs = bubbleXs(order.length, size, true, 0);
    let top = Math.max(ROW_INSET, (height - total) / 2);
    order.forEach(({ index }, slot) => {
      slots.push({ x: xs[slot]!, y: top });
      top += rowsHeight(index) + LEADING_ROW_GAP;
    });
    const regionX = ROW_INSET + LEADING_COLUMN_WIDTH + LEADING_GAP;
    region = { x: regionX, y: 0, width: width - regionX, height };
  } else {
    const blockHeight =
      Math.max(...order.map(({ index }) => rowsHeight(index)), size.height) +
      BOTTOM_PADDING;
    const xs = bubbleXs(order.length, size, false, (width - BRAKE_RESULT_WIDTH) / 2);
    const bubbleY = height - blockHeight;
    order.forEach((_, slot) => {
      slots.push({ x: xs[slot]!, y: bubbleY });
    });
    region = { x: 0, y: 0, width, height: bubbleY - ROW_OFFSET };
  }

  // Photo: fit inside the region (nothing cropped) and centered, then
  // zoomed by `view`
  const fit = Math.min(
    region.width / input.imageWidth,
    region.height / input.imageHeight,
  );
  const baseX = (region.width - input.imageWidth * fit) / 2;
  const baseY = (region.height - input.imageHeight * fit) / 2;
  const toScreen = (x: number, y: number): [number, number] => [
    region.x + view.x + view.scale * (baseX + x * fit),
    region.y + view.y + view.scale * (baseY + y * fit),
  ];
  const [photoX, photoY] = toScreen(0, 0);

  const layout: BrakeResultViewerLayout = {
    width,
    height,
    region: {
      x: round1(region.x),
      y: round1(region.y),
      width: round1(region.width),
      height: round1(region.height),
    },
    photo: {
      x: round1(photoX),
      y: round1(photoY),
      width: round1(input.imageWidth * fit * view.scale),
      height: round1(input.imageHeight * fit * view.scale),
    },
    content: {
      x: baseX,
      y: baseY,
      width: input.imageWidth * fit,
      height: input.imageHeight * fit,
    },
    markers: [],
    leaders: [],
    bubbles: [],
    details: [],
  };

  order.forEach(({ annotation, index }, slot) => {
    const { x: bubbleX, y: bubbleY } = slots[slot]!;
    const points = annotation.points.flatMap((point): ScreenPoint[] => {
      const [x, y] = toScreen(point.x, point.y);
      const inView =
        x >= region.x &&
        x <= region.x + region.width &&
        y >= region.y &&
        y <= region.y + region.height;
      return inView ? [{ key: point.key, x, y }] : [];
    });
    addPart(
      layout,
      layoutPart({
        annotation,
        lines: lines[index] ?? [],
        points,
        bubbleX,
        bubbleY,
        size,
        leading,
        edge: leading
          ? [region.x, bubbleY + size.height / 2]
          : [bubbleX + size.width / 2, region.y + region.height],
      }),
    );
  });

  return layout;
}
