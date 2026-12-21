/**
 * Internal Device Camera Provider
 *
 * Provider implementation using react-native-vision-camera (v5).
 * Supports internal cameras and external UVC cameras on iPadOS 17+.
 */

import { forwardRef, useImperativeHandle, useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, Platform, type ViewStyle } from "react-native";
import {
  Camera,
  VisionCamera,
  useCameraDevice,
  useCameraDevices,
  useCameraPermission,
  useOrientation,
  usePhotoOutput,
  type CameraDeviceFactory,
  type CameraOrientation,
  type CameraPhotoOutput,
} from "react-native-vision-camera";
import { File, Directory, Paths } from "expo-file-system";
import type {
  CameraProvider,
  PreviewProps,
  PhotoResult,
  ProviderStatus,
  CameraPreviewRef,
} from "./types";
import {
  selectPreferredExternalDevice,
  selectPreferredResolution,
} from "../../utils/cameraFormat";

// Module-level photo output of the mounted preview, used by takePhoto calls
let activePhotoOutput: CameraPhotoOutput | null = null;

// Created on first use and kept: it tracks plugged-in cameras itself
let deviceFactory: Promise<CameraDeviceFactory> | null = null;

/** Whether Vision Camera sees an external camera (a borescope on iPadOS 17+). */
export async function hasExternalCamera(): Promise<boolean> {
  deviceFactory ??= VisionCamera.createDeviceFactory().catch((error: unknown) => {
    deviceFactory = null; // try again next time
    throw error;
  });
  const factory = await deviceFactory;
  return factory.cameraDevices.some((device) => device.position === "external");
}

// The borescope doesn't turn with the iPad, so its output is locked to "left"
// (AVFoundation .landscapeRight): the sensor-native, unrotated frame — the same
// raw frame Android saves.
const BORESCOPE_ORIENTATION: CameraOrientation = "left";

const ORIENTATION_DEGREES: Record<CameraOrientation, number> = {
  up: 0,
  right: 90,
  down: 180,
  left: 270,
};

/**
 * Clockwise degrees that undo the preview layer's rotation. VisionCamera
 * always drives the iOS preview from the interface orientation (it ignores
 * outputOrientation), so rotating the iPad would otherwise turn the borescope
 * image on screen.
 */
function borescopePreviewRotation(interfaceOrientation: CameraOrientation): number {
  return (
    (ORIENTATION_DEGREES[BORESCOPE_ORIENTATION] -
      ORIENTATION_DEGREES[interfaceOrientation] +
      360) %
    360
  );
}

// Photos directory in document storage
const photosDir = new Directory(Paths.document, "photos");

/**
 * Save photo to app's document directory
 * Returns the file:// URI that can be used by expo-image
 */
async function savePhoto(tempPath: string): Promise<string> {
  // Ensure photos directory exists
  if (!photosDir.exists) {
    photosDir.create();
  }

  // Generate unique filename
  const filename = `brake_${Date.now()}.jpg`;

  // Vision Camera path usually doesn't have file:// prefix on iOS
  const sourceUri = tempPath.startsWith("/") ? `file://${tempPath}` : tempPath;

  // Move the temporary capture into the photos directory
  const sourceFile = new File(sourceUri);
  const destFile = new File(photosDir, filename);

  await sourceFile.move(destFile);

  return destFile.uri;
}

/**
 * Capture a photo from the given output and persist it to document storage.
 */
async function capturePhoto(
  photoOutput: CameraPhotoOutput,
  enableShutterSound: boolean,
): Promise<PhotoResult> {
  const photo = await photoOutput.capturePhoto(
    { flashMode: "off", enableShutterSound },
    {},
  );

  try {
    const tempPath = await photo.saveToTemporaryFileAsync();
    const savedUri = await savePhoto(tempPath);

    return {
      uri: savedUri,
      width: photo.width,
      height: photo.height,
      timestamp: Date.now(),
    };
  } finally {
    photo.dispose();
  }
}

/**
 * Internal device camera preview component.
 */
