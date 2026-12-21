import type { BoardLens } from "../services/brakeWiseBoard";
import type { NoteCamera } from "../services/camera";

/**
 * External borescope capture modes.
 *
 * These mirror the companion object in
 * plugins/usb-camera/UvcCameraView.kt.template so iOS opens the same default
 * mode as Android. Keep both in sync.
 */

export interface Resolution {
  width: number;
  height: number;
}

/** Oasis/Vividia dual borescope side camera (tested optimal mode). */
export const OASIS_SIDE_RESOLUTION: Resolution = { width: 1280, height: 704 };

/** BrakeWise Pro (laser tool) native mode; laser calibration is built for it. */
export const BRAKEWISE_PRO_RESOLUTION: Resolution = { width: 1280, height: 720 };

/** USB vendor/product IDs of known Oasis/Vividia dual-camera borescopes. */
export const DUAL_CAMERA_USB_IDS: readonly (readonly [number, number])[] = [
  [0x3301, 0x2003],
  [0x0c45, 0x6300],
];

/** Names of the cameras note photos can switch between. */
export const NOTE_CAMERA_LABELS: Record<NoteCamera, string> = {
  device: "Device camera",
  borescope: "Borescope",
};

/** Hold time before a press on a camera preview captures a photo. */
export const LONG_PRESS_CAPTURE_DELAY_MS = 400;

/** Instruction shown on every touch-to-capture camera screen. */
export const LONG_PRESS_CAPTURE_HINT =
  "Tap and hold anywhere on the video to capture";

/**
 * Builds with EXPO_PUBLIC_REQUIRE_BRAKEWISE_PLUS=1 take brake and note photos
 * only with the BrakeWise Plus tool: the device camera and other borescopes
 * are never offered, and without the tool the capture screen asks for it.
 * Plate, VIN and tire scans keep the device camera.
 */
export function isBrakeWisePlusRequired(): boolean {
  return process.env.EXPO_PUBLIC_REQUIRE_BRAKEWISE_PLUS === "1";
}

export const BRAKEWISE_PLUS_REQUIRED_MESSAGE =
  "Plug the BrakeWise Plus tool into this device, then tap Retry.";

/** Instruction on the brake photo screen with a BrakeWise Plus tool. */
export const BRAKEWISE_PLUS_CAPTURE_HINT =
  "Press the tool button, or tap and hold the video, to capture";

/** Light levels the tech can pick on the BrakeWise Plus capture screen (percent). */
export const BOARD_LIGHT_LEVELS = [0, 25, 50, 75, 100] as const;

/** Light level a BrakeWise Plus capture starts at (percent). */
export const BOARD_LIGHT_DEFAULT_PERCENT = 100;

/** Names of the BrakeWise Plus camera head's two lenses. */
export const BOARD_LENS_LABELS: Record<BoardLens, string> = {
  front: "Front lens",
  side: "Side lens",
};
