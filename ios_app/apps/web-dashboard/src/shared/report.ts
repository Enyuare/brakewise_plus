import {
  BRAKE_CHECK_UP_TO_MM,
  BRAKE_REPLACE_BELOW_MM,
  getWheelDisplayResult,
  isWheelUncertain,
  type CustomerConfig,
  type PillColor,
  type WheelDisplayResult,
} from "@brakewise/shared";
import type { InspectionRecord, WheelInspection } from "./models";
import { getPrettyWheelName, getTreadResult } from "./domain";

// Shared by the customer documents: the general report and the clipboard form.

export type ReportColor = Exclude<PillColor, "gray">;

export const WHEEL_ORDER = [
  "driver_front",
  "passenger_front",
  "driver_rear",
  "passenger_rear",
] as const;

export type ReportWheelLocation = typeof WHEEL_ORDER[number];

const COLOR_PRIORITY: Record<ReportColor, number> = {
  green: 1,
  yellow: 2,
  red: 3,
};

/** The most severe color, or null when there is none. */
export function worstColor(colors: (PillColor | null | undefined)[]): ReportColor | null {
  return colors
    .filter((color): color is ReportColor => color != null && color !== "gray")
    .reduce<ReportColor | null>(
      (worst, color) => (!worst || COLOR_PRIORITY[color] > COLOR_PRIORITY[worst] ? color : worst),
      null,
    );
}

export function hasBrakeResult(wheel: WheelInspection): boolean {
  if (wheel.actualMm != null) return true;
  return wheel.classificationMm != null && !isWheelUncertain(wheel.confidence, wheel.score, wheel);
}

export function getBrakeDisplay(wheel: WheelInspection, customer: CustomerConfig): WheelDisplayResult {
  const hasActualMeasurement = wheel.actualMm != null;
  return getWheelDisplayResult({
    mm: hasActualMeasurement ? wheel.actualMm : wheel.classificationMm,
    confidence: hasActualMeasurement ? 1 : wheel.confidence,
    modelScore: hasActualMeasurement ? 1 : wheel.score,
    // A technician's measurement overrides the model's verdict
    classificationText: hasActualMeasurement ? null : wheel.classificationText,
    customer,
  });
}

/** The thickness band printed under a brake status, from the same thresholds as the status. */
export function getBrakeRangeText(color: PillColor): string | null {
  if (color === "red") return `0-${BRAKE_REPLACE_BELOW_MM - 1} mm`;
  if (color === "yellow") return `${BRAKE_REPLACE_BELOW_MM}-${BRAKE_CHECK_UP_TO_MM} mm`;
  if (color === "green") return `${BRAKE_CHECK_UP_TO_MM + 1}+ mm`;
  return null;
}

function wheelsByLocation(inspection: InspectionRecord): Map<string, WheelInspection> {
  return new Map(inspection.wheels.map(wheel => [wheel.location, wheel]));
}

// ---------------------------------------------------------------------------
// General report (design #13)

export type ReportBrakeCell =
  | {
      kind: "result";
      name: string;
      photoUrl: string | null;
      color: PillColor;
      label: string;
      rangeText: string | null;
    }
  | { kind: "incomplete"; name: string; photoUrl: string | null };

export interface ReportTireCell {
  name: string;
  color: ReportColor | null;
  label: string | null;
}

export interface GeneralReportModel {
  brakes: ReportBrakeCell[];
  brakeColor: ReportColor | null;
  tires: ReportTireCell[];
  tireColor: ReportColor | null;
}

export function buildGeneralReport(inspection: InspectionRecord, customer: CustomerConfig): GeneralReportModel {
  const byLocation = wheelsByLocation(inspection);

  const brakes = WHEEL_ORDER.map((location): ReportBrakeCell => {
    const wheel = byLocation.get(location);
    const name = getPrettyWheelName(location);
    const photoUrl = wheel?.imageUrl || null;
    if (!wheel || !hasBrakeResult(wheel)) return { kind: "incomplete", name, photoUrl };
    const { pill } = getBrakeDisplay(wheel, customer);
    return {
      kind: "result",
      name,
      photoUrl,
      color: pill.color,
      label: pill.label,
      rangeText: getBrakeRangeText(pill.color),
    };
  });

  const tires = WHEEL_ORDER.map((location): ReportTireCell => {
    const wheel = byLocation.get(location);
    const result = wheel ? getTreadResult(wheel) : null;
    return {
      name: getPrettyWheelName(location),
      color: result?.color ?? null,
      label: result?.rating ?? null,
    };
  });

  return {
    brakes,
    brakeColor: worstColor(brakes.map(cell => (cell.kind === "result" ? cell.color : null))),
    tires,
    tireColor: worstColor(tires.map(cell => cell.color)),
  };
}

// ---------------------------------------------------------------------------
// Clipboard form (design #10)

export type ClipboardWheelCode = "LF" | "RF" | "LR" | "RR";

export const CLIPBOARD_WHEELS: { code: ClipboardWheelCode; location: ReportWheelLocation }[] = [
  { code: "LF", location: "driver_front" },
  { code: "RF", location: "passenger_front" },
  { code: "LR", location: "driver_rear" },
  { code: "RR", location: "passenger_rear" },
];

export interface ClipboardWheel {
  code: ClipboardWheelCode;
  /** Tread depth in 1/32 inch; empty to fill by hand. */
  value: string;
}

/**
 * What the inspection fills in on the clipboard form: only the check-in
 * details at the top and the current tires (size / make / model and tread
 * depths). Every selection (G/Y/R ovals, checkboxes), the installed tires and
 * the whole Service Inspection section are left for the technician to
 * complete by hand.
 */
export interface ClipboardFormModel {
  plate: string;
  /** The Identifier the technician entered; empty (for the shop to write its invoice number) when none. */
  invoice: string;
  vin: string;
  vehicle: string;
  mileage: string;
  vehicleLocation: string;
  wheelLockLocation: string;
  /** "size / make / model" of the current tires, skipping what wasn't entered; empty to fill by hand. */
  currentTireDetails: string;
  currentTires: ClipboardWheel[];
}

const text = (value: string | number | null | undefined): string =>
  value == null ? "" : String(value).trim();

export function buildClipboardForm(inspection: InspectionRecord): ClipboardFormModel {
  const byLocation = wheelsByLocation(inspection);

  const currentTires = CLIPBOARD_WHEELS.map(({ code, location }): ClipboardWheel => {
    const wheel = byLocation.get(location);
    const result = wheel ? getTreadResult(wheel) : null;
    return { code, value: result ? String(result.thirtySeconds) : "" };
  });

  return {
    plate: text(inspection.licensePlate),
    invoice: text(inspection.identifier),
    vin: text(inspection.vin),
    vehicle: [inspection.year, inspection.make, inspection.model].map(text).filter(Boolean).join(" "),
    mileage: inspection.mileage == null ? "" : inspection.mileage.toLocaleString("en-US"),
    vehicleLocation: text(inspection.vehicleLocation),
    wheelLockLocation: text(inspection.wheelLockKeyLocation),
    // In the order of the form's "size/ make/ model" hint; the form has no slot for the tire year
    currentTireDetails: [inspection.tire?.size, inspection.tire?.make, inspection.tire?.model]
      .map(text)
      .filter(Boolean)
      .join(" / "),
    currentTires,
  };
}
