import type { ComponentType } from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";
import { requireNativeView, requireOptionalNativeModule } from "expo";

/** A picture the tool took, written to the file given to `takePicture`. */
export interface BoardPicture {
  width: number;
  height: number;
  captureId: number;
  bytes: number;
}

/**
 * Part of a picture to keep, then enlarge: x, y, width and height are in the
 * camera's full frame (frameWidth x frameHeight). A narrower picture of the
 * same height is the middle of that frame, so its x is shifted to match.
 */
export interface BoardPictureCrop {
  frameWidth: number;
  frameHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
  outputWidth: number;
  outputHeight: number;
}

/** What the native side sends on `onBoardEvent`. */
export type NativeBoardEvent =
  | { type: "connected" }
  | { type: "disconnected" }
  | { type: "buttonPressed"; count: number };

export const BOARD_EVENT_NAME = "onBoardEvent";

/**
 * Transport to the BrakeWise Plus tool on its USB network (Kotlin + Swift in
 * this folder): one shared UDP link to port 5005 for the preview, the button
 * events and the commands. Behaviour lives in `services/brakeWiseBoard.ts`.
 */
export interface NativeBrakeWiseBoardModule {
  /** The tool's network link is up. Sends nothing (no Local Network prompt). */
  isLinkUp(): boolean;
  /**
   * Sends one UDP command (firmware 3.7.0+) and resolves with the tool's reply
   * to it: `OK|BUSY|ERR <WORD>`, `STATUS {json}`, or `MEASUREMENT {json}` for
   * `BUTTON 3`. Rejects when the tool does not answer in time.
   */
  command(command: string, timeoutMs: number): Promise<string>;
  /**
   * Takes a full-resolution picture (`STILL`, asked again while the tool is
   * busy) and writes the picture the tool pushes to `fileUri`, cut to `crop`
   * and enlarged when one is given.
   */
  takePicture(
    fileUri: string,
    timeoutMs: number,
    crop: BoardPictureCrop | null,
  ): Promise<BoardPicture>;
  addListener(
    eventName: typeof BOARD_EVENT_NAME,
    listener: (event: NativeBoardEvent) => void,
  ): { remove(): void };
}

export interface BoardCameraViewProps extends ViewProps {
  onFirstFrame?: (
    event: NativeSyntheticEvent<{ width: number; height: number }>,
  ) => void;
  onStreamError?: (event: NativeSyntheticEvent<{ message: string }>) => void;
}

// Missing from binaries older than the module (1.4.0), where the board
// features stay off and the rest of the app works as before.
export const BrakeWiseBoard =
  requireOptionalNativeModule<NativeBrakeWiseBoardModule>("BrakeWiseBoard");

export const BoardCameraView: ComponentType<BoardCameraViewProps> | null =
  BrakeWiseBoard ? requireNativeView<BoardCameraViewProps>("BrakeWiseBoard") : null;
