import {
  parseUsbIds,
  selectPreferredExternalDevice,
  selectPreferredResolution,
} from "../utils/cameraFormat";

const size = (width: number, height: number) => ({ width, height });

function camera(modelID: string, resolutions: { width: number; height: number }[]) {
  return { modelID, getSupportedResolutions: () => resolutions };
}

describe("selectPreferredResolution", () => {
  it("prefers the Oasis/Vividia side-camera mode over 1280x720", () => {
    expect(
      selectPreferredResolution([size(1920, 1080), size(1280, 720), size(1280, 704)]),
    ).toEqual(size(1280, 704));
  });

  it("uses the BrakeWise Pro native mode when present", () => {
    expect(selectPreferredResolution([size(1920, 1080), size(1280, 720)])).toEqual(
      size(1280, 720),
    );
  });

  it("falls back to the 16:9 mode closest to 1280x720", () => {
    expect(
      selectPreferredResolution([size(640, 360), size(1920, 1080), size(1024, 768)]),
    ).toEqual(size(1920, 1080));
    expect(selectPreferredResolution([size(640, 360), size(3840, 2160)])).toEqual(
      size(640, 360),
    );
  });

  it("falls back to the largest mode without 16:9 options", () => {
    expect(selectPreferredResolution([size(640, 480), size(1600, 1200)])).toEqual(
      size(1600, 1200),
    );
  });

  it("returns undefined without valid modes", () => {
    expect(selectPreferredResolution([])).toBeUndefined();
    expect(selectPreferredResolution([size(0, 0)])).toBeUndefined();
  });
});

describe("parseUsbIds", () => {
  it("reads hex and decimal UVC model IDs", () => {
    expect(parseUsbIds("UVC Camera VendorID_0x0C45 ProductID_0x6300")).toEqual([
      0x0c45, 0x6300,
    ]);
    expect(parseUsbIds("UVC Camera VendorID_13057 ProductID_8195")).toEqual([
      0x3301, 0x2003,
    ]);
    expect(parseUsbIds("Generic Camera")).toBeUndefined();
  });
});

describe("selectPreferredExternalDevice", () => {
  it("prefers a known dual borescope by USB IDs", () => {
    const generic = camera("UVC Camera VendorID_0x1234 ProductID_0x0001", [size(1280, 720)]);
    const borescope = camera("UVC Camera VendorID_0x3301 ProductID_0x2003", [size(640, 480)]);
    expect(selectPreferredExternalDevice([generic, borescope])).toBe(borescope);
  });

  it("prefers a camera exposing the side-camera mode", () => {
    const front = camera("Front", [size(1920, 1080)]);
    const side = camera("Side", [size(1280, 704)]);
    expect(selectPreferredExternalDevice([front, side])).toBe(side);
  });

  it("falls back to the first external camera", () => {
    const first = camera("First", [size(1280, 720)]);
    expect(selectPreferredExternalDevice([first, camera("Second", [])])).toBe(first);
    expect(selectPreferredExternalDevice([])).toBeUndefined();
  });
});
