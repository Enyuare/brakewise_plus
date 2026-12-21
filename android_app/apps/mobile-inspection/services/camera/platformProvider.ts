import { Platform } from "react-native";

import type { ProviderType } from "./types";

/**
 * The platform's camera provider when no BrakeWise Plus tool is plugged in
 * (brake photos then use the tool's camera, picked by
 * `services/brakeWiseDevice.ts`).
 *
 * Android keeps the production USB/UVC capture path. iOS uses the
 * Vision Camera provider, which prefers external cameras on iPadOS 17+
 * and falls back to the built-in back camera.
 */
export const PLATFORM_CAMERA_PROVIDER: ProviderType =
  Platform.OS === "android" ? "uvc" : "vision";
