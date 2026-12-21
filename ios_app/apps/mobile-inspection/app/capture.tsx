import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CaptureCameraView } from "../components/capture/CaptureCameraView";
import {
  CaptureStatusView,
  type CaptureScreenState,
} from "../components/capture/CaptureStatusView";
import {
  BOARD_LENS_LABELS,
  BOARD_LIGHT_DEFAULT_PERCENT,
  BOARD_LIGHT_LEVELS,
  BRAKEWISE_PLUS_CAPTURE_HINT,
  NOTE_CAMERA_LABELS,
  isBrakeWisePlusRequired,
} from "../constants/camera";
import {
  cameraService,
  findBorescope,
  getCameraProvider,
  getNoteCameraProviderType,
  type NoteCamera,
  type ProviderType,
} from "../services/camera";
import {
  brakeWiseBoardService,
  type BoardLens,
} from "../services/brakeWiseBoard";
import {
  brakeWiseDeviceService,
  type BrakeWiseDevice,
} from "../services/brakeWiseDevice";
import {
  captureWithLaser,
  captureWithoutLaser,
} from "../services/brakeCapture";
import { persistCapturedPhoto } from "../services/capturedPhoto";
import { persistNotePhoto } from "../services/notes";
import { treadToolService } from "../services/treadTool";

const CAPTURE_ILLUMINATION_BRIGHTNESS = 100;

// The tech's last BrakeWise Plus light level, kept for the next photo while
// the app runs (the capture screen opens fresh for every wheel).
let lastBoardLightPercent: number = BOARD_LIGHT_DEFAULT_PERCENT;

function setBoardLight(percent: number): void {
  brakeWiseBoardService.setLight(percent).catch((error: unknown) => {
    console.warn("[capture] Could not set the BrakeWise Plus light:", error);
  });
}

