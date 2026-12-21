/**
 * UVC Camera View Component
 *
 * Native view component that displays the USB camera preview.
 * This wraps the native Android UvcCameraView.
 */

import {
  NativeSyntheticEvent,
  requireNativeComponent,
  Platform,
  View,
  Text,
  StyleSheet,
  ViewStyle,
} from "react-native";

// Props for the native component
type CameraReadyEvent = NativeSyntheticEvent<Record<string, never>>;
type CameraErrorEvent = NativeSyntheticEvent<{ message?: string }>;

interface NativeUvcCameraViewProps {
  deviceId?: number;
  style?: ViewStyle;
  onCameraReady?: (event: CameraReadyEvent) => void;
  onCameraError?: (event: CameraErrorEvent) => void;
}

// Get the native component (only available on Android)
const NativeUvcCameraView =
  Platform.OS === "android"
    ? requireNativeComponent<NativeUvcCameraViewProps>("UvcCameraView")
    : null;

// Props for the wrapper component
export interface UvcCameraViewProps {
  /**
   * The device ID of the USB camera to connect to.
   * If not provided or -1, will auto-connect to the first available camera.
   */
  deviceId?: number;

  /**
   * Style for the camera view container
   */
  style?: ViewStyle;

  /**
   * Called once the native preview is actively streaming.
   */
  onCameraReady?: () => void;

  /**
   * Called when the native preview reports an error.
   */
  onCameraError?: (message: string) => void;

  /**
   * Additional className for NativeWind styling
   */
  className?: string;
}

/**
 * Camera preview component for USB cameras.
 *
 * Usage:
 * ```tsx
 * <UvcCameraView style={{ flex: 1 }} />
 * ```
 *
 * Or with a specific device:
 * ```tsx
 * <UvcCameraView deviceId={device.deviceId} style={{ flex: 1 }} />
 * ```
 */
export function UvcCameraView({
  deviceId = -1,
  style,
  onCameraReady,
  onCameraError,
  className,
}: UvcCameraViewProps) {
  if (Platform.OS !== "android") {
    return (
      <View style={[styles.fallback, style]} className={className}>
        <Text style={styles.fallbackText}>
          USB Camera is only available on Android
        </Text>
      </View>
    );
  }

  if (!NativeUvcCameraView) {
    return (
      <View style={[styles.fallback, style]} className={className}>
        <Text style={styles.fallbackText}>Camera view not available</Text>
      </View>
    );
  }

  return (
    <NativeUvcCameraView
      deviceId={deviceId}
      onCameraReady={() => {
        onCameraReady?.();
      }}
      onCameraError={(event) => {
        onCameraError?.(event.nativeEvent.message ?? "Unknown camera error");
      }}
      style={StyleSheet.flatten([styles.camera, style])}
    />
  );
}

const styles = StyleSheet.create({
  camera: {
    flex: 1,
  },
  fallback: {
    flex: 1,
    backgroundColor: "#1E1E1E",
    justifyContent: "center",
    alignItems: "center",
  },
  fallbackText: {
    color: "#E0E0E0",
    fontSize: 16,
    textAlign: "center",
  },
});
