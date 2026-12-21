import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { Platform } from "react-native";

import { ScanModal, type ScanMode } from "../components/ScanModal";
import { ARC_SWEEP_DEGREES, arcAspectRatio } from "../utils/arcGuide";

const mockScanLicensePlate = jest.fn();
const mockScanVin = jest.fn();
const mockScanTire = jest.fn();
const mockScanTireField = jest.fn();
const mockCapturePhoto = jest.fn();
const mockDispose = jest.fn();
const mockRequestPermission = jest.fn();
const mockUseCameraDevice = jest.fn();
const mockDeletedFiles: string[] = [];
const mockCamera: {
  isActive: boolean;
  orientationSource: string;
  torchMode?: string;
  photoOutput?: unknown;
  onStarted?: () => void;
  onStopped?: () => void;
} = {
  isActive: false,
  orientationSource: "",
};
let mockHasPermission = true;
const mockSetOrientationLocked = jest.fn();

jest.mock("react-native-vision-camera", () => {
  const { useMemo } = jest.requireActual<typeof import("react")>("react");
  return {
    Camera: (props: {
      isActive: boolean;
      orientationSource: string;
      torchMode?: string;
      outputs: unknown[];
      onStarted?: () => void;
      onStopped?: () => void;
    }) => {
      mockCamera.isActive = props.isActive;
      mockCamera.orientationSource = props.orientationSource;
      mockCamera.torchMode = props.torchMode;
      mockCamera.photoOutput = props.outputs[0];
      mockCamera.onStarted = props.onStarted;
      mockCamera.onStopped = props.onStopped;
      return null;
    },
    useCameraDevice: (position: string) => mockUseCameraDevice(position),
    useCameraPermission: () => ({
      hasPermission: mockHasPermission,
      requestPermission: mockRequestPermission,
    }),
    // Like the real hook: one output for as long as its caller stays mounted.
    usePhotoOutput: () => useMemo(() => ({ capturePhoto: mockCapturePhoto }), []),
  };
});

