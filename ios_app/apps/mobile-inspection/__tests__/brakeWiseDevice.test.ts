import { createBrakeWiseDeviceService } from "../services/brakeWiseDevice";

function createService({
  hasTreadMidi = false,
  hasLaserApi = false,
  boardConnected = false,
  boardMessage = null as string | null,
} = {}) {
  return createBrakeWiseDeviceService(
    { canMeasureTreads: jest.fn().mockResolvedValue(hasTreadMidi) },
    { isAvailable: jest.fn().mockReturnValue(hasLaserApi) },
    {
      isConnected: jest.fn().mockResolvedValue(boardConnected),
      unreachableMessage: jest.fn().mockReturnValue(boardMessage),
    },
    "uvc",
  );
}

describe("BrakeWise device detection", () => {
  it("detects BrakeWise Plus first, with its camera and no laser capture", async () => {
    // The board's MIDI port looks like the laser tool's, so MIDI is present.
    const service = createService({
      hasTreadMidi: true,
      hasLaserApi: true,
      boardConnected: true,
    });

    await expect(service.detect()).resolves.toEqual({
      model: "BrakeWisePlus",
      cameraProvider: "board",
      hasLaserApi: true,
      hasTreadMidi: true,
      usesLaserCapture: false,
      usesAutomaticTreadDepth: true,
      unreachableMessage: null,
    });
  });

  it("reports a plugged-in BrakeWise Plus that does not answer", async () => {
    const service = createService({
      hasTreadMidi: true,
      hasLaserApi: true,
      boardMessage: "Allow Local Network for BrakeWise in Settings to use the BrakeWise Plus tool.",
    });

    await expect(service.detect()).resolves.toEqual(
      expect.objectContaining({
        model: "BrakeWisePlus",
        cameraProvider: "board",
        usesLaserCapture: false,
        unreachableMessage:
          "Allow Local Network for BrakeWise in Settings to use the BrakeWise Plus tool.",
      }),
    );
  });

  it("detects BrakeWise Pro only when tread MIDI and the laser API are present", async () => {
    const service = createService({ hasTreadMidi: true, hasLaserApi: true });

    await expect(service.detect()).resolves.toEqual({
      model: "BrakeWisePro",
      cameraProvider: "uvc",
      hasLaserApi: true,
      hasTreadMidi: true,
      usesLaserCapture: true,
      usesAutomaticTreadDepth: true,
      unreachableMessage: null,
    });
  });

  it.each([
    [false, true],
    [true, false],
    [false, false],
  ])(
    "detects BrakeWise when tread MIDI=%s and laser API=%s",
    async (hasTreadMidi, hasLaserApi) => {
      const service = createService({ hasTreadMidi, hasLaserApi });

      await expect(service.detect()).resolves.toEqual({
        model: "BrakeWise",
        cameraProvider: "uvc",
        hasLaserApi,
        hasTreadMidi,
        usesLaserCapture: false,
        usesAutomaticTreadDepth: false,
        unreachableMessage: null,
      });
    },
  );
});
