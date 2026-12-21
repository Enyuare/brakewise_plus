import { Pressable, Text, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import {
  TREAD_TIRE_ARTWORK,
  type TreadDepthMinimumClassification,
  type TreadReadings,
} from "@brakewise/shared";

import { MAX_WHEEL_TILE_SIZE, type LayoutSize } from "../constants/layout";
import { PILL_BG } from "../constants/pillColors";
import { TreadTopView } from "./TreadTopView";

export type WheelButtonVariant = "brake" | "tread";

interface WheelButtonProps {
  name: string;
  onPress: () => void;
  size?: LayoutSize;
  variant?: WheelButtonVariant;
  accessibilityLabel?: string;
  disabled?: boolean;
  treadResult?: TreadDepthMinimumClassification;
  /** Each groove's reading (1/32 inch), colored on the tire graphic. */
  treadReadings?: TreadReadings;
  passengerSide?: boolean;
  /** Card width/height in dp; defaults to the size's maximum. */
  tileSize?: number;
}

// "Tap to Scan" icon: a spoked wheel in side profile, in the same flat tones
// as the tire graphic. Tire, light rim lip, five spokes over the rotor, a
// BrakeWise-blue caliper behind them, and the hub.
const RIM_LIGHT = "#8A939C";
const CALIPER_BLUE = "#00AEEF";
const RIM_LIP_RADIUS = 41;
const ROTOR_RADIUS = 36;
const SPOKE_ANGLES = [-90, -18, 54, 126, 198];

function polar(radius: number, degrees: number) {
  const radians = (degrees * Math.PI) / 180;
  return { x: 60 + radius * Math.cos(radians), y: 60 + radius * Math.sin(radians) };
}

// Ring segment between two radii and two angles (degrees, clockwise from +x)
function sector(inner: number, outer: number, from: number, to: number) {
  const a = polar(outer, from);
  const b = polar(outer, to);
  const c = polar(inner, to);
  const d = polar(inner, from);
  return `M${a.x} ${a.y} A${outer} ${outer} 0 0 1 ${b.x} ${b.y} L${c.x} ${c.y} A${inner} ${inner} 0 0 0 ${d.x} ${d.y} Z`;
}

function BrakeIcon({ iconSize }: { iconSize: number }) {
  const { colors } = TREAD_TIRE_ARTWORK;
  return (
    <View style={{ width: iconSize, height: iconSize }} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 120 120">
        <Circle cx={60} cy={60} r={56} fill={colors.body} />
        <Circle cx={60} cy={60} r={RIM_LIP_RADIUS} fill={RIM_LIGHT} />
        <Circle cx={60} cy={60} r={ROTOR_RADIUS} fill={colors.groove} />
        <Path
          d={sector(ROTOR_RADIUS - 12, ROTOR_RADIUS, -38, 38)}
          fill={CALIPER_BLUE}
          stroke={CALIPER_BLUE}
          strokeWidth={4}
          strokeLinejoin="round"
        />
        {SPOKE_ANGLES.map((angle) => {
          const from = polar(10, angle);
          const to = polar(ROTOR_RADIUS, angle);
          return (
            <Line
              key={angle}
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              stroke={RIM_LIGHT}
              strokeWidth={11}
              strokeLinecap="round"
            />
          );
        })}
        <Circle cx={60} cy={60} r={13} fill={RIM_LIGHT} />
        <Circle cx={60} cy={60} r={4.5} fill={colors.body} />
      </Svg>
    </View>
  );
}

// The tread tile's tire, the same minimal tire as the tread screen. It is the
// same size measured or not: unmeasured, every groove is gray and the tire is
// decoration under "Tap to Measure"; measured, each groove shows its color.
function TreadIcon({
  iconSize,
  passengerSide,
  readings,
}: {
  iconSize: number;
  passengerSide: boolean;
  readings?: TreadReadings;
}) {
  return (
    <View
      style={{ width: iconSize * TREAD_TIRE_ARTWORK.aspectRatio, height: iconSize }}
      pointerEvents="none"
      testID="tread-tile-tire"
    >
      <TreadTopView
        readings={readings ?? {}}
        passengerSide={passengerSide}
        width="100%"
        height="100%"
        decorative={readings == null}
      />
    </View>
  );
}

/** Card border on each side, in dp. */
const TILE_BORDER = 4;
/** Average width of a bold glyph, in em; errs wide so the estimate is safe. */
const BOLD_GLYPH_EM = 0.62;
/** Below this a single line is too small to read, so the caption wraps. */
const MIN_ONE_LINE_FONT = 10;

/**
 * Sizes the "Tap to …" caption so it always fits inside the fixed-size card:
 * one line when it fits at a readable size, otherwise two lines, and the icon
 * gives up height for the text. Computed rather than left to
 * `adjustsFontSizeToFit`, which does not shrink reliably on Android.
 */
export function captionLayout(text: string, tileSize: number, size: LayoutSize) {
  const baseFont = size === "large" ? 18 : size === "small" ? 11 : 14;
  const gap = size === "large" ? 8 : size === "small" ? 2 : 4;
  const inner = tileSize - 2 * TILE_BORDER;
  const textWidth = inner - 4;
  const widthFont = (chars: number) => textWidth / (BOLD_GLYPH_EM * chars);

  const oneLineFont = Math.min(baseFont, widthFont(text.length));
  const lines = oneLineFont >= Math.min(baseFont, MIN_ONE_LINE_FONT) ? 1 : 2;
  const longestWord = Math.max(...text.split(" ").map((word) => word.length));
  const fontSize = Math.floor(
    lines === 1
      ? oneLineFont
      : Math.min(baseFont, widthFont(Math.max(longestWord, text.length / 2))),
  );
  const lineHeight = Math.ceil(fontSize * 1.2);
  const iconSize = Math.max(
    0,
    Math.min(
      Math.round(tileSize * 0.58),
      Math.floor(inner - gap - lines * lineHeight),
    ),
  );
  return { text, lines, fontSize, lineHeight, gap, iconSize };
}

export function WheelButton({
  name,
  onPress,
  size = "medium",
  variant = "brake",
  accessibilityLabel,
  disabled = false,
  treadResult,
  treadReadings = {},
  passengerSide = false,
  tileSize = MAX_WHEEL_TILE_SIZE[size],
}: WheelButtonProps) {
  // Icon plus its "Tap to …" caption must fit inside the card.
  const caption = captionLayout(
    variant === "tread" ? "Tap to Measure" : "Tap to Scan",
    tileSize,
    size,
  );
  const isTread = variant === "tread";
  // A measured tread tile swaps the caption for one "Minimum Tread: …" line,
  // so the tire is sized to fit under either; it never changes size when a
  // tire is measured.
  const minimumTreadLineHeight = size === "large" ? 24 : 16;
  const iconSize = isTread
    ? Math.min(
        caption.iconSize,
        Math.floor(tileSize - 2 * TILE_BORDER - caption.gap - minimumTreadLineHeight),
      )
    : caption.iconSize;
  const tileRadiusClass =
    size === "small" ? "rounded-xl" : size === "large" ? "rounded-3xl" : "rounded-2xl";
  const labelSizeClass =
    size === "large"
      ? "text-lg mb-2 font-semibold"
      : "text-xs mb-1.5 font-semibold";
  const minimumPosition = treadResult
    ? treadResult.position[0].toUpperCase() + treadResult.position.slice(1)
    : null;

  return (
    <View className="items-center" style={{ width: tileSize }}>
      {/* Wheel name above the card, as on the web dashboard */}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        className={`${labelSizeClass} self-stretch text-center text-brand-text`}>
        {name}
      </Text>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        style={{ width: tileSize, height: tileSize }}
        className={`${tileRadiusClass} items-center justify-center overflow-hidden border-4 border-white bg-white shadow-sm active:opacity-80`}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        accessibilityLabel={
          accessibilityLabel ??
          (isTread
            ? treadResult
              ? `${name} minimum tread, ${minimumPosition}, ${treadResult.thirtySeconds} thirty-seconds of an inch, ${treadResult.rating}. Measure again`
              : `Measure ${name} tread depth`
            : `Capture ${name} photo`)
        }
      >
        {/* Caption on top, icon along the bottom (as on the web dashboard).
            The tire sits flush on the bottom edge, cut off like its artwork. */}
        <View className="h-full w-full items-center">
          {isTread && treadResult ? (
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.65}
              maxFontSizeMultiplier={1}
              className={`${size === "large" ? "text-lg leading-6" : "text-xs leading-4"} w-full shrink-0 text-center font-semibold text-brand-text-secondary`}
              style={{ marginTop: caption.gap }}
            >
              Minimum Tread: {minimumPosition}
            </Text>
          ) : (
            <Text
              numberOfLines={caption.lines}
              // The card has a fixed size, so the caption ignores the system
              // font scale; the computed size already fits the card.
              maxFontSizeMultiplier={1}
              className="w-full text-center font-bold text-brand-text"
              style={{
                marginTop: caption.gap,
                fontSize: caption.fontSize,
                lineHeight: caption.lineHeight,
                includeFontPadding: false,
              }}
            >
              {caption.text}
            </Text>
          )}
          <View
            className="min-h-0 w-full flex-1 items-center justify-end"
            style={{ paddingBottom: isTread ? 0 : caption.gap }}
          >
            {isTread ? (
              <TreadIcon
                iconSize={iconSize}
                passengerSide={passengerSide}
                readings={treadResult ? treadReadings : undefined}
              />
            ) : (
              <BrakeIcon iconSize={iconSize} />
            )}
          </View>
        </View>
        {/* Status pill over the bottom of the tire, like the brake pill over
            a photo (WheelPhotoButton) */}
        {isTread && treadResult ? (
          <View
            className="absolute bottom-1.5 left-1.5 right-1.5 items-center"
            testID="tread-tile-status"
          >
            <View
              className={`max-w-full flex-row items-start justify-center rounded pb-px pt-1 ${size === "large" ? "px-3" : "px-2"} ${PILL_BG[treadResult.color]}`}
              accessible
              accessibilityLabel={`${treadResult.rating}, ${treadResult.thirtySeconds} thirty-seconds of an inch`}
            >
              {/* The status shrinks to one line, the depth keeps its size */}
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                className={`${size === "large" ? "text-lg leading-6" : "text-sm leading-5"} mr-1 shrink font-bold text-white`}
              >
                {treadResult.rating}
              </Text>
              <Text
                className={`${size === "large" ? "text-lg leading-6" : "text-sm leading-5"} shrink-0 font-bold text-white`}
              >
                {treadResult.thirtySeconds}
              </Text>
              <Text
                className={`${size === "large" ? "text-xs leading-4" : "text-[9px] leading-3"} ml-px shrink-0 font-bold text-white`}
              >
                /32&quot;
              </Text>
            </View>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}
