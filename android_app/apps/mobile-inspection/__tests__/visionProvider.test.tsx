import { fireEvent, render } from "@testing-library/react-native";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";

import {
  hasExternalCamera,
  visionProvider,
} from "../services/camera/visionProvider";

const mockCamera: {
  orientationSource: string;
  style?: unknown;
  device?: { id: string };
} = {
  orientationSource: "",
};
let mockInterfaceOrientation: string | undefined;
const mockPhotoOutput: { outputOrientation?: string } = {};
let mockDevices: object[] = [];

jest.mock("react-native-vision-camera", () => ({
  Camera: (props: {
    orientationSource: string;
    style: unknown;
    device: { id: string };
  }) => {
    mockCamera.orientationSource = props.orientationSource;
    mockCamera.style = props.style;
    mockCamera.device = props.device;
    return null;
  },
  VisionCamera: {
    createDeviceFactory: async () => ({
      get cameraDevices() {
        return mockDevices;
      },
    }),
  },
  useCameraDevices: () => mockDevices,
  useCameraDevice: () => ({ position: "back", id: "back" }),
  useCameraPermission: () => ({
    hasPermission: true,
    requestPermission: jest.fn(),
  }),
  useOrientation: (source: string | undefined) =>
    source ? mockInterfaceOrientation : undefined,
  usePhotoOutput: () => mockPhotoOutput,
}));

jest.mock("expo-file-system", () => ({
  File: class MockFile {},
  Directory: class MockDirectory {},
  Paths: { document: "" },
}));

jest.mock("../utils/cameraFormat", () => ({
  selectPreferredExternalDevice: (devices: unknown[]) => devices[0],
  selectPreferredResolution: () => undefined,
}));

const Preview = visionProvider.PreviewComponent!;

const BORESCOPE = {
  position: "external",
  id: "borescope",
  getSupportedResolutions: () => [],
};

function cameraStyle(): ViewStyle {
  return StyleSheet.flatten(mockCamera.style as StyleProp<ViewStyle>) ?? {};
}

describe("visionProvider orientation", () => {
  beforeEach(() => {
    mockCamera.orientationSource = "";
    delete mockPhotoOutput.outputOrientation;
    mockInterfaceOrientation = "left";
  });

  it("locks borescope photos to the unrotated sensor frame", () => {
    mockDevices = [BORESCOPE];
    render(<Preview />);

    expect(mockCamera.orientationSource).toBe("custom");
    expect(mockPhotoOutput.outputOrientation).toBe("left");
  });

  it("lets the built-in camera follow the device orientation", () => {
    mockDevices = [];
    render(<Preview />);

    expect(mockCamera.orientationSource).toBe("device");
    expect(mockPhotoOutput.outputOrientation).toBeUndefined();
    expect(cameraStyle().transform).toBeUndefined();
  });

  it("only un-mirrors the borescope preview in the native landscape", () => {
    mockDevices = [BORESCOPE];
    render(<Preview />);

    expect(cameraStyle().transform).toEqual([
      { scaleX: -1 },
      { rotate: "0deg" },
    ]);
  });

  it("counter-rotates the borescope preview in iPad portrait", () => {
    mockDevices = [BORESCOPE];
    mockInterfaceOrientation = "up";
    const { UNSAFE_root } = render(<Preview />);
    const container = UNSAFE_root.findAll(
      (node) => typeof node.props.onLayout === "function",
    )[0];
    fireEvent(container, "layout", {
      nativeEvent: { layout: { width: 800, height: 1100 } },
    });

    expect(cameraStyle()).toMatchObject({
      width: 1100,
      height: 800,
      left: -150,
      top: 150,
      transform: [{ scaleX: -1 }, { rotate: "270deg" }],
    });
  });

  it("opens the built-in camera for note photos even with a borescope attached", () => {
    mockDevices = [BORESCOPE];
    render(<Preview backCameraOnly />);

    expect(mockCamera.device?.id).toBe("back");
    expect(mockCamera.orientationSource).toBe("device");
    expect(mockPhotoOutput.outputOrientation).toBeUndefined();
    expect(cameraStyle().transform).toBeUndefined();
  });

  it("turns the borescope preview half way in the opposite landscape", () => {
    mockDevices = [BORESCOPE];
    mockInterfaceOrientation = "right";
    render(<Preview />);

    expect(cameraStyle().transform).toEqual([
      { scaleX: -1 },
      { rotate: "180deg" },
    ]);
  });
});

describe("hasExternalCamera", () => {
  it("reports whether an external camera is plugged in", async () => {
    mockDevices = [{ position: "back", id: "back" }];
    await expect(hasExternalCamera()).resolves.toBe(false);

    mockDevices = [{ position: "back", id: "back" }, BORESCOPE];
    await expect(hasExternalCamera()).resolves.toBe(true);
  });
});
