import { createTreadToolService } from "../services/treadTool";

describe("treadToolService", () => {
  function createHarness(
    overrides: Partial<{ canMeasureTreads: jest.Mock }> = {},
    {
      withModule = true,
      isBoardConnected = () => false,
    }: { withModule?: boolean; isBoardConnected?: () => boolean } = {},
  ) {
    let nativeListener: ((event: unknown) => void) | undefined;
    const remove = jest.fn();
    const emitter = {
      addListener: jest.fn(
        (_eventName: string, listener: (event: unknown) => void) => {
          nativeListener = listener;
          return { remove };
        },
      ),
    };
    const nativeModule = {
      setIlluminationBrightness: jest.fn(),
      requestLasersOff: jest.fn(),
      ...overrides,
    };
    const service = createTreadToolService(
      withModule ? nativeModule : undefined,
      emitter,
      isBoardConnected,
    );

    return {
      emitter,
      emit: (event: unknown) => nativeListener?.(event),
      nativeModule,
      remove,
      service,
    };
  }

  describe("events", () => {
    it("delivers valid tool events and removes the native subscription", () => {
      const { emitter, emit, remove, service } = createHarness();
      const listener = jest.fn();

      const unsubscribe = service.subscribe(listener);
      emit({ type: "lasersOn", receivedAt: 100 });
      emit({ type: "lasersOff", receivedAt: 200 });
      unsubscribe();

      expect(emitter.addListener).toHaveBeenCalledWith(
        "brakewiseTreadToolEvent",
        expect.any(Function),
      );
      expect(listener).toHaveBeenNthCalledWith(1, {
        type: "lasersOn",
        receivedAt: 100,
      });
      expect(listener).toHaveBeenNthCalledWith(2, {
        type: "lasersOff",
        receivedAt: 200,
      });
      expect(remove).toHaveBeenCalledTimes(1);
    });

    it("delivers readings, invalid-reading notices and connection changes", () => {
      const { emit, service } = createHarness();
      const listener = jest.fn();

      service.subscribe(listener);
      emit({ type: "measurement", quarterMm: 33, depthMm: 8.25, receivedAt: 1 });
      emit({ type: "measurement", quarterMm: 0, depthMm: 0, receivedAt: 2 });
      emit({ type: "invalidMeasurement", receivedAt: 3 });
      emit({ type: "toolConnected", receivedAt: 4 });
      emit({ type: "toolDisconnected", receivedAt: 5 });

      expect(listener.mock.calls).toEqual([
        [{ type: "measurement", quarterMm: 33, depthMm: 8.25, receivedAt: 1 }],
        [{ type: "measurement", quarterMm: 0, depthMm: 0, receivedAt: 2 }],
        [{ type: "invalidMeasurement", receivedAt: 3 }],
        [{ type: "toolConnected", receivedAt: 4 }],
        [{ type: "toolDisconnected", receivedAt: 5 }],
      ]);
    });

    it("drops MIDI readings while the app talks to a BrakeWise Plus board", () => {
      // The board's MIDI port repeats every depth and picture the app asks
      // for over HTTP; those must not fill a second groove.
      let boardConnected = true;
      const { emit, service } = createHarness({}, {
        isBoardConnected: () => boardConnected,
      });
      const listener = jest.fn();

      service.subscribe(listener);
      emit({ type: "measurement", quarterMm: 33, depthMm: 8.25, receivedAt: 1 });
      emit({ type: "invalidMeasurement", receivedAt: 2 });
      emit({ type: "captureImage", receivedAt: 3 });
      emit({ type: "toolConnected", receivedAt: 4 });
      boardConnected = false;
      emit({ type: "measurement", quarterMm: 32, depthMm: 8, receivedAt: 5 });

      expect(listener.mock.calls).toEqual([
        [{ type: "toolConnected", receivedAt: 4 }],
        [{ type: "measurement", quarterMm: 32, depthMm: 8, receivedAt: 5 }],
      ]);
    });

    it("passes on the live depth stream, even while the app talks to a board", () => {
      // Live depth only shows what the probe reads; it never fills a groove,
      // so it is not dropped like a reading.
      const { emit, service } = createHarness({}, {
        isBoardConnected: () => true,
      });
      const listener = jest.fn();

      service.subscribe(listener);
      emit({ type: "liveDepth", depthMm: 6.418, receivedAt: 1 });
      emit({ type: "liveDepth", depthMm: -0.25, receivedAt: 2 });

      expect(listener.mock.calls).toEqual([
        [{ type: "liveDepth", depthMm: 6.418, receivedAt: 1 }],
        [{ type: "liveDepth", depthMm: -0.25, receivedAt: 2 }],
      ]);
    });

    it("drops malformed live depth", () => {
      const { emit, service } = createHarness();
      const listener = jest.fn();

      service.subscribe(listener);
      emit({ type: "liveDepth", depthMm: "6.4", receivedAt: 1 });
      emit({ type: "liveDepth", depthMm: Number.NaN, receivedAt: 1 });
      emit({ type: "liveDepth", depthMm: 6.4 });

      expect(listener).not.toHaveBeenCalled();
    });

    it("drops malformed depth readings", () => {
      const { emit, service } = createHarness();
      const listener = jest.fn();

      service.subscribe(listener);
      emit({ type: "measurement", quarterMm: 33, depthMm: 33, receivedAt: 1 });
      emit({ type: "measurement", quarterMm: 101, depthMm: 25.25, receivedAt: 1 });
      emit({ type: "measurement", quarterMm: 1.5, depthMm: 0.375, receivedAt: 1 });
      emit({ type: "measurement", quarterMm: 4, depthMm: 1 });
      emit(null);

      expect(listener).not.toHaveBeenCalled();
    });

    it("fires capture callbacks only for valid capture-image events", () => {
      const { emit, service } = createHarness();
      const listener = jest.fn();

      service.subscribeToCapture(listener);
      emit({ type: "lasersOn", receivedAt: 100 });
      emit({ type: "captureImage", receivedAt: 200 });
      emit({ type: "captureImage" });
      emit({ type: "unknown", receivedAt: 300 });

      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("is inert in builds without a native tool module", () => {
      const { emitter, service } = createHarness({}, { withModule: false });
      const unsubscribe = service.subscribeToCapture(jest.fn());

      unsubscribe();

      expect(emitter.addListener).not.toHaveBeenCalled();
    });

    it("waits for a valid lasers-off event", async () => {
      const { emit, remove, service } = createHarness();
      const waiting = service.waitForLasersOff(1_000);

      emit({ type: "lasersOn", receivedAt: 100 });
      emit({ type: "lasersOff", receivedAt: 200 });

      await expect(waiting).resolves.toBeUndefined();
      expect(remove).toHaveBeenCalledTimes(1);
    });
  });

  describe("detection", () => {
    it("checks for the tool on every call", async () => {
      const canMeasureTreads = jest
        .fn()
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true);
      const { service } = createHarness({ canMeasureTreads });

      await expect(service.canMeasureTreads()).resolves.toBe(false);
      await expect(service.canMeasureTreads()).resolves.toBe(true);
      expect(canMeasureTreads).toHaveBeenCalledTimes(2);
    });

    it("reports no tool without a native module or detection API", async () => {
      await expect(
        createTreadToolService(undefined, undefined).canMeasureTreads(),
      ).resolves.toBe(false);
      await expect(createHarness().service.canMeasureTreads()).resolves.toBe(
        false,
      );
    });

    it("logs and reports no tool when detection fails", async () => {
      const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
      const canMeasureTreads = jest.fn().mockRejectedValue(new Error("boom"));
      const { service } = createHarness({ canMeasureTreads });

      await expect(service.canMeasureTreads()).resolves.toBe(false);
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
    });
  });

  describe("control", () => {
    it("sends rounded, bounded illumination percentages", () => {
      const { nativeModule, service } = createHarness();

      service.setIlluminationBrightness(70.4);
      service.setIlluminationBrightness(-5);
      service.setIlluminationBrightness(150);
      service.requestLasersOff();

      expect(nativeModule.setIlluminationBrightness.mock.calls).toEqual([
        [70],
        [0],
        [100],
      ]);
      expect(nativeModule.requestLasersOff).toHaveBeenCalledTimes(1);
    });

    it("is inert without a native tool module", () => {
      const { nativeModule, service } = createHarness({}, { withModule: false });

      service.setIlluminationBrightness(70);
      service.requestLasersOff();

      expect(nativeModule.setIlluminationBrightness).not.toHaveBeenCalled();
      expect(nativeModule.requestLasersOff).not.toHaveBeenCalled();
    });
  });
});
