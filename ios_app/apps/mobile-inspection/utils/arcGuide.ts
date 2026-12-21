import type { TireField } from "../services/vehicleScan";
import type { CropMargin } from "./scanCrop";

/**
 * The close-up guide: a band around the top of a circle (centred below it),
 * ARC_SWEEP_DEGREES[field] around, its inner edge 1 - ARC_THICKNESS of its
 * outer radius. The tech turns the device so the value reads right side up
 * and lines its lettering up along the band. The photo is the band's
 * bounding box plus ARC_CROP_MARGIN on each side, and the server straightens
 * the band before reading it. These must match "arc_sweep", "arc_thickness"
 * and "arc_margin" in brake-inspection's config/tire_ocr.json.
 */
export const ARC_SWEEP_DEGREES: Record<TireField, number> = {
  brand: 90,
  model: 60,
  size: 50,
  loadSpeed: 30,
  dateCode: 50,
};
export const ARC_THICKNESS = 0.2;
export const ARC_CROP_MARGIN: CropMargin = { x: 0.05, y: 0.1 };

const halfSweep = (degrees: number) => (degrees * Math.PI) / 360;

/** The band's bounding box, width over height, for a `degrees` sweep. */
export function arcAspectRatio(degrees: number): number {
  const half = halfSweep(degrees);
  return (2 * Math.sin(half)) / (1 - (1 - ARC_THICKNESS) * Math.cos(half));
}

/**
 * The band's outline as an SVG path in a `width`-wide box (its height is
 * width / arcAspectRatio(degrees)), every edge moved `inset` into the band so
 * a round-joined stroke twice that wide stays inside it.
 */
export function arcGuidePath(width: number, degrees: number, inset = 0): string {
  const half = halfSweep(degrees);
  const radius = width / (2 * Math.sin(half));
  const outer = radius - inset;
  const inner = radius * (1 - ARC_THICKNESS) + inset;
  // A point `r` from the centre on the end edge moved `inset` inwards.
  const point = (r: number, side: -1 | 1) => {
    const angle = half - Math.asin(inset / r);
    return `${width / 2 + side * r * Math.sin(angle)} ${radius - r * Math.cos(angle)}`;
  };
  return [
    `M ${point(outer, -1)}`,
    `A ${outer} ${outer} 0 0 1 ${point(outer, 1)}`,
    `L ${point(inner, 1)}`,
    `A ${inner} ${inner} 0 0 0 ${point(inner, -1)}`,
    "Z",
  ].join(" ");
}