jest.mock("expo-file-system", () => ({
  File: class MockFile {
    uri: string;
    exists = true;
    constructor(uri: string) {
      this.uri = uri;
    }
    delete() {
      mockDeletedFiles.push(this.uri);
    }
  },
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("../modules/orientation-lock", () => ({
  setOrientationLocked: (locked: boolean) => mockSetOrientationLocked(locked),
}));

jest.mock("../services/vehicleScan", () => ({
  scanLicensePlate: (...args: unknown[]) => mockScanLicensePlate(...args),
  scanVin: (...args: unknown[]) => mockScanVin(...args),
  scanTire: (...args: unknown[]) => mockScanTire(...args),
  scanTireField: (...args: unknown[]) => mockScanTireField(...args),
}));

const MODES = [
  {
    mode: "plate" as const,
    scan: mockScanLicensePlate,
    otherScan: mockScanVin,
    result: { licensePlate: "ABC1234", bestGuess: "ABC1234" },
    delivered: { licensePlate: "ABC1234" },
    title: "Scan License Plate",
    hint: "Center the license plate in the frame",
    reading: "Reading plate…",
    failed: "Couldn't read the plate. Try again or enter it manually.",
  },
  {
    mode: "vin" as const,
    scan: mockScanVin,
    otherScan: mockScanLicensePlate,
    result: {
      vin: "4T1B11HKXKU000001",
      make: "Toyota",
      model: "Camry",
      year: 2019,
    },
    get delivered() {
      return this.result;
    },
    title: "Scan VIN",
    hint: "Line up the VIN (windshield or door jamb) in the frame",
    reading: "Reading VIN…",
    failed: "Couldn't read the VIN. Try again or enter it manually.",
  },
  {
    mode: "tire" as const,
    scan: mockScanTire,
    otherScan: mockScanTireField,
    result: {
      brand: { value: "General", confirmed: true, image: null },
      model: { value: "AltiMAX RT45", confirmed: true, image: null },
      size: { value: "235/45R19", confirmed: true, image: null },
      loadSpeed: { value: "95H", confirmed: true, image: null },
      dateCode: { value: null, confirmed: false, image: null },
    },
    delivered: {
      brand: "General",
      model: "AltiMAX RT45",
      size: "235/45R19",
      loadSpeed: "95H",
      dot: null,
    },
    title: "Tire Scan",
    hint: "Line up the tire's outer edge with the circle, facing it square on",
    reading: "Reading tire…",
    failed: "Couldn't read the tire. Try again or enter it manually.",
  },
];

const mockCropAsync = jest.fn();
const mockRotateAsync = jest.fn();
const mockResizeAsync = jest.fn();

// Tests run as iOS: the photo's image holds 4000×3000 sensor pixels with an
// orientation flag, and only the redrawn upright 3000×4000 image can be
// cropped. Full and cropped saves go to different temp files.
function mockPhoto() {
  const upright = {
    width: 3000,
    height: 4000,
    cropAsync: mockCropAsync.mockResolvedValue({
      saveToTemporaryFileAsync: jest.fn().mockResolvedValue("/tmp/crop.jpg"),
      resizeAsync: mockResizeAsync.mockResolvedValue({
        saveToTemporaryFileAsync: jest.fn().mockResolvedValue("/tmp/crop.jpg"),
        dispose: jest.fn(),
      }),
      dispose: jest.fn(),
    }),
    saveToTemporaryFileAsync: jest.fn().mockResolvedValue("/tmp/scan.jpg"),
    dispose: jest.fn(),
  };
  return {
    toImageAsync: jest.fn().mockResolvedValue({
      width: 4000,
      height: 3000,
      rotateAsync: mockRotateAsync.mockResolvedValue(upright),
      dispose: jest.fn(),
    }),
    dispose: mockDispose,
  };
}

// Lay out a 300×400 camera view with a 200×50 guide at (50, 100).
function layoutCameraAndGuide(
  getByTestId: ReturnType<typeof render>["getByTestId"],
) {
  fireEvent(getByTestId("scan-camera-view"), "layout", {
    nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 400 } },
  });
  fireEvent(getByTestId("scan-guide"), "layout", {
    nativeEvent: { layout: { x: 50, y: 100, width: 200, height: 50 } },
  });
}

function renderScanModal(
  mode: ScanMode,
  { onResult = jest.fn(), onClose = jest.fn() } = {},
) {
  switch (mode) {
    case "plate":
      return render(
        <ScanModal mode="plate" visible onClose={onClose} onResult={onResult} />,
      );
    case "vin":
      return render(
        <ScanModal mode="vin" visible onClose={onClose} onResult={onResult} />,
      );
    case "tire":
      return render(
        <ScanModal mode="tire" visible onClose={onClose} onResult={onResult} />,
      );
  }
}

describe.each(MODES)("ScanModal ($mode)", (config) => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDeletedFiles.length = 0;
    mockHasPermission = true;
    mockRequestPermission.mockResolvedValue(true);
    mockUseCameraDevice.mockReturnValue({ id: "back-camera" });
    mockCapturePhoto.mockImplementation(async () => mockPhoto());
  });

  it("uses the built-in back camera with mode-specific copy", () => {
    const { getByText } = renderScanModal(config.mode);

    expect(mockUseCameraDevice).toHaveBeenCalledWith("back");
    // Photos follow the UI's orientation so the guide maps onto them.
    expect(mockCamera.orientationSource).toBe("interface");
    expect(getByText(config.title)).toBeTruthy();
    expect(getByText(config.hint)).toBeTruthy();
  });

  it("captures on long-press of the preview instead of a shutter button", () => {
    const { getByText, queryByTestId } = renderScanModal(config.mode);

    expect(
      getByText("Tap and hold anywhere on the video to capture"),
    ).toBeTruthy();
    expect(queryByTestId("scan-shutter")).toBeNull();
  });

  it("ignores another long-press while a scan is in progress", async () => {
    let resolveScan!: (result: object) => void;
    config.scan.mockReturnValue(
      new Promise((resolve) => {
        resolveScan = resolve;
      }),
    );
    const { getByTestId, findByText } = renderScanModal(config.mode);
    layoutCameraAndGuide(getByTestId);

    fireEvent(getByTestId("scan-camera-view"), "longPress");
    await findByText(config.reading);
    fireEvent(getByTestId("scan-camera-view"), "longPress");

    expect(mockCapturePhoto).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveScan(config.result);
    });
  });

  it("scans only the part of the photo inside the guide, then deletes it", async () => {
    const onResult = jest.fn();
    config.scan.mockResolvedValue(config.result);
    const { getByTestId, findByTestId } = renderScanModal(config.mode, { onResult });
    layoutCameraAndGuide(getByTestId);

    fireEvent(getByTestId("scan-camera-view"), "longPress");

    // Everything but a VIN is reviewed first; the tech confirms it.
    if (config.mode !== "vin") fireEvent.press(await findByTestId("scan-review-use"));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(config.delivered));
    // Cropped after redrawing the iOS pixels upright. 10x scale; guide
    // (50,100)-(250,150) plus a 10% margin above and below; the tire guide
    // also 10% either side, and kept whole (under its 3000 px cap).
    expect(mockRotateAsync).toHaveBeenCalledWith(0, false);
    if (config.mode === "tire") {
      expect(mockCropAsync).toHaveBeenCalledWith(300, 950, 2700, 1550);
      expect(mockResizeAsync).not.toHaveBeenCalled();
    } else {
      expect(mockCropAsync).toHaveBeenCalledWith(500, 950, 2500, 1550);
      expect(mockResizeAsync).not.toHaveBeenCalled();
    }
    expect(config.scan.mock.calls[0][0]).toBe("file:///tmp/crop.jpg");
    expect(config.otherScan).not.toHaveBeenCalled();
    expect(mockDispose).toHaveBeenCalled();
    expect(mockDeletedFiles).toEqual(["file:///tmp/crop.jpg"]);
  });

  it("sends the full photo when the guide was never measured", async () => {
    const consoleWarn = jest.spyOn(console, "warn").mockImplementation();
    config.scan.mockResolvedValue(config.result);
    const { getByTestId } = renderScanModal(config.mode);

    fireEvent(getByTestId("scan-camera-view"), "longPress");

    await waitFor(() =>
      expect(config.scan.mock.calls[0]?.[0]).toBe("file:///tmp/scan.jpg"),
    );
    expect(mockCropAsync).not.toHaveBeenCalled();
    consoleWarn.mockRestore();
  });

  it("keeps the camera active until the photo is captured", async () => {
    let resolveCapture!: (photo: object) => void;
    mockCapturePhoto.mockReturnValue(
      new Promise((resolve) => {
        resolveCapture = resolve;
      }),
    );
    config.scan.mockResolvedValue(config.result);
    const { getByTestId, getByText } = renderScanModal(config.mode);
    layoutCameraAndGuide(getByTestId);

    fireEvent(getByTestId("scan-camera-view"), "longPress");

    // Stopping the session mid-capture aborts it on Android (CameraX)
    expect(getByText(config.reading)).toBeTruthy();
    expect(mockCamera.isActive).toBe(true);

    await act(async () => {
      resolveCapture(mockPhoto());
    });
    expect(config.scan.mock.calls[0][0]).toBe("file:///tmp/crop.jpg");
  });

  it("shows the failure state when the scan request rejects", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation();
    const onClose = jest.fn();
    config.scan.mockRejectedValue(new Error("network"));
    const { getByTestId, findByText } = renderScanModal(config.mode, {
      onClose,
    });

    fireEvent(getByTestId("scan-camera-view"), "longPress");
    fireEvent.press(await findByText("Enter Manually"));

    expect(onClose).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("asks for camera permission when it is missing", () => {
    mockHasPermission = false;
    const { getByText, queryByTestId } = renderScanModal(config.mode);

    expect(getByText("Camera Permission Required")).toBeTruthy();
    expect(queryByTestId("scan-camera-view")).toBeNull();
    expect(mockRequestPermission).toHaveBeenCalled();
  });
});

