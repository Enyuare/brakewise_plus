import { useState } from "react";
import {
  Modal,
  Pressable,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import Svg, { Circle, G, Polyline } from "react-native-svg";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  BRAKE_RESULT_COLORS,
  BRAKE_RESULT_TAP_ZOOM,
  BRAKE_RESULT_UNZOOMED,
  BRAKE_RESULT_WIDTH,
  brakeResultLabels,
  buildBrakeAnnotations,
  clampBrakeResultView,
  describeBrakeAnnotations,
  estimateBrakeResultTextWidth,
  layoutBrakeResult,
  layoutBrakeResultViewer,
  parseBrakeComponentPoints,
  zoomBrakeResultView,
  type BrakeAnnotation,
  type BrakeResultBubble,
  type BrakeResultDetails,
  type BrakeResultLeader,
  type BrakeResultMarker,
  type BrakeResultReadings,
  type BrakeResultTextWidth,
  type BrakeResultView,
} from "@brakewise/shared";
import type { Photo } from "../db";
import { useCustomerConfig } from "../context/CustomerConfigContext";

// Readable without dominating large screens (iPad): titles top out near 19pt.
const MAX_WIDTH = 480;

interface ImageSize {
  width: number;
  height: number;
}

// Text in the result is part of a scaled drawing: it ignores the system font
// size (which would outgrow its bubble) and, as a last resort, shrinks rather
// than truncating.
const GRAPHIC_TEXT = {
  allowFontScaling: false,
  numberOfLines: 1,
  adjustsFontSizeToFit: true,
  minimumFontScale: 0.5,
} as const;

const MEASURE_FONT_SIZE = 100;

// Renders each bubble label once, off-screen, and reports its real width in
// em so the layout sizes bubbles from the device's actual font.
function LabelMeasurer({
  annotations,
  onMeasure,
}: {
  annotations: BrakeAnnotation[];
  onMeasure: (key: string, em: number) => void;
}) {
  return (
    <View
      pointerEvents="none"
      // Measurement only: hidden from screen readers
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: 100000,
        opacity: 0,
      }}
    >
      {brakeResultLabels(annotations).map(({ text, kind }) => (
        <Text
          key={`${kind}:${text}`}
          allowFontScaling={false}
          style={{
            alignSelf: "flex-start",
            fontSize: MEASURE_FONT_SIZE,
            fontWeight: "800",
            letterSpacing:
              kind === "pill" ? 0.02 * MEASURE_FONT_SIZE : undefined,
          }}
          onTextLayout={(event) => {
            const width = event.nativeEvent.lines[0]?.width;
            if (width) onMeasure(`${kind}:${text}`, width / MEASURE_FONT_SIZE);
          }}
        >
          {text}
        </Text>
      ))}
    </View>
  );
}

/** Per-pad readings stored with a scored photo; null when the scoring service sent no part locations. */
export function readingsFromPhoto(photo: Photo): BrakeResultReadings | null {
  if (!photo.componentCoordinates) return null;
  let coordinates;
  try {
    coordinates = parseBrakeComponentPoints(
      JSON.parse(photo.componentCoordinates)
    );
  } catch (error) {
    console.warn("[photo] Stored component coordinates are not JSON:", error);
    return null;
  }
  if (!coordinates) return null;
  return {
    inner: {
      mm: photo.innerClassificationMm,
      confidence: photo.innerConfidence,
      modelScore: photo.innerClassification,
      classificationText: photo.innerClassificationText,
      cutOff: photo.innerCutOff,
    },
    outer: {
      mm: photo.outerClassificationMm,
      confidence: photo.outerConfidence,
      modelScore: photo.outerClassification,
      classificationText: photo.outerClassificationText,
      cutOff: photo.outerCutOff,
    },
    coordinates,
  };
}

