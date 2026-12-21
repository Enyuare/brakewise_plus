import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import CaptureScreen from "../app/capture";

const mockRouterBack = jest.fn();
const mockRouterReplace = jest.fn();
const mockTakePhoto = jest.fn();
const mockWaitForPreviewFrames = jest.fn();
const mockSubscribe = jest.fn();
const mockWaitForLasersOff = jest.fn();
const mockUnsubscribe = jest.fn();
const mockCreatePhoto = jest.fn();
const mockGetRetakeCountForNewPhoto = jest.fn();
const mockProcessPhoto = jest.fn();
const mockSetIlluminationBrightness = jest.fn();
const mockRequestLasersOff = jest.fn();
const mockAnalyzeLaserPhoto = jest.fn();
const mockDetectDevice = jest.fn();
let mockCameraProviderType: "uvc" | "vision" = "uvc";
const mockProvidersUsed: string[] = [];
const mockFindBorescope = jest.fn();
const mockBoardSubscribe = jest.fn();
const mockBoardUnsubscribe = jest.fn();
const mockBoardSetLight = jest.fn();
const mockBoardSelectLens = jest.fn();
const mockBoardGetStatus = jest.fn();
let mockBoardEvent:
  | ((event: { type: string; count?: number }) => void)
  | undefined;
let mockPreviewProps: {
  backCameraOnly?: boolean;
  onError?: (error: Error) => void;
} = {};
const mockPersistNotePhoto = jest.fn();
let mockSearchParams: Record<string, string> = {};
const mockMovedUris: string[] = [];
const mockDeletedUris: string[] = [];
let mockToolEvent:
  | ((event: { type: string; receivedAt: number }) => void)
  | undefined;

