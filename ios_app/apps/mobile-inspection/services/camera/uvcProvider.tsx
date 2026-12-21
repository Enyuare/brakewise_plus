/**
 * UVC Camera Provider
 *
 * Provider implementation for external USB cameras using the UVC protocol.
 * Wraps the native UvcCameraModule for Android devices.
 *
 * Note: This provider requires UVC-compliant hardware. Some USB cameras
 * (like certain Teslong models) are not UVC-compliant and won't work.
 */

import {
  forwardRef,
  useImperativeHandle,
  useEffect,
  useRef,
  useState,
} from "react";
import { Platform, PermissionsAndroid } from "react-native";
import type {
  CameraProvider,
  PreviewProps,
  PhotoResult,
  ProviderStatus,
  CameraPreviewRef,
} from "./types";
import * as UvcCamera from "../uvcCamera";
import { UvcCameraView } from "../../components/UvcCameraView";
import { PreviewMessage } from "../../components/capture/PreviewMessage";

const PREVIEW_STARTUP_TIMEOUT_MS = 5000;

/**
 * UVC Camera Preview Component
 */
const UvcPreview = forwardRef<CameraPreviewRef, PreviewProps>(
  function UvcPreview({ style, onError, onReady }, ref) {
    const [deviceId, setDeviceId] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const hasPreviewReadyRef = useRef(false);
    const isMountedRef = useRef(true);
    const startupTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
      null
    );
    const deferredStartupErrorRef = useRef<Error | null>(null);

    useEffect(() => {
      isMountedRef.current = true;
      initializeDevice();

      return () => {
        isMountedRef.current = false;
        clearStartupTimeout();
      };
    }, []);

    const clearStartupTimeout = () => {
      if (startupTimeoutRef.current) {
        clearTimeout(startupTimeoutRef.current);
        startupTimeoutRef.current = null;
      }
    };

    const failPreview = (cameraError: Error) => {
      if (!isMountedRef.current) {
        return;
      }

      clearStartupTimeout();
      setError(cameraError.message);
      onError?.(cameraError);
    };

    const handleCameraReady = () => {
      if (!isMountedRef.current || hasPreviewReadyRef.current) {
        return;
      }

      hasPreviewReadyRef.current = true;
      deferredStartupErrorRef.current = null;
      clearStartupTimeout();
      onReady?.();
    };

    const handleCameraError = (message: string) => {
      const cameraError = new Error(message);

      if (hasPreviewReadyRef.current) {
        failPreview(cameraError);
        return;
      }

      deferredStartupErrorRef.current = cameraError;
    };

    const startPreviewTimeout = () => {
      clearStartupTimeout();
      startupTimeoutRef.current = setTimeout(() => {
        if (!isMountedRef.current || hasPreviewReadyRef.current) {
          return;
        }

        failPreview(
          deferredStartupErrorRef.current ??
            new Error("Failed to start camera preview. Tap Retry to try again.")
        );
      }, PREVIEW_STARTUP_TIMEOUT_MS);
    };

    const initializeDevice = async () => {
      try {
        hasPreviewReadyRef.current = false;
        deferredStartupErrorRef.current = null;
        clearStartupTimeout();
        setError(null);

        const devices = await UvcCamera.getDevices();
        if (!isMountedRef.current) {
          return;
        }

        if (devices.length === 0) {
          failPreview(new Error("No USB camera detected"));
          return;
        }

        const device = devices[0];
        setDeviceId(device.deviceId);
        startPreviewTimeout();
      } catch (err) {
        const error =
          err instanceof Error ? err : new Error("Failed to initialize camera");
        failPreview(error);
      }
    };

    useImperativeHandle(ref, () => ({
      async takePhoto(): Promise<PhotoResult> {
        const result = await UvcCamera.capturePhoto();
        const uri = result.path.startsWith("file://")
          ? result.path
          : `file://${result.path}`;
        return {
          uri,
          width: result.width,
          height: result.height,
          timestamp: Date.now(),
        };
      },

    }));

    if (error) {
      return <PreviewMessage message={error} style={style} />;
    }

    if (deviceId === null) {
      return <PreviewMessage message="Initializing camera..." style={style} />;
    }

    return (
      <UvcCameraView
        deviceId={deviceId}
        onCameraError={handleCameraError}
        onCameraReady={handleCameraReady}
        style={style}
      />
    );
  }
);

/**
 * UVC Camera Provider Implementation
 */
export const uvcProvider: CameraProvider = {
  name: "USB Camera (UVC)",

  async isAvailable(): Promise<boolean> {
    if (Platform.OS !== "android") {
      return false;
    }
    return UvcCamera.isAvailable();
  },

  async requestPermissions(): Promise<boolean> {
    if (Platform.OS !== "android") {
      return false;
    }

    try {
      // Request Android camera permission
      const cameraPermission = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.CAMERA
      );

      if (cameraPermission !== PermissionsAndroid.RESULTS.GRANTED) {
        return false;
      }

      // Request USB permission for the specific device (if connected)
      const devices = await UvcCamera.getDevices();
      if (devices.length === 0) {
        // No devices connected yet, but camera permission granted
        return true;
      }

      const granted = await UvcCamera.requestPermission(devices[0].deviceId);
      return granted;
    } catch (error) {
      console.error("[uvcProvider] Permission request failed:", error);
      return false;
    }
  },

  async getStatus(): Promise<ProviderStatus> {
    if (Platform.OS !== "android") {
      return {
        available: false,
        hasPermission: false,
        ready: false,
        error: "UVC cameras only supported on Android",
      };
    }

    if (!UvcCamera.isAvailable()) {
      return {
        available: false,
        hasPermission: false,
        ready: false,
        error: "UVC module not available",
      };
    }

    try {
      const devices = await UvcCamera.getDevices();
      const hasDevice = devices.length > 0;

      const hasCameraPermission = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.CAMERA
      );

      return {
        available: true,
        hasPermission: hasCameraPermission,
        ready: hasDevice && hasCameraPermission,
        error: hasDevice ? undefined : "No USB camera connected",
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

  PreviewComponent: UvcPreview,

  async takePhoto(): Promise<PhotoResult> {
    const result = await UvcCamera.capturePhoto();
    const uri = result.path.startsWith("file://")
      ? result.path
      : `file://${result.path}`;
    return {
      uri,
      width: result.width,
      height: result.height,
      timestamp: Date.now(),
    };
  },

  async waitForPreviewFrames(count: number): Promise<void> {
    await UvcCamera.awaitPreviewFrames(count);
  },
};
