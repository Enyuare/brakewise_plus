/**
 * Camera Service
 *
 * App-facing camera API that delegates to a configurable provider.
 * This abstraction allows swapping between UVC (external USB) and
 * Vision Camera (internal device camera) implementations.
 *
 * Usage:
 *   import { cameraService } from './services/camera';
 *
 *   // Get the preview component for rendering
 *   const Preview = cameraService.PreviewComponent;
 *
 *   // Take a photo
 *   const result = await cameraService.takePhoto();
 */

import type {
  CameraProvider,
  PhotoResult,
  ProviderStatus,
  ProviderType,
} from "./camera/types";
import { Platform } from "react-native";
import { brakeWiseBoardService } from "./brakeWiseBoard";
import { boardProvider } from "./camera/boardProvider";
import { PLATFORM_CAMERA_PROVIDER } from "./camera/platformProvider";
import { uvcProvider } from "./camera/uvcProvider";
import { hasExternalCamera, visionProvider } from "./camera/visionProvider";

// Re-export types for convenience
export type {
  CameraProvider,
  PhotoResult,
  ProviderStatus,
  ProviderType,
} from "./camera/types";
export type { PreviewProps, CameraPreviewRef } from "./camera/types";

/** Active camera provider: see `PLATFORM_CAMERA_PROVIDER`. */
const ACTIVE_PROVIDER: ProviderType = PLATFORM_CAMERA_PROVIDER;

// Provider registry
const providers: Record<ProviderType, CameraProvider> = {
  uvc: uvcProvider,
  vision: visionProvider,
  board: boardProvider,
};

/**
 * Get the currently active provider
 */
function getProvider(): CameraProvider {
  return providers[ACTIVE_PROVIDER];
}

/** Look up a provider by type, independent of the platform default. */
export function getCameraProvider(type: ProviderType): CameraProvider {
  return providers[type];
}

/**
 * A camera that note photos can use. Notes open on the device's built-in back
 * camera; the tech can switch to the borescope while one is attached. Brake
 * capture always uses the borescope, because scoring needs its images.
 */
export type NoteCamera = "device" | "borescope";

/**
 * The provider of the attached borescope, or null when there is none; note
 * capture offers the switch only with one. The BrakeWise Plus tool comes
 * first. Android: a USB camera is connected (even if USB permission is still
 * pending; its preview prompts for it). iOS: Vision Camera sees an external
 * camera.
 */
export async function findBorescope(): Promise<ProviderType | null> {
  try {
    if (await brakeWiseBoardService.isConnected()) return "board";
    if (Platform.OS !== "android") {
      return (await hasExternalCamera()) ? "vision" : null;
    }
    const status = await uvcProvider.getStatus();
    return status.available && !status.error ? "uvc" : null;
  } catch (error) {
    console.warn("[camera] Borescope check failed, using device camera:", error);
    return null;
  }
}

/**
 * Provider for a note camera. The device camera is Vision Camera, whose
 * preview `backCameraOnly` picks the built-in camera over an external one;
 * the borescope is the one `findBorescope` found.
 */
export function getNoteCameraProviderType(
  camera: NoteCamera,
  borescope: ProviderType | null,
): ProviderType {
  return camera === "borescope" && borescope ? borescope : "vision";
}

/**
 * Camera service - the app-facing API
 *
 * All camera operations go through this service, which delegates
 * to the currently configured provider.
 */
export const cameraService = {
  /**
   * Name of the active provider
   */
  get providerName(): string {
    return getProvider().name;
  },

  /**
   * The active provider type
   */
  get providerType(): ProviderType {
    return ACTIVE_PROVIDER;
  },

  /**
   * Check if the camera provider is available on this device
   */
  isAvailable(): Promise<boolean> {
    return getProvider().isAvailable();
  },

  /**
   * Request camera permissions
   * Returns true if permissions are granted
   */
  requestPermissions(): Promise<boolean> {
    return getProvider().requestPermissions();
  },

  /**
   * Get current camera status
   */
  getStatus(): Promise<ProviderStatus> {
    return getProvider().getStatus();
  },

  /**
   * The camera preview component.
   * Render this in your capture screen.
   *
   * Usage:
   *   const Preview = cameraService.PreviewComponent;
   *   return <Preview style={{ flex: 1 }} ref={cameraRef} />;
   */
  get PreviewComponent() {
    return getProvider().PreviewComponent;
  },

  /**
   * Take a photo using the active camera.
   * The preview component must be mounted and active.
   *
   * Returns the captured photo with URI and metadata.
   */
  takePhoto(): Promise<PhotoResult> {
    return getProvider().takePhoto();
  },

  waitForPreviewFrames(count: number): Promise<void> {
    return getProvider().waitForPreviewFrames(count);
  },
};