function Bubble({
  bubble,
  scale,
}: {
  bubble: BrakeResultBubble;
  scale: number;
}) {
  const { badge } = bubble;
  return (
    <>
      <View
        className="items-center"
        style={{
          position: "absolute",
          left: bubble.x * scale,
          top: bubble.y * scale,
          width: bubble.width * scale,
          height: bubble.height * scale,
          borderRadius: bubble.radius * scale,
          backgroundColor: bubble.fill,
          borderWidth: bubble.borderWidth * scale,
          borderColor: bubble.borderColor,
          paddingHorizontal: bubble.paddingX * scale,
          // Titles line up across bubbles, with or without a pill below
          paddingTop: bubble.paddingY * scale,
          gap: bubble.gap * scale,
        }}
      >
        <Text
          {...GRAPHIC_TEXT}
          style={{
            fontSize: bubble.title.fontSize * scale,
            lineHeight: bubble.title.fontSize * bubble.title.lineHeight * scale,
            fontWeight: "800",
            color: bubble.title.color,
          }}
        >
          {bubble.title.text}
        </Text>
        {badge ? (
          <View
            className="items-center justify-center"
            style={{
              alignSelf: "stretch",
              paddingHorizontal: badge.paddingX * scale,
              paddingTop: badge.paddingTop * scale,
              paddingBottom: badge.paddingBottom * scale,
              borderRadius: badge.radius * scale,
              backgroundColor: badge.background,
            }}
          >
            <Text
              {...GRAPHIC_TEXT}
              style={{
                fontSize: badge.fontSize * scale,
                lineHeight: badge.fontSize * badge.lineHeight * scale,
                fontWeight: "800",
                letterSpacing: badge.letterSpacing * badge.fontSize * scale,
                color: badge.textColor,
              }}
            >
              {badge.text}
            </Text>
          </View>
        ) : null}
      </View>
      {/* Rotated square whose borders continue the bubble outline */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: bubble.caret.x * scale,
          top: bubble.caret.y * scale,
          width: bubble.caret.size * scale,
          height: bubble.caret.size * scale,
          backgroundColor: bubble.fill,
          borderTopWidth: bubble.borderWidth * scale,
          ...(bubble.caret.side === "top"
            ? {
                borderLeftWidth: bubble.borderWidth * scale,
                borderTopLeftRadius: 3 * scale,
              }
            : {
                borderRightWidth: bubble.borderWidth * scale,
                borderTopRightRadius: 3 * scale,
              }),
          borderColor: bubble.borderColor,
          transform: [{ rotate: "45deg" }],
        }}
      />
    </>
  );
}

// Leaders, markers, bubbles and details from either layout (design units,
// drawn at `scale` points per unit). The photo is drawn by the caller.
function ResultGraphics({
  width,
  height,
  scale,
  markers,
  leaders,
  bubbles,
  details,
}: {
  width: number;
  height: number;
  scale: number;
  markers: BrakeResultMarker[];
  leaders: BrakeResultLeader[];
  bubbles: BrakeResultBubble[];
  details: BrakeResultDetails[];
}) {
  return (
    <>
      <Svg
        pointerEvents="none"
        width={width * scale}
        height={height * scale}
        viewBox={`0 0 ${width} ${height}`}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        {/* Every outline first, so leaders that meet stay joined on top */}
        {leaders.map((leader) =>
          leader.outline ? (
            <Polyline
              key={leader.key}
              points={leader.points.map((point) => point.join(",")).join(" ")}
              fill="none"
              stroke={leader.outline.color}
              strokeWidth={leader.strokeWidth + leader.outline.width * 2}
              strokeLinejoin="round"
            />
          ) : null
        )}
        {leaders.map((leader) => (
          <Polyline
            key={leader.key}
            points={leader.points.map((point) => point.join(",")).join(" ")}
            fill="none"
            stroke={leader.color}
            strokeWidth={leader.strokeWidth}
            strokeLinejoin="round"
          />
        ))}
        {markers.map((marker) => (
          <G key={marker.key}>
            {marker.outline ? (
              <>
                <Circle
                  cx={marker.cx}
                  cy={marker.cy}
                  r={marker.ringRadius}
                  fill="none"
                  stroke={marker.outline.color}
                  strokeWidth={marker.strokeWidth + marker.outline.width * 2}
                />
                <Circle
                  cx={marker.cx}
                  cy={marker.cy}
                  r={marker.dotRadius + marker.outline.width}
                  fill={marker.outline.color}
                />
              </>
            ) : null}
            <Circle
              cx={marker.cx}
              cy={marker.cy}
              r={marker.ringRadius}
              fill="none"
              stroke={marker.color}
              strokeWidth={marker.strokeWidth}
            />
            <Circle
              cx={marker.cx}
              cy={marker.cy}
              r={marker.dotRadius}
              fill={marker.color}
            />
          </G>
        ))}
      </Svg>

      {bubbles.map((bubble) => (
        <Bubble key={bubble.key} bubble={bubble} scale={scale} />
      ))}

      {/* Outlined leaders run on over their bubble, through the caret's
          border, so the line's outline joins the bubble's */}
      <Svg
        pointerEvents="none"
        width={width * scale}
        height={height * scale}
        viewBox={`0 0 ${width} ${height}`}
        style={{ position: "absolute", left: 0, top: 0 }}
      >
        {leaders.map((leader) =>
          leader.outline ? (
            <Polyline
              key={leader.key}
              points={leader.points
                .slice(-2)
                .map((point) => point.join(","))
                .join(" ")}
              fill="none"
              stroke={leader.color}
              strokeWidth={leader.strokeWidth}
            />
          ) : null
        )}
      </Svg>

      {details.map((detail) => (
        <View
          key={detail.key}
          pointerEvents="none"
          style={{
            position: "absolute",
            left: detail.x * scale,
            top: detail.y * scale,
            width: detail.width * scale,
          }}
        >
          {detail.lines.map((line) => (
            <Text
              key={line.text}
              allowFontScaling={false}
              style={{
                fontSize: line.fontSize * scale,
                lineHeight: line.fontSize * line.lineHeight * scale,
                fontWeight: line.bold ? "800" : "400",
                color: line.color,
              }}
            >
              {line.text}
            </Text>
          ))}
        </View>
      ))}
    </>
  );
}

