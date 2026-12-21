/**
 * License plate / VIN / tire scan camera.
 *
 * Always uses the built-in back camera (never the borescope) and deletes
 * the photo once it's no longer needed, since it is PII. Plate and tire
 * reads go to a review screen (ScanReview) before they're used: the tech
 * uses them, corrects them in place or retakes the photo. On a plate, a tap
 * on the photo reads that character (or missed stacked letters) again.
 *
 * The tire guide is a circle the tech lines the tire's outer edge up with:
 * the server reads the sidewall where the circle says it is, so the photo is
 * cropped to the circle's square plus TIRE_CROP_MARGIN on every side. The
 * circle is as big as that crop allows inside the camera view, so the
 * sidewall gets as many pixels as the camera has. The tire scan reads every
 * value it can, and its review always opens, even when it read nothing. The
 * scan button beside each value reads just that value from a close-up: the
 * camera comes back with that value's arc guide (utils/arcGuide.ts): the tech
 * turns the device so the value reads right side up and lines its lettering
 * up along the arc, the server straightens the arc before reading
 * it, and the read replaces the value on the review.
 *
 * Tire scans turn the light (torch) on while the camera is live, if the
 * device has one; the tech can turn it off from the header (straight-on
 * light can flatten raised lettering or glare off a wet tire): the flash icon
 * by Cancel.
 *
 * A close-up holds the screen in the orientation it opened in, so turning
 * the device to line a value up on the sidewall doesn't turn the screen (iOS
 * 26 and later, while the app fills the screen: `modules/orientation-lock`;
 * Android is always portrait). The tire scan, its review, and plate and VIN
 * scans turn with the device.
 */

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
  usePhotoOutput,
  type CameraDevice,
  type Photo,
  type TorchMode,
} from "react-native-vision-camera";
import Ionicons from "@expo/vector-icons/Ionicons";
import { File } from "expo-file-system";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import {
  LONG_PRESS_CAPTURE_DELAY_MS,
  LONG_PRESS_CAPTURE_HINT,
} from "../constants/camera";
import { setOrientationLocked } from "../modules/orientation-lock";
import {
  scanLicensePlate,
  scanTire,
  scanTireField,
  scanVin,
  type PlateScanResult,
  type TireField,
  type TireScanResponse,
  type TireScanResult,
  type VinScanResult,
} from "../services/vehicleScan";
import {
  isValidLicensePlate,
  normalizeLicensePlate,
} from "../utils/licensePlate";
import {
  guideToPhotoCrop,
  type CropMargin,
  type Rect,
  type Size,
} from "../utils/scanCrop";
import { searchTireBrands, searchTireModels, searchTireSizes } from "../utils/tireCatalog";
import { parseDateCode } from "../utils/tireDot";
import { formatTireSize } from "../utils/tireSize";
import {
  ARC_CROP_MARGIN,
  ARC_SWEEP_DEGREES,
  arcAspectRatio,
  arcGuidePath,
} from "../utils/arcGuide";
import { ScanReview, type ReviewField } from "./ScanReview";

export type ScanMode = "plate" | "vin" | "tire";

// "capturing" keeps the camera session running: stopping it mid-capture
// aborts the photo on Android (CameraX "Camera is closed"). "review" shows
// the read before it's used (every mode but VIN).
type ScanState = "ready" | "capturing" | "scanning" | "review" | "failed";

// A read waiting for the tech. A plate keeps its photo (deleted once the
// review ends), the plate if one passed the plate check, and whether the
// read has stacked letters, so later taps keep them.
type Review =
  | { mode: "plate"; photoUri: string; licensePlate: string | null; stacked: boolean }
  | { mode: "tire"; read: TireScanResponse };

type ScanModalProps =
  | {
      mode: "plate";
      visible: boolean;
      onClose(): void;
      onResult(result: PlateScanResult): void;
    }
  | {
      mode: "vin";
      visible: boolean;
      onClose(): void;
      onResult(result: VinScanResult): void;
    }
  | {
      mode: "tire";
      visible: boolean;
      onClose(): void;
      onResult(result: TireScanResult): void;
    };

const PLATE_REVIEW_HINT = "Tap directly on any wrong characters to rescan or edit below";
const TIRE_REVIEW_HINT =
  "Check each value against the tire; the dial shows where to look, as you face it. Scan a wrong value up close with the button beside it";