describe("ScanModal tire review", () => {
  const IMAGE = "data:image/jpeg;base64,/9j/";
  beforeEach(() => {
    jest.clearAllMocks();
    mockDeletedFiles.length = 0;
    mockHasPermission = true;
    mockUseCameraDevice.mockReturnValue({ id: "back-camera" });
    mockCapturePhoto.mockImplementation(async () => mockPhoto());
  });

  it("draws the tire guide as a circle", () => {
    const { getByTestId } = renderScanModal("tire");
    const style = [getByTestId("scan-guide").props.style].flat(3);
    expect(style).toContainEqual(expect.objectContaining({ borderRadius: expect.any(Number) }));
  });

  it("sizes the tire circle so its crop fills the camera view's short side", () => {
    const { getByTestId } = renderScanModal("tire");
    fireEvent(getByTestId("scan-camera-view"), "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 1200, height: 600 } },
    });
    // 98% of 600, less the 10% crop margin on each side.
    const style = [getByTestId("scan-guide").props.style].flat(3);
    expect(style).toContainEqual(expect.objectContaining({ width: 490 }));
  });

  it("shows each tire value with where it was read, marking guesses to check", async () => {
    const onResult = jest.fn();
    mockScanTire.mockResolvedValue({
      brand: { value: "Bridgestone", confirmed: true, image: IMAGE },
      model: { value: "DUELER H/T 685", confirmed: false, image: null },
      size: { value: "265/60R20", confirmed: true, image: IMAGE, clock: 7 },
      loadSpeed: { value: "112N", confirmed: true, image: IMAGE },
      dateCode: { value: "1025", confirmed: false, image: IMAGE },
    });
    const { getByTestId, findByTestId, queryByTestId, getByLabelText } = renderScanModal("tire", { onResult });
    layoutCameraAndGuide(getByTestId);
    fireEvent(getByTestId("scan-camera-view"), "longPress");

    expect((await findByTestId("scan-review-brand")).props.value).toBe("Bridgestone");
    expect(getByTestId("scan-review-image-size").props.source).toEqual({ uri: IMAGE });
    expect(queryByTestId("scan-review-image-model")).toBeNull();
    expect(getByTestId("scan-review-model").props.placeholder).toBe("Tire Model");
    expect(getByTestId("scan-review-check-model")).toBeTruthy();
    expect(getByTestId("scan-review-check-dateCode")).toBeTruthy();
    expect(queryByTestId("scan-review-check-size")).toBeNull();
    // Where on the tire to look: a dial, read out as the hour.
    expect(getByLabelText("At 7 o'clock on the tire")).toBeTruthy();
    expect(queryByTestId("scan-review-clock-brand")).toBeNull();
    expect(onResult).not.toHaveBeenCalled();

    // The tech corrects what the picture shows: 112H, not 112N.
    fireEvent.changeText(getByTestId("scan-review-loadSpeed"), "112h");
    fireEvent.press(getByTestId("scan-review-use"));
    expect(onResult).toHaveBeenCalledWith({
      brand: "Bridgestone",
      model: "DUELER H/T 685",
      size: "265/60R20",
      loadSpeed: "112H",
      dot: { week: 10, year: 2025 },
    });
  });

  it("shows where an unnamed model is printed, for the tech to type", async () => {
    mockScanTire.mockResolvedValue({
      brand: { value: "Kenda", confirmed: true, image: null },
      model: { value: null, confirmed: false, image: IMAGE },
      size: { value: null, confirmed: false, image: null },
      loadSpeed: { value: null, confirmed: false, image: null },
      dateCode: { value: null, confirmed: false, image: null },
    });
    const { getByTestId, findByTestId, queryByTestId } = renderScanModal("tire");
    layoutCameraAndGuide(getByTestId);
    fireEvent(getByTestId("scan-camera-view"), "longPress");

    expect((await findByTestId("scan-review-image-model")).props.source).toEqual({ uri: IMAGE });
    expect(getByTestId("scan-review-model").props.value).toBe("");
    expect(getByTestId("scan-review-model").props.placeholder).toBe("Tire Model: type it from the picture");
    expect(queryByTestId("scan-review-check-model")).toBeNull();
  });

  const EMPTY = { value: null, confirmed: false, image: null };

  // Scan a tire that read only its brand, and wait for the review.
  async function scanTireToReview(onResult = jest.fn()) {
    mockScanTire.mockResolvedValue({
      brand: { value: "Bridgestone", confirmed: true, image: IMAGE, clock: 12 },
      model: EMPTY,
      size: { value: "265/60R2O", confirmed: false, image: IMAGE, clock: 7 },
      loadSpeed: EMPTY,
      dateCode: EMPTY,
    });
    const screen = renderScanModal("tire", { onResult });
    layoutCameraAndGuide(screen.getByTestId);
    fireEvent(screen.getByTestId("scan-camera-view"), "longPress");
    await screen.findByTestId("scan-review-use");
    return screen;
  }

  it("opens the review even when the tire scan read nothing, to scan each value", async () => {
    mockScanTire.mockResolvedValue({
      brand: EMPTY, model: EMPTY, size: EMPTY, loadSpeed: EMPTY, dateCode: EMPTY,
    });
    const { getByTestId, findByTestId } = renderScanModal("tire");
    layoutCameraAndGuide(getByTestId);
    fireEvent(getByTestId("scan-camera-view"), "longPress");

    expect(await findByTestId("scan-review-use")).toBeTruthy();
    for (const key of ["brand", "model", "size", "loadSpeed", "dateCode"]) {
      expect(getByTestId(`scan-review-${key}`).props.value).toBe("");
      expect(getByTestId(`scan-review-scan-${key}`)).toBeTruthy();
    }
  });

  it("suggests the brands and models a scan matches against, for what it couldn't read", async () => {
    const onResult = jest.fn();
    mockScanTire.mockResolvedValue({
      brand: EMPTY, model: EMPTY, size: EMPTY, loadSpeed: EMPTY, dateCode: EMPTY,
    });
    const { getByTestId, findByTestId, getByLabelText, queryByLabelText } = renderScanModal("tire", {
      onResult,
    });
    layoutCameraAndGuide(getByTestId);
    fireEvent(getByTestId("scan-camera-view"), "longPress");
    await findByTestId("scan-review-use");

    // A model names its brand: picking one fills in the brand too.
    fireEvent.changeText(getByTestId("scan-review-model"), "altimax rt45");
    fireEvent.press(getByLabelText("Use ALTIMAX RT45, General"));
    expect(getByTestId("scan-review-model").props.value).toBe("ALTIMAX RT45");
    expect(getByTestId("scan-review-brand").props.value).toBe("General");
    expect(queryByLabelText("Tire Model suggestions")).toBeNull();

    fireEvent.changeText(getByTestId("scan-review-brand"), "m");
    expect(queryByLabelText("Tire Make suggestions")).toBeNull();
    fireEvent.changeText(getByTestId("scan-review-brand"), "mich");
    fireEvent.press(getByLabelText("Use Michelin"));
    expect(getByTestId("scan-review-brand").props.value).toBe("Michelin");

    fireEvent.press(getByTestId("scan-review-use"));
    expect(onResult).toHaveBeenCalledWith(
      expect.objectContaining({ brand: "Michelin", model: "ALTIMAX RT45" }),
    );
  });

  it("suggests the read brand's models and keeps that brand", async () => {
    const { getByTestId, getByLabelText, queryByLabelText, getAllByLabelText } =
      await scanTireToReview();

    fireEvent.changeText(getByTestId("scan-review-model"), "dueler h/t 68");
    // All six, in a list that scrolls past the first four.
    expect(getAllByLabelText(/^Use DUELER H\/T 68/)).toHaveLength(6);
    expect(queryByLabelText(/^Use .*, (?!Bridgestone$)/)).toBeNull();
    fireEvent.press(getByLabelText("Use DUELER H/T 685, Bridgestone"));
    expect(getByTestId("scan-review-model").props.value).toBe("DUELER H/T 685");
    expect(getByTestId("scan-review-brand").props.value).toBe("Bridgestone");
  });

  it("formats a size as it's typed and suggests the sizes NHTSA lists", async () => {
    const onResult = jest.fn();
    const { getByTestId, getByLabelText, queryByLabelText, getAllByLabelText } =
      await scanTireToReview(onResult);

    // Just the digits: the / and R go in.
    fireEvent.changeText(getByTestId("scan-review-size"), "26560");
    expect(getByTestId("scan-review-size").props.value).toBe("265/60");
    expect(getAllByLabelText(/^Use 265\/60/)).toHaveLength(3);
    fireEvent.press(getByLabelText("Use 265/60R20"));
    expect(getByTestId("scan-review-size").props.value).toBe("265/60R20");
    expect(queryByLabelText("Size suggestions")).toBeNull();

    // A whole size has nothing left to suggest.
    fireEvent.changeText(getByTestId("scan-review-size"), "2656020");
    expect(getByTestId("scan-review-size").props.value).toBe("265/60R20");
    expect(queryByLabelText("Size suggestions")).toBeNull();

    fireEvent.press(getByTestId("scan-review-use"));
    expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ size: "265/60R20" }));
  });

  it("reads a wrong value again from a close-up", async () => {
    mockScanTireField.mockResolvedValue({ value: "265/60R20", confirmed: true, image: IMAGE, clock: null });
    const screen = await scanTireToReview();
    expect(screen.getByTestId("scan-review-check-size")).toBeTruthy();
    expect(mockCamera.isActive).toBe(false);

    fireEvent.press(screen.getByTestId("scan-review-scan-size"));
    // The camera comes back for just the size, with the arc guide.
    expect(mockCamera.isActive).toBe(true);
    expect(screen.getByText("Scan Size")).toBeTruthy();
    expect(screen.getByText("Align the size (like 225/45R17) text right-side-up along the arc")).toBeTruthy();
    expect(screen.getByTestId("scan-guide").props.style).toContainEqual(
      expect.objectContaining({ aspectRatio: arcAspectRatio(ARC_SWEEP_DEGREES.size) }),
    );
    layoutCameraAndGuide(screen.getByTestId);
    fireEvent(screen.getByTestId("scan-camera-view"), "longPress");

    // Back on the review with the close-up's read; the rest is unchanged.
    await waitFor(() => expect(screen.getByTestId("scan-review-size").props.value).toBe("265/60R20"));
    expect(mockScanTireField).toHaveBeenCalledWith("file:///tmp/crop.jpg", "size");
    expect(mockScanTire).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("scan-review-check-size")).toBeNull();
    expect(screen.queryByTestId("scan-review-clock-size")).toBeNull();
    expect(screen.getByTestId("scan-review-clock-brand")).toBeTruthy();
    expect(screen.getByTestId("scan-review-brand").props.value).toBe("Bridgestone");
    expect(mockDeletedFiles).toEqual(["file:///tmp/crop.jpg", "file:///tmp/crop.jpg"]);
  });

  it("reads the DOT date from a close-up of the DOT code", async () => {
    const onResult = jest.fn();
    mockScanTireField.mockResolvedValue({ value: "1025", confirmed: true, image: IMAGE, clock: null });
    const screen = await scanTireToReview(onResult);

    fireEvent.press(screen.getByTestId("scan-review-scan-dateCode"));
    expect(screen.getByText("Scan DOT Date")).toBeTruthy();
    layoutCameraAndGuide(screen.getByTestId);
    fireEvent(screen.getByTestId("scan-camera-view"), "longPress");

    await waitFor(() => expect(screen.getByTestId("scan-review-dateCode").props.value).toBe("1025"));
    expect(mockScanTireField).toHaveBeenCalledWith("file:///tmp/crop.jpg", "dateCode");
    // The enhanced close-up is the date's picture.
    expect(screen.getByTestId("scan-review-image-dateCode").props.source).toEqual({ uri: IMAGE });
    fireEvent.press(screen.getByTestId("scan-review-use"));
    expect(onResult).toHaveBeenCalledWith(
      expect.objectContaining({
        brand: "Bridgestone",
        dot: { week: 10, year: 2025 },
      }),
    );
  });

  it("goes back to the review from a close-up, dropping a read still in flight", async () => {
    let resolveField!: (field: object) => void;
    mockScanTireField.mockReturnValue(
      new Promise((resolve) => {
        resolveField = resolve;
      }),
    );
    const onClose = jest.fn();
    const screen = await scanTireToReview();
    fireEvent.press(screen.getByTestId("scan-review-scan-model"));
    layoutCameraAndGuide(screen.getByTestId);
    fireEvent(screen.getByTestId("scan-camera-view"), "longPress");
    await screen.findByText("Reading the model…");

    // The header's Back (not Cancel) returns to the review; nothing closes.
    fireEvent.press(screen.getByLabelText("Back to the tire review"));
    await act(async () => {
      resolveField({ value: "DUELER H/T 685", confirmed: true, image: null });
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("scan-review-model").props.value).toBe("");
    expect(screen.getByTestId("scan-review-brand").props.value).toBe("Bridgestone");
    expect(mockCamera.isActive).toBe(false);
  });

  it("offers Try Again or the review when a close-up reads nothing", async () => {
    mockScanTireField.mockResolvedValue(null);
    const screen = await scanTireToReview();
    fireEvent.press(screen.getByTestId("scan-review-scan-loadSpeed"));
    layoutCameraAndGuide(screen.getByTestId);
    fireEvent(screen.getByTestId("scan-camera-view"), "longPress");

    expect(
      await screen.findByText("Couldn't read the load index and speed rating. Try again, or go back and type it."),
    ).toBeTruthy();
    fireEvent.press(screen.getByText("Try Again"));
    expect(screen.getByText("Scan Load / Speed")).toBeTruthy();

    fireEvent(screen.getByTestId("scan-camera-view"), "longPress");
    fireEvent.press(await screen.findByText("Back to Review"));
    expect(screen.getByTestId("scan-review-size").props.value).toBe("265/60R2O");
  });

  // The tech turns the device to line a value up on the sidewall; the screen
  // mustn't turn with it.
  it("holds the screen's orientation only while a close-up is open", async () => {
    mockScanTireField.mockResolvedValue({ value: "265/60R20", confirmed: true, image: IMAGE, clock: null });
    const screen = await scanTireToReview();
    // The tire scan and its review turn with the device.
    expect(mockSetOrientationLocked).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId("scan-review-scan-size"));
    expect(mockSetOrientationLocked.mock.calls).toEqual([[true]]);
    layoutCameraAndGuide(screen.getByTestId);
    fireEvent(screen.getByTestId("scan-camera-view"), "longPress");

    // Back on the review with the read: free to turn again.
    await waitFor(() => expect(screen.getByTestId("scan-review-size").props.value).toBe("265/60R20"));
    expect(mockSetOrientationLocked.mock.calls).toEqual([[true], [false]]);
  });

  it("lets the screen turn again when a close-up goes back or the scanner goes away", async () => {
    const screen = await scanTireToReview();
    fireEvent.press(screen.getByTestId("scan-review-scan-model"));
    fireEvent.press(screen.getByLabelText("Back to the tire review"));
    expect(mockSetOrientationLocked.mock.calls).toEqual([[true], [false]]);

    fireEvent.press(screen.getByTestId("scan-review-scan-model"));
    screen.unmount();
    expect(mockSetOrientationLocked.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it("won't use a DOT date that isn't one", async () => {
    const onResult = jest.fn();
    const screen = await scanTireToReview(onResult);

    fireEvent.changeText(screen.getByTestId("scan-review-dateCode"), "6025");
    expect(screen.getByText("Not a DOT date: 4 digits, week then year")).toBeTruthy();
    fireEvent.press(screen.getByTestId("scan-review-use"));
    expect(onResult).not.toHaveBeenCalled();

    fireEvent.changeText(screen.getByTestId("scan-review-dateCode"), "4025");
    fireEvent.press(screen.getByTestId("scan-review-use"));
    expect(onResult).toHaveBeenCalledWith(
      expect.objectContaining({
        dot: { week: 40, year: 2025 },
      }),
    );
  });
});

// The camera reporting that its session started or stopped running.
const cameraStarted = () => act(() => mockCamera.onStarted?.());
const cameraStopped = () => act(() => mockCamera.onStopped?.());

describe("ScanModal light", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDeletedFiles.length = 0;
    mockHasPermission = true;
    mockCapturePhoto.mockImplementation(async () => mockPhoto());
  });

  it("turns the light on for a tire scan once the camera runs, and the tech can turn it off", () => {
    mockUseCameraDevice.mockReturnValue({ id: "back-camera", hasTorch: true });
    const { getByTestId } = renderScanModal("tire");
    const toggle = () => getByTestId("scan-light-toggle");

    // iOS turns a torch set before the session runs back off.
    expect(mockCamera.torchMode).toBe("off");
    cameraStarted();
    expect(mockCamera.torchMode).toBe("on");
    expect(toggle().props.accessibilityState).toEqual({ checked: true });
    fireEvent.press(toggle());
    expect(mockCamera.torchMode).toBe("off");
    expect(toggle().props.accessibilityState).toEqual({ checked: false });
    fireEvent.press(toggle());
    expect(mockCamera.torchMode).toBe("on");
  });

  it("turns the light off behind the review screen and back on after Retake", async () => {
    mockUseCameraDevice.mockReturnValue({ id: "back-camera", hasTorch: true });
    const empty = { value: null, confirmed: false, image: null };
    mockScanTire.mockResolvedValue({
      brand: { value: "Kenda", confirmed: true, image: null },
      model: empty, size: empty, loadSpeed: empty, dateCode: empty,
    });
    const { getByTestId, findByTestId, getByText, queryByTestId } = renderScanModal("tire");
    layoutCameraAndGuide(getByTestId);
    cameraStarted();

    fireEvent(getByTestId("scan-camera-view"), "longPress");
    await findByTestId("scan-review-use");
    expect(mockCamera.torchMode).toBe("off");
    expect(queryByTestId("scan-light-toggle")).toBeNull();
    cameraStopped();

    // On again for a close-up of one value, once the camera runs again.
    fireEvent.press(getByTestId("scan-review-scan-size"));
    expect(mockCamera.torchMode).toBe("off");
    cameraStarted();
    expect(mockCamera.torchMode).toBe("on");
    fireEvent.press(getByText("Back"));
    expect(mockCamera.torchMode).toBe("off");
    cameraStopped();

    fireEvent.press(getByText("Retake"));
    cameraStarted();
    expect(mockCamera.torchMode).toBe("on");
  });

  it("never touches the torch on a device without one, or for plates and VINs", () => {
    mockUseCameraDevice.mockReturnValue({ id: "back-camera", hasTorch: false });
    const tire = renderScanModal("tire");
    expect(mockCamera.torchMode).toBeUndefined();
    expect(tire.queryByTestId("scan-light-toggle")).toBeNull();
    tire.unmount();

    mockUseCameraDevice.mockReturnValue({ id: "back-camera", hasTorch: true });
    for (const mode of ["plate", "vin"] as const) {
      const screen = renderScanModal(mode);
      expect(mockCamera.torchMode).toBeUndefined();
      expect(screen.queryByTestId("scan-light-toggle")).toBeNull();
      screen.unmount();
    }
  });
});