const VisionPreview = forwardRef<CameraPreviewRef, PreviewProps>(
  function VisionPreview({ style, onError, onReady, backCameraOnly }, ref) {
    const { hasPermission, requestPermission } = useCameraPermission();

    // Prefer an external borescope (UVC on iPadOS 17+), fallback to 'back'
    // (note photos ask for the back camera outright)
    const devices = useCameraDevices();
    const externalDevice = useMemo(
      () =>
        backCameraOnly
          ? undefined
          : selectPreferredExternalDevice(
              devices.filter((candidate) => candidate.position === "external"),
            ),
      [devices, backCameraOnly],
    );
    const backDevice = useCameraDevice("back");
    const device = externalDevice || backDevice;
    const isExternal = !!externalDevice;

    // Open the borescope in the same mode Android picks (side camera on
    // Oasis/Vividia, 1280x720 on the BrakeWise Pro). The built-in camera keeps
    // VisionCamera's default photo resolution.
    const targetResolution = useMemo(
      () =>
        externalDevice
          ? selectPreferredResolution(externalDevice.getSupportedResolutions("photo"))
          : undefined,
      [externalDevice],
    );

    // JPEG explicitly: v5 defaults to HEIC, which external UVC cameras may not
    // support (uncatchable AVFoundation exception), and uploads are image/jpeg.
    const photoOutput = usePhotoOutput({ containerFormat: "jpeg", targetResolution });

    // Store photo output at module level for takePhoto access
    useEffect(() => {
      activePhotoOutput = photoOutput;
      return () => {
        activePhotoOutput = null;
      };
    }, [photoOutput]);

    useEffect(() => {
      if (isExternal) {
        photoOutput.outputOrientation = BORESCOPE_ORIENTATION;
      }
    }, [photoOutput, isExternal]);

    const interfaceOrientation = useOrientation(isExternal ? "interface" : undefined);
    const [containerSize, setContainerSize] = useState<{ width: number; height: number }>();
    const previewRotation =
      isExternal && interfaceOrientation
        ? borescopePreviewRotation(interfaceOrientation)
        : 0;

    useEffect(() => {
      if (!hasPermission) {
        requestPermission().catch((error) => {
          console.error("[visionProvider] Permission request failed:", error);
        });
      }
    }, [hasPermission, requestPermission]);

    useImperativeHandle(ref, () => ({
      takePhoto: () => capturePhoto(photoOutput, true),
    }), [photoOutput]);

    if (!hasPermission) {
      return (
        <View style={[styles.fallback, style]}>
          <Text style={styles.fallbackText}>Camera permission required</Text>
        </View>
      );
    }

    if (!device) {
      return (
        <View style={[styles.fallback, style]}>
          <Text style={styles.fallbackText}>No camera device found</Text>
        </View>
      );
    }

    // Borescope preview only: undo the layer's rotation, and un-mirror it —
    // iPadOS auto-mirrors external cameras on screen like a front camera, but
    // not in the captured photo. (mirrorMode isn't used: it also hits photos.)
    // The mirror must come last, in screen space (first in the array, since
    // transforms apply right to left): mirroring before rotating reverses the
    // counter-rotation and the image turns with the iPad again.
    // A quarter turn swaps the preview's width and height, so size it to the
    // container's transposed box, centered, before rotating.
    let rotatedStyle: ViewStyle | undefined;
    if (isExternal) {
      const transform = [{ scaleX: -1 }, { rotate: `${previewRotation}deg` }];
      if (previewRotation === 90 || previewRotation === 270) {
        rotatedStyle = containerSize && {
          position: "absolute",
          width: containerSize.height,
          height: containerSize.width,
          left: (containerSize.width - containerSize.height) / 2,
          top: (containerSize.height - containerSize.width) / 2,
          transform,
        };
      } else {
        rotatedStyle = { transform };
      }
    }

    return (
      <View
        style={[styles.camera, styles.clip, style]}
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setContainerSize({ width, height });
        }}
      >
        <Camera
          style={[styles.camera, rotatedStyle]}
          device={device}
          isActive={true}
          outputs={[photoOutput]}
          orientationSource={isExternal ? "custom" : "device"}
          // Keep the preview from pulling the format toward screen size
          constraints={[{ resolutionBias: photoOutput }]}
          onStarted={() => {
            onReady?.();
          }}
          onError={(error) => {
            console.error("[visionCameraProvider] Camera error:", error);
            onError?.(error);
          }}
        />
      </View>
    );
  }
);

/**
 * Internal device camera provider implementation.
 */
export const visionProvider: CameraProvider = {
  name: "Device Camera (Vision)",

  async isAvailable(): Promise<boolean> {
    if (Platform.OS !== "ios" && Platform.OS !== "android") {
      return false;
    }
    // For simplicity, we assume native cameras are available if the module is linked.
    return true;
  },

  async requestPermissions(): Promise<boolean> {
    try {
      return await VisionCamera.requestCameraPermission();
    } catch (error) {
      console.error("[visionProvider] Permission request failed:", error);
      return false;
    }
  },

  async getStatus(): Promise<ProviderStatus> {
    if (Platform.OS !== "ios" && Platform.OS !== "android") {
      return {
        available: false,
        hasPermission: false,
        ready: false,
        error: "Device camera not supported on this platform",
      };
    }

    try {
      const hasPermission = VisionCamera.cameraPermissionStatus === "authorized";

      // Vision Camera doesn't have a simple "isAvailable" without hooks,
      // but we can assume true if we're on a supported mobile OS.
      return {
        available: true,
        hasPermission,
        ready: hasPermission,
      };
    } catch (error) {
      return {
        available: true,
        hasPermission: false,
        ready: false,
        error: error instanceof Error ? error.message : "Unknown error",
      };
    }
  },

  PreviewComponent: VisionPreview,

  async takePhoto(): Promise<PhotoResult> {
    if (!activePhotoOutput) {
      throw new Error("Camera preview not active");
    }

    return capturePhoto(activePhotoOutput, false);
  },

  async waitForPreviewFrames(): Promise<void> {
    // External tool-triggered capture is Android/UVC-only.
  },
};

const styles = StyleSheet.create({
  camera: {
    flex: 1,
  },
  clip: {
    overflow: "hidden",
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
