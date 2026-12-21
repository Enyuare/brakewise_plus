import Svg, { ClipPath, Defs, G, Rect } from "react-native-svg";
import {
  TREAD_TIRE_ARTWORK,
  describeTreadTire,
  getTreadGrooveArtwork,
  type TreadPosition,
  type TreadReadings,
} from "@brakewise/shared";

interface TreadTopViewProps {
  /** Readings so far in 1/32 inch; each groove shows its status color once read. */
  readings: TreadReadings;
  /** Groove outlined as the one being measured; none when omitted. */
  highlightedPosition?: TreadPosition;
  passengerSide: boolean;
  width: number | string;
  height: number | string;
  /** Icon use (e.g. "Tap to Measure"): hidden from screen readers, the button says it. */
  decorative?: boolean;
}

const { body, groove, colors } = TREAD_TIRE_ARTWORK;

// Minimal top-down tire (shared artwork): dark body, three grooves that stay
// gray until measured, cut off along the bottom.
export function TreadTopView({
  readings,
  highlightedPosition,
  passengerSide,
  width,
  height,
  decorative = false,
}: TreadTopViewProps) {
  const grooves = getTreadGrooveArtwork({
    readings,
    passengerSide,
    highlightedPosition,
  });

  return (
    <Svg
      width={width}
      height={height}
      viewBox={TREAD_TIRE_ARTWORK.viewBox}
      preserveAspectRatio="xMidYMax meet"
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : "image"}
      accessibilityLabel={
        decorative
          ? undefined
          : describeTreadTire({ highlightedPosition, passengerSide })
      }
    >
      <Defs>
        <ClipPath id="treadTireClip">
          <Rect {...body} />
        </ClipPath>
      </Defs>

      <Rect {...body} fill={colors.body} />
      <G clipPath="url(#treadTireClip)">
        {grooves.map((item) => (
          <Rect
            key={item.position}
            x={item.x}
            y={groove.y}
            width={groove.width}
            height={groove.height}
            fill={item.fill}
          />
        ))}
      </G>
      {grooves
        .filter((item) => item.highlighted)
        .map((item) => (
          <Rect
            key={item.position}
            x={item.x - 3}
            y={groove.y + 3}
            width={groove.width + 6}
            height={groove.height}
            rx={4}
            fill="none"
            stroke={colors.highlight}
            strokeWidth={6}
          />
        ))}
    </Svg>
  );
}
