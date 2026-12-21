import {
  convertMmToThirtySeconds,
  convertThirtySecondsToMm,
  type TreadPosition,
  type TreadReadings,
} from "@brakewise/shared";

/** One tire's groove depths in mm, as stored; null where not measured. */
export type TreadDepthsMm = Record<TreadPosition, number | null>;

/**
 * How tread depth is picked and shown on the tread screen. Stored and synced
 * values are always mm, so a different scale changes only this screen.
 */
export interface TreadDepthScale {
  /** Values offered on the picker wheel, shallowest first. */
  values: readonly number[];
  /** Written after a value, e.g. '/32"' in '7/32"'. */
  unitSuffix: string;
  /** The unit in help text, e.g. "32nds of an inch". */
  unitName: string;
  /** The unit as a screen reader says it, e.g. "thirty-seconds of an inch". */
  spokenUnit: string;
  toMm(value: number): number;
  fromMm(mm: number): number;
}

/** Whole 32nds of an inch, 0 to 32 (1 inch), as tread gauges read. */
export const THIRTY_SECONDS_SCALE: TreadDepthScale = {
  values: Array.from({ length: 33 }, (_, index) => index),
  unitSuffix: '/32"',
  unitName: "32nds of an inch",
  spokenUnit: "thirty-seconds of an inch",
  toMm: convertThirtySecondsToMm,
  fromMm: convertMmToThirtySeconds,
};

/** The scale the tread screen uses. US and Canadian shops both measure in 32nds. */
export const TREAD_DEPTH_SCALE = THIRTY_SECONDS_SCALE;

/** The scale value closest to a stored depth, e.g. 3.97 mm → 5 (32nds). */
export function treadMmToScaleValue(mm: number): number {
  const value = TREAD_DEPTH_SCALE.fromMm(mm);
  return TREAD_DEPTH_SCALE.values.reduce((closest, candidate) =>
    Math.abs(candidate - value) < Math.abs(closest - value) ? candidate : closest,
  );
}

/** A stored depth as shown on screen, e.g. '5/32"'; empty when not measured. */
export function formatTreadDepth(mm: number | null): string {
  return mm != null
    ? `${treadMmToScaleValue(mm)}${TREAD_DEPTH_SCALE.unitSuffix}`
    : "";
}

/** Stored depths as the tire graphic and ratings read them: whole 32nds. */
export function treadReadingsFromMm(
  depthsMm: Partial<TreadDepthsMm> | null | undefined,
): TreadReadings {
  const toThirtySeconds = (mm: number | null | undefined) =>
    mm != null ? convertMmToThirtySeconds(mm) : null;
  return {
    outer: toThirtySeconds(depthsMm?.outer),
    center: toThirtySeconds(depthsMm?.center),
    inner: toThirtySeconds(depthsMm?.inner),
  };
}