// The tire photo is the guide circle's square plus this much of it on every
// side, so a tire a little off the circle isn't cut off. The server assumes
// the same ("guide_margin" in brake-inspection's config/tire_ocr.json).
const TIRE_CROP_MARGIN: CropMargin = { x: 0.1, y: 0.1 };
// Tire photos and close-ups are sent at most this big: about the camera's
// own short side, and what the server reads them at ("max_size" in
// brake-inspection's config/tire_ocr.json), so anything bigger is only
// slower to upload. Lettering is small, so every pixel up to it counts.
const SCAN_MAX_SIZE = 3000;
// The tire guide's crop (circle plus TIRE_CROP_MARGIN) fills this share of
// the camera view's short side; the rest keeps the outline's stroke in view.
const TIRE_GUIDE_FILL = 0.98;

interface ScanCopy {
  title: string;
  hint: string;
  reading: string;
  failed: string;
  permission: string;
  capture: string;
  close: string;
  guideAspectRatio: number;
  circle?: boolean;
  /** Draw a close-up arc this many degrees around (utils/arcGuide.ts) instead of a box. */
  arcSweep?: number;
  cropMargin?: CropMargin;
  maxSize?: number;
  /** Turn the light on while the camera is live (tech can turn it off). */
  light?: boolean;
}

const SCAN_COPY: Record<ScanMode, ScanCopy> = {
  plate: {
    title: "Scan License Plate",
    hint: "Center the license plate in the frame",
    reading: "Reading plate…",
    failed: "Couldn't read the plate. Try again or enter it manually.",
    permission: "Allow camera access to scan license plates.",
    capture: "Capture license plate",
    close: "Close plate scanner",
    guideAspectRatio: 2,
  },
  vin: {
    title: "Scan VIN",
    hint: "Line up the VIN (windshield or door jamb) in the frame",
    reading: "Reading VIN…",
    failed: "Couldn't read the VIN. Try again or enter it manually.",
    permission: "Allow camera access to scan VINs.",
    capture: "Capture VIN",
    close: "Close VIN scanner",
    guideAspectRatio: 6,
  },
  tire: {
    title: "Tire Scan",
    hint: "Line up the tire's outer edge with the circle, facing it square on",
    reading: "Reading tire…",
    failed: "Couldn't read the tire. Try again or enter it manually.",
    permission: "Allow camera access to scan tires.",
    capture: "Capture tire",
    close: "Close tire scanner",
    guideAspectRatio: 1,
    circle: true,
    cropMargin: TIRE_CROP_MARGIN,
    maxSize: SCAN_MAX_SIZE,
    light: true,
  },
};

/**
 * The camera for a close-up of one tire value (`what`), from the tire
 * review: that value's arc guide, and the light on. The tech turns the
 * device so the value reads right side up on the arc. Its close button goes
 * back to the review.
 */
function closeUpCopy(field: TireField, title: string, what: string, example: string): ScanCopy {
  return {
    title,
    hint: `Align the ${example} text right-side-up along the arc`,
    reading: `Reading ${what}…`,
    failed: `Couldn't read ${what}. Try again, or go back and type it.`,
    permission: SCAN_COPY.tire.permission,
    capture: `Capture ${what}`,
    close: "Back to the tire review",
    guideAspectRatio: arcAspectRatio(ARC_SWEEP_DEGREES[field]),
    arcSweep: ARC_SWEEP_DEGREES[field],
    cropMargin: ARC_CROP_MARGIN,
    maxSize: SCAN_MAX_SIZE,
    light: true,
  };
}

const CLOSE_UP_COPY: Record<TireField, ScanCopy> = {
  brand: closeUpCopy("brand", "Scan Tire Make", "the make", "brand name"),
  model: closeUpCopy("model", "Scan Tire Model", "the model", "model name"),
  size: closeUpCopy("size", "Scan Size", "the size", "size (like 225/45R17)"),
  loadSpeed: closeUpCopy(
    "loadSpeed",
    "Scan Load / Speed",
    "the load index and speed rating",
    "load index and speed rating (like 94W)",
  ),
  dateCode: closeUpCopy("dateCode", "Scan DOT Date", "the DOT date", "DOT code (starts with DOT)"),
};

// The guide's share of the camera view: 75% wide, but never so tall (a
// square tire guide in landscape) that it runs off the view.
const GUIDE_WIDTH_SHARE = 0.75;
const GUIDE_STROKE = 3;
const GUIDE_MAX_HEIGHT_SHARE = 0.55;

