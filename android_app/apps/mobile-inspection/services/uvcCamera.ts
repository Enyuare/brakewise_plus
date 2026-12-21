/**
 * UVC Camera Native Module Interface
 *
 * This module provides TypeScript bindings for the native UvcCameraModule.
 * It handles USB camera detection, permissions, and photo capture.
 */

import {
  NativeModules,
  NativeEventEmitter,
  Platform,
} from "react-native";

// Types for USB device information
export interface UsbDevice {
  deviceId: number;
  vendorId: number;
  productId: number;
  deviceName: string;
  productName: string;
}

// Types for preview size
export interface PreviewSize {
  width: number;
  height: number;
}

// Native module interface
interface UvcCameraModuleType {
  getDevices(): Promise<UsbDevice[]>;
  requestPermission(deviceId: number): Promise<boolean>;
  capturePhoto(): Promise<{ path: string; width: number; height: number }>;
  awaitPreviewFrames(count: number): Promise<void>;
  getPreviewSizes(): Promise<PreviewSize[]>;
  updateResolution(width: number, height: number): Promise<boolean>;
  getCurrentResolution(): Promise<PreviewSize>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

// Event types
export type DeviceEvent = {
  deviceId: number;
  vendorId: number;
  productId: number;
  deviceName: string;
  productName: string;
};

// Get the native module (only available on Android)
const UvcCameraModule: UvcCameraModuleType | null =
  Platform.OS === "android" ? NativeModules.UvcCameraModule : null;

// Create event emitter for device events
const eventEmitter =
  UvcCameraModule && Platform.OS === "android"
    ? new NativeEventEmitter(NativeModules.UvcCameraModule)
    : null;

/**
 * Check if the UVC camera module is available
 */
export function isAvailable(): boolean {
  return UvcCameraModule !== null;
}

/**
 * Get list of connected USB camera devices
 */
export async function getDevices(): Promise<UsbDevice[]> {
  if (!UvcCameraModule) {
    console.warn("[uvcCamera] Module not available on this platform");
    return [];
  }

  try {
    return await UvcCameraModule.getDevices();
  } catch (error) {
    console.error("[uvcCamera] Failed to get devices:", error);
    throw error;
  }
}

/**
 * Request USB permission for a specific device
 */
export async function requestPermission(deviceId: number): Promise<boolean> {
  if (!UvcCameraModule) {
    console.warn("[uvcCamera] Module not available on this platform");
    return false;
  }

  try {
    return await UvcCameraModule.requestPermission(deviceId);
  } catch (error) {
    console.error("[uvcCamera] Failed to request permission:", error);
    throw error;
  }
}

/**
 * Capture a photo from the currently active camera view
 * Returns the local file path of the captured image
 */
export interface CaptureResult {
  path: string;
  width: number;
  height: number;
}

export async function capturePhoto(): Promise<CaptureResult> {
  if (!UvcCameraModule) {
    throw new Error("UVC Camera module not available on this platform");
  }

  try {
    return await UvcCameraModule.capturePhoto();
  } catch (error) {
    console.error("[uvcCamera] Failed to capture photo:", error);
    throw error;
  }
}

/** Wait for fresh UVC preview frames after changing the tool lighting. */
export async function awaitPreviewFrames(count: number): Promise<void> {
  if (!UvcCameraModule) {
    throw new Error("UVC Camera module not available on this platform");
  }

  await UvcCameraModule.awaitPreviewFrames(count);
}

/**
 * Get all available preview sizes for the current camera
 */
export async function getPreviewSizes(): Promise<PreviewSize[]> {
  if (!UvcCameraModule) {
    console.warn("[uvcCamera] Module not available on this platform");
    return [];
  }

  try {
    return await UvcCameraModule.getPreviewSizes();
  } catch (error) {
    console.error("[uvcCamera] Failed to get preview sizes:", error);
    throw error;
  }
}

/**
 * Update the camera resolution
 */
export async function updateResolution(
  width: number,
  height: number
): Promise<boolean> {
  if (!UvcCameraModule) {
    console.warn("[uvcCamera] Module not available on this platform");
    return false;
  }

  try {
    return await UvcCameraModule.updateResolution(width, height);
  } catch (error) {
    console.error("[uvcCamera] Failed to update resolution:", error);
    throw error;
  }
}

/**
 * Get the current camera resolution
 */
export async function getCurrentResolution(): Promise<PreviewSize | null> {
  if (!UvcCameraModule) {
    console.warn("[uvcCamera] Module not available on this platform");
    return null;
  }

  try {
    return await UvcCameraModule.getCurrentResolution();
  } catch (error) {
    console.error("[uvcCamera] Failed to get current resolution:", error);
    throw error;
  }
}

/**
 * Subscribe to device attached events
 */
export function onDeviceAttached(
  callback: (device: DeviceEvent) => void
): () => void {
  if (!eventEmitter) {
    return () => {};
  }

  const subscription = eventEmitter.addListener("onDeviceAttached", callback);
  return () => subscription.remove();
}

/**
 * Subscribe to device detached events
 */
export function onDeviceDetached(
  callback: (device: DeviceEvent) => void
): () => void {
  if (!eventEmitter) {
    return () => {};
  }

  const subscription = eventEmitter.addListener("onDeviceDetached", callback);
  return () => subscription.remove();
}

/**
 * Subscribe to device connected events (after permission granted)
 */
export function onDeviceConnected(
  callback: (device: DeviceEvent) => void
): () => void {
  if (!eventEmitter) {
    return () => {};
  }

  const subscription = eventEmitter.addListener("onDeviceConnected", callback);
  return () => subscription.remove();
}

/**
 * Subscribe to device disconnected events
 */
export function onDeviceDisconnected(
  callback: (device: DeviceEvent) => void
): () => void {
  if (!eventEmitter) {
    return () => {};
  }

  const subscription = eventEmitter.addListener(
    "onDeviceDisconnected",
    callback
  );
  return () => subscription.remove();
}
