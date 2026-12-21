import { ActivityIndicator, Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import type { CameraProvider } from "../../services/camera";
import {
  LONG_PRESS_CAPTURE_DELAY_MS,
  LONG_PRESS_CAPTURE_HINT,
} from "../../constants/camera";
import { WHEEL_LABELS } from "../../constants/wheels";

/** A button that moves the preview to another camera (note photos). */
export interface CameraSwitch {
  /** Name of the camera the button switches to. */
  label: string;
  onPress(): void;
}

/** Buttons that set the tool's light level (BrakeWise Plus). */
export interface LightControl {
  /** Levels to offer, in percent; 0 is shown as "Off". */
  levels: readonly number[];
  /** The level in use, in percent. */
  value: number;
  onChange(percent: number): void;
  /** Why the last level could not be set; null when it was. */
  error?: string | null;
}

interface CaptureCameraViewProps {
  /** Header text; defaults to the wheel's label. */
  title?: string;
  wheelLocation?: string;
  PreviewComponent: CameraProvider["PreviewComponent"];
  /** Open the built-in back camera even with a borescope attached. */
  previewBackCameraOnly?: boolean;
  providerName: string;
  topInset: number;
  bottomInset: number;
  usesLaserCapture: boolean;
  /** Replaces the touch-to-capture instruction (e.g. a tool button). */
  captureHint?: string;
  isPreviewLoading: boolean;
  isCapturing: boolean;
  laserRetakeReason?: string;
  cameraSwitch?: CameraSwitch;
  lightControl?: LightControl;
  onTouchCapture(): void;
  onPreviewReady(): void;
  onPreviewError(error: Error): void;
  onCancel(): void;
}

export function CaptureCameraView({
  title,
  wheelLocation,
  PreviewComponent,
  previewBackCameraOnly,
  providerName,
  topInset,
  bottomInset,
  usesLaserCapture,
  captureHint,
  isPreviewLoading,
  isCapturing,
  laserRetakeReason,
  cameraSwitch,
  lightControl,
  onTouchCapture,
  onPreviewReady,
  onPreviewError,
  onCancel,
}: CaptureCameraViewProps) {
  return (
    <>
      {!isPreviewLoading ? (
        <View
          className="z-10 border-b border-brand-border bg-brand-dark px-4 py-6"
          style={{ paddingTop: Math.max(topInset, 24) }}
        >
          <Text className="mb-2 text-center text-2xl font-semibold text-brand-light">
            {title ?? (WHEEL_LABELS[wheelLocation ?? ""] || wheelLocation)}
          </Text>
          <Text className="text-center text-lg font-medium text-brand-light-secondary">
            {laserRetakeReason
              ? "Retake required — no photo was uploaded"
              : usesLaserCapture
                ? "Press and release the tool button to capture"
                : (captureHint ?? LONG_PRESS_CAPTURE_HINT)}
          </Text>
          {laserRetakeReason ? (
            <>
              <Text className="mt-3 text-center text-base font-semibold text-status-failed">
                Reposition the tool until both laser dots are visible, then
                release the tool button again.
              </Text>
              <Text
                testID="laser-retake-reason"
                className="mt-2 text-center text-sm text-brand-light-secondary"
                numberOfLines={3}
              >
                {laserRetakeReason}
              </Text>
            </>
          ) : null}
        </View>
      ) : null}

      <Pressable
        className="flex-1"
        testID="camera-capture-surface"
        onLongPress={usesLaserCapture ? undefined : onTouchCapture}
        delayLongPress={LONG_PRESS_CAPTURE_DELAY_MS}
        disabled={
          usesLaserCapture ||
          isCapturing ||
          isPreviewLoading ||
          !!laserRetakeReason
        }
      >
        {PreviewComponent ? (
          <PreviewComponent
            onReady={onPreviewReady}
            onError={onPreviewError}
            backCameraOnly={previewBackCameraOnly}
          />
        ) : (
          <View className="flex-1 items-center justify-center bg-brand-dark">
            <Text className="text-brand-light-secondary">
              Preview not available
            </Text>
          </View>
        )}

        {isPreviewLoading || isCapturing ? (
          <View className="absolute inset-0 items-center justify-center bg-brand-dark">
            <ActivityIndicator size="large" color="#00AEEF" />
            <Text className="mt-4 text-lg text-white">
              {isCapturing
                ? "Capturing..."
                : `Starting ${providerName}...`}
            </Text>
          </View>
        ) : null}
      </Pressable>

      {!isPreviewLoading ? (
        <View
          className="border-t border-brand-border bg-brand-dark px-4"
          style={{ paddingBottom: bottomInset + 16, paddingTop: 16 }}
        >
          {lightControl ? (
            <View
              testID="light-control"
              className="mb-4 flex-row items-center justify-center"
              style={{ gap: 8 }}
            >
              <Ionicons name="bulb-outline" size={24} color="#00AEEF" />
              {lightControl.levels.map((level) => {
                const selected = level === lightControl.value;
                const label = level === 0 ? "Off" : `${level}%`;
                return (
                  <Pressable
                    key={level}
                    testID={`light-level-${level}`}
                    onPress={() => lightControl.onChange(level)}
                    disabled={isCapturing}
                    accessibilityRole="button"
                    accessibilityLabel={
                      level === 0 ? "Light off" : `Light ${level} percent`
                    }
                    accessibilityState={{ selected, disabled: isCapturing }}
                    className={`rounded-xl border px-4 py-3 active:opacity-80 ${selected ? "border-brand-primary bg-brand-primary" : "border-brand-border-dark bg-brand-dark-secondary"} ${isCapturing ? "opacity-50" : ""}`}
                  >
                    <Text
                      className={`text-lg font-medium ${selected ? "text-brand-dark" : "text-white"}`}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {lightControl?.error ? (
            <Text
              testID="light-error"
              className="-mt-2 mb-4 text-center text-sm text-brand-error"
            >
              {lightControl.error}
            </Text>
          ) : null}
          <View
            className="flex-row items-center justify-center"
            style={{ gap: 12 }}
          >
            {cameraSwitch ? (
              <Pressable
                onPress={cameraSwitch.onPress}
                disabled={isCapturing}
                accessibilityRole="button"
                accessibilityLabel={`Switch to ${cameraSwitch.label.toLowerCase()}`}
                accessibilityState={{ disabled: isCapturing }}
                className={`flex-row items-center rounded-xl border border-brand-primary bg-brand-dark-secondary px-5 py-4 active:opacity-80 ${isCapturing ? "opacity-50" : ""}`}
                style={{ gap: 8 }}
              >
                <Ionicons
                  name="camera-reverse-outline"
                  size={24}
                  color="#00AEEF"
                />
                <Text className="text-xl font-medium text-white">
                  {cameraSwitch.label}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={onCancel}
              className="rounded-xl border border-brand-border-dark bg-brand-dark-secondary px-10 py-4 active:opacity-80"
              disabled={isCapturing}
            >
              <Text
                className={`text-xl font-medium ${isCapturing ? "text-brand-light-secondary/50" : "text-white"}`}
              >
                Cancel
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </>
  );
}