describe("ScanModal light on Android", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHasPermission = true;
    mockUseCameraDevice.mockReturnValue({ id: "back-camera", hasTorch: true });
    jest.replaceProperty(Platform, "OS", "android");
  });
  afterEach(() => jest.restoreAllMocks());

  // CameraX rejects a torch change unless the camera is open ("Camera is not
  // active"), and turns the torch off itself when the camera closes.
  it("sets the torch only while the camera is open and live", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation();
    mockCapturePhoto.mockRejectedValue(new Error("capture failed"));
    const { getByTestId, findByText, getByText } = renderScanModal("tire");
    expect(mockCamera.torchMode).toBeUndefined();

    cameraStarted();
    expect(mockCamera.torchMode).toBe("on");
    fireEvent.press(getByTestId("scan-light-toggle"));
    expect(mockCamera.torchMode).toBe("off");
    fireEvent.press(getByTestId("scan-light-toggle"));
    expect(mockCamera.torchMode).toBe("on");

    // Not live (the failure screen): nothing is sent, even before it closes.
    fireEvent(getByTestId("scan-camera-view"), "longPress");
    await findByText("Try Again");
    expect(mockCamera.isActive).toBe(false);
    expect(mockCamera.torchMode).toBeUndefined();
    cameraStopped();

    // Live again: held back until the camera has opened.
    fireEvent.press(getByText("Try Again"));
    expect(mockCamera.isActive).toBe(true);
    expect(mockCamera.torchMode).toBeUndefined();
    cameraStarted();
    expect(mockCamera.torchMode).toBe("on");
    consoleError.mockRestore();
  });
});