// VisionCamera returns a bare path on Android; expo-file-system and the scan
// upload need a file:// URI.
function toFileUri(path: string): string {
  return path.startsWith("/") ? `file://${path}` : path;
}

/**
 * Save only the part of the photo inside the on-screen guide (plus
 * `margin`), so OCR isn't distracted by the rest of the scene, scaled down to
 * `maxSize` if bigger. Falls back to the full photo when the guide hasn't
 * been laid out. Returns a file:// URI.
 */
async function saveGuideCrop(
  photo: Photo,
  guide: Rect | null,
  view: Size | null,
  margin?: CropMargin,
  maxSize?: number,
): Promise<string> {
  const photoImage = await photo.toImageAsync();
  // iOS keeps the sensor's pixels and only flags the orientation, but crop
  // works on raw pixels. A 0° slow-path rotate redraws the pixels upright so
  // they match the preview; Android's image already is.
  const image =
    Platform.OS === "ios" ? await photoImage.rotateAsync(0, false) : photoImage;
  try {
    const crop = guide && view ? guideToPhotoCrop(guide, view, image, margin) : null;
    if (!crop) {
      console.warn("[scan] Scan guide not measured; sending the full photo");
      return toFileUri(await image.saveToTemporaryFileAsync("jpg", 90));
    }

    const cropped = await image.cropAsync(
      crop.startX,
      crop.startY,
      crop.endX,
      crop.endY,
    );
    const width = crop.endX - crop.startX;
    const height = crop.endY - crop.startY;
    const scale = maxSize ? Math.min(1, maxSize / Math.max(width, height)) : 1;
    const scaled =
      scale < 1
        ? await cropped.resizeAsync(Math.round(width * scale), Math.round(height * scale))
        : cropped;
    try {
      return toFileUri(await scaled.saveToTemporaryFileAsync("jpg", 90));
    } finally {
      if (scaled !== cropped) scaled.dispose();
      cropped.dispose();
    }
  } finally {
    image.dispose();
    if (image !== photoImage) photoImage.dispose();
  }
}

/** The review's editable values, as first read. */
function initialDrafts(review: Review, plateGuess: string): Record<string, string> {
  switch (review.mode) {
    case "plate":
      return { plate: plateGuess };
    case "tire": {
      const { read } = review;
      return {
        brand: read.brand.value ?? "",
        model: read.model.value ?? "",
        size: read.size.value ?? "",
        loadSpeed: read.loadSpeed.value ?? "",
        dateCode: read.dateCode.value ?? "",
      };
    }
  }
}

const trimmed = (text: string | undefined) => text?.trim() || null;

function deleteTempPhoto(uri: string) {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch (error) {
    console.error("[scan] Failed to delete temporary photo:", error);
  }
}

interface ScanCameraHandle {
  capturePhoto(): Promise<Photo>;
}

/**
 * The back camera and its photo output. Every time it mounts it makes a new
 * photo output. ScanModal stays mounted while its Modal closes and opens
 * again, but this camera unmounts and mounts with the Modal, which gives it
 * a new capture session each time. Giving an old photo output to a new
 * session crashes iOS: the old session detaches the output after the new one
 * has already attached it (AVCaptureOutput detachFromFigCaptureSession
 * assertion).
 *
 * The torch is only turned on once the camera is open and live (from
 * onStarted until isActive turns false). Set any earlier, iOS turns it back
 * off as the session starts, and Android (CameraX) rejects it ("Camera is
 * not active"). When the camera isn't live, iOS gets "off", so the torch
 * can't stay lit, and Android gets nothing: it turns the torch off itself
 * when the camera closes and would reject the change.
 */
function ScanCamera({
  ref,
  device,
  isActive,
  torchMode,
}: {
  ref: Ref<ScanCameraHandle>;
  device: CameraDevice;
  isActive: boolean;
  torchMode: TorchMode | undefined;
}) {
  const photoOutput = usePhotoOutput({ containerFormat: "jpeg" });
  const [isOpen, setIsOpen] = useState(false);
  const appliedTorchMode =
    !torchMode || (isOpen && isActive) ? torchMode : Platform.OS === "ios" ? "off" : undefined;
  useImperativeHandle(
    ref,
    () => ({
      capturePhoto: () =>
        photoOutput.capturePhoto({ flashMode: "off", enableShutterSound: true }, {}),
    }),
    [photoOutput],
  );

  return (
    <Camera
      style={styles.camera}
      device={device}
      isActive={isActive}
      torchMode={appliedTorchMode}
      outputs={[photoOutput]}
      // Orient photos like the UI (not the physical device) so the guide,
      // drawn in UI coordinates, maps onto them in portrait or landscape.
      orientationSource="interface"
      onStarted={() => setIsOpen(true)}
      onStopped={() => setIsOpen(false)}
      onError={(error) => {
        console.error("[scan] Camera error:", error);
      }}
    />
  );
}

