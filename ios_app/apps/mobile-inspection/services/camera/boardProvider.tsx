/**
 * BrakeWise Plus Camera Provider
 *
 * The camera head plugs into the BrakeWise Plus tool, not the phone or
 * tablet. The tool streams it over its USB network (`BoardCameraView`) and
 * takes full-resolution stills on request (`brakeWiseBoardService.takeStill`).
 * Same on Android and iOS; needs no camera permission.
 */

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

import { PreviewMessage } from "../../components/capture/PreviewMessage";
import { BoardCameraView } from "../../modules/brakewise-board";
import { brakeWiseBoardService } from "../brakeWiseBoard";
import type {
  CameraPreviewRef,
  CameraProvider,
  PhotoResult,
  PreviewProps,
  ProviderStatus,
} from "./types";

/** The camera boots and enumerates on the tool before the first frame. */
const PREVIEW_STARTUP_TIMEOUT_MS = 8_000;

const BoardPreview = forwardRef<CameraPreviewRef, PreviewProps>(
  function BoardPreview({ style, onError, onReady }, ref) {
    const [error, setError] = useState<string | null>(
      BoardCameraView ? null : "This app build cannot show the BrakeWise Plus camera",
    );
    const readyRef = useRef(false);
    const startupErrorRef = useRef<Error | null>(null);
    const onErrorRef = useRef(onError);
    useEffect(() => {
      onErrorRef.current = onError;
    });

    const fail = (cameraError: Error) => {
      setError(cameraError.message);
      onErrorRef.current?.(cameraError);
    };

    useEffect(() => {
      if (!BoardCameraView) return undefined;
      const timeout = setTimeout(() => {
        if (readyRef.current) return;
        fail(
          startupErrorRef.current ??
            new Error("The BrakeWise Plus camera did not start. Tap Retry to try again."),
        );
      }, PREVIEW_STARTUP_TIMEOUT_MS);
      return () => clearTimeout(timeout);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useImperativeHandle(ref, () => ({
      takePhoto: (): Promise<PhotoResult> => brakeWiseBoardService.takeStill(),
    }));

    if (error || !BoardCameraView) {
      return <PreviewMessage message={error ?? ""} style={style} />;
    }

    return (
      <BoardCameraView
        style={[{ flex: 1 }, style]}
        onFirstFrame={() => {
          if (readyRef.current) return;
          readyRef.current = true;
          startupErrorRef.current = null;
          onReady?.();
        }}
        onStreamError={(event) => {
          const streamError = new Error(
            `Lost the BrakeWise Plus video: ${event.nativeEvent.message}`,
          );
          // Before the first frame the stream retries by itself; the startup
          // timeout reports the last error if it never comes.
          if (readyRef.current) fail(streamError);
          else startupErrorRef.current = streamError;
        }}
      />
    );
  },
);

export const boardProvider: CameraProvider = {
  name: "BrakeWise Plus camera",

  async isAvailable(): Promise<boolean> {
    return brakeWiseBoardService.isAvailable();
  },

  async requestPermissions(): Promise<boolean> {
    // No camera permission: the video arrives over the tool's USB network.
    return true;
  },

  async getStatus(): Promise<ProviderStatus> {
    if (!brakeWiseBoardService.isAvailable()) {
      return {
        available: false,
        hasPermission: false,
        ready: false,
        error: "This app build cannot use the BrakeWise Plus tool",
      };
    }
    const connected = await brakeWiseBoardService.isConnected();
    return {
      available: true,
      hasPermission: true,
      ready: connected,
      error: connected
        ? undefined
        : (brakeWiseBoardService.unreachableMessage() ??
          "No BrakeWise Plus tool connected"),
    };
  },

  PreviewComponent: BoardPreview,

  takePhoto(): Promise<PhotoResult> {
    return brakeWiseBoardService.takeStill();
  },

  async waitForPreviewFrames(): Promise<void> {
    // Only laser capture waits for frames, and the board has no lasers.
  },
};
