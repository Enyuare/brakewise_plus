import type { BoardPicture, BoardPictureCrop } from "../modules/brakewise-board";
import { createBrakeWiseBoardService } from "../services/brakeWiseBoard";

const STILL_URI = "file:///cache/brakewise-plus-still.jpg";

function statusReply(overrides: Record<string, unknown> = {}): string {
  return `STATUS ${JSON.stringify({
    camera: "front",
    lens: "A",
    camera_status: "streaming",
    width: 640,
    height: 480,
    capture_id: 7,
    capture_busy: false,
    ...overrides,
  })}`;
}

function createHarness({
  linkUp = true,
  platform = "ios",
}: { linkUp?: boolean; platform?: string } = {}) {
  let nativeListener: ((event: unknown) => void) | undefined;
  const remove = jest.fn(() => {
    nativeListener = undefined;
  });
  const native = {
    isLinkUp: jest.fn(() => linkUp),
    command: jest.fn<Promise<string>, [string, number]>(),
    takePicture: jest.fn<Promise<BoardPicture>, [string, number, BoardPictureCrop | null]>(),
    addListener: jest.fn(
      (_eventName: string, listener: (event: unknown) => void) => {
        nativeListener = listener;
        return { remove };
      },
    ),
  };
  const deleteFile = jest.fn();
  const service = createBrakeWiseBoardService({
    native,
    platform,
    createStillUri: () => STILL_URI,
    deleteFile,
    now: () => 1_000,
  });

  return {
    service,
    native,
    deleteFile,
    remove,
    emit: (event: unknown) => nativeListener?.(event),
    sentCommands: () => native.command.mock.calls.map(([command]) => command),
  };
}