export function ScanModal(props: ScanModalProps) {
  const { mode, visible, onClose } = props;
  // The tire value the camera is reading up close, from the tire review;
  // null while it reads the whole plate, VIN or tire.
  const [closeUpField, setCloseUpField] = useState<TireField | null>(null);
  const copy = closeUpField ? CLOSE_UP_COPY[closeUpField] : SCAN_COPY[mode];
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  // Measured from layout: sizes the tire circle, and maps the guide onto
  // the photo for cropping.
  const [cameraView, setCameraView] = useState<Size | null>(null);
  const guideWidth = Math.round(
    copy.circle && cameraView
      ? (Math.min(cameraView.width, cameraView.height) * TIRE_GUIDE_FILL) /
          (1 + 2 * TIRE_CROP_MARGIN.x)
      : Math.min(
          window.width * GUIDE_WIDTH_SHARE,
          window.height * GUIDE_MAX_HEIGHT_SHARE * copy.guideAspectRatio,
        ),
  );
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice("back");
  const scanCamera = useRef<ScanCameraHandle>(null);
  const [scanState, setScanState] = useState<ScanState>("ready");
  // The tech's choice for this scan; on by default in modes that use the light.
  const [lightOn, setLightOn] = useState(true);
  const [review, setReview] = useState<Review | null>(null);
  // The values under review, by field; the tech can correct them in place.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // Measured from layout for cropping; a ref since it never affects rendering.
  const guideRect = useRef<Rect | null>(null);

  useEffect(() => {
    if (visible && !hasPermission) {
      requestPermission().catch((error) => {
        console.error("[scan] Permission request failed:", error);
      });
    }
  }, [visible, hasPermission, requestPermission]);

  // A close-up holds the screen still while the tech turns the device to
  // line the value up on the sidewall.
  useEffect(() => {
    if (!visible || !closeUpField) return;
    setOrientationLocked(true);
    return () => setOrientationLocked(false);
  }, [visible, closeUpField]);

  // The review's photo, kept in a ref so it can be deleted on unmount.
  const reviewPhoto = useRef<string | null>(null);
  // Bumped when a review ends, a close-up is left, or the scanner closes or
  // unmounts, so a scan still in flight from before is ignored and its photo
  // deleted.
  const session = useRef(0);
  useEffect(
    () => () => {
      session.current += 1;
      if (reviewPhoto.current) deleteTempPhoto(reviewPhoto.current);
    },
    [],
  );

  const endReview = () => {
    session.current += 1;
    if (reviewPhoto.current) deleteTempPhoto(reviewPhoto.current);
    reviewPhoto.current = null;
    setReview(null);
  };

  const startReview = (next: Review, plateGuess = "") => {
    setDrafts(initialDrafts(next, plateGuess));
    setReview(next);
    setScanState("review");
  };

  // A close-up of one tire value, from the review.
  const startCloseUp = (field: TireField) => {
    setCloseUpField(field);
    setScanState("ready");
  };

  // Back to the review from a close-up; a read still in flight is dropped.
  const endCloseUp = () => {
    session.current += 1;
    setCloseUpField(null);
    setScanState("review");
  };

  // Read one tire value from a close-up into the review. False when nothing
  // was read; a result for a close-up the tech left is dropped.
  const readCloseUp = async (photoPath: string, field: TireField): Promise<boolean> => {
    if (review?.mode !== "tire") return false;
    const started = session.current;
    const current = review.read;
    const value = await scanTireField(photoPath, field);
    if (started !== session.current) return true;
    if (!value) return false;
    setReview({ mode: "tire", read: { ...current, [field]: value } });
    setDrafts((values) => ({ ...values, [field]: value.value ?? "" }));
    setCloseUpField(null);
    setScanState("review");
    return true;
  };

  // Plate and tire reads go to review; a VIN is handed off as soon as it's
  // read. False when nothing was read; a result for a closed scanner is
  // dropped.
  const scanAndDeliver = async (photoPath: string): Promise<boolean> => {
    if (closeUpField) return readCloseUp(photoPath, closeUpField);
    const started = session.current;
    if (props.mode === "plate") {
      const result = await scanLicensePlate(photoPath);
      if (started !== session.current) return true;
      reviewPhoto.current = photoPath;
      startReview(
        {
          mode: "plate",
          photoUri: photoPath,
          licensePlate: result?.licensePlate ?? null,
          stacked: result?.stacked ?? false,
        },
        result?.bestGuess ?? "",
      );
      return true;
    }

    if (props.mode === "tire") {
      const read = await scanTire(photoPath);
      if (started !== session.current) return true;
      if (!read) return false;
      startReview({ mode: "tire", read });
      return true;
    }

    const result = await scanVin(photoPath);
    if (started !== session.current) return true;
    if (!result) return false;
    setScanState("ready");
    props.onResult(result);
    return true;
  };

  // Read the same plate photo again where the tech tapped it, `tapX` from 0
  // (left edge) to 1: the tapped character, or stacked letters left of the
  // number.
  const handleRescan = async (tapX: number) => {
    if (review?.mode !== "plate") return;
    const started = session.current;
    setScanState("scanning");
    try {
      const result = await scanLicensePlate(review.photoUri, review.stacked, tapX);
      if (started !== session.current) return;
      // A valid plate replaces the text; a guess only replaces another guess.
      const next = result?.licensePlate ?? (review.licensePlate ? "" : result?.bestGuess);
      if (next) setDrafts({ plate: next });
      setReview({
        ...review,
        licensePlate: result?.licensePlate ?? review.licensePlate,
        stacked: result?.stacked ?? review.stacked,
      });
    } catch (error) {
      console.error("[scan] Plate rescan failed:", error);
    }
    setScanState("review");
  };

  const handleRetake = () => {
    endReview();
    setScanState("ready");
  };

  const handleCapture = async () => {
    const camera = scanCamera.current;
    if (!camera) return;
    // Once the tech moves on (Cancel, or Back from a close-up), this capture
    // no longer changes what's shown.
    const started = session.current;
    setScanState("capturing");
    let tempPath: string | null = null;

    try {
      const photo = await camera.capturePhoto();
      try {
        tempPath = await saveGuideCrop(
          photo,
          guideRect.current,
          cameraView,
          copy.cropMargin,
          copy.maxSize,
        );
      } finally {
        photo.dispose();
      }
      if (started !== session.current) return;

      setScanState("scanning");
      if (!(await scanAndDeliver(tempPath))) setScanState("failed");
    } catch (error) {
      console.error("[scan] Scan failed:", error);
      if (started === session.current) setScanState("failed");
    } finally {
      // A plate under review keeps its photo until the review ends.
      if (tempPath && tempPath !== reviewPhoto.current) deleteTempPhoto(tempPath);
    }
  };

  const setDraft = (key: string, value: string) =>
    setDrafts((current) => ({ ...current, [key]: value }));

  // The review screen for each mode: its picture, fields, and what Use hands
  // back. `use` is null while the values can't be used.
  const reviewScreen = (current: Review) => {
    if (current.mode === "plate") {
      const plate = normalizeLicensePlate(drafts.plate ?? "");
      const valid = isValidLicensePlate(plate);
      return {
        photo: {
          uri: current.photoUri,
          tapLabel: "Read the tapped character or stacked letters again",
          testID: "scan-review-photo",
        },
        hint: PLATE_REVIEW_HINT,
        fields: [{ key: "plate", label: "Plate", value: drafts.plate ?? "", confirmed: true }],
        useLabel: valid ? `Use ${plate}` : "Use plate",
        use: valid && props.mode === "plate" ? () => props.onResult({ licensePlate: plate }) : null,
      };
    }

    const { read } = current;
    const dateText = drafts.dateCode ?? "";
    const date = dateText.trim() ? parseDateCode(dateText) : null;
    const dateError = dateText.trim() && !date ? "Not a DOT date: 4 digits, week then year" : null;
    const field = (key: TireField, label: string, options: Partial<ReviewField> = {}): ReviewField => ({
      key,
      label,
      value: drafts[key] ?? "",
      confirmed: read[key].confirmed,
      image: read[key].image,
      clock: read[key].clock,
      // A picture with no value: where the scan thinks it's printed, but
      // couldn't name it (a model missing from NHTSA's list).
      placeholder: !read[key].value && read[key].image ? `${label}: type it from the picture` : undefined,
      autoCapitalize: "characters",
      onScan: () => startCloseUp(key),
      ...options,
    });
    const values = ["brand", "model", "size", "loadSpeed", "dateCode"].map((key) => trimmed(drafts[key]));
    return {
      photo: null,
      hint: TIRE_REVIEW_HINT,
      fields: [
        field("brand", "Tire Make", { autoCapitalize: "words", search: searchTireBrands }),
        field("model", "Tire Model", {
          search: (query) =>
            searchTireModels(query, drafts.brand).map(({ id, name, brand }) => ({
              id,
              name,
              detail: brand,
            })),
          // A model names its brand: fill in a brand the scan didn't read.
          onPickSuggestion: ({ detail: brand }) => {
            if (brand && !drafts.brand?.trim()) {
              setDrafts((current) => ({ ...current, brand }));
            }
          },
        }),
        field("size", "Size", { format: formatTireSize, search: searchTireSizes }),
        field("loadSpeed", "Load index / speed"),
        field("dateCode", "DOT date (WWYY)", {
          placeholder: "WWYY",
          keyboardType: "number-pad",
          maxLength: 4,
          error: dateError,
        }),
      ],
      useLabel: "Use tire details",
      use:
        values.some(Boolean) && !dateError && props.mode === "tire"
          ? () =>
              props.onResult({
                brand: trimmed(drafts.brand),
                model: trimmed(drafts.model),
                size: trimmed(drafts.size)?.toUpperCase() ?? null,
                loadSpeed: trimmed(drafts.loadSpeed)?.toUpperCase() ?? null,
                dot: date,
              })
          : null,
    };
  };

  const renderReview = (current: Review) => {
    const { use, ...screen } = reviewScreen(current);
    return (
      <ScanReview
        {...screen}
        onPhotoTap={current.mode === "plate" ? (x) => void handleRescan(x) : undefined}
        onChange={setDraft}
        canUse={use !== null}
        onUse={() => {
          if (!use) return;
          endReview();
          setScanState("ready");
          use();
        }}
        onRetake={handleRetake}
      />
    );
  };

  const handleClose = () => {
    endReview();
    setCloseUpField(null);
    setScanState("ready");
    onClose();
  };

  // From a close-up, the header button, Android's back button and the
  // failure screen go back to the review instead of closing the scanner.
  const handleBack = closeUpField ? endCloseUp : handleClose;

  const cameraActive =
    visible && (scanState === "ready" || scanState === "capturing");
  // Only touch the torch on devices that have one, in modes that use it:
  // anywhere else torchMode stays undefined and VisionCamera never calls
  // setTorchMode (on a device without a torch that call fails). Off whenever
  // the camera isn't live, so it doesn't stay lit behind the review screen and
  // comes back on after Retake; ScanCamera holds the setting back until the
  // camera can take it. A failed call goes to the Camera's onError (logged),
  // never a crash.
  const canLight = Boolean(copy.light && device?.hasTorch);
  const torchMode = canLight ? (lightOn && cameraActive ? "on" : "off") : undefined;

  const renderBody = () => {
    if (!hasPermission) {
      return (
        <View className="flex-1 items-center justify-center p-8">
          <Text className="mb-4 text-center text-2xl text-brand-light">
            Camera Permission Required
          </Text>
          <Text className="mb-8 text-center text-brand-light-secondary">
            {copy.permission}
          </Text>
          <Pressable
            onPress={() => {
              requestPermission().catch((error) => {
                console.error("[scan] Permission request failed:", error);
              });
            }}
            className="rounded-lg bg-brand-primary px-6 py-3"
            accessibilityRole="button"
          >
            <Text className="font-semibold text-white">Continue</Text>
          </Pressable>
        </View>
      );
    }

    if (!device) {
      return (
        <View className="flex-1 items-center justify-center p-8">
          <Text className="text-center text-2xl text-brand-light">
            No camera device was found on this device.
          </Text>
        </View>
      );
    }

    // Long-press anywhere on the preview to capture, like borescope capture.
    return (
      <Pressable
        className="flex-1"
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setCameraView((view) =>
            view?.width === width && view.height === height ? view : { width, height },
          );
        }}
        onLongPress={() => {
          void handleCapture();
        }}
        delayLongPress={LONG_PRESS_CAPTURE_DELAY_MS}
        disabled={scanState !== "ready"}
        accessibilityRole="button"
        accessibilityLabel={copy.capture}
        accessibilityHint={LONG_PRESS_CAPTURE_HINT}
        testID="scan-camera-view"
      >
        <ScanCamera
          ref={scanCamera}
          device={device}
          isActive={cameraActive}
          torchMode={torchMode}
        />

        {scanState === "ready" ? (
          <View
            pointerEvents="none"
            className="absolute inset-0 items-center justify-center"
          >
            {/* The overlay fills the camera view, so this layout is already
                in camera-view coordinates. */}
            <View
              style={[
                copy.arcSweep ? null : styles.guide,
                { width: guideWidth, aspectRatio: copy.guideAspectRatio },
                copy.circle ? { borderRadius: guideWidth / 2 } : null,
              ]}
              onLayout={(event) => {
                guideRect.current = event.nativeEvent.layout;
              }}
              testID="scan-guide"
            >
              {copy.arcSweep ? (
                <Svg width="100%" height="100%">
                  <Path
                    d={arcGuidePath(guideWidth, copy.arcSweep, GUIDE_STROKE / 2)}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth={GUIDE_STROKE}
                    strokeLinejoin="round"
                  />
                </Svg>
              ) : null}
            </View>
            {/* Over the bottom of the view, so the guide stays centred and
                as big as the view allows. */}
            <View className="absolute inset-x-0 bottom-0 pb-4">
              <Text className="px-6 text-center font-semibold text-white">
                {copy.hint}
              </Text>
              <Text className="mt-2 px-6 text-center text-white">
                {LONG_PRESS_CAPTURE_HINT}
              </Text>
            </View>
          </View>
        ) : null}

        {scanState === "capturing" || scanState === "scanning" ? (
          <View className="absolute inset-0 items-center justify-center bg-black/60">
            <ActivityIndicator size="large" color="#00AEEF" />
            <Text className="mt-4 text-brand-light">{copy.reading}</Text>
          </View>
        ) : null}

        {scanState === "review" && review ? renderReview(review) : null}

        {scanState === "failed" ? (
          <View className="absolute inset-0 items-center justify-center bg-black/70 p-8">
            <Text className="mb-8 text-center text-xl text-brand-light">
              {copy.failed}
            </Text>
            <Pressable
              onPress={() => setScanState("ready")}
              className="mb-4 rounded-lg bg-brand-primary px-6 py-3"
              accessibilityRole="button"
            >
              <Text className="font-semibold text-white">Try Again</Text>
            </Pressable>
            <Pressable
              onPress={handleBack}
              className="px-6 py-3"
              accessibilityRole="button"
            >
              <Text className="text-brand-light-secondary">
                {closeUpField ? "Back to Review" : "Enter Manually"}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </Pressable>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleBack}
    >
      <View
        className="flex-1 bg-brand-dark"
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        <View className="flex-row items-center justify-between px-4 py-3">
          <Text className="text-lg font-bold text-brand-light">
            {copy.title}
          </Text>
          <View className="flex-row items-center gap-4">
            {canLight && hasPermission && scanState === "ready" ? (
              <Pressable
                onPress={() => setLightOn((on) => !on)}
                className="p-1 active:opacity-60"
                hitSlop={8}
                accessibilityRole="switch"
                accessibilityState={{ checked: lightOn }}
                accessibilityLabel="Light"
                testID="scan-light-toggle"
              >
                {/* The icon shows the light's state: a bolt while it's on, struck through while off. */}
                <Ionicons name={lightOn ? "flash" : "flash-off"} size={24} color="#E0E0E0" />
              </Pressable>
            ) : null}
            <Pressable
              onPress={handleBack}
              className="px-2 py-1"
              accessibilityRole="button"
              accessibilityLabel={copy.close}
            >
              <Text className="font-semibold text-brand-light">
                {closeUpField ? "Back" : "Cancel"}
              </Text>
            </Pressable>
          </View>
        </View>

        {renderBody()}

      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  camera: {
    flex: 1,
  },
  guide: {
    borderWidth: GUIDE_STROKE,
    borderColor: "#FFFFFF",
    borderRadius: 12,
  },
});
