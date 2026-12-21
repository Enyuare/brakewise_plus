import {
  BRAKEWISE_PRO_RESOLUTION,
  DUAL_CAMERA_USB_IDS,
  OASIS_SIDE_RESOLUTION,
  type Resolution,
} from "../constants/camera";

function matches(size: Resolution, target: Resolution): boolean {
  return size.width === target.width && size.height === target.height;
}

function distanceFromTarget(size: Resolution): number {
  const widthDelta = size.width - BRAKEWISE_PRO_RESOLUTION.width;
  const heightDelta = size.height - BRAKEWISE_PRO_RESOLUTION.height;
  return widthDelta * widthDelta + heightDelta * heightDelta;
}

function area(size: Resolution): number {
  return size.width * size.height;
}

/**
 * Picks the borescope capture mode. Port of selectPreferredPreviewSize in
 * plugins/usb-camera/UvcCameraView.kt.template so both platforms agree.
 */
export function selectPreferredResolution(
  sizes: Resolution[],
): Resolution | undefined {
  const validSizes = sizes.filter((size) => size.width > 0 && size.height > 0);
  if (validSizes.length === 0) {
    return undefined;
  }

  // The Oasis/Vividia side camera mode; its odd height is also a device signature.
  const oasisSide = validSizes.find((size) => matches(size, OASIS_SIDE_RESOLUTION));
  if (oasisSide) {
    return oasisSide;
  }

  const brakeWisePro = validSizes.find((size) =>
    matches(size, BRAKEWISE_PRO_RESOLUTION),
  );
  if (brakeWisePro) {
    return brakeWisePro;
  }

  const sixteenByNine = validSizes.filter(
    (size) => size.width * 9 === size.height * 16,
  );
  if (sixteenByNine.length > 0) {
    return sixteenByNine.reduce((best, size) => {
      const delta = distanceFromTarget(size) - distanceFromTarget(best);
      return delta < 0 || (delta === 0 && area(size) > area(best)) ? size : best;
    });
  }

  return validSizes.reduce((best, size) => (area(size) > area(best) ? size : best));
}

/** Parses "VendorID_0x0C45 ProductID_0x6300"-style UVC model IDs. */
export function parseUsbIds(modelID: string): [number, number] | undefined {
  const vendor = /VendorID_(0x[0-9a-f]+|\d+)/i.exec(modelID);
  const product = /ProductID_(0x[0-9a-f]+|\d+)/i.exec(modelID);
  if (!vendor || !product) {
    return undefined;
  }
  return [Number(vendor[1]), Number(product[1])];
}

interface ExternalCameraCandidate {
  modelID: string;
  getSupportedResolutions(outputStreamType: "photo"): Resolution[];
}

/**
 * Picks the external camera to open when several are connected: a known
 * dual borescope first, then the first external camera.
 */
export function selectPreferredExternalDevice<T extends ExternalCameraCandidate>(
  devices: T[],
): T | undefined {
  const isKnownBorescope = (device: T) => {
    const ids = parseUsbIds(device.modelID);
    if (
      ids &&
      DUAL_CAMERA_USB_IDS.some(([vendor, product]) => vendor === ids[0] && product === ids[1])
    ) {
      return true;
    }
    return device
      .getSupportedResolutions("photo")
      .some((size) => matches(size, OASIS_SIDE_RESOLUTION));
  };

  return devices.find(isKnownBorescope) ?? devices[0];
}