jest.mock("expo-router", () => ({
  useRouter: () => ({ back: mockRouterBack, replace: mockRouterReplace }),
  useLocalSearchParams: () => mockSearchParams,
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("../services/camera", () => {
  const ReactModule = jest.requireActual<typeof import("react")>("react");
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  const Preview = ReactModule.forwardRef(
    (
      props: {
        onReady: () => void;
        onError: (error: Error) => void;
        backCameraOnly?: boolean;
      },
      _ref: React.ForwardedRef<unknown>
    ) => {
      mockPreviewProps = props;
      ReactModule.useEffect(() => {
        props.onReady();
      }, [props.onReady]);
      return <View testID="mock-camera-preview" />;
    }
  );

  const provider = {
    name: "USB Camera (UVC)",
    isAvailable: jest.fn().mockResolvedValue(true),
    getStatus: jest.fn().mockResolvedValue({
      available: true,
      hasPermission: true,
      ready: true,
    }),
    requestPermissions: jest.fn().mockResolvedValue(true),
    PreviewComponent: Preview,
    takePhoto: (...args: unknown[]) => mockTakePhoto(...args),
    waitForPreviewFrames: (...args: unknown[]) =>
      mockWaitForPreviewFrames(...args),
  };

  return {
    cameraService: {
      ...provider,
      providerName: provider.name,
      get providerType() {
        return mockCameraProviderType;
      },
    },
    getCameraProvider: (type: string) => {
      mockProvidersUsed.push(type);
      return provider;
    },
    findBorescope: () => mockFindBorescope(),
    getNoteCameraProviderType: (
      camera: "device" | "borescope",
      borescope: string | null,
    ) => (camera === "borescope" && borescope ? borescope : "vision"),
  };
});

jest.mock("../services/brakeWiseBoard", () => ({
  brakeWiseBoardService: {
    subscribe: (listener: (event: { type: string; count?: number }) => void) =>
      mockBoardSubscribe(listener),
    setLight: (percent: number) => mockBoardSetLight(percent),
    selectLens: (lens: string) => mockBoardSelectLens(lens),
    getStatus: () => mockBoardGetStatus(),
  },
}));

jest.mock("../services/treadTool", () => ({
  treadToolService: {
    subscribe: (listener: (event: { type: string; receivedAt: number }) => void) =>
      mockSubscribe(listener),
    waitForLasersOff: (...args: unknown[]) => mockWaitForLasersOff(...args),
    setIlluminationBrightness: (percent: number) =>
      mockSetIlluminationBrightness(percent),
    requestLasersOff: () => mockRequestLasersOff(),
  },
}));

jest.mock("../services/laserDistance", () => ({
  laserDistanceService: {
    analyzePhoto: (...args: unknown[]) => mockAnalyzeLaserPhoto(...args),
  },
}));

jest.mock("../services/brakeWiseDevice", () => ({
  brakeWiseDeviceService: {
    detect: (...args: unknown[]) => mockDetectDevice(...args),
  },
}));

jest.mock("expo-file-system", () => {
  class MockDirectory {
    exists = true;
    create = jest.fn();
  }

  class MockFile {
    uri: string;
    exists = true;

    constructor(first: string | MockDirectory, second?: string) {
      this.uri = second ? `file:///photos/${second}` : String(first);
    }

    moveSync = jest.fn(() => {
      mockMovedUris.push(this.uri);
    });
    delete = jest.fn(() => {
      mockDeletedUris.push(this.uri);
    });
  }

  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: { document: "file:///documents" },
  };
});

jest.mock("expo-crypto", () => ({
  randomUUID: () => "photo-1",
}));

jest.mock("../db/queries", () => ({
  createPhoto: (...args: unknown[]) => mockCreatePhoto(...args),
  getRetakeCountForNewPhoto: (...args: unknown[]) =>
    mockGetRetakeCountForNewPhoto(...args),
  softDeletePhotoBySessionAndWheel: jest.fn(),
  getSessionById: () => ({ licensePlate: "ABC123", identifier: null }),
}));

jest.mock("../services/notes", () => ({
  persistNotePhoto: (...args: unknown[]) => mockPersistNotePhoto(...args),
}));

jest.mock("../services/api", () => ({
  processPhoto: (...args: unknown[]) => mockProcessPhoto(...args),
}));

jest.mock("../utils/licensePlate", () => ({
  getVehicleIdentifier: () => "ABC123",
}));

describe("CaptureScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.EXPO_PUBLIC_REQUIRE_BRAKEWISE_PLUS;
    mockToolEvent = undefined;
    mockCameraProviderType = "uvc";
    mockProvidersUsed.length = 0;
    mockPreviewProps = {};
    mockSearchParams = { sessionId: "session-1", wheelLocation: "driver_front" };
    mockMovedUris.length = 0;
    mockDeletedUris.length = 0;
    mockTakePhoto.mockResolvedValue({
      uri: "file:///camera/photo.jpg",
      timestamp: 1,
    });
    mockProcessPhoto.mockResolvedValue(undefined);
    mockGetRetakeCountForNewPhoto.mockReturnValue(0);
    mockDetectDevice.mockResolvedValue({
      model: "BrakeWisePro",
      cameraProvider: "uvc",
      hasLaserApi: true,
      hasTreadMidi: true,
      usesLaserCapture: true,
      usesAutomaticTreadDepth: true,
      unreachableMessage: null,
    });
    mockBoardEvent = undefined;
    mockBoardSubscribe.mockImplementation(
      (listener: (event: { type: string; count?: number }) => void) => {
        mockBoardEvent = listener;
        return mockBoardUnsubscribe;
      },
    );
    mockBoardSetLight.mockResolvedValue(undefined);
    mockBoardSelectLens.mockResolvedValue(undefined);
    mockBoardGetStatus.mockResolvedValue({ lens: "front" });
    mockWaitForPreviewFrames.mockResolvedValue(undefined);
    mockWaitForLasersOff.mockResolvedValue(undefined);
    mockAnalyzeLaserPhoto.mockResolvedValue({
      targetDistanceMm: 72.5,
      distanceMessage: "Measured 72.5 mm; candidates=2",
      candidateCount: 2,
    });
    mockSubscribe.mockImplementation(
      (listener: (event: { type: string; receivedAt: number }) => void) => {
        mockToolEvent = listener;
        return mockUnsubscribe;
      },
    );
  });

  it("captures through the existing touch-and-hold gesture", async () => {
    mockCameraProviderType = "vision";
    mockDetectDevice.mockResolvedValue({
      model: "BrakeWise",
      cameraProvider: "vision",
      hasLaserApi: false,
      hasTreadMidi: false,
      usesLaserCapture: false,
      usesAutomaticTreadDepth: false,
      unreachableMessage: null,
    });
    const { getByTestId, queryByLabelText } = render(<CaptureScreen />);

    await waitFor(() => expect(getByTestId("mock-camera-preview")).toBeTruthy());
    // Brake photos are scored, so they stay on the borescope
    expect(queryByLabelText(/^Switch to/)).toBeNull();
    expect(mockFindBorescope).not.toHaveBeenCalled();
    expect(mockBoardSubscribe).not.toHaveBeenCalled();
    expect(mockBoardSetLight).not.toHaveBeenCalled();
    expect(mockPreviewProps.backCameraOnly).toBeFalsy();
    expect(mockSetIlluminationBrightness).not.toHaveBeenCalledWith(70);
    fireEvent(getByTestId("camera-capture-surface"), "longPress");

    await waitFor(() => expect(mockTakePhoto).toHaveBeenCalledTimes(1));
    expect(mockCreatePhoto).toHaveBeenCalledTimes(1);
    expect(mockCreatePhoto).toHaveBeenCalledWith(
      expect.objectContaining({
        targetDistanceMm: null,
        distanceMessage:
          "Distance not attempted: BrakeWise captured without a laser tool.",
        retakeAttempts: 0,
      }),
    );
    expect(mockRouterBack).toHaveBeenCalledTimes(1);
    expect(mockRouterReplace).not.toHaveBeenCalled();
    expect(mockSetIlluminationBrightness).toHaveBeenLastCalledWith(0);
  });

  it("carries the number of prior wheel captures into a retake", async () => {
    mockCameraProviderType = "vision";
    mockDetectDevice.mockResolvedValue({
      model: "BrakeWise",
      cameraProvider: "vision",
      hasLaserApi: false,
      hasTreadMidi: false,
      usesLaserCapture: false,
      usesAutomaticTreadDepth: false,
      unreachableMessage: null,
    });
    mockGetRetakeCountForNewPhoto.mockReturnValue(1);
    const { getByTestId } = render(<CaptureScreen />);

    await waitFor(() => expect(getByTestId("mock-camera-preview")).toBeTruthy());
    fireEvent(getByTestId("camera-capture-surface"), "longPress");

    await waitFor(() => expect(mockCreatePhoto).toHaveBeenCalledTimes(1));
    expect(mockGetRetakeCountForNewPhoto).toHaveBeenCalledWith(
      "session-1",
      "driver_front",
    );
    expect(mockCreatePhoto).toHaveBeenCalledWith(
      expect.objectContaining({ retakeAttempts: 1 }),
    );
  });

  it("analyzes the laser frame and uploads only the clean second frame", async () => {
    mockTakePhoto
      .mockResolvedValueOnce({
        uri: "file:///camera/laser.jpg",
        timestamp: 1,
      })
      .mockResolvedValueOnce({
        uri: "file:///camera/clean.jpg",
        timestamp: 2,
      });
    const { getByTestId, unmount } = render(<CaptureScreen />);

    await waitFor(() => expect(getByTestId("mock-camera-preview")).toBeTruthy());
    await act(async () => {
      mockToolEvent?.({ type: "lasersOn", receivedAt: 100 });
      mockToolEvent?.({ type: "captureImage", receivedAt: 200 });
      mockToolEvent?.({ type: "captureImage", receivedAt: 201 });
    });

    await waitFor(() => expect(mockTakePhoto).toHaveBeenCalledTimes(2));
    expect(mockAnalyzeLaserPhoto).toHaveBeenCalledWith(
      "file:///camera/laser.jpg",
    );
    expect(mockRequestLasersOff).toHaveBeenCalledTimes(1);
    expect(mockWaitForPreviewFrames).toHaveBeenCalledWith(2);
    expect(mockMovedUris).toEqual(["file:///camera/clean.jpg"]);
    expect(mockDeletedUris).toEqual(["file:///camera/laser.jpg"]);
    expect(mockCreatePhoto).toHaveBeenCalledTimes(1);
    expect(mockCreatePhoto).toHaveBeenCalledWith(
      expect.objectContaining({
        localUri: expect.stringContaining("ABC123_driver_front_"),
        targetDistanceMm: 72.5,
        distanceMessage: "Measured 72.5 mm; candidates=2",
        retakeAttempts: 0,
      }),
    );
    expect(mockProcessPhoto).toHaveBeenCalledWith("photo-1");
    expect(mockRouterReplace).toHaveBeenCalledWith({
      pathname: "/capture-complete",
      params: { photoId: "photo-1" },
    });
    expect(mockSetIlluminationBrightness).toHaveBeenLastCalledWith(0);

    unmount();
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
    expect(mockSetIlluminationBrightness).toHaveBeenLastCalledWith(0);
  });

  it("requires another hardware capture until both laser spots are usable", async () => {
    mockTakePhoto
      .mockResolvedValueOnce({
        uri: "file:///camera/invalid-laser.jpg",
        timestamp: 1,
      })
      .mockResolvedValueOnce({
        uri: "file:///camera/valid-laser.jpg",
        timestamp: 2,
      })
      .mockResolvedValueOnce({
        uri: "file:///camera/clean.jpg",
        timestamp: 3,
      });
    mockAnalyzeLaserPhoto
      .mockResolvedValueOnce({
        targetDistanceMm: null,
        distanceMessage:
          "No distance: only 1 candidate looks like a laser spot",
        candidateCount: 1,
      })
      .mockResolvedValueOnce({
        targetDistanceMm: 72.5,
        distanceMessage: "Measured 72.5 mm; candidates=2",
        candidateCount: 2,
      });
    const { getByTestId, getByText } = render(<CaptureScreen />);

    await waitFor(() => expect(getByTestId("mock-camera-preview")).toBeTruthy());
    await act(async () => {
      mockToolEvent?.({ type: "lasersOn", receivedAt: 100 });
      mockToolEvent?.({ type: "captureImage", receivedAt: 200 });
    });

    await waitFor(() =>
      expect(getByText("Retake required — no photo was uploaded")).toBeTruthy(),
    );
    expect(getByTestId("laser-retake-reason").props.children).toBe(
      "No distance: only 1 candidate looks like a laser spot",
    );
    expect(mockTakePhoto).toHaveBeenCalledTimes(1);
    expect(mockWaitForPreviewFrames).not.toHaveBeenCalled();
    expect(mockCreatePhoto).not.toHaveBeenCalled();
    expect(mockProcessPhoto).not.toHaveBeenCalled();
    expect(mockRouterReplace).not.toHaveBeenCalled();
    expect(mockDeletedUris).toEqual(["file:///camera/invalid-laser.jpg"]);

    await act(async () => {
      mockToolEvent?.({ type: "lasersOn", receivedAt: 300 });
      mockToolEvent?.({ type: "captureImage", receivedAt: 400 });
    });

    await waitFor(() => expect(mockCreatePhoto).toHaveBeenCalledTimes(1));
    expect(mockTakePhoto).toHaveBeenCalledTimes(3);
    expect(mockWaitForPreviewFrames).toHaveBeenCalledTimes(1);
    expect(mockProcessPhoto).toHaveBeenCalledWith("photo-1");
    expect(mockRouterReplace).toHaveBeenCalledWith({
      pathname: "/capture-complete",
      params: { photoId: "photo-1" },
    });
  });

  it("returns BrakeWise to the session instead of forcing the tread workflow", async () => {
    mockCameraProviderType = "vision";
    mockDetectDevice.mockResolvedValue({
      model: "BrakeWise",
      cameraProvider: "vision",
      hasLaserApi: true,
      hasTreadMidi: false,
      usesLaserCapture: false,
      usesAutomaticTreadDepth: false,
      unreachableMessage: null,
    });
    const { getByTestId } = render(<CaptureScreen />);

    await waitFor(() => expect(getByTestId("mock-camera-preview")).toBeTruthy());
    fireEvent(getByTestId("camera-capture-surface"), "longPress");

    await waitFor(() => expect(mockRouterBack).toHaveBeenCalledTimes(1));
  });

  describe("BrakeWise Plus", () => {
    const boardDevice = {
      model: "BrakeWisePlus",
      cameraProvider: "board",
      hasLaserApi: true,
      hasTreadMidi: true,
      usesLaserCapture: false,
      usesAutomaticTreadDepth: true,
      unreachableMessage: null,
    };

    beforeEach(() => {
      mockDetectDevice.mockResolvedValue(boardDevice);
      mockTakePhoto.mockResolvedValue({
        uri: "file:///cache/brakewise-plus-still.jpg",
        width: 1600,
        height: 1200,
        timestamp: 1,
      });
    });

    it("takes the picture with the tool's camera when its button is pressed", async () => {
      const { getByTestId, getByText, unmount } = render(<CaptureScreen />);

      await waitFor(() => expect(getByTestId("mock-camera-preview")).toBeTruthy());
      expect(mockProvidersUsed).toContain("board");
      expect(
        getByText("Press the tool button, or tap and hold the video, to capture"),
      ).toBeTruthy();
      expect(mockBoardSetLight).toHaveBeenCalledWith(100);
      // No lasers: the MIDI tool's events are not used.
      expect(mockSubscribe).not.toHaveBeenCalled();

      await act(async () => {
        mockBoardEvent?.({ type: "connected" });
      });
      expect(mockTakePhoto).not.toHaveBeenCalled();

      await act(async () => {
        mockBoardEvent?.({ type: "buttonPressed", count: 3 });
      });

      await waitFor(() => expect(mockCreatePhoto).toHaveBeenCalledTimes(1));
      expect(mockTakePhoto).toHaveBeenCalledTimes(1);
      expect(mockAnalyzeLaserPhoto).not.toHaveBeenCalled();
      expect(mockCreatePhoto).toHaveBeenCalledWith(
        expect.objectContaining({
          targetDistanceMm: null,
          distanceMessage: "Distance not attempted: BrakeWise Plus has no laser.",
        }),
      );
      expect(mockMovedUris).toEqual(["file:///cache/brakewise-plus-still.jpg"]);
      expect(mockRouterReplace).toHaveBeenCalledWith({
        pathname: "/capture-complete",
        params: { photoId: "photo-1" },
      });

      unmount();
      expect(mockBoardUnsubscribe).toHaveBeenCalledTimes(1);
      expect(mockBoardSetLight).toHaveBeenLastCalledWith(0);
    });

    it("also captures with touch and hold", async () => {
      const { getByTestId } = render(<CaptureScreen />);

      await waitFor(() => expect(getByTestId("mock-camera-preview")).toBeTruthy());
      fireEvent(getByTestId("camera-capture-surface"), "longPress");

      await waitFor(() => expect(mockCreatePhoto).toHaveBeenCalledTimes(1));
    });

    it("switches between the camera head's lenses", async () => {
      mockBoardGetStatus.mockResolvedValue({ lens: "side" });
      const { getByLabelText } = render(<CaptureScreen />);

      await waitFor(() => expect(getByLabelText("Switch to front lens")).toBeTruthy());
      fireEvent.press(getByLabelText("Switch to front lens"));

      await waitFor(() => expect(getByLabelText("Switch to side lens")).toBeTruthy());
      expect(mockBoardSelectLens).toHaveBeenCalledWith("front");
    });

    it("shows why the tool's light could not be set, and clears it once set", async () => {
      mockBoardSetLight.mockRejectedValueOnce(
        new Error("The BrakeWise Plus tool did not answer LED"),
      );
      const { getByLabelText, getByTestId, queryByTestId } = render(<CaptureScreen />);

      await waitFor(() =>
        expect(getByTestId("light-error").props.children).toBe(
          "Light not set: The BrakeWise Plus tool did not answer LED",
        ),
      );

      fireEvent.press(getByLabelText("Light 50 percent"));
      await waitFor(() => expect(queryByTestId("light-error")).toBeNull());
      expect(mockBoardSetLight).toHaveBeenLastCalledWith(50);

      // Back to the default for the tests that follow.
      fireEvent.press(getByLabelText("Light 100 percent"));
      await waitFor(() => expect(mockBoardSetLight).toHaveBeenLastCalledWith(100));
    });

    it("sets the tool's light to the level the tech picks", async () => {
      const { getByLabelText, unmount } = render(<CaptureScreen />);

      await waitFor(() => expect(getByLabelText("Light 25 percent")).toBeTruthy());
      expect(mockBoardSetLight).toHaveBeenLastCalledWith(100);

      fireEvent.press(getByLabelText("Light 25 percent"));
      await waitFor(() => expect(mockBoardSetLight).toHaveBeenLastCalledWith(25));
      expect(getByLabelText("Light 25 percent").props.accessibilityState).toEqual(
        expect.objectContaining({ selected: true }),
      );

      fireEvent.press(getByLabelText("Light off"));
      await waitFor(() => expect(mockBoardSetLight).toHaveBeenLastCalledWith(0));
      unmount();

      // The next wheel opens at the level picked last.
      mockBoardSetLight.mockClear();
      const next = render(<CaptureScreen />);
      await waitFor(() => expect(next.getByLabelText("Light off")).toBeTruthy());
      expect(mockBoardSetLight).toHaveBeenCalledWith(0);
      expect(mockBoardSetLight).not.toHaveBeenCalledWith(100);

      // Back to the default for the tests that follow.
      fireEvent.press(next.getByLabelText("Light 100 percent"));
      await waitFor(() => expect(mockBoardSetLight).toHaveBeenLastCalledWith(100));
      next.unmount();
    });

    it("explains a plugged-in tool that does not answer", async () => {
      mockDetectDevice.mockResolvedValue({
        ...boardDevice,
        unreachableMessage:
          "Allow Local Network for BrakeWise in Settings to use the BrakeWise Plus tool.",
      });
      const { getByText, queryByTestId } = render(<CaptureScreen />);

      await waitFor(() =>
        expect(
          getByText(
            "Allow Local Network for BrakeWise in Settings to use the BrakeWise Plus tool.",
          ),
        ).toBeTruthy(),
      );
      expect(getByText("Retry")).toBeTruthy();
      expect(queryByTestId("mock-camera-preview")).toBeNull();
      expect(mockBoardSubscribe).not.toHaveBeenCalled();
      expect(mockBoardSetLight).not.toHaveBeenCalled();
    });
  });

  describe("note photos", () => {
    const currentProvider = () => mockProvidersUsed[mockProvidersUsed.length - 1];

    beforeEach(() => {
      mockSearchParams = {
        sessionId: "session-1",
        noteId: "note-1",
        purpose: "note",
      };
      mockFindBorescope.mockReset().mockResolvedValue(null);
    });

    it("captures with the device camera, skipping the tool and scoring", async () => {
      const { getByTestId, getByText, queryByLabelText } = render(
        <CaptureScreen />,
      );

      await waitFor(() => expect(getByTestId("mock-camera-preview")).toBeTruthy());
      expect(getByText("Note Photo")).toBeTruthy();
      expect(currentProvider()).toBe("vision");
      expect(mockPreviewProps.backCameraOnly).toBe(true);
      // Nothing to switch to without a borescope
      expect(queryByLabelText(/^Switch to/)).toBeNull();
      expect(mockDetectDevice).not.toHaveBeenCalled();
      expect(mockSetIlluminationBrightness).not.toHaveBeenCalled();

      fireEvent(getByTestId("camera-capture-surface"), "longPress");

      await waitFor(() => expect(mockRouterBack).toHaveBeenCalledTimes(1));
      expect(mockPersistNotePhoto).toHaveBeenCalledWith("note-1", {
        uri: "file:///camera/photo.jpg",
        timestamp: 1,
      });
      expect(mockCreatePhoto).not.toHaveBeenCalled();
      expect(mockProcessPhoto).not.toHaveBeenCalled();
      expect(mockRouterReplace).not.toHaveBeenCalled();
    });

    it("opens on the device camera even with a borescope attached", async () => {
      mockFindBorescope.mockResolvedValue("uvc");
      const { getByLabelText, getByTestId } = render(<CaptureScreen />);

      await waitFor(() => expect(getByTestId("mock-camera-preview")).toBeTruthy());
      expect(currentProvider()).toBe("vision");
      expect(mockPreviewProps.backCameraOnly).toBe(true);
      expect(getByLabelText("Switch to borescope")).toBeTruthy();
    });

    it("switches to the borescope and back", async () => {
      mockFindBorescope.mockResolvedValue("uvc");
      const { getByLabelText, getByTestId, getByText } = render(
        <CaptureScreen />,
      );
      await waitFor(() => expect(getByLabelText("Switch to borescope")).toBeTruthy());

      fireEvent.press(getByLabelText("Switch to borescope"));

      await waitFor(() =>
        expect(getByLabelText("Switch to device camera")).toBeTruthy(),
      );
      expect(getByText("Device camera")).toBeTruthy();
      expect(currentProvider()).toBe("uvc");
      expect(mockPreviewProps.backCameraOnly).toBe(false);

      fireEvent.press(getByLabelText("Switch to device camera"));

      await waitFor(() => expect(getByLabelText("Switch to borescope")).toBeTruthy());
      expect(currentProvider()).toBe("vision");
      expect(mockPreviewProps.backCameraOnly).toBe(true);

      fireEvent(getByTestId("camera-capture-surface"), "longPress");
      await waitFor(() => expect(mockPersistNotePhoto).toHaveBeenCalledTimes(1));
    });

    it("switches to a BrakeWise Plus camera when the tool is the borescope", async () => {
      mockFindBorescope.mockResolvedValue("board");
      const { getByLabelText } = render(<CaptureScreen />);
      await waitFor(() => expect(getByLabelText("Switch to borescope")).toBeTruthy());

      fireEvent.press(getByLabelText("Switch to borescope"));

      await waitFor(() =>
        expect(getByLabelText("Switch to device camera")).toBeTruthy(),
      );
      expect(currentProvider()).toBe("board");
      // Note photos leave the tool's light and button alone.
      expect(mockBoardSetLight).not.toHaveBeenCalled();
      expect(mockBoardSubscribe).not.toHaveBeenCalled();
    });

    it("goes back to the device camera on Retry once the borescope is unplugged", async () => {
      mockFindBorescope.mockResolvedValue("uvc");
      const { getByLabelText, getByText, queryByLabelText } = render(
        <CaptureScreen />,
      );
      await waitFor(() => expect(getByLabelText("Switch to borescope")).toBeTruthy());
      fireEvent.press(getByLabelText("Switch to borescope"));
      await waitFor(() =>
        expect(getByLabelText("Switch to device camera")).toBeTruthy(),
      );

      // The borescope is pulled out mid-preview
      mockFindBorescope.mockResolvedValue(null);
      act(() => mockPreviewProps.onError?.(new Error("No USB camera detected")));
      await waitFor(() => expect(getByText("Retry")).toBeTruthy());
      fireEvent.press(getByText("Retry"));

      await waitFor(() => expect(mockPreviewProps.backCameraOnly).toBe(true));
      expect(currentProvider()).toBe("vision");
      expect(queryByLabelText(/^Switch to/)).toBeNull();
    });
  });

  describe("BrakeWise Plus required (EXPO_PUBLIC_REQUIRE_BRAKEWISE_PLUS)", () => {
    const currentProvider = () => mockProvidersUsed[mockProvidersUsed.length - 1];

    beforeEach(() => {
      process.env.EXPO_PUBLIC_REQUIRE_BRAKEWISE_PLUS = "1";
      mockFindBorescope.mockReset().mockResolvedValue(null);
    });

    it("asks for the tool instead of using another camera for brake photos", async () => {
      mockDetectDevice.mockResolvedValue({
        model: "BrakeWise",
        cameraProvider: "vision",
        hasLaserApi: false,
        hasTreadMidi: false,
        usesLaserCapture: false,
        usesAutomaticTreadDepth: false,
        unreachableMessage: null,
      });
      const { getByText, queryByTestId } = render(<CaptureScreen />);

      await waitFor(() => expect(getByText("BrakeWise Plus Tool Needed")).toBeTruthy());
      expect(
        getByText("Plug the BrakeWise Plus tool into this device, then tap Retry."),
      ).toBeTruthy();
      expect(queryByTestId("mock-camera-preview")).toBeNull();
      expect(mockProvidersUsed).not.toContain("vision");
      expect(mockProvidersUsed).not.toContain("uvc");
    });

    it("opens the tool's camera once it is plugged in and Retry is tapped", async () => {
      mockDetectDevice.mockResolvedValueOnce({
        model: "BrakeWise",
        cameraProvider: "vision",
        hasLaserApi: false,
        hasTreadMidi: false,
        usesLaserCapture: false,
        usesAutomaticTreadDepth: false,
        unreachableMessage: null,
      });
      mockDetectDevice.mockResolvedValueOnce({
        model: "BrakeWisePlus",
        cameraProvider: "board",
        hasLaserApi: false,
        hasTreadMidi: true,
        usesLaserCapture: false,
        usesAutomaticTreadDepth: true,
        unreachableMessage: null,
      });
      const { getByTestId, getByText } = render(<CaptureScreen />);
      await waitFor(() => expect(getByText("Retry")).toBeTruthy());

      fireEvent.press(getByText("Retry"));

      await waitFor(() => expect(getByTestId("mock-camera-preview")).toBeTruthy());
      expect(currentProvider()).toBe("board");
    });

    it("never offers the device camera for note photos", async () => {
      mockSearchParams = { sessionId: "session-1", noteId: "note-1", purpose: "note" };
      const { getByText, queryByTestId } = render(<CaptureScreen />);

      await waitFor(() => expect(getByText("BrakeWise Plus Tool Needed")).toBeTruthy());
      expect(queryByTestId("mock-camera-preview")).toBeNull();
      expect(mockProvidersUsed).not.toContain("vision");
    });

    it("takes note photos with the tool, with no camera switch", async () => {
      mockSearchParams = { sessionId: "session-1", noteId: "note-1", purpose: "note" };
      mockFindBorescope.mockResolvedValue("board");
      const { getByTestId, queryByLabelText } = render(<CaptureScreen />);

      await waitFor(() => expect(getByTestId("mock-camera-preview")).toBeTruthy());
      expect(currentProvider()).toBe("board");
      expect(mockPreviewProps.backCameraOnly).toBe(false);
      expect(queryByLabelText(/^Switch to/)).toBeNull();
      expect(mockProvidersUsed).not.toContain("vision");
    });
  });
});
