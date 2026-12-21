import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";

import {
  BOARD_EVENT_NAME,
  BrakeWiseBoard,
  type NativeBoardEvent,
  type NativeBrakeWiseBoardModule,
} from "../modules/brakewise-board";
import type { PhotoResult } from "./camera/types";

/**
 * The BrakeWise Plus tool: camera head, tread probe and one button on a board
 * that the phone or tablet sees as a USB network adapter (tool = 192.168.7.1,
 * UDP port 5005, firmware 3.7.0+). Protocol: docs/BRAKEWISE_PLUS_INTERFACE.md.
 * The native module (modules/brakewise-board) is the transport; what to ask
 * and when is here.
 *
 * Nothing contacts the tool until the native side sees its network link, so
 * iOS shows its Local Network prompt only once a tool is plugged in.
 */

const STATUS_TIMEOUT_MS = 1_500;
const COMMAND_TIMEOUT_MS = 3_000;
/** A still takes 0.5–2 s, 6 s at worst (interface doc). */
const STILL_DEADLINE_MS = 8_000;
const MAX_LIGHT_PERCENT = 100;

export type BoardLens = "front" | "side";
export type BoardEvent = NativeBoardEvent;

export interface BoardStatus {
  /** "streaming" when the camera delivers video; otherwise e.g. "no camera". */
  cameraStatus: string | null;
  lens: BoardLens | null;
  width: number | null;
  height: number | null;
  captureId: number | null;
  captureBusy: boolean;
}

export interface BoardDepthReading {
  /** 0.01 mm resolution, sampled when the button was pressed. */
  depthMm: number;
  /** False outside the probe's 0–25 mm range. */
  valid: boolean;
}

export interface BrakeWiseBoardService {
  /** This app build has the board module. */
  isAvailable(): boolean;
  /** A tool is plugged in and answers. */
  isConnected(): Promise<boolean>;
  /**
   * Why a plugged-in tool can't be reached, from the last `isConnected()`;
   * null when it answered or none is plugged in.
   */
  unreachableMessage(): string | null;
  /** The event stream is open and the tool answers on it. */
  isStreamingEvents(): boolean;
  getStatus(): Promise<BoardStatus>;
  /** Button presses and connection changes; returns an unsubscribe function. */
  subscribe(listener: (event: BoardEvent) => void): () => void;
  takeStill(): Promise<PhotoResult>;
  /** Records the depth sampled at the last button press. */
  recordDepth(): Promise<BoardDepthReading>;
  selectLens(lens: BoardLens): Promise<void>;
  setLight(percent: number): Promise<void>;
}

export interface BrakeWiseBoardDependencies {
  native: NativeBrakeWiseBoardModule | undefined;
  platform: string;
  createStillUri?: () => string;
  deleteFile?: (uri: string) => void;
  now?: () => number;
}

function boardReplyError(command: string, reply: string): Error {
  return new Error(`The BrakeWise Plus tool answered ${command} with "${reply}"`);
}

/** The JSON after the reply's first word, e.g. `STATUS {…}`. */
function replyBody(reply: string): string {
  const space = reply.indexOf(" ");
  return space < 0 ? "" : reply.slice(space + 1);
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseJsonObject(body: string, what: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(body);
    if (value && typeof value === "object") return value as Record<string, unknown>;
  } catch (error) {
    console.warn(`[board] Unreadable ${what}:`, error);
  }
  throw new Error(`The BrakeWise Plus tool sent an unreadable ${what}`);
}

function parseStatus(body: string): BoardStatus {
  const status = parseJsonObject(body, "status");
  return {
    cameraStatus:
      typeof status.camera_status === "string" ? status.camera_status : null,
    // The dual-lens head reports lens A (front) or B (side).
    lens: status.lens === "A" ? "front" : status.lens === "B" ? "side" : null,
    width: finiteOrNull(status.width),
    height: finiteOrNull(status.height),
    captureId: finiteOrNull(status.capture_id),
    captureBusy: status.capture_busy === true,
  };
}

function parseEvent(value: unknown): BoardEvent | null {
  const event = value as { type?: unknown; count?: unknown } | null;
  if (event?.type === "connected" || event?.type === "disconnected") {
    return { type: event.type };
  }
  if (event?.type === "buttonPressed" && typeof event.count === "number") {
    return { type: "buttonPressed", count: event.count };
  }
  return null;
}

function defaultCreateStillUri(): string {
  return new File(Paths.cache, `brakewise-plus-${Date.now()}.jpg`).uri;
}

function defaultDeleteFile(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch (error) {
    console.warn("[board] Could not delete a temporary still:", error);
  }
}

