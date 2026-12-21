import { requireOptionalNativeModule } from "expo";
import { NativeEventEmitter, NativeModules, Platform } from "react-native";

import { brakeWiseBoardService } from "./brakeWiseBoard";

const NATIVE_EVENT_NAME = "brakewiseTreadToolEvent";

/** ICD CC16 measurement range: 0–100 quarter-millimeters (0–25 mm). */
const MAX_QUARTER_MM = 100;
const MM_PER_QUARTER = 0.25;

/**
 * Events the tread tool sends over USB MIDI (ICD: CC16, channel 1). Readings
 * arrive whenever the tool's button is pressed; nothing has to request them.
 */
export type TreadToolEvent =
  | { type: "lasersOn"; receivedAt: number }
  | { type: "lasersOff"; receivedAt: number }
  | { type: "captureImage"; receivedAt: number }
  | { type: "invalidMeasurement"; receivedAt: number }
  // App-level, not ICD values: the tool was plugged in or removed.
  | { type: "toolConnected"; receivedAt: number }
  | { type: "toolDisconnected"; receivedAt: number }
  // BrakeWise Plus: the probe's depth right now, sent continuously over MIDI
  // (SysEx telemetry, 20 per second). Shown live; never fills a groove.
  | { type: "liveDepth"; depthMm: number; receivedAt: number }
  | {
      type: "measurement";
      /** Raw MIDI wire value; each unit is 0.25 mm. */
      quarterMm: number;
      depthMm: number;
      receivedAt: number;
    };

export type TreadToolEventType = TreadToolEvent["type"];

interface NativeTreadToolModule {
  canMeasureTreads?(): Promise<boolean>;
  setIlluminationBrightness(percent: number): void;
  requestLasersOff(): void;
}

interface EventSubscription {
  remove(): void;
}

interface ToolEventEmitter {
  addListener(
    eventName: string,
    listener: (event: unknown) => void,
  ): EventSubscription;
}

export interface TreadToolService {
  /** Every valid tool event; returns an unsubscribe function. */
  subscribe(listener: (event: TreadToolEvent) => void): () => void;
  subscribeToCapture(listener: () => void): () => void;
  waitForLasersOff(timeoutMs?: number): Promise<void>;
  /** True when a tread tool is plugged in right now (checked on each call). */
  canMeasureTreads(): Promise<boolean>;
  setIlluminationBrightness(percent: number): void;
  requestLasersOff(): void;
}

/** Tool events that report a reading or a capture, not a connection change. */
const READING_EVENT_TYPES = new Set<TreadToolEventType>([
  "lasersOn",
  "lasersOff",
  "captureImage",
  "invalidMeasurement",
  "measurement",
]);

const SIMPLE_EVENT_TYPES = new Set<TreadToolEventType>([
  "lasersOn",
  "lasersOff",
  "captureImage",
  "invalidMeasurement",
  "toolConnected",
  "toolDisconnected",
]);

function parseToolEvent(value: unknown): TreadToolEvent | null {
  const event = value as {
    type?: unknown;
    receivedAt?: unknown;
    quarterMm?: unknown;
    depthMm?: unknown;
  } | null;
  if (
    typeof event?.receivedAt !== "number" ||
    !Number.isFinite(event.receivedAt)
  ) {
    return null;
  }
  const receivedAt = event.receivedAt;

  if (event.type === "measurement") {
    const { quarterMm, depthMm } = event;
    const valid =
      typeof quarterMm === "number" &&
      Number.isInteger(quarterMm) &&
      quarterMm >= 0 &&
      quarterMm <= MAX_QUARTER_MM &&
      depthMm === quarterMm * MM_PER_QUARTER;
    return valid
      ? { type: "measurement", quarterMm, depthMm: depthMm as number, receivedAt }
      : null;
  }

  if (event.type === "liveDepth") {
    const { depthMm } = event;
    return typeof depthMm === "number" && Number.isFinite(depthMm)
      ? { type: "liveDepth", depthMm, receivedAt }
      : null;
  }

  if (SIMPLE_EVENT_TYPES.has(event.type as TreadToolEventType)) {
    return { type: event.type, receivedAt } as TreadToolEvent;
  }
  return null;
}