describe("ScanModal VIN not read", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDeletedFiles.length = 0;
    mockHasPermission = true;
    mockUseCameraDevice.mockReturnValue({ id: "back-camera" });
    mockCapturePhoto.mockImplementation(async () => mockPhoto());
  });

  it("offers a retry when nothing valid was read", async () => {
    const onResult = jest.fn();
    mockScanVin.mockResolvedValue(null);
    const { getByTestId, findByText, getByText } = renderScanModal("vin", { onResult });
    layoutCameraAndGuide(getByTestId);

    fireEvent(getByTestId("scan-camera-view"), "longPress");

    expect(await findByText("Couldn't read the VIN. Try again or enter it manually.")).toBeTruthy();
    expect(onResult).not.toHaveBeenCalled();
    expect(mockDeletedFiles).toEqual(["file:///tmp/crop.jpg"]);

    fireEvent.press(getByText("Try Again"));
    expect(getByText("Line up the VIN (windshield or door jamb) in the frame")).toBeTruthy();
  });
});

describe("ScanModal plate review", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDeletedFiles.length = 0;
    mockHasPermission = true;
    mockUseCameraDevice.mockReturnValue({ id: "back-camera" });
    mockCapturePhoto.mockImplementation(async () => mockPhoto());
  });

  async function scanPlate(onResult = jest.fn(), onClose = jest.fn()) {
    const screen = renderScanModal("plate", { onResult, onClose });
    layoutCameraAndGuide(screen.getByTestId);
    fireEvent(screen.getByTestId("scan-camera-view"), "longPress");
    await screen.findByTestId("scan-review-photo");
    return screen;
  }

  // Tap the review photo `x` points from its left edge; it's 300 wide.
  function tapPhoto(getByTestId: (id: string) => any, x: number) {
    const photo = getByTestId("scan-review-photo");
    fireEvent(photo, "layout", { nativeEvent: { layout: { width: 300 } } });
    fireEvent.press(photo, { nativeEvent: { locationX: x } });
  }

  it("shows the read with its photo, and keeps the photo until it's used", async () => {
    const onResult = jest.fn();
    mockScanLicensePlate.mockResolvedValue({ licensePlate: "0000", bestGuess: "0000" });
    const { getByTestId, getByText, queryByText } = await scanPlate(onResult);

    expect(mockScanLicensePlate).toHaveBeenCalledWith("file:///tmp/crop.jpg");
    // The read is written under the photo, in a field the tech can correct.
    expect(getByTestId("scan-review-plate").props.value).toBe("0000");
    expect(getByText("Use 0000")).toBeTruthy();
    // Stacked letters are found by tapping them; there's no button for it.
    expect(queryByText("Missed stacked letters")).toBeNull();
    expect(getByText("Tap directly on any wrong characters to rescan or edit below")).toBeTruthy();
    expect(onResult).not.toHaveBeenCalled();
    expect(mockDeletedFiles).toEqual([]);

    fireEvent.press(getByTestId("scan-review-use"));
    expect(onResult).toHaveBeenCalledWith({ licensePlate: "0000" });
    expect(mockDeletedFiles).toEqual(["file:///tmp/crop.jpg"]);
  });

  it("reads the same photo again where it was tapped", async () => {
    const onResult = jest.fn();
    mockScanLicensePlate
      .mockResolvedValueOnce({ licensePlate: "E0000", bestGuess: "E0000", stacked: false })
      .mockResolvedValueOnce({ licensePlate: "CC0000", bestGuess: "CC0000", stacked: true })
      .mockResolvedValueOnce({ licensePlate: "CC1000", bestGuess: "CC1000", stacked: true });
    const { getByTestId, getByText, findByText } = await scanPlate(onResult);
    expect(getByTestId("scan-review-plate").props.value).toBe("E0000");
    expect(getByText("Tap directly on any wrong characters to rescan or edit below")).toBeTruthy();

    tapPhoto(getByTestId, 15);

    expect(await findByText("Use CC0000")).toBeTruthy();
    expect(getByTestId("scan-review-plate").props.value).toBe("CC0000");
    expect(mockScanLicensePlate).toHaveBeenLastCalledWith("file:///tmp/crop.jpg", false, 0.05);
    expect(mockCapturePhoto).toHaveBeenCalledTimes(1);
    // The read has stacked letters, so later taps keep them.

    tapPhoto(getByTestId, 150);
    expect(await findByText("Use CC1000")).toBeTruthy();
    expect(mockScanLicensePlate).toHaveBeenLastCalledWith("file:///tmp/crop.jpg", true, 0.5);

    fireEvent.press(getByTestId("scan-review-use"));
    expect(onResult).toHaveBeenCalledWith({ licensePlate: "CC1000" });
  });

  it("reads a tapped photo again even when nothing was read", async () => {
    mockScanLicensePlate
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ licensePlate: "BC0000", bestGuess: "BC0000" });
    const { getByTestId, getByText, findByText } = await scanPlate();

    // The same single line whatever was read.
    expect(getByText("Tap directly on any wrong characters to rescan or edit below")).toBeTruthy();
    expect(getByTestId("scan-review-plate").props.value).toBe("");
    expect(getByTestId("scan-review-use").props.accessibilityState).toMatchObject({ disabled: true });

    tapPhoto(getByTestId, 15);
    expect(await findByText("Use BC0000")).toBeTruthy();
    expect(mockScanLicensePlate).toHaveBeenLastCalledWith("file:///tmp/crop.jpg", false, 0.05);
  });

  it("fills in the best guess when the read fails the plate check", async () => {
    const onResult = jest.fn();
    mockScanLicensePlate
      .mockResolvedValueOnce({ licensePlate: null, bestGuess: "BOOOO" })
      .mockResolvedValueOnce({ licensePlate: null, bestGuess: "CCOOOO" });
    const { getByTestId, getByText, findByText } = await scanPlate(onResult);

    expect(getByText("Tap directly on any wrong characters to rescan or edit below")).toBeTruthy();
    expect(getByTestId("scan-review-plate").props.value).toBe("BOOOO");
    expect(getByText("Retake")).toBeTruthy();

    // The tapped read's guess replaces the first guess.
    tapPhoto(getByTestId, 15);
    expect(await findByText("Use CCOOOO")).toBeTruthy();

    fireEvent.changeText(getByTestId("scan-review-plate"), "CC0000");
    fireEvent.press(getByText("Use CC0000"));
    expect(onResult).toHaveBeenCalledWith({ licensePlate: "CC0000" });
  });

  it("keeps a valid first read when a tapped read only guesses", async () => {
    mockScanLicensePlate
      .mockResolvedValueOnce({ licensePlate: "120WZZ", bestGuess: "120WZZ" })
      .mockResolvedValueOnce({ licensePlate: null, bestGuess: "X120WZZ" });
    const { getByTestId, getByText } = await scanPlate();

    tapPhoto(getByTestId, 15);
    await waitFor(() => expect(mockScanLicensePlate).toHaveBeenCalledTimes(2));
    expect(getByTestId("scan-review-plate").props.value).toBe("120WZZ");
    expect(getByText("Tap directly on any wrong characters to rescan or edit below")).toBeTruthy();
  });

  it("takes a corrected read", async () => {
    const onResult = jest.fn();
    mockScanLicensePlate.mockResolvedValue({ licensePlate: "C0000", bestGuess: "C0000" });
    const { getByTestId, getByText } = await scanPlate(onResult);

    fireEvent.changeText(getByTestId("scan-review-plate"), "cc 0000");
    fireEvent.press(getByText("Use CC0000"));

    expect(onResult).toHaveBeenCalledWith({ licensePlate: "CC0000" });
    expect(mockDeletedFiles).toEqual(["file:///tmp/crop.jpg"]);
  });

  it("lets the tech type the plate when a tapped read finds nothing either", async () => {
    const onResult = jest.fn();
    mockScanLicensePlate.mockResolvedValue(null);
    const { getByTestId, findByTestId } = await scanPlate(onResult);

    tapPhoto(getByTestId, 15);
    await waitFor(() => expect(mockScanLicensePlate).toHaveBeenCalledTimes(2));
    expect(await findByTestId("scan-review-photo")).toBeTruthy();

    // Not a valid plate yet: Use stays disabled.
    fireEvent.changeText(getByTestId("scan-review-plate"), "WS-12-34-567");
    fireEvent.press(getByTestId("scan-review-use"));
    expect(onResult).not.toHaveBeenCalled();

    fireEvent.changeText(getByTestId("scan-review-plate"), "WS1234");
    fireEvent(getByTestId("scan-review-plate"), "submitEditing");
    expect(onResult).toHaveBeenCalledWith({ licensePlate: "WS1234" });
  });

  it("retakes: deletes the photo and goes back to the camera", async () => {
    const onResult = jest.fn();
    mockScanLicensePlate.mockResolvedValue({ licensePlate: "0000", bestGuess: "0000" });
    const { getByText } = await scanPlate(onResult);

    fireEvent.press(getByText("Retake"));

    expect(getByText("Center the license plate in the frame")).toBeTruthy();
    expect(mockDeletedFiles).toEqual(["file:///tmp/crop.jpg"]);
    expect(onResult).not.toHaveBeenCalled();
  });

  it("drops a scan that finishes after the scanner was closed, and deletes its photo", async () => {
    const onResult = jest.fn();
    const onClose = jest.fn();
    let resolveScan!: (result: object) => void;
    mockScanLicensePlate.mockReturnValue(
      new Promise((resolve) => {
        resolveScan = resolve;
      }),
    );
    const screen = renderScanModal("plate", { onResult, onClose });
    layoutCameraAndGuide(screen.getByTestId);
    fireEvent(screen.getByTestId("scan-camera-view"), "longPress");
    await screen.findByText("Reading plate…");

    fireEvent.press(screen.getByLabelText("Close plate scanner"));
    await act(async () => {
      resolveScan({ licensePlate: "120WZZ", bestGuess: "120WZZ", stacked: false });
    });

    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByTestId("scan-review-photo")).toBeNull();
    expect(mockDeletedFiles).toEqual(["file:///tmp/crop.jpg"]);
    expect(onResult).not.toHaveBeenCalled();
  });

  it("keeps stacked letters the first read found when the photo is tapped", async () => {
    mockScanLicensePlate.mockResolvedValue({ licensePlate: "WS1234", bestGuess: "WS1234", stacked: true });
    const { getByTestId } = await scanPlate();

    tapPhoto(getByTestId, 150);

    await waitFor(() =>
      expect(mockScanLicensePlate).toHaveBeenLastCalledWith("file:///tmp/crop.jpg", true, 0.5),
    );
  });

  it("has no plate-type choice before capture", () => {
    const { queryByTestId } = renderScanModal("plate");
    expect(queryByTestId("scan-plate-type-stacked")).toBeNull();
  });
});

describe("ScanModal reopened", () => {
  // iOS crashes when one photo output is moved to a new capture session, and
  // the camera makes a new session each time the scanner opens.
  it("gives the camera a new photo output each time the scanner opens", () => {
    mockHasPermission = true;
    mockUseCameraDevice.mockReturnValue({ id: "back-camera" });
    const onClose = jest.fn();
    const onResult = jest.fn();
    const screen = render(
      <ScanModal mode="plate" visible onClose={onClose} onResult={onResult} />,
    );
    const firstOutput = mockCamera.photoOutput;

    screen.rerender(
      <ScanModal mode="plate" visible={false} onClose={onClose} onResult={onResult} />,
    );
    screen.rerender(
      <ScanModal mode="plate" visible onClose={onClose} onResult={onResult} />,
    );

    expect(firstOutput).toBeDefined();
    expect(mockCamera.photoOutput).toBeDefined();
    expect(mockCamera.photoOutput).not.toBe(firstOutput);
  });
});