describe("brakeWiseBoardService", () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe("without the tool's network link", () => {
    it("never contacts the tool, so iOS shows no Local Network prompt", async () => {
      const { service, native } = createHarness({ linkUp: false });

      await expect(service.isConnected()).resolves.toBe(false);
      expect(service.unreachableMessage()).toBeNull();
      await expect(service.takeStill()).rejects.toThrow(
        "No BrakeWise Plus tool is plugged in",
      );
      await expect(service.recordDepth()).rejects.toThrow(
        "No BrakeWise Plus tool is plugged in",
      );
      await expect(service.setLight(100)).rejects.toThrow(
        "No BrakeWise Plus tool is plugged in",
      );
      expect(native.command).not.toHaveBeenCalled();
      expect(native.takePicture).not.toHaveBeenCalled();
    });

    it("is inert in builds without the native module", async () => {
      const service = createBrakeWiseBoardService({
        native: undefined,
        platform: "android",
      });

      expect(service.isAvailable()).toBe(false);
      await expect(service.isConnected()).resolves.toBe(false);
      const listener = jest.fn();
      service.subscribe(listener)();
      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe("isConnected", () => {
    it("is true when the tool answers its status", async () => {
      const { service, native } = createHarness();
      native.command.mockResolvedValue(statusReply());

      await expect(service.isConnected()).resolves.toBe(true);
      expect(native.command).toHaveBeenCalledWith("STATUS", 1_500);
      expect(service.unreachableMessage()).toBeNull();
    });

    it("explains a plugged-in tool that does not answer on iOS", async () => {
      const { service, native } = createHarness();
      native.command.mockRejectedValue(new Error("The Internet connection appears to be offline."));

      await expect(service.isConnected()).resolves.toBe(false);
      expect(service.unreachableMessage()).toBe(
        "Allow Local Network for BrakeWise in Settings to use the BrakeWise Plus tool.",
      );
    });

    it("explains a plugged-in tool that does not answer on Android", async () => {
      const { service, native } = createHarness({ platform: "android" });
      native.command.mockRejectedValue(new Error("timeout"));

      await expect(service.isConnected()).resolves.toBe(false);
      expect(service.unreachableMessage()).toMatch(/not answering/);
    });

    it("is false without a message when the tool gives an unexpected answer", async () => {
      const { service, native } = createHarness();
      native.command.mockResolvedValue("ERR UNKNOWN");

      await expect(service.isConnected()).resolves.toBe(false);
      expect(service.unreachableMessage()).toBeNull();
    });
  });

  it("reads the lens of the dual-lens head", async () => {
    const { service, native } = createHarness();
    native.command
      .mockResolvedValueOnce(statusReply({ lens: "A" }))
      .mockResolvedValueOnce(statusReply({ lens: "B" }));

    await expect(service.getStatus()).resolves.toEqual({
      cameraStatus: "streaming",
      lens: "front",
      width: 640,
      height: 480,
      captureId: 7,
      captureBusy: false,
    });
    await expect(service.getStatus()).resolves.toEqual(
      expect.objectContaining({ lens: "side" }),
    );
  });

  describe("takeStill", () => {
    it("checks the camera, then has the native side take and save the picture whole", async () => {
      const { service, native, deleteFile, sentCommands } = createHarness();
      native.command.mockResolvedValueOnce(statusReply({ lens: "A" }));
      native.takePicture.mockResolvedValueOnce({
        width: 1280,
        height: 720,
        captureId: 8,
        bytes: 116_459,
      });

      await expect(service.takeStill()).resolves.toEqual({
        uri: STILL_URI,
        width: 1280,
        height: 720,
        timestamp: 1_000,
      });
      expect(sentCommands()).toEqual(["STATUS"]);
      expect(native.takePicture).toHaveBeenCalledWith(STILL_URI, 8_000, null);
      expect(deleteFile).not.toHaveBeenCalled();
    });

    it("keeps a side-lens picture whole too", async () => {
      const { service, native } = createHarness();
      native.command.mockResolvedValueOnce(statusReply({ lens: "B" }));
      native.takePicture.mockResolvedValueOnce({
        width: 960,
        height: 720,
        captureId: 9,
        bytes: 110_285,
      });

      await service.takeStill();
      expect(native.takePicture).toHaveBeenCalledWith(STILL_URI, 8_000, null);
    });

    it("refuses while the camera is not streaming", async () => {
      const { service, native, sentCommands } = createHarness();
      native.command.mockResolvedValue(statusReply({ camera_status: "no camera" }));

      await expect(service.takeStill()).rejects.toThrow(
        "The BrakeWise Plus camera is not ready (no camera)",
      );
      expect(sentCommands()).toEqual(["STATUS"]);
      expect(native.takePicture).not.toHaveBeenCalled();
    });

    it("deletes the file when the picture fails", async () => {
      const { service, native, deleteFile } = createHarness();
      native.command.mockResolvedValueOnce(statusReply());
      native.takePicture.mockRejectedValueOnce(
        new Error("The BrakeWise Plus tool took too long to take the picture"),
      );

      await expect(service.takeStill()).rejects.toThrow(
        "The BrakeWise Plus tool took too long to take the picture",
      );
      expect(deleteFile).toHaveBeenCalledWith(STILL_URI);
    });

    it("throws when the status answer is unexpected", async () => {
      const { service, native } = createHarness();
      native.command.mockResolvedValueOnce("ERR UNKNOWN");

      await expect(service.takeStill()).rejects.toThrow(
        'The BrakeWise Plus tool answered STATUS with "ERR UNKNOWN"',
      );
      expect(native.takePicture).not.toHaveBeenCalled();
    });
  });

  describe("recordDepth", () => {
    it("returns the depth the tool sampled at the press", async () => {
      const { service, native } = createHarness();
      native.command.mockResolvedValue(
        'MEASUREMENT {"ok":true,"measurement_id":3,"measurement_mm":8.12,"measurement_valid":true}',
      );

      await expect(service.recordDepth()).resolves.toEqual({
        depthMm: 8.12,
        valid: true,
      });
      expect(native.command).toHaveBeenCalledWith("BUTTON 3", 3_000);
    });

    it("marks a depth outside the probe's range as invalid", async () => {
      const { service, native } = createHarness();
      native.command.mockResolvedValue(
        'MEASUREMENT {"ok":true,"measurement_id":4,"measurement_mm":-0.25,"measurement_valid":false}',
      );

      await expect(service.recordDepth()).resolves.toEqual({
        depthMm: -0.25,
        valid: false,
      });
    });

    it.each([
      ["an unreadable answer", "MEASUREMENT not json"],
      ["an incomplete answer", 'MEASUREMENT {"ok":false}'],
      ["a busy tool", "BUSY BUTTON"],
      ["a refused request", "ERR BUTTON"],
    ])("throws on %s", async (_case, answer) => {
      const { service, native } = createHarness();
      native.command.mockResolvedValue(answer);

      await expect(service.recordDepth()).rejects.toThrow();
    });
  });

  it("switches lens and sets the light in percent", async () => {
    const { service, native, sentCommands } = createHarness();
    native.command.mockImplementation(async (command) => `OK ${command.split(" ")[0]}`);

    await service.selectLens("side");
    await service.selectLens("front");
    await service.setLight(150);
    await service.setLight(-5);
    await service.setLight(Number.NaN);
    await service.setLight(42.4);

    expect(sentCommands()).toEqual([
      "CAMERA b",
      "CAMERA a",
      "LED 1 100",
      "LED 1 0",
      "LED 1 0",
      "LED 1 42",
    ]);
  });

  it("throws when the tool refuses a command", async () => {
    const { service, native } = createHarness();
    native.command.mockResolvedValue("ERR CAMERA");

    await expect(service.selectLens("side")).rejects.toThrow(
      'The BrakeWise Plus tool answered CAMERA b with "ERR CAMERA"',
    );
  });

  describe("subscribe", () => {
    it("passes on button presses and tracks the event stream", () => {
      const { service, native, emit, remove } = createHarness();
      const listener = jest.fn();

      const unsubscribe = service.subscribe(listener);
      emit({ type: "connected" });
      expect(service.isStreamingEvents()).toBe(true);
      emit({ type: "buttonPressed", count: 4 });
      emit({ type: "somethingElse" });
      emit({ type: "buttonPressed" });
      emit({ type: "disconnected" });
      expect(service.isStreamingEvents()).toBe(false);
      unsubscribe();

      expect(native.addListener).toHaveBeenCalledWith(
        "onBoardEvent",
        expect.any(Function),
      );
      expect(listener.mock.calls).toEqual([
        [{ type: "connected" }],
        [{ type: "buttonPressed", count: 4 }],
        [{ type: "disconnected" }],
      ]);
      expect(remove).toHaveBeenCalledTimes(1);
    });

    it("keeps one native stream for several listeners and stops it with the last", async () => {
      const { service, native, emit, remove } = createHarness();
      const first = jest.fn();
      const second = jest.fn();

      const unsubscribeFirst = service.subscribe(first);
      emit({ type: "connected" });
      const unsubscribeSecond = service.subscribe(second);
      // The stream is already up, so the newcomer hears "connected" too.
      await Promise.resolve();
      expect(second).toHaveBeenCalledWith({ type: "connected" });
      expect(native.addListener).toHaveBeenCalledTimes(1);

      unsubscribeFirst();
      expect(remove).not.toHaveBeenCalled();
      unsubscribeSecond();
      expect(remove).toHaveBeenCalledTimes(1);
      expect(service.isStreamingEvents()).toBe(false);
    });
  });
});