/**
 * The app-facing surface of the USB MIDI tread tool: `TreadDepthMidiModule`
 * on Android, `TreadToolModule` (modules/tread-tool, Core MIDI) on iOS. Builds
 * without either return inert results, so manual entry and touch capture keep
 * working everywhere.
 *
 * The BrakeWise Plus board also has a MIDI port under the tread tool's name,
 * and it sends a MIDI reading after every depth or picture the app asks for
 * over HTTP. While the app talks to the board (`isBoardConnected`), readings
 * from MIDI are dropped so one press never fills two grooves.
 */
export function createTreadToolService(
  nativeModule: NativeTreadToolModule | undefined,
  eventEmitter: ToolEventEmitter | undefined,
  isBoardConnected: () => boolean = () => false,
): TreadToolService {
  const available = Boolean(nativeModule);

  const subscribe = (
    listener: (event: TreadToolEvent) => void,
  ): (() => void) => {
    if (!available || !eventEmitter) return () => undefined;

    // Subscribing also starts tool discovery natively, so a tool plugged in
    // later is picked up without reopening the screen.
    const subscription = eventEmitter.addListener(
      NATIVE_EVENT_NAME,
      (value: unknown) => {
        const event = parseToolEvent(value);
        if (!event) return;
        if (READING_EVENT_TYPES.has(event.type) && isBoardConnected()) return;
        listener(event);
      },
    );
    return () => subscription.remove();
  };

  return {
    subscribe,

    subscribeToCapture(listener: () => void): () => void {
      return subscribe((event) => {
        if (event.type === "captureImage") listener();
      });
    },

    waitForLasersOff(timeoutMs = 1_000): Promise<void> {
      return new Promise((resolve, reject) => {
        let settled = false;
        let timeout: ReturnType<typeof setTimeout>;
        const unsubscribe = subscribe((event) => {
          if (event.type !== "lasersOff" || settled) return;
          settled = true;
          clearTimeout(timeout);
          unsubscribe();
          resolve();
        });
        timeout = setTimeout(() => {
          if (settled) return;
          settled = true;
          unsubscribe();
          reject(new Error("Timed out waiting for the tool lasers to turn off"));
        }, Math.max(0, timeoutMs));
      });
    },

    async canMeasureTreads(): Promise<boolean> {
      if (!available || typeof nativeModule?.canMeasureTreads !== "function") {
        return false;
      }
      try {
        // Not memoized: tools can be swapped while the app is running.
        return (await nativeModule.canMeasureTreads()) === true;
      } catch (error) {
        console.warn("Tread tool detection failed", error);
        return false;
      }
    },

    setIlluminationBrightness(percent: number): void {
      if (!available) return;
      const brightness = Number.isFinite(percent)
        ? Math.round(Math.min(100, Math.max(0, percent)))
        : 0;
      nativeModule!.setIlluminationBrightness(brightness);
    },

    requestLasersOff(): void {
      if (!available) return;
      nativeModule!.requestLasersOff();
    },
  };
}

function loadNativeTool(): {
  nativeModule?: NativeTreadToolModule;
  eventEmitter?: ToolEventEmitter;
} {
  if (Platform.OS === "ios") {
    // Expo modules are event emitters themselves.
    const ios = requireOptionalNativeModule<
      NativeTreadToolModule & ToolEventEmitter
    >("TreadToolModule");
    return ios ? { nativeModule: ios, eventEmitter: ios } : {};
  }
  const android = NativeModules.TreadDepthMidiModule as
    | (NativeTreadToolModule & {
        addListener(eventName: string): void;
        removeListeners(count: number): void;
      })
    | undefined;
  return Platform.OS === "android" && android
    ? { nativeModule: android, eventEmitter: new NativeEventEmitter(android) }
    : {};
}

const nativeTool = loadNativeTool();

export const treadToolService = createTreadToolService(
  nativeTool.nativeModule,
  nativeTool.eventEmitter,
  brakeWiseBoardService.isStreamingEvents,
);