// Full-screen view of the result: the photo fills the screen above the
// bubbles and can be pinched, dragged and double-tapped to zoom; the bubbles
// keep the inline result's size and stay pinned to the bottom.
function BrakeResultViewer({
  uri,
  imageSize,
  annotations,
  textWidth,
  unitSize,
  note,
  onClose,
}: {
  uri: string;
  imageSize: ImageSize;
  annotations: BrakeAnnotation[];
  textWidth: BrakeResultTextWidth;
  unitSize: number; // points per design unit, matching the inline result
  note?: string;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const [view, setView] = useState<BrakeResultView>(BRAKE_RESULT_UNZOOMED);

  const layout = layoutBrakeResultViewer({
    width: screen.width / unitSize,
    height: (screen.height - insets.top - insets.bottom) / unitSize,
    imageWidth: imageSize.width,
    imageHeight: imageSize.height,
    annotations,
    view,
    textWidth,
  });
  const { region, content } = layout;
  // Gesture positions arrive in points relative to the screen area
  const inRegion = (x: number, y: number): [number, number] => [
    x / unitSize - region.x,
    y / unitSize - region.y,
  ];

  // Gesture callbacks run on the JS thread: the whole layout (markers and
  // leaders included) is recomputed from `view` as the photo moves.
  // Each update applies the change since the previous one to the current view
  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onChange((event) => {
      const [x, y] = inRegion(event.focalX, event.focalY);
      setView((current) =>
        zoomBrakeResultView(
          current,
          current.scale * event.scaleChange,
          x,
          y,
          region.width,
          region.height,
          content
        )
      );
    });
  const pan = Gesture.Pan()
    .runOnJS(true)
    .maxPointers(1)
    .onChange((event) => {
      setView((current) =>
        clampBrakeResultView(
          {
            scale: current.scale,
            x: current.x + event.changeX / unitSize,
            y: current.y + event.changeY / unitSize,
          },
          region.width,
          region.height,
          content
        )
      );
    });
  const doubleTap = Gesture.Tap()
    .runOnJS(true)
    .numberOfTaps(2)
    .onEnd((event) => {
      const [x, y] = inRegion(event.x, event.y);
      setView(
        view.scale > 1
          ? BRAKE_RESULT_UNZOOMED
          : zoomBrakeResultView(
              BRAKE_RESULT_UNZOOMED,
              BRAKE_RESULT_TAP_ZOOM,
              x,
              y,
              region.width,
              region.height,
              content
            )
      );
    });

  return (
    <GestureHandlerRootView
      style={{
        flex: 1,
        backgroundColor: BRAKE_RESULT_COLORS.surface,
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
      }}
    >
      <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
        <View
          className="flex-1"
          accessible
          accessibilityRole="image"
          accessibilityLabel={withNote(
            describeBrakeAnnotations(annotations),
            note,
          )}
          accessibilityHint="Pinch or double tap to zoom the photo"
        >
          <View
            className="absolute overflow-hidden"
            style={{
              left: region.x * unitSize,
              top: region.y * unitSize,
              width: region.width * unitSize,
              height: region.height * unitSize,
            }}
          >
            <Image
              source={{ uri }}
              contentFit="fill"
              style={{
                position: "absolute",
                left: (layout.photo.x - region.x) * unitSize,
                top: (layout.photo.y - region.y) * unitSize,
                width: layout.photo.width * unitSize,
                height: layout.photo.height * unitSize,
              }}
            />
          </View>
          <ResultGraphics
            width={layout.width}
            height={layout.height}
            scale={unitSize}
            markers={layout.markers}
            leaders={layout.leaders}
            bubbles={layout.bubbles}
            details={layout.details}
          />
        </View>
      </GestureDetector>
      <Pressable
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close"
        className="absolute right-3 rounded-full bg-black/60 px-4 py-2"
        style={{ top: insets.top + 12 }}
      >
        <Text className="text-base font-semibold text-white">Close</Text>
      </Pressable>
      {note ? (
        // Below the Close / Reset buttons so it fits between them on phones
        <View
          pointerEvents="none"
          className="absolute left-0 right-0 items-center"
          style={{ top: insets.top + 60 }}
        >
          <Text className="rounded-full bg-black/60 px-3 py-1 text-xs text-white">
            {note}
          </Text>
        </View>
      ) : null}
      {view.scale > 1 ? (
        <Pressable
          onPress={() => setView(BRAKE_RESULT_UNZOOMED)}
          accessibilityRole="button"
          accessibilityLabel="Reset zoom"
          className="absolute left-3 rounded-full bg-black/60 px-4 py-2"
          style={{ top: insets.top + 12 }}
        >
          <Text className="text-base font-semibold text-white">Reset</Text>
        </Pressable>
      ) : null}
    </GestureHandlerRootView>
  );
}

function withNote(label: string, note: string | undefined): string {
  return note ? `${label}. ${note}` : label;
}

// Mobile renderer for layoutBrakeResult: the original photo with part
// markers, and the result bubbles pinned below the photo's bottom edge. It
// has no background of its own; place it on BRAKE_RESULT_COLORS.surface.
// Tapping it opens the full-screen viewer.
// The web dashboard draws the same layouts from @brakewise/shared.
export function BrakeInspectionResult({
  uri,
  readings,
  note,
}: {
  uri: string; // original (unannotated) photo the coordinates refer to
  readings: BrakeResultReadings;
  // Caption under the result and in the viewer, e.g. BRAKE_RESULT_REANALYZED_NOTE
  note?: string;
}) {
  const customer = useCustomerConfig();
  const [containerWidth, setContainerWidth] = useState(0);
  const [imageSize, setImageSize] = useState<ImageSize | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [labelWidths, setLabelWidths] = useState<Record<string, number>>({});

  const annotations = buildBrakeAnnotations(readings, customer);
  const textWidth: BrakeResultTextWidth = (text, kind) =>
    labelWidths[`${kind}:${text}`] ?? estimateBrakeResultTextWidth(text, kind);
  const scale = containerWidth / BRAKE_RESULT_WIDTH;
  const layout = imageSize
    ? layoutBrakeResult({
        imageWidth: imageSize.width,
        imageHeight: imageSize.height,
        annotations,
        textWidth,
      })
    : null;
  const frameSize = BRAKE_RESULT_WIDTH * scale;

  return (
    <>
      <Pressable
        // Opens once the photo has loaded and the result is laid out
        onPress={() => setViewerOpen(Boolean(layout))}
        className="w-full self-center"
        style={{
          maxWidth: MAX_WIDTH,
          height: layout ? layout.height * scale : frameSize,
        }}
        onLayout={(event) => setContainerWidth(event.nativeEvent.layout.width)}
        accessibilityRole="imagebutton"
        accessibilityLabel={withNote(describeBrakeAnnotations(annotations), note)}
        accessibilityHint="Opens the photo full screen"
      >
        {containerWidth > 0 ? (
          <View
            className="absolute overflow-hidden rounded-2xl"
            style={{
              left: (layout?.frame.x ?? 0) * scale,
              top: (layout?.frame.y ?? 0) * scale,
              width: frameSize,
              height: frameSize,
              backgroundColor: layout?.frameBackground ?? "#2A2626",
            }}
          >
            <Image
              source={{ uri }}
              contentFit="fill"
              onLoad={(event) =>
                setImageSize({
                  width: event.source.width,
                  height: event.source.height,
                })
              }
              style={
                layout
                  ? {
                      position: "absolute",
                      left: (layout.photo.x - layout.frame.x) * scale,
                      top: (layout.photo.y - layout.frame.y) * scale,
                      width: layout.photo.width * scale,
                      height: layout.photo.height * scale,
                    }
                  : { width: frameSize, height: frameSize, opacity: 0 }
              }
            />
          </View>
        ) : null}

        <LabelMeasurer
          annotations={annotations}
          onMeasure={(key, em) =>
            setLabelWidths((current) =>
              current[key] === em ? current : { ...current, [key]: em }
            )
          }
        />

        {layout && scale > 0 ? (
          <ResultGraphics
            width={layout.width}
            height={layout.height}
            scale={scale}
            markers={layout.markers}
            leaders={layout.leaders}
            bubbles={layout.bubbles}
            details={layout.details}
          />
        ) : null}
      </Pressable>

      {note ? (
        <Text className="mt-2 text-center text-xs text-brand-text-secondary">
          {note}
        </Text>
      ) : null}

      {imageSize ? (
        <Modal
          visible={viewerOpen}
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => setViewerOpen(false)}
        >
          <BrakeResultViewer
            uri={uri}
            imageSize={imageSize}
            annotations={annotations}
            textWidth={textWidth}
            unitSize={scale}
            note={note}
            onClose={() => setViewerOpen(false)}
          />
        </Modal>
      ) : null}
    </>
  );
}
