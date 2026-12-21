import type { CameraProvider } from "../services/camera/types";

type CameraModule = typeof import("../services/camera");

function createProvider(name: string): CameraProvider {
  return {
    name,
    isAvailable: jest.fn().mockResolvedValue(true),
    requestPermissions: jest.fn().mockResolvedValue(true),
    getStatus: jest.fn().mockResolvedValue({
      available: true,
      hasPermission: true,
      ready: true,
    }),
    PreviewComponent: null,
    takePhoto: jest.fn().mockResolvedValue({
      uri: "file:///photo.jpg",
      timestamp: 1,
    }),
    waitForPreviewFrames: jest.fn().mockResolvedValue(undefined),
  };
}

function loadCameraModule(
  platform: "android" | "ios",
  uvcStatus?: CameraProvider["getStatus"],
  hasExternalCamera: () => Promise<boolean> = async () => false,
  boardConnected = false,
) {
  jest.resetModules();

  jest.doMock("react-native", () => ({
    Platform: { OS: platform },
  }));

  jest.doMock("../services/brakeWiseBoard", () => ({
    brakeWiseBoardService: {
      isConnected: async () => boardConnected,
    },
  }));

  jest.doMock("../services/camera/boardProvider", () => ({
    boardProvider: createProvider("BrakeWise Plus camera"),
  }));

  jest.doMock("../services/camera/uvcProvider", () => {
    const uvcProvider = createProvider("USB Camera (UVC)");
    if (uvcStatus) uvcProvider.getStatus = uvcStatus;
    return { uvcProvider };
  });

  jest.doMock("../services/camera/visionProvider", () => ({
    visionProvider: createProvider("Device Camera (Vision)"),
    hasExternalCamera,
  }));

  return require("../services/camera") as CameraModule;
}

function loadCameraService(platform: "android" | "ios") {
  return loadCameraModule(platform).cameraService;
}

describe("cameraService provider selection", () => {
  afterEach(() => {
    jest.resetModules();
    jest.dontMock("react-native");
    jest.dontMock("../services/camera/uvcProvider");
    jest.dontMock("../services/camera/visionProvider");
    jest.dontMock("../services/brakeWiseBoard");
    jest.dontMock("../services/camera/boardProvider");
  });

  it("keeps the UVC provider on Android", () => {
    const cameraService = loadCameraService("android");

    expect(cameraService.providerType).toBe("uvc");
    expect(cameraService.providerName).toBe("USB Camera (UVC)");
  });

  it("uses the React Native Vision Camera provider on iOS", () => {
    const cameraService = loadCameraService("ios");

    expect(cameraService.providerType).toBe("vision");
    expect(cameraService.providerName).toBe("Device Camera (Vision)");
  });

  describe("note photo cameras", () => {
    it("sees a borescope on Android when a USB camera is connected", async () => {
      const camera = loadCameraModule("android", async () => ({
        available: true,
        hasPermission: false,
        ready: false,
      }));

      await expect(camera.findBorescope()).resolves.toBe("uvc");
    });

    it("prefers a BrakeWise Plus tool over the platform's borescope", async () => {
      const android = loadCameraModule("android", undefined, undefined, true);
      await expect(android.findBorescope()).resolves.toBe("board");

      const ios = loadCameraModule("ios", undefined, async () => true, true);
      await expect(ios.findBorescope()).resolves.toBe("board");
    });

    it("sees no borescope on Android without a USB camera", async () => {
      const camera = loadCameraModule("android", async () => ({
        available: true,
        hasPermission: true,
        ready: false,
        error: "No USB camera connected",
      }));

      await expect(camera.findBorescope()).resolves.toBeNull();
    });

    it("sees no borescope when the check throws", async () => {
      const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
      const camera = loadCameraModule("android", async () => {
        throw new Error("module missing");
      });

      await expect(camera.findBorescope()).resolves.toBeNull();
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
    });

    it("sees a borescope on iOS when Vision Camera has an external camera", async () => {
      const withCamera = loadCameraModule("ios", undefined, async () => true);
      await expect(withCamera.findBorescope()).resolves.toBe("vision");

      const withoutCamera = loadCameraModule("ios");
      await expect(withoutCamera.findBorescope()).resolves.toBeNull();
    });

    it("takes the borescope through the provider that found it", () => {
      const camera = loadCameraModule("android");
      expect(camera.getNoteCameraProviderType("borescope", "uvc")).toBe("uvc");
      expect(camera.getNoteCameraProviderType("borescope", "board")).toBe("board");
      expect(camera.getNoteCameraProviderType("borescope", "vision")).toBe("vision");
      expect(camera.getNoteCameraProviderType("device", "uvc")).toBe("vision");
      // Unplugged: back to the device camera
      expect(camera.getNoteCameraProviderType("borescope", null)).toBe("vision");
    });
  });
});