export default function CaptureScreen() {
  const router = useRouter();
  const { sessionId, wheelLocation, noteId, purpose } = useLocalSearchParams<{
    sessionId: string;
    wheelLocation?: string;
    noteId?: string;
    purpose?: "brake" | "note";
  }>();
  // Note photos are unscored ad-hoc captures: no BrakeWise tool, no lasers.
  // They open on the device camera; the tech can switch to the borescope.
  const isNoteCapture = purpose === "note";
  const insets = useSafeAreaInsets();
  const brakeWisePlusRequired = isBrakeWisePlusRequired();
  const captureInProgressRef = useRef(false);
  const handleCaptureRef = useRef<() => void>(() => undefined);
  const lasersOnRef = useRef<boolean | null>(null);
  const [device, setDevice] = useState<BrakeWiseDevice | null>(null);
  const [noteCamera, setNoteCamera] = useState<NoteCamera>(
    brakeWisePlusRequired ? "borescope" : "device",
  );
  const [borescope, setBorescope] = useState<ProviderType | null>(null);
  const [lens, setLens] = useState<BoardLens>("front");
  const [boardLightPercent, setBoardLightPercent] = useState(
    lastBoardLightPercent,
  );
  // Why the tool's light could not be set, shown under the light buttons.
  const [lightError, setLightError] = useState<string | null>(null);
  const providerType: ProviderType = brakeWisePlusRequired
    ? "board"
    : isNoteCapture
      ? getNoteCameraProviderType(noteCamera, borescope)
      : (device?.cameraProvider ?? cameraService.providerType);
  const camera = getCameraProvider(providerType);
  const usesLaserCapture = !isNoteCapture && Boolean(device?.usesLaserCapture);
  // Brake photos from the BrakeWise Plus tool: its camera, light and button.
  const usesBoard =
    !isNoteCapture &&
    device?.model === "BrakeWisePlus" &&
    device.unreachableMessage === null;
  const [state, setState] = useState<CaptureScreenState>({
    status: "loading",
  });

  const checkCaptureReadiness = async (targetNoteCamera = noteCamera) => {
    try {
      let provider = camera;
      if (isNoteCapture && brakeWisePlusRequired) {
        // Only the tool's camera; never the device camera.
        const found = await findBorescope();
        if (found !== "board") {
          setBorescope(null);
          setState({ status: "tool_required" });
          return;
        }
        setBorescope("board");
        setNoteCamera("borescope");
        provider = getCameraProvider("board");
      } else if (isNoteCapture) {
        const found = await findBorescope();
        setBorescope(found);
        // Retry after the borescope was unplugged goes back to the device camera
        const selected = found ? targetNoteCamera : "device";
        setNoteCamera(selected);
        provider = getCameraProvider(getNoteCameraProviderType(selected, found));
      } else {
        const detectedDevice = await brakeWiseDeviceService.detect();
        setDevice(detectedDevice);
        if (detectedDevice.unreachableMessage) {
          setState({ status: "error", message: detectedDevice.unreachableMessage });
          return;
        }
        if (brakeWisePlusRequired && detectedDevice.model !== "BrakeWisePlus") {
          setState({ status: "tool_required" });
          return;
        }
        provider = getCameraProvider(detectedDevice.cameraProvider);
        if (detectedDevice.model === "BrakeWisePlus") {
          brakeWiseBoardService
            .getStatus()
            .then((status) => setLens(status.lens ?? "front"))
            .catch((error: unknown) => {
              console.warn("[capture] Could not read the BrakeWise Plus lens:", error);
            });
        }
      }

      if (!(await provider.isAvailable())) {
        setState({ status: "no_camera" });
        return;
      }

      const cameraStatus = await provider.getStatus();
      if (!cameraStatus.hasPermission) {
        setState({ status: "permission_required" });
      } else if (!cameraStatus.ready) {
        setState({ status: "no_camera" });
      } else {
        setState({ status: "starting_preview" });
      }
    } catch (error) {
      setState({
        status: "error",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  };

  // Once on mount; Retry and the permission prompt re-run it explicitly.
  useEffect(() => {
    void checkCaptureReadiness();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (usesLaserCapture) {
      treadToolService.setIlluminationBrightness(
        CAPTURE_ILLUMINATION_BRIGHTNESS,
      );
      return () => treadToolService.setIlluminationBrightness(0);
    }
    if (usesBoard) {
      return () => setBoardLight(0);
    }
    return undefined;
  }, [usesLaserCapture, usesBoard]);

  // The level the tech picked; the effect above turns the light off on leaving.
  useEffect(() => {
    if (!usesBoard) return;
    brakeWiseBoardService.setLight(boardLightPercent).then(
      () => setLightError(null),
      (error: unknown) => {
        console.warn("[capture] Could not set the BrakeWise Plus light:", error);
        setLightError(
          `Light not set: ${error instanceof Error ? error.message : String(error)}`,
        );
      },
    );
  }, [usesBoard, boardLightPercent]);

  const handleCapture = async () => {
    if (
      state.status !== "ready" ||
      captureInProgressRef.current ||
      (!isNoteCapture && !device)
    ) {
      return;
    }
    if (isNoteCapture) {
      if (!noteId) {
        setState({ status: "error", message: "Missing note" });
        return;
      }
      captureInProgressRef.current = true;
      setState({ status: "capturing" });
      try {
        persistNotePhoto(noteId, await camera.takePhoto());
        router.back();
      } catch (error) {
        captureInProgressRef.current = false;
        setState({
          status: "error",
          message: error instanceof Error ? error.message : "Capture failed",
        });
      }
      return;
    }
    if (!device || !sessionId || !wheelLocation) {
      setState({
        status: "error",
        message: "Missing session or wheel location",
      });
      return;
    }

    captureInProgressRef.current = true;
    setState({ status: "capturing" });

    try {
      const result = device.usesLaserCapture
        ? await captureWithLaser(() => lasersOnRef.current === false)
        : await captureWithoutLaser(camera, device.model);

      if (result.status === "retake") {
        captureInProgressRef.current = false;
        setState({ status: "ready", laserRetakeReason: result.reason });
        return;
      }

      const photoId = persistCapturedPhoto(sessionId, wheelLocation, result);
      treadToolService.setIlluminationBrightness(0);

      if (device.model === "BrakeWisePlus" || device.model === "BrakeWisePro") {
        router.replace({
          pathname: "/capture-complete",
          params: { photoId },
        });
      } else {
        // Pop back to the inspection already on the stack; replacing would
        // stack a duplicate and make Back land on it instead of Home.
        router.back();
      }
    } catch (error) {
      captureInProgressRef.current = false;
      treadToolService.setIlluminationBrightness(0);
      setState({
        status: "error",
        message: error instanceof Error ? error.message : "Capture failed",
      });
    }
  };

  handleCaptureRef.current = handleCapture;

  // A press on the BrakeWise Plus tool's button takes the picture, like a
  // touch capture. While this screen listens, the tool leaves presses to it.
  useEffect(() => {
    if (!usesBoard) return undefined;

    return brakeWiseBoardService.subscribe((event) => {
      if (event.type === "buttonPressed") void handleCaptureRef.current();
    });
  }, [usesBoard]);

  useEffect(() => {
    if (!usesLaserCapture) return undefined;

    return treadToolService.subscribe((event) => {
      if (event.type === "lasersOn") {
        lasersOnRef.current = true;
      } else if (event.type === "lasersOff") {
        lasersOnRef.current = false;
      } else if (event.type === "captureImage") {
        void handleCaptureRef.current();
      }
    });
  }, [usesLaserCapture]);

  const handleRequestPermission = async () => {
    setState({ status: "loading" });
    try {
      if (!(await camera.requestPermissions())) {
        setState({ status: "error", message: "Camera permission denied" });
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 500));
      await checkCaptureReadiness();
    } catch (error) {
      setState({
        status: "error",
        message:
          error instanceof Error ? error.message : "Permission request failed",
      });
    }
  };

  const handleRetry = () => {
    setState({ status: "loading" });
    void checkCaptureReadiness();
  };

  const handleSwitchCamera = () => {
    const nextCamera = noteCamera === "device" ? "borescope" : "device";
    // Set now so the loading screen names the camera being opened
    setNoteCamera(nextCamera);
    setState({ status: "loading" });
    void checkCaptureReadiness(nextCamera);
  };

  const handleSwitchLens = async () => {
    const nextLens = lens === "front" ? "side" : "front";
    try {
      await brakeWiseBoardService.selectLens(nextLens);
      setLens(nextLens);
    } catch (error) {
      console.warn("[capture] Could not switch the BrakeWise Plus lens:", error);
    }
  };

  const handleLightChange = (percent: number) => {
    lastBoardLightPercent = percent;
    setBoardLightPercent(percent);
  };

  const handleCancel = () => {
    treadToolService.setIlluminationBrightness(0);
    router.back();
  };

  const showCamera =
    state.status === "starting_preview" ||
    state.status === "ready" ||
    state.status === "capturing";
  const laserRetakeReason =
    state.status === "ready" ? state.laserRetakeReason : undefined;

  return (
    <View className="flex-1 bg-brand-dark">
      <CaptureStatusView
        state={state}
        providerName={camera.name}
        isExternalCamera={providerType === "uvc" || providerType === "board"}
        onRequestPermission={() => void handleRequestPermission()}
        onRetry={handleRetry}
        onCancel={handleCancel}
      />

      {showCamera && (isNoteCapture || device) ? (
        <CaptureCameraView
          // A new camera gets a fresh preview, which reports ready again
          key={noteCamera}
          title={isNoteCapture ? "Note Photo" : undefined}
          wheelLocation={wheelLocation}
          PreviewComponent={camera.PreviewComponent}
          previewBackCameraOnly={isNoteCapture && noteCamera === "device"}
          providerName={camera.name}
          topInset={insets.top}
          bottomInset={insets.bottom}
          usesLaserCapture={usesLaserCapture}
          captureHint={usesBoard ? BRAKEWISE_PLUS_CAPTURE_HINT : undefined}
          isPreviewLoading={state.status === "starting_preview"}
          isCapturing={state.status === "capturing"}
          laserRetakeReason={laserRetakeReason}
          cameraSwitch={
            isNoteCapture && borescope && !brakeWisePlusRequired
              ? {
                  label:
                    NOTE_CAMERA_LABELS[
                      noteCamera === "device" ? "borescope" : "device"
                    ],
                  onPress: handleSwitchCamera,
                }
              : usesBoard
                ? {
                    label: BOARD_LENS_LABELS[lens === "front" ? "side" : "front"],
                    onPress: () => void handleSwitchLens(),
                  }
                : undefined
          }
          lightControl={
            usesBoard
              ? {
                  levels: BOARD_LIGHT_LEVELS,
                  value: boardLightPercent,
                  onChange: handleLightChange,
                  error: lightError,
                }
              : undefined
          }
          onTouchCapture={() => void handleCapture()}
          onPreviewReady={() =>
            setState((current) =>
              current.status === "starting_preview"
                ? { status: "ready" }
                : current,
            )
          }
          onPreviewError={(error) =>
            setState({ status: "error", message: error.message })
          }
          onCancel={handleCancel}
        />
      ) : null}
    </View>
  );
}
