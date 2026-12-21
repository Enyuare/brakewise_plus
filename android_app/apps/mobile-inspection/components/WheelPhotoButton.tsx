import { View, Text, Pressable } from "react-native";
import { Image } from "expo-image";

import type { Photo } from "../db";
import type { PhotoStatus } from "../db/types";
import { getWheelDisplayResult } from "@brakewise/shared";
import { useCustomerConfig } from "../context/CustomerConfigContext";
import { PILL_BG } from "../constants/pillColors";
import { MAX_WHEEL_TILE_SIZE, type LayoutSize } from "../constants/layout";

const STATUS_COLORS: Record<PhotoStatus, string> = {
  uploading: "text-status-uploading",
  scored: "text-status-scored",
  failed: "text-status-failed",
  unavailable: "text-status-failed",
  retake: "text-yellow-500",
  unprocessable: "text-gray-400",
};

interface WheelPhotoButtonProps {
  name: string;
  photo: Photo;
  onPress: () => void;
  size?: LayoutSize;
  /** Card width/height in dp; defaults to the size's maximum. */
  tileSize?: number;
}

export function WheelPhotoButton({
  name,
  photo,
  onPress,
  size = "medium",
  tileSize = MAX_WHEEL_TILE_SIZE[size],
}: WheelPhotoButtonProps) {
  const customerConfig = useCustomerConfig();
  const photoStatus = photo.status as PhotoStatus;
  const display =
    photo.status === "scored"
      ? getWheelDisplayResult({
          mm: photo.classificationMm,
          confidence: photo.confidence,
          modelScore: photo.classification,
          classificationText: photo.classificationText,
          customer: customerConfig,
        })
      : null;

  const radiusClass =
    size === "small" ? "rounded-xl" : size === "large" ? "rounded-3xl" : "rounded-2xl";
  const labelSizeClass =
    size === "large" ? "text-lg mb-2 font-semibold" : "text-xs mb-1.5 font-semibold";

  return (
    <View className="items-center" style={{ width: tileSize }}>
      {/* Wheel name above the card, as on the web dashboard */}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        className={`${labelSizeClass} self-stretch text-center text-brand-text`}>{name}</Text>
      <Pressable
        onPress={onPress}
        style={{ width: tileSize, height: tileSize }}
        className={`${radiusClass} overflow-hidden border-4 border-white bg-white shadow-sm active:opacity-80`}
        accessibilityRole="button"
        accessibilityLabel={`View ${name} photo`}
      >
        {/* Photo thumbnail */}
        <Image
          source={{ uri: photo.localUri }}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover"
        />

        {/* Status pill over the bottom of the photo */}
        <View className="absolute bottom-1.5 left-1.5 right-1.5 items-center">
          {display ? (
            <View
              className={`max-w-full flex-row items-center rounded px-3 py-1 ${PILL_BG[display.pill.color]}`}
              accessible
              accessibilityLabel={
                display.roundedMmText
                  ? `${display.pill.label}, ${display.roundedMmText}`
                  : display.pill.label
              }
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                className={`${size === "large" ? "text-lg" : "text-sm"} shrink font-bold text-white ${display.roundedMmText ? "mr-1" : ""}`}
              >
                {display.pill.label}
              </Text>
              {display.roundedMmText ? (
                <Text
                  className={`${size === "large" ? "text-lg" : "text-sm"} shrink-0 font-bold text-white`}
                >
                  {display.roundedMmText}
                </Text>
              ) : null}
            </View>
          ) : (
            <Text
              className={`${size === "large" ? "text-base" : "text-xs"} overflow-hidden rounded bg-white px-2 py-1 font-bold ${STATUS_COLORS[photoStatus]}`}
            >
              {photo.status === "unprocessable"
                ? "Could not process"
                : photo.status.toUpperCase()}
            </Text>
          )}
        </View>
      </Pressable>
    </View>
  );
}
