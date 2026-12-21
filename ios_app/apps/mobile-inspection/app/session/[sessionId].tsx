import { useState, useCallback, useEffect } from "react";
import {
  Alert,
  View,
  Text,
  Pressable,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import CarTopView from "../../assets/images/car-top-view.svg";
import { classifyTreadDepthMinimum } from "@brakewise/shared";

import type { WheelLocation } from "../../db/types";
import type { Session, Photo, WheelMetadata } from "../../db";
import {
  getSessionById,
  getPhotoBySessionAndWheel,
  getWheelMetadataForSession,
  updateSession,
  upsertWheelMetadata,
  markSessionComplete,
  searchVehicleMakes,
  searchVehicleModels,
} from "../../db/queries";
import type { VehicleModel } from "../../db/schema";
import { AutocompleteInput } from "../../components/AutocompleteInput";
import { KeyboardAwareScrollView } from "../../components/KeyboardAwareScrollView";
import { LabeledInput } from "../../components/LabeledInput";
import { MileageInput } from "../../components/MileageInput";
import { FormattedInput } from "../../components/FormattedInput";
import {
  ReportIssueSheet,
  type IssueReport,
} from "../../components/ReportIssueSheet";
import {
  isFailureReason,
  parseFailureWheels,
  serializeFailureWheels,
} from "../../constants/failureReasons";
import {
  CollapsibleSectionTitle,
  SectionTitle,
} from "../../components/SectionTitle";
import { NotesSection } from "../../components/NotesSection";
import { InstalledTireFields } from "../../components/installed-tires/InstalledTireFields";
import { InstalledTiresLink } from "../../components/installed-tires/InstalledTiresLink";
import { AddInstalledTabButton } from "../../components/installed-tires/AddInstalledTabButton";
import type { TireSet } from "../../constants/installedTires";
import { ScanButton } from "../../components/ScanButton";
import { ScanModal } from "../../components/ScanModal";
import { WheelButton } from "../../components/WheelButton";
import { WheelPhotoButton } from "../../components/WheelPhotoButton";
import { onPhotoStatusChange } from "../../services/photoEvents";
import { syncAllDirty } from "../../services/sync";
import type { TireScanResult } from "../../services/vehicleScan";
import {
  FIELD_GAP,
  FIELD_ROW_STYLE,
  HALF_FIELD_STYLE,
  MAX_WHEEL_TILE_SIZE,
  getLayoutSize,
} from "../../constants/layout";
import { searchVehicleLocations } from "../../constants/vehicleLocations";
import { searchWheelLockKeyLocations } from "../../constants/wheelLockKeyLocations";
import {
  UNKNOWN_LICENSE_PLATE,
  isValidLicensePlate,
  normalizeLicensePlate,
} from "../../utils/licensePlate";
import { mileageToInput, parseMileage } from "../../utils/mileage";
import {
  MAX_PAD_MM,
  formatPadMm,
  padMmToInput,
  parsePadInput,
  sanitizePadInput,
} from "../../utils/padMeasurement";
import {
  loadBrakePadsExpanded,
  saveBrakePadsExpanded,
} from "../../utils/preferences";
import {
  clearInstalledTires,
  emptyInstalledTires,
  hasInstalledTireValues,
  isRecordingInstalledTires,
  loadInstalledTires,
  updateInstalledTires,
  type InstalledTireDetails,
  type InstalledTires,
} from "../../utils/installedTires";
import { describeDot } from "../../utils/tireDot";
import {
  searchTireBrands,
  searchTireModels,
  searchTireSizes,
  type TireModelSuggestion,
} from "../../utils/tireCatalog";
import { tireFieldsFromScan } from "../../utils/tireScan";
import { formatTireSize } from "../../utils/tireSize";
import { treadReadingsFromMm, type TreadDepthsMm } from "../../utils/treadDepth";
import { parseVehicleYear, sanitizeYearInput } from "../../utils/vehicleYear";
import { hasValidVinCheckDigit, isValidVin, normalizeVin } from "../../utils/vin";

const WHEELS: {
  id: WheelLocation;
  name: string;
}[] = [
  { id: "driver_front", name: "Driver Front" },
  { id: "passenger_front", name: "Passenger Front" },
  { id: "driver_rear", name: "Driver Rear" },
  { id: "passenger_rear", name: "Passenger Rear" },
];

// "installed" is the Installed tab (Phase 43), added per inspection.
type InspectionMode = "brakes" | "treads" | "installed";

/**
 * Narrowest switcher (its half of the row, in dp) that still fits the
 * Installed tab's add button with its label beside two tabs; narrower, it shows only its icon.
 */
const ADD_TAB_LABEL_MIN_WIDTH = 240;

const MODE_TAB_ACCESSIBILITY_LABELS: Record<InspectionMode, string> = {
  brakes: "Show brake inspection",
  treads: "Show tread inspection",
  installed: "Show installed tires",
};

type VehicleField =
  | "identifier"
  | "licensePlate"
  | "make"
  | "model"
  | "year"
  | "mileage"
  | "vin"
  | "wheelLockKeyLocation"
  | "vehicleLocation"
  | "tireMake"
  | "tireModel"
  | "tireYear"
  | "tireSize";

type VehicleDrafts = Record<VehicleField, string>;
type SessionUpdates = Parameters<typeof updateSession>[1];

function draftsFromSession(session: Session): VehicleDrafts {
  const plate = session.licensePlate?.trim() ?? "";
  return {
    identifier: session.identifier ?? "",
    licensePlate: plate.toUpperCase() === UNKNOWN_LICENSE_PLATE ? "" : plate,
    make: session.make ?? "",
    model: session.model ?? "",
    year: session.year != null ? String(session.year) : "",
    mileage: mileageToInput(session.mileage),
    vin: session.vin ?? "",
    wheelLockKeyLocation: session.wheelLockKeyLocation ?? "",
    vehicleLocation: session.vehicleLocation ?? "",
    tireMake: session.tireMake ?? "",
    tireModel: session.tireModel ?? "",
    tireYear: session.tireYear != null ? String(session.tireYear) : "",
    tireSize: session.tireSize ?? "",
  };
}

/** Converts one edited field to a session update, or explains why it can't. */
function parseVehicleField(
  field: VehicleField,
  raw: string,
): { updates: SessionUpdates } | { error: string } {
  const value = raw.trim();
  switch (field) {
    case "licensePlate":
      if (!value) return { updates: { licensePlate: null } };
      return isValidLicensePlate(value)
        ? { updates: { licensePlate: normalizeLicensePlate(value) } }
        : { error: "Plate must be up to 8 letters or numbers." };
    case "vin":
      if (!value) return { updates: { vin: null } };
      return isValidVin(value)
        ? { updates: { vin: normalizeVin(value) } }
        : { error: "VIN must be 17 letters or numbers (no I, O or Q)." };
    case "year":
    case "tireYear": {
      if (!value) return { updates: { [field]: null } };
      const year = parseVehicleYear(value);
      return year !== null
        ? { updates: { [field]: year } }
        : { error: "Year must be 4 digits." };
    }
    case "tireSize":
      return { updates: { tireSize: value.toUpperCase() || null } };
    case "mileage":
      // MileageInput only lets digits through.
      return { updates: { mileage: parseMileage(value) } };
    default:
      return { updates: { [field]: value || null } };
  }
}

/** Same rule as New Inspection: keep at least one usable vehicle identifier. */
function hasVehicleIdentity(session: Session): boolean {
  const plate = session.licensePlate?.trim() ?? "";
  return (
    (session.identifier?.trim().length ?? 0) >= 2 ||
    (plate.toUpperCase() !== UNKNOWN_LICENSE_PLATE &&
      isValidLicensePlate(plate)) ||
    isValidVin(session.vin ?? "")
  );
}

/** Persists edited fields; bumping updatedAt marks the session dirty for sync. */
function saveSessionFields(id: string, updates: SessionUpdates): number {
  const updatedAt = Date.now();
  updateSession(id, { ...updates, updatedAt });
  return updatedAt;
}

/** Each wheel's brake has an outer and an inner pad, measured separately. */
const PAD_SIDES = [
  { side: "outer", label: "Outer", field: "outerPadMm" },
  { side: "inner", label: "Inner", field: "innerPadMm" },
] as const;
type PadSide = (typeof PAD_SIDES)[number]["side"];
type PadKey = `${WheelLocation}:${PadSide}`;

/** Car width as a share of a wheel card; it sits between the two columns. */
const CAR_WIDTH_PER_TILE = 0.9;
/** Portrait cards are drawn a bit smaller than the width would allow. */
const PORTRAIT_TILE_SCALE = 0.85;
/** car-top-view.svg aspect ratio (92 × 144). */
const CAR_HEIGHT_PER_WIDTH = 144 / 92;

function CarDiagram({ width }: { width: number }) {
  return (
    <View className="items-center justify-center" pointerEvents="none">
      <CarTopView
        width={width}
        height={Math.round(width * CAR_HEIGHT_PER_WIDTH)}
        fill="#64748B"
        style={{ opacity: 0.9 }}
      />
    </View>
  );
}

export default function SessionDetailScreen() {
  const router = useRouter();
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const layoutSize = getLayoutSize(windowHeight);
  const isLargeLayout = layoutSize === "large";

  // Wheel grid: two card columns hugging the car, centered. Cards shrink to
  // fit narrow phones and stop growing at the size's cap, so wide (landscape)
  // screens keep them grouped around the car instead of at the edges.
  // Landscape: vehicle info beside additional info across the top, then the
  // wheel assembly beside a column of the input sections (Notes first). Portrait keeps
  // everything in one list.
  const isLandscape = windowWidth > windowHeight;
  const columnGap = isLargeLayout ? 32 : 20;
  const contentWidth = windowWidth - (isLargeLayout ? 48 : 24);
  const gridGap = isLargeLayout ? 20 : 10;
  const gridWidth = isLandscape ? (contentWidth - columnGap) / 2 : contentWidth;
  const tileSize = Math.floor(
    Math.min(
      MAX_WHEEL_TILE_SIZE[layoutSize],
      (gridWidth - 2 * gridGap) / (2 + CAR_WIDTH_PER_TILE),
    ) * (isLandscape ? 1 : PORTRAIT_TILE_SCALE),
  );
  const carWidth = Math.round(tileSize * CAR_WIDTH_PER_TILE);

  const [session, setSession] = useState<Session | null>(null);
  const [wheelPhotos, setWheelPhotos] = useState<
    Partial<Record<WheelLocation, Photo>>
  >({});
  const [wheelMetadata, setWheelMetadata] = useState<
    Partial<Record<WheelLocation, WheelMetadata>>
  >({});
  const [inspectionMode, setInspectionMode] =
    useState<InspectionMode>("brakes");
  // Drafts load once; focus and photo-status reloads must not clobber typing.
  const [drafts, setDrafts] = useState<VehicleDrafts | null>(null);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<VehicleField, string>>
  >({});
  const [padDrafts, setPadDrafts] = useState<Partial<
    Record<PadKey, string>
  > | null>(null);
  const [padErrors, setPadErrors] = useState<Partial<Record<PadKey, string>>>(
    {},
  );
  // Collapsed until the user opens it; their last choice is kept on the device.
  const [isBrakePadsExpanded, setIsBrakePadsExpanded] = useState(
    loadBrakePadsExpanded,
  );
  const [isReportingIssue, setIsReportingIssue] = useState(false);
  // Which tires the open tire scan fills in; null while no scan is open.
  const [tireScanTarget, setTireScanTarget] = useState<TireSet | null>(null);
  const [installedTires, setInstalledTires] = useState<InstalledTires>(
    emptyInstalledTires,
  );
  // What the last tire scan read from the DOT code (when the tire was made),
  // or how to get it. Shown until the screen closes; only the year is saved.
  const [dotNote, setDotNote] = useState<string | null>(null);

  const loadPhotos = useCallback(() => {
    if (!sessionId) return;

    const loadedSession = getSessionById(sessionId) ?? null;
    setSession(loadedSession);
    if (loadedSession) {
      // Keep what the user typed, but fill in any field the drafts lack (e.g.
      // fields added while the screen was open during a dev Fast Refresh).
      setDrafts((current) => ({
        ...draftsFromSession(loadedSession),
        ...current,
      }));
    }

    const photos: Partial<Record<WheelLocation, Photo>> = {};
    for (const wheel of WHEELS) {
      const photo = getPhotoBySessionAndWheel(sessionId, wheel.id);
      if (photo) {
        photos[wheel.id] = photo as Photo;
      }
    }
    setWheelPhotos(photos);

    // The installed tire screen saves there, so reload on coming back.
    setInstalledTires(loadInstalledTires(sessionId));

    const metadata: Partial<Record<WheelLocation, WheelMetadata>> = {};
    for (const item of getWheelMetadataForSession(sessionId)) {
      const wheel = WHEELS.find(({ id }) => id === item.wheelLocation);
      if (wheel) {
        metadata[wheel.id] = item;
      }
    }
    setWheelMetadata(metadata);
    setPadDrafts(
      (current) =>
        current ??
        Object.fromEntries(
          WHEELS.flatMap(({ id }) =>
            PAD_SIDES.map(({ side, field }) => [
              `${id}:${side}`,
              padMmToInput(metadata[id]?.[field]),
            ]),
          ),
        ),
    );
  }, [sessionId]);

  useFocusEffect(loadPhotos);

  useEffect(() => {
    const unsubscribe = onPhotoStatusChange(() => {
      loadPhotos();
    });
    return unsubscribe;
  }, [loadPhotos]);

  // The inspection screen is the report: there is no finish step. Leaving it
  // (back button, swipe, hardware back) records it as complete and syncs.
  useEffect(() => {
    if (!sessionId) return undefined;
    return () => {
      markSessionComplete(sessionId);
      syncAllDirty().catch((error) => {
        console.error("[sync] Sync after leaving inspection failed:", error);
      });
    };
  }, [sessionId]);

  if (!session || !drafts) {
    return (
      <View className="flex-1 bg-brand-bg justify-center items-center p-4">
        <Text className="text-xl text-status-failed mb-2">
          Inspection not found
        </Text>
        <Text className="text-sm text-brand-text-secondary">
          ID: {sessionId}
        </Text>
      </View>
    );
  }

  const isBrakeMode = inspectionMode === "brakes";
  const isTreadMode = inspectionMode === "treads";
  const isInstalledMode = inspectionMode === "installed";

  /**
   * Saves a vehicle field as soon as it is valid, so leaving the screen never
   * drops an edit. Errors are only shown on blur, not mid-typing.
   */
  const commitField = (field: VehicleField, raw: string) => {
    const parsed = parseVehicleField(field, raw);
    if ("error" in parsed) return parsed.error;

    const next = { ...session, ...parsed.updates };
    if (!hasVehicleIdentity(next)) {
      return "Keep an ID, license plate, or VIN on this inspection.";
    }

    setSession({ ...next, updatedAt: saveSessionFields(session.id, parsed.updates) });
    return null;
  };

  const handleFieldChange = (field: VehicleField, raw: string) => {
    setDrafts({ ...drafts, [field]: raw });
    setFieldErrors((errors) => ({ ...errors, [field]: undefined }));
    commitField(field, raw);
  };

  const handleFieldBlur = (field: VehicleField) => {
    const error = commitField(field, drafts[field] ?? "");
    setFieldErrors((errors) => ({ ...errors, [field]: error ?? undefined }));
  };

  /**
   * Saves what a scan read (or a picked tire model and its make) in one
   * update. Fields left null keep what the tech entered.
   */
  const applyScannedFields = (
    values: Partial<Record<VehicleField, string | null>>,
  ) => {
    const filled = Object.entries(values).filter(
      (entry): entry is [VehicleField, string] => Boolean(entry[1]),
    );
    let updates: SessionUpdates = {};
    for (const [field, value] of filled) {
      const parsed = parseVehicleField(field, value);
      if ("updates" in parsed) updates = { ...updates, ...parsed.updates };
    }
    if (Object.keys(updates).length === 0) return;
    setDrafts({ ...drafts, ...Object.fromEntries(filled) });
    setFieldErrors((errors) => {
      const next = { ...errors };
      for (const [field] of filled) delete next[field];
      return next;
    });
    setSession({
      ...session,
      ...updates,
      updatedAt: saveSessionFields(session.id, updates),
    });
  };

  // A tire scan fills the tires it was opened for (see tireFieldsFromScan).
  const handleTireScan = (result: TireScanResult) => {
    const target = tireScanTarget;
    setTireScanTarget(null);
    if (target === "installed") {
      // Same rules as the current tires; what the scan didn't read is kept.
      const scanned = tireFieldsFromScan(result, installedTires.size ?? "");
      const dotYear = parseVehicleYear(scanned.year);
      saveInstalledTireDetails({
        ...(scanned.make ? { make: scanned.make } : {}),
        ...(scanned.model ? { model: scanned.model } : {}),
        ...(scanned.size ? { size: scanned.size.toUpperCase() } : {}),
        ...(dotYear !== null ? { dotYear } : {}),
      });
      return;
    }
    const scanned = tireFieldsFromScan(result, drafts.tireSize);
    applyScannedFields({
      tireMake: scanned.make,
      tireModel: scanned.model,
      tireSize: scanned.size,
      tireYear: scanned.year,
    });
    setDotNote(describeDot(result.dot));
  };

  // --- Installed tires (Phase 43): their own tab, once added ---

  /** Saves a change to the new tires and shows the result. */
  const changeInstalledTires = (
    update: (saved: InstalledTires) => InstalledTires,
  ) => {
    setInstalledTires(updateInstalledTires(session.id, update));
  };

  const saveInstalledTireDetails = (changes: Partial<InstalledTireDetails>) =>
    changeInstalledTires((saved) => ({ ...saved, ...changes }));

  const removeInstalledTires = () => {
    clearInstalledTires(session.id);
    setInstalledTires(emptyInstalledTires());
    // The Installed tab goes with them.
    if (inspectionMode === "installed") setInspectionMode("treads");
  };

  const confirmRemoveInstalledTires = () => {
    if (!hasInstalledTireValues(installedTires)) {
      removeInstalledTires();
      return;
    }
    Alert.alert(
      "Remove installed tires?",
      "Everything entered for the new tires on this inspection is removed.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Remove", style: "destructive", onPress: removeInstalledTires },
      ],
    );
  };

  /** Adds the Installed tab and opens it. */
  const addInstalledTab = () => {
    changeInstalledTires((saved) => ({ ...saved, isAdded: true }));
    setInspectionMode("installed");
  };

  const fieldProps = (field: VehicleField) => ({
    value: drafts[field] ?? "",
    onChangeText: (text: string) => handleFieldChange(field, text),
    onBlur: () => handleFieldBlur(field),
    error: fieldErrors[field],
    isLargeLayout,
    returnKeyType: "done" as const,
  });

  // The same, for a half-width field that suggests values (AutocompleteInput).
  const autocompleteProps = (field: VehicleField) => {
    const { onChangeText, ...props } = fieldProps(field);
    return { ...props, onChange: onChangeText, containerStyle: HALF_FIELD_STYLE };
  };

  // A model names its make: with no make entered, picking a vehicle or tire
  // model fills it in too (one save for both, so neither overwrites the other).
  const handleSelectVehicleModel = (item: VehicleModel) => {
    if (!(drafts.make ?? "").trim()) {
      applyScannedFields({ model: item.name, make: item.make });
    }
  };
  const handleSelectTireModel = (item: TireModelSuggestion) => {
    if (!(drafts.tireMake ?? "").trim()) {
      applyScannedFields({ tireModel: item.name, tireMake: item.brand });
    }
  };

  const hasIssueReport = Boolean(
    session.failureReason || session.failureNotes || session.failureWheels,
  );

  const handleSubmitIssue = (report: IssueReport) => {
    const updates = {
      failureReason: report.reason,
      failureNotes: report.notes || null,
      failureWheels: serializeFailureWheels(report.wheels),
    };
    setSession({
      ...session,
      ...updates,
      updatedAt: saveSessionFields(session.id, updates),
    });
    setIsReportingIssue(false);
  };

  const handlePadChange = (
    wheel: WheelLocation,
    pad: (typeof PAD_SIDES)[number],
    value: string,
  ) => {
    const key: PadKey = `${wheel}:${pad.side}`;
    setPadDrafts({ ...padDrafts, [key]: value });
    setPadErrors((errors) => ({ ...errors, [key]: undefined }));
    const mm = parsePadInput(value);
    if (mm === undefined) return;
    if (mm === null && wheelMetadata[wheel]?.[pad.field] == null) return;
    const saved = upsertWheelMetadata({
      sessionId: session.id,
      wheelLocation: wheel,
      [pad.field]: mm,
    });
    setWheelMetadata((current) => ({ ...current, [wheel]: saved }));
  };

  const handlePadBlur = (key: PadKey) => {
    const invalid = parsePadInput(padDrafts?.[key] ?? "") === undefined;
    setPadErrors((errors) => ({
      ...errors,
      [key]: invalid ? `0 to ${MAX_PAD_MM} mm` : undefined,
    }));
  };

  const toggleBrakePads = () => {
    const isExpanded = !isBrakePadsExpanded;
    setIsBrakePadsExpanded(isExpanded);
    saveBrakePadsExpanded(isExpanded);
  };

  const handleCapturePhoto = (wheelLocation: WheelLocation) => {
    router.push({
      pathname: "/capture",
      params: { sessionId, wheelLocation },
    });
  };

  const handleMeasureTread = (
    wheelLocation: WheelLocation,
    tireSet: TireSet = "current",
  ) => {
    router.push({
      pathname: "/tread-depth",
      params:
        tireSet === "installed"
          ? { sessionId, wheelLocation, tireSet }
          : { sessionId, wheelLocation },
    });
  };

  const handleOpenPhoto = (photoId: string) => {
    router.push(`/photo/${photoId}`);
  };

  // Each wheel's current tire, in mm as stored.
  const currentTreadMm: Partial<Record<WheelLocation, TreadDepthsMm>> =
    Object.fromEntries(
      WHEELS.map(({ id }) => [
        id,
        {
          outer: wheelMetadata[id]?.outerTreadMm ?? null,
          center: wheelMetadata[id]?.centerTreadMm ?? null,
          inner: wheelMetadata[id]?.innerTreadMm ?? null,
        },
      ]),
    );

  const renderWheelSlot = (wheel: (typeof WHEELS)[number]) => {
    if (!isBrakeMode) {
      // Shallowest groove entered so far; a single reading is the result.
      const treadReadings = treadReadingsFromMm(
        isInstalledMode
          ? installedTires.treadMm[wheel.id]
          : currentTreadMm[wheel.id],
      );
      const treadResult = classifyTreadDepthMinimum(treadReadings) ?? undefined;

      return (
        <WheelButton
          key={wheel.id}
          name={wheel.name}
          onPress={() =>
            handleMeasureTread(wheel.id, isInstalledMode ? "installed" : "current")
          }
          size={layoutSize}
          tileSize={tileSize}
          variant="tread"
          treadResult={treadResult}
          treadReadings={treadReadings}
          passengerSide={wheel.id.startsWith("passenger_")}
        />
      );
    }

    const photo = wheelPhotos[wheel.id];

    if (photo) {
      return (
        <WheelPhotoButton
          key={wheel.id}
          name={wheel.name}
          photo={photo}
          onPress={() => handleOpenPhoto(photo.id)}
          size={layoutSize}
          tileSize={tileSize}
        />
      );
    }

    return (
      <WheelButton
        key={wheel.id}
        name={wheel.name}
        onPress={() => handleCapturePhoto(wheel.id)}
        size={layoutSize}
        tileSize={tileSize}
      />
    );
  };

  // Brakes and Tires, plus a quiet button that adds the Installed tab. The
  // tab stays while the inspection records installed tires.
  const hasInstalledTab = isRecordingInstalledTires(installedTires);
  // The switcher's half of the assembly column, as laid out below.
  const switcherWidth = gridWidth / 2 - FIELD_GAP / 2;

  const renderModeTab = (mode: InspectionMode, label: string) => {
    const selected = inspectionMode === mode;
    return (
      <Pressable
        onPress={() => setInspectionMode(mode)}
        // Both states must set a shadow class from the first render: adding
        // `shadow-sm` later makes NativeWind upgrade the component, and its
        // dev upgrade warning reads React Navigation's context getters, which
        // throw "Couldn't find a navigation context" (see commit feda642).
        className={`flex-1 items-center justify-center rounded-lg active:opacity-80 ${
          selected ? "bg-brand-primary shadow-sm" : "shadow-none"
        }`}
        accessibilityRole="tab"
        accessibilityLabel={MODE_TAB_ACCESSIBILITY_LABELS[mode]}
        accessibilityState={{ selected }}
      >
        <Text
          className={`${isLargeLayout ? "text-lg" : "text-base"} font-bold ${
            selected ? "text-white" : "text-brand-text-secondary"
          }`}
          // Three tabs share half a row: shrink a label rather than cut it.
          {...(hasInstalledTab
            ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.7 }
            : {})}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  const vinWarning =
    !fieldErrors.vin &&
    isValidVin(drafts.vin) &&
    !hasValidVinCheckDigit(drafts.vin)
      ? "VIN check digit doesn't match. Double-check it."
      : null;

  const vehicleInfoSection = (
    <>
      <SectionTitle isLargeLayout={isLargeLayout}>
        Vehicle Information
      </SectionTitle>
      <View className="flex-row flex-wrap" style={FIELD_ROW_STYLE}>
        <LabeledInput
          containerStyle={HALF_FIELD_STYLE}
          label="Identifier"
          placeholder="Identifier"
          autoCorrect={false}
          accessibilityLabel="Vehicle identifier"
          {...fieldProps("identifier")}
        />
        <LabeledInput
          containerStyle={HALF_FIELD_STYLE}
          label="License"
          placeholder="License plate"
          autoCapitalize="characters"
          autoCorrect={false}
          accessibilityLabel="License plate"
          {...fieldProps("licensePlate")}
        />
        {/* Suggested from the vehicle makes and models, as on New Inspection. */}
        <AutocompleteInput
          label="Make"
          placeholder="Make"
          accessibilityLabel="Vehicle make"
          search={searchVehicleMakes}
          {...autocompleteProps("make")}
        />
        <AutocompleteInput
          label="Model"
          placeholder="Model"
          accessibilityLabel="Vehicle model"
          search={(query) => searchVehicleModels(query, drafts.make ?? "")}
          onSelect={handleSelectVehicleModel}
          secondaryText={(item) => item.make}
          {...autocompleteProps("model")}
        />
        <MileageInput
          containerStyle={HALF_FIELD_STYLE}
          {...fieldProps("mileage")}
        />
      </View>
    </>
  );

  const assemblySection = (
    <>
      {/* Switcher and Report Issue each take half the row, lined up with the
          half-width fields */}
      <View className={`${isLargeLayout ? "mt-8" : "mt-6"} flex-row`}>
        <View
          className="flex-row items-center"
          style={{ width: "50%", paddingRight: FIELD_GAP / 2, gap: 8 }}
        >
          <View
            className={`${isLargeLayout ? "h-12" : "h-10"} flex-1 flex-row rounded-xl bg-slate-300 p-1`}
            accessibilityLabel="Inspection type"
          >
            {renderModeTab("brakes", "Brakes")}
            {renderModeTab("treads", "Tires")}
            {hasInstalledTab ? renderModeTab("installed", "Installed") : null}
          </View>
          {hasInstalledTab ? null : (
            <AddInstalledTabButton
              onPress={addInstalledTab}
              showLabel={switcherWidth >= ADD_TAB_LABEL_MIN_WIDTH}
              isLargeLayout={isLargeLayout}
            />
          )}
        </View>
        <View
          className="items-center justify-center"
          style={{ width: "50%", paddingLeft: FIELD_GAP / 2 }}
        >
          {/* A quiet link, not a primary action */}
          <Pressable
            className="min-h-10 flex-row items-center gap-1.5 px-1 active:opacity-60"
            onPress={() => setIsReportingIssue(true)}
            accessibilityRole="button"
            accessibilityLabel={
              hasIssueReport ? "Edit issue report" : "Report an issue"
            }
          >
            <Ionicons
              name={hasIssueReport ? "flag" : "flag-outline"}
              size={isLargeLayout ? 18 : 16}
              color="#64748B"
            />
            <Text
              className={`${isLargeLayout ? "text-base" : "text-sm"} font-semibold text-brand-text-secondary`}
            >
              {hasIssueReport ? "Issue reported" : "Report an issue"}
            </Text>
          </Pressable>
        </View>
      </View>

      <Text
        className={`${isLargeLayout ? "mt-4 text-lg" : "mt-3 text-sm"} px-1 text-brand-text-secondary`}
      >
        {isBrakeMode
          ? "Tap a wheel to capture a photo"
          : isInstalledMode
            ? "Tap a wheel to measure its new tire"
            : "Tap a wheel to measure tread depth"}
      </Text>

      <View
        className={`${isLargeLayout ? "mt-4" : "mt-2"} flex-row items-center justify-center`}
        style={{ gap: gridGap }}
      >
        {/* Driver side on the left, passenger side on the right */}
        <View style={{ gap: gridGap }}>
          {renderWheelSlot(WHEELS[0])}
          {renderWheelSlot(WHEELS[2])}
        </View>
        <CarDiagram width={carWidth} />
        <View style={{ gap: gridGap }}>
          {renderWheelSlot(WHEELS[1])}
          {renderWheelSlot(WHEELS[3])}
        </View>
      </View>
    </>
  );

  const additionalInfoSection = (
    <>
      <SectionTitle isLargeLayout={isLargeLayout}>
        Additional Information
      </SectionTitle>
      <View className="flex-row flex-wrap" style={FIELD_ROW_STYLE}>
        <LabeledInput
          containerStyle={HALF_FIELD_STYLE}
          label="VIN"
          placeholder="17 letters or numbers"
          autoCapitalize="characters"
          autoCorrect={false}
          accessibilityLabel="VIN"
          warning={vinWarning}
          {...fieldProps("vin")}
        />
        <LabeledInput
          containerStyle={HALF_FIELD_STYLE}
          label="Year"
          placeholder="YYYY"
          keyboardType="number-pad"
          maxLength={4}
          accessibilityLabel="Vehicle year"
          {...fieldProps("year")}
          onChangeText={(text) =>
            handleFieldChange("year", sanitizeYearInput(text))
          }
        />
        {/* The two locations suggest the usual places as soon as they're
            tapped; any text goes. */}
        <AutocompleteInput
          label="Wheel lock key location"
          placeholder="e.g. Trunk"
          accessibilityLabel="Wheel lock key location"
          search={searchWheelLockKeyLocations}
          minQueryLength={0}
          autoCapitalize="sentences"
          {...autocompleteProps("wheelLockKeyLocation")}
        />
        <AutocompleteInput
          label="Vehicle location"
          placeholder="e.g. Spot 4"
          accessibilityLabel="Vehicle location"
          search={searchVehicleLocations}
          minQueryLength={0}
          autoCapitalize="sentences"
          {...autocompleteProps("vehicleLocation")}
        />
      </View>
    </>
  );

  const dotNoteText = dotNote ? (
    <Text
      className={`${isLargeLayout ? "mt-3 text-base" : "mt-2 text-sm"} px-1 font-semibold text-brand-text-secondary`}
      testID="tire-dot-note"
    >
      {dotNote}
    </Text>
  ) : null;

  const handleTireYearChange = (text: string) => {
    // The scan's note is about the year it read; an edited year makes it stale.
    setDotNote(null);
    handleFieldChange("tireYear", sanitizeYearInput(text));
  };

  const tireInfoSection = isTreadMode ? (
    <>
      <SectionTitle isLargeLayout={isLargeLayout}>Tire Information</SectionTitle>
      <View className="flex-row flex-wrap" style={FIELD_ROW_STYLE}>
        {/* Suggested from the lists the tire scan matches against, for
            when a scan couldn't read them. */}
        <AutocompleteInput
          label="Tire Make"
          placeholder="Type..."
          accessibilityLabel="Tire Make"
          search={searchTireBrands}
          {...autocompleteProps("tireMake")}
        />
        <AutocompleteInput
          label="Tire Model"
          placeholder="Type..."
          accessibilityLabel="Tire Model"
          search={(query) => searchTireModels(query, drafts.tireMake)}
          onSelect={handleSelectTireModel}
          secondaryText={(item) => item.brand}
          {...autocompleteProps("tireModel")}
          rightElement={
            <ScanButton
              isLargeLayout={isLargeLayout}
              accessibilityLabel="Tire scan"
              testID="scan-tire-button"
              onPress={() => setTireScanTarget("current")}
            />
          }
        />
        <LabeledInput
          containerStyle={HALF_FIELD_STYLE}
          label="DOT Year"
          placeholder="e.g. 2020"
          keyboardType="number-pad"
          maxLength={4}
          accessibilityLabel="DOT year"
          {...fieldProps("tireYear")}
          onChangeText={handleTireYearChange}
        />
        {/* Sizes NHTSA lists; what's typed gets its "/" and "R" put in. */}
        <AutocompleteInput
          label="Size"
          placeholder="e.g. 225/45R17"
          autoCapitalize="characters"
          accessibilityLabel="Tire size"
          search={searchTireSizes}
          {...autocompleteProps("tireSize")}
          onChange={(text) => handleFieldChange("tireSize", formatTireSize(text))}
        />
      </View>
      {dotNoteText}
    </>
  ) : null;

  const currentTire = {
    make: session.tireMake,
    model: session.tireModel,
    dotYear: session.tireYear,
    size: session.tireSize,
  };
  // The Installed tab's own section, in place of Tire Information.
  const installedTiresSection = isInstalledMode ? (
    <>
      <SectionTitle isLargeLayout={isLargeLayout}>
        Installed Tire Information
      </SectionTitle>
      <InstalledTireFields
        installedTires={installedTires}
        currentTire={currentTire}
        onSave={saveInstalledTireDetails}
        onScan={() => setTireScanTarget("installed")}
        isLargeLayout={isLargeLayout}
      />
      <InstalledTiresLink
        label="Remove installed tires"
        onPress={confirmRemoveInstalledTires}
        isLargeLayout={isLargeLayout}
      />
    </>
  ) : null;

  // Per wheel: the outer and inner pad (as on the web dashboard). Unlike other
  // sections, each pad field is a quarter row: a wheel's pair takes half a
  // row, so two wheels sit side by side (fronts, then rears). Tapping the
  // title shows or hides the fields.
  const brakePadSection =
    isBrakeMode && padDrafts ? (
      <>
        <CollapsibleSectionTitle
          isLargeLayout={isLargeLayout}
          isExpanded={isBrakePadsExpanded}
          onToggle={toggleBrakePads}
          icon={
            <MaterialCommunityIcons
              name="ruler"
              size={isLargeLayout ? 24 : 20}
              color="#64748B"
            />
          }
        >
          Brake Pad Measurements
        </CollapsibleSectionTitle>
        {isBrakePadsExpanded ? (
          <View className="flex-row flex-wrap" style={FIELD_ROW_STYLE}>
            {WHEELS.map((wheel) => (
              <View key={wheel.id} style={HALF_FIELD_STYLE}>
                <Text
                  numberOfLines={1}
                  className={`${isLargeLayout ? "text-base" : "text-sm"} mb-1.5 px-1 font-bold text-brand-text-secondary`}
                >
                  {wheel.name}
                </Text>
                <View className="flex-row" style={{ gap: FIELD_GAP }}>
                  {PAD_SIDES.map((pad) => {
                    const key: PadKey = `${wheel.id}:${pad.side}`;
                    return (
                      <FormattedInput
                        key={key}
                        className="flex-1"
                        isLargeLayout={isLargeLayout}
                        label={pad.label}
                        placeholder="— mm"
                        keyboardType="decimal-pad"
                        returnKeyType="done"
                        accessibilityLabel={`${wheel.name} ${pad.side} brake pad mm`}
                        value={padDrafts[key] ?? ""}
                        onChangeText={(value) =>
                          handlePadChange(wheel.id, pad, value)
                        }
                        sanitize={sanitizePadInput}
                        format={formatPadMm}
                        onBlur={() => handlePadBlur(key)}
                        error={padErrors[key]}
                      />
                    );
                  })}
                </View>
              </View>
            ))}
          </View>
        ) : null}
      </>
    ) : null;

  // Sections after Additional Information: Notes, then the mode's own section
  // (Brake Pad Measurements or Tire Information, then any installed tires).
  // In landscape they stack in the column beside the wheel assembly; add
  // future input sections here.
  const inputSections = (
    <>
      <NotesSection sessionId={session.id} isLargeLayout={isLargeLayout} />
      {brakePadSection}
      {tireInfoSection}
      {installedTiresSection}
    </>
  );

  return (
    <View className="flex-1 bg-brand-bg">
      <KeyboardAwareScrollView
        className="flex-1"
        contentContainerClassName={isLargeLayout ? "px-6 pt-4" : "px-3 pt-2"}
        contentContainerStyle={{ paddingBottom: isLargeLayout ? 32 : 20 }}
      >
        {isLandscape ? (
          <>
            {/* Two columns, split the same way as the wheel assembly row
                below: Vehicle and Additional Information share the top row,
                then the input sections sit beside the wheel assembly. */}
            <View className="flex-row items-start" style={{ gap: columnGap }}>
              <View className="flex-1">{vehicleInfoSection}</View>
              <View className="flex-1">{additionalInfoSection}</View>
            </View>
            <View className="flex-row items-start" style={{ gap: columnGap }}>
              <View className="flex-1">{assemblySection}</View>
              <View className="flex-1">{inputSections}</View>
            </View>
          </>
        ) : (
          <>
            {vehicleInfoSection}
            {assemblySection}
            {additionalInfoSection}
            {inputSections}
          </>
        )}
      </KeyboardAwareScrollView>
      {/* Finish is a shortcut for Back: everything is already saved, and
          leaving the screen marks the inspection complete and syncs it. */}
      <View
        className={`border-t border-brand-border bg-brand-bg ${isLargeLayout ? "px-6 pt-3" : "px-3 pt-2"}`}
        style={{ paddingBottom: Math.max(insets.bottom, isLargeLayout ? 16 : 10) }}
      >
        <Pressable
          className={`w-full max-w-[720px] self-center items-center rounded-xl bg-brand-primary shadow-sm active:opacity-80 ${
            isLargeLayout ? "py-4" : "py-3.5"
          }`}
          onPress={() => router.dismissTo("/")}
          accessibilityRole="button"
          accessibilityLabel="Finish inspection"
        >
          <Text
            className={`${isLargeLayout ? "text-xl" : "text-lg"} font-bold text-white`}
          >
            Finish
          </Text>
        </Pressable>
      </View>
      <ScanModal
        mode="tire"
        visible={tireScanTarget !== null}
        onClose={() => setTireScanTarget(null)}
        onResult={handleTireScan}
      />
      {isReportingIssue ? (
        <ReportIssueSheet
          initial={{
            reason: isFailureReason(session.failureReason)
              ? session.failureReason
              : null,
            wheels: parseFailureWheels(session.failureWheels),
            notes: session.failureNotes ?? "",
          }}
          onClose={() => setIsReportingIssue(false)}
          onSubmit={handleSubmitIssue}
        />
      ) : null}
    </View>
  );
}
