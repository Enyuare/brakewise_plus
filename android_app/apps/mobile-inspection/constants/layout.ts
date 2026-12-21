export type LayoutSize = "small" | "medium" | "large";

/** Largest wheel card (photo/tread tile) per layout size, in dp. */
export const MAX_WHEEL_TILE_SIZE: Record<LayoutSize, number> = {
  small: 96,
  medium: 140,
  large: 220,
};

export function getLayoutSize(windowHeight: number): LayoutSize {
  // TC21 (Android 10, 5" HD) reports 592dp usable; TC22 (Android 13, 6" FHD+) reports 672dp usable.
  // iPad Mini is typically >1000dp.
  return windowHeight < 650 ? "small" : windowHeight > 1000 ? "large" : "medium";
}

/** Horizontal gap between fields in a section, and between grid columns. */
export const FIELD_GAP = 12;

/**
 * A field exactly half its section's width (two per row; an odd last field
 * stays half width). Gutters come from padding so halves are exact.
 */
export const HALF_FIELD_STYLE = {
  width: "50%",
  paddingHorizontal: FIELD_GAP / 2,
} as const;

/** The wrapping row of a section's half-width fields. */
export const FIELD_ROW_STYLE = {
  marginHorizontal: -FIELD_GAP / 2,
  rowGap: FIELD_GAP,
} as const;