export function createBrakeWiseBoardService({
  native,
  platform,
  createStillUri = defaultCreateStillUri,
  deleteFile = defaultDeleteFile,
  now = Date.now,
}: BrakeWiseBoardDependencies): BrakeWiseBoardService {
  const listeners = new Set<(event: BoardEvent) => void>();
  let nativeSubscription: { remove(): void } | null = null;
  let streamingEvents = false;
  let unreachable = false;

  // Every request goes through here: no traffic to the tool (and so no
  // Local Network prompt on iOS) unless its link is up.
  const requireLink = (): NativeBrakeWiseBoardModule => {
    if (!native) throw new Error("This app build cannot use the BrakeWise Plus tool");
    if (!native.isLinkUp()) throw new Error("No BrakeWise Plus tool is plugged in");
    return native;
  };

  const getStatus = async (): Promise<BoardStatus> => {
    const reply = await requireLink().command("STATUS", STATUS_TIMEOUT_MS);
    if (!reply.startsWith("STATUS ")) throw boardReplyError("STATUS", reply);
    return parseStatus(replyBody(reply));
  };

  /** A command the tool must answer with `OK <WORD>`. */
  const sendCommand = async (command: string): Promise<string> => {
    const reply = await requireLink().command(command, COMMAND_TIMEOUT_MS);
    if (!reply.startsWith("OK ")) throw boardReplyError(command, reply);
    return reply;
  };

  return {
    isAvailable: () => native !== undefined,

    async isConnected(): Promise<boolean> {
      unreachable = false;
      if (!native?.isLinkUp()) return false;
      try {
        const reply = await native.command("STATUS", STATUS_TIMEOUT_MS);
        return reply.startsWith("STATUS ");
      } catch (error) {
        // The link is up but nothing answers: on iOS almost always Local
        // Network access turned off; otherwise the tool is still starting.
        console.warn("[board] Tool link is up but it does not answer:", error);
        unreachable = true;
        return false;
      }
    },

    unreachableMessage(): string | null {
      if (!unreachable) return null;
      return platform === "ios"
        ? "Allow Local Network for BrakeWise in Settings to use the BrakeWise Plus tool."
        : "The BrakeWise Plus tool is not answering. Wait a moment, or unplug it and plug it back in, then tap Retry.";
    },

    isStreamingEvents: () => streamingEvents,

    getStatus,

    subscribe(listener: (event: BoardEvent) => void): () => void {
      if (!native) return () => undefined;

      listeners.add(listener);
      if (!nativeSubscription) {
        // The first listener starts the native event stream; the last one to
        // leave stops it, so the tool handles its own button again.
        nativeSubscription = native.addListener(BOARD_EVENT_NAME, (value) => {
          const event = parseEvent(value);
          if (!event) return;
          if (event.type === "connected") streamingEvents = true;
          if (event.type === "disconnected") streamingEvents = false;
          for (const current of [...listeners]) current(event);
        });
      } else if (streamingEvents) {
        // Joined a stream that is already up: it won't say "connected" again.
        queueMicrotask(() => {
          if (listeners.has(listener)) listener({ type: "connected" });
        });
      }

      return () => {
        listeners.delete(listener);
        if (listeners.size > 0 || !nativeSubscription) return;
        nativeSubscription.remove();
        nativeSubscription = null;
        streamingEvents = false;
      };
    },

    async takeStill(): Promise<PhotoResult> {
      const board = requireLink();
      const status = await getStatus();
      if (status.cameraStatus !== "streaming") {
        throw new Error(
          `The BrakeWise Plus camera is not ready (${status.cameraStatus ?? "unknown"}). Check the camera head and try again.`,
        );
      }
      // The native side asks again while the tool is busy, resends a picture
      // that lost datagrams, and writes it to the file.
      const uri = createStillUri();
      try {
        // The front lens leaves dark corners: keep its clean middle, enlarged.
        // Saved as the tool sends it (1280x720), with no crop on either lens.
        const picture = await board.takePicture(uri, STILL_DEADLINE_MS, null);
        return {
          uri,
          width: finiteOrNull(picture.width) ?? undefined,
          height: finiteOrNull(picture.height) ?? undefined,
          timestamp: now(),
        };
      } catch (error) {
        deleteFile(uri);
        throw error;
      }
    },

    async recordDepth(): Promise<BoardDepthReading> {
      const command = "BUTTON 3";
      const reply = await requireLink().command(command, COMMAND_TIMEOUT_MS);
      if (!reply.startsWith("MEASUREMENT ")) throw boardReplyError(command, reply);
      const reading = parseJsonObject(replyBody(reply), "tread depth");
      const depthMm = finiteOrNull(reading.measurement_mm);
      if (reading.ok !== true || depthMm === null) {
        throw new Error("The BrakeWise Plus tool did not record a tread depth");
      }
      return { depthMm, valid: reading.measurement_valid === true };
    },

    async selectLens(lens: BoardLens): Promise<void> {
      // The dual-lens head: lens A is the front view, lens B the side view.
      await sendCommand(`CAMERA ${lens === "side" ? "b" : "a"}`);
    },

    async setLight(percent: number): Promise<void> {
      const value = Number.isFinite(percent)
        ? Math.round(Math.min(MAX_LIGHT_PERCENT, Math.max(0, percent)))
        : 0;
      await sendCommand(`LED 1 ${value}`);
    },
  };
}

export const brakeWiseBoardService = createBrakeWiseBoardService({
  native: BrakeWiseBoard ?? undefined,
  platform: Platform.OS,
});
