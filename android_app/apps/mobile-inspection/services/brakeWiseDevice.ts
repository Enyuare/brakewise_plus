import {
  brakeWiseBoardService,
  type BrakeWiseBoardService,
} from "./brakeWiseBoard";
import { PLATFORM_CAMERA_PROVIDER } from "./camera/platformProvider";
import type { ProviderType } from "./camera/types";
import {
  laserDistanceService,
  type LaserDistanceService,
} from "./laserDistance";
import { treadToolService, type TreadToolService } from "./treadTool";

export type BrakeWiseModel =
  /** Borescope only: UVC on Android, external or built-in camera on iOS. */
  | "BrakeWise"
  /**
   * BrakeWise Plus: camera head, tread probe and one button on a board the
   * phone or tablet reaches over its USB network. No lasers.
   */
  | "BrakeWisePlus"
  /**
   * BrakeWise Pro: borescope on the tablet plus the MIDI laser tread tool,
   * which measures the distance to the brake. Android only.
   */
  | "BrakeWisePro";

export interface BrakeWiseDevice {
  model: BrakeWiseModel;
  /** Where brake photos come from. */
  cameraProvider: ProviderType;
  hasLaserApi: boolean;
  hasTreadMidi: boolean;
  usesLaserCapture: boolean;
  usesAutomaticTreadDepth: boolean;
  /**
   * A BrakeWise Plus is plugged in but doesn't answer: what the tech should
   * do (on iOS, allow Local Network access). Null otherwise.
   */
  unreachableMessage: string | null;
}

export interface BrakeWiseDeviceService {
  detect(): Promise<BrakeWiseDevice>;
}

export function createBrakeWiseDeviceService(
  treadService: Pick<TreadToolService, "canMeasureTreads">,
  laserService: Pick<LaserDistanceService, "isAvailable">,
  boardService: Pick<BrakeWiseBoardService, "isConnected" | "unreachableMessage">,
  platformCameraProvider: ProviderType = PLATFORM_CAMERA_PROVIDER,
): BrakeWiseDeviceService {
  return {
    async detect(): Promise<BrakeWiseDevice> {
      const hasLaserApi = laserService.isAvailable();
      const hasTreadMidi = await treadService.canMeasureTreads();

      // The board first: its MIDI port also looks like the laser tool's.
      const boardConnected = await boardService.isConnected();
      const unreachableMessage = boardConnected
        ? null
        : boardService.unreachableMessage();
      if (boardConnected || unreachableMessage) {
        return {
          model: "BrakeWisePlus",
          cameraProvider: "board",
          hasLaserApi,
          hasTreadMidi,
          usesLaserCapture: false,
          usesAutomaticTreadDepth: true,
          unreachableMessage,
        };
      }

      const isPro = hasLaserApi && hasTreadMidi;
      return {
        model: isPro ? "BrakeWisePro" : "BrakeWise",
        cameraProvider: platformCameraProvider,
        hasLaserApi,
        hasTreadMidi,
        usesLaserCapture: isPro,
        usesAutomaticTreadDepth: isPro,
        unreachableMessage: null,
      };
    },
  };
}

export const brakeWiseDeviceService = createBrakeWiseDeviceService(
  treadToolService,
  laserDistanceService,
  brakeWiseBoardService,
);
