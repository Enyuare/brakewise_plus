/**
 * Camera Provider Interface
 *
 * Defines the contract for camera implementations. The app uses this interface
 * to interact with cameras, allowing different providers (UVC, Vision Camera, etc.)
 * to be swapped without changing application code.
 */

import type { ComponentType } from "react";
import type { ViewStyle } from "react-native";

/**
 * Result of a successful photo capture
 */
export interface PhotoResult {
  uri: string;
  width?: number;
  height?: number;
  timestamp: number;
}

/**
 * Props passed to camera preview components
 */
export interface PreviewProps {
  style?: ViewStyle;
  onError?: (error: Error) => void;
  onReady?: () => void;
  /**
   * Open the built-in back camera even when an external camera is attached
   * (note photos). Only the Vision Camera provider reads it.
   */
  backCameraOnly?: boolean;
}

/**
 * Camera provider status
 */
export interface ProviderStatus {
  available: boolean;
  hasPermission: boolean;
  ready: boolean;
  error?: string;
}

/**
 * Camera provider interface
 *
 * Each camera implementation (UVC, Vision Camera, etc.) implements this interface.
 * The camera service selects a provider and delegates all operations to it.
 */
export interface CameraProvider {
  /**
   * Human-readable name for this provider
   */
  readonly name: string;

  /**
   * Check if this provider can be used on the current device/platform
   */
  isAvailable(): Promise<boolean>;

  /**
   * Request necessary permissions for camera access
   * Returns true if permissions are granted
   */
  requestPermissions(): Promise<boolean>;

  /**
   * Get current provider status
   */
  getStatus(): Promise<ProviderStatus>;

  /**
   * React component for camera preview.
   * The component receives a ref that exposes takePhoto().
   * May be null if provider doesn't support preview (capture-only).
   */
  PreviewComponent: ComponentType<
    PreviewProps & { ref?: React.Ref<CameraPreviewRef> }
  > | null;

  /**
   * Take a photo. Must be called while PreviewComponent is mounted.
   * Returns the captured photo result.
   */
  takePhoto(): Promise<PhotoResult>;

  /** Wait for fresh frames after an external lighting change. */
  waitForPreviewFrames(count: number): Promise<void>;
}

/**
 * Ref interface for camera preview components
 * Allows parent components to trigger capture
 */
export interface CameraPreviewRef {
  takePhoto(): Promise<PhotoResult>;
}

/**
 * Available provider types
 */
export type ProviderType = "uvc" | "vision" | "board";
