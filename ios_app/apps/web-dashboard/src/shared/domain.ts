import type { WheelInspection, Axle, Axles, InspectionRecord } from './models';
import type {
  CustomerConfig,
  PillColor,
  PillStyle,
  ServiceShopStatus,
  TreadDepthMinimumClassification,
  TreadReadings,
  WheelDisplayResult,
  WheelStatus,
} from '@brakewise/shared';
import {
  BRAKE_CHECK_UP_TO_MM,
  BRAKE_REPLACE_BELOW_MM,
  classificationMmToRangeText,
  classifyTreadDepthMinimum,
  classifyTreadDepthThirtySeconds,
  convertMmToThirtySeconds,
  getPillStyleFromStatus,
  getWheelDisplayResult as getSharedWheelDisplayResult,
  isCutOffVerdict,
  isWheelUncertain,
} from '@brakewise/shared';

export type { CustomerConfig, PillColor, PillStyle, ServiceShopStatus, WheelDisplayResult } from '@brakewise/shared';
export { classificationMmToStatus, classificationMmToServiceShopStatus, getPillStyleFromStatus, isWheelUncertain, getMeasurementMessages } from '@brakewise/shared';

const CHECK_IMAGE_PILL: PillStyle = { label: 'Check Image', color: 'gray' };
const CUT_OFF_PILL: PillStyle = { label: 'Cut Off', color: 'gray' };

/** A brake the technician reported an issue for, with no brake photo to outrank it. */
export const ISSUE_REPORTED_PILL: PillStyle = { label: 'Issue Reported', color: 'gray' };

/**
 * A wheel's or pad's status as the dashboard words it. Cut Off only when the
 * scoring service says the pad is cut off (even without a thickness). Any
 * other reading without a thickness ("N/A" in the shared rules) is Check
 * Image: someone needs to look at the photo. The mobile app keeps the shared wording.
 */
export function getWheelDisplayResult(input: Parameters<typeof getSharedWheelDisplayResult>[0]): WheelDisplayResult {
  const result = getSharedWheelDisplayResult(input);
  if (result.serviceShopStatus === 'CUTOFF' || (result.serviceShopStatus === 'N/A' && isCutOffVerdict(input))) {
    return { ...result, dealerStatus: 'CUTOFF', serviceShopStatus: 'CUTOFF', pill: CUT_OFF_PILL };
  }
  if (result.serviceShopStatus === 'N/A') {
    return { ...result, dealerStatus: 'CHECK IMAGE', serviceShopStatus: 'CHECK IMAGE', pill: CHECK_IMAGE_PILL };
  }
  return result;
}

export const getPrettyWheelName = (label: string): string =>
  label.replace("_", " ").replace(/\b\w/g, char => char.toUpperCase());

/** The wheels with a brake photo: a wheel measured without one has no brake result, though its tread still counts. */
export const getBrakeWheels = (wheels: WheelInspection[]): WheelInspection[] =>
  wheels.filter(wheel => wheel.hasPhoto);

// Lowest score = most worn. Null scores sort to end so real scores are always preferred.
export const bestWheel = (wheels: WheelInspection[]): WheelInspection | undefined =>
  [...wheels].sort((a, b) => (a.score ?? Infinity) - (b.score ?? Infinity))[0];

// The wheel whose reading determines the axle's effective status: the worse
// (lowest-score) wheel among those with a certain, present measurement.
// Uses the legacy server-computed `uncertain` flag, matching axleEffectiveStatus's
// existing (pre-this-feature) behavior — kept as-is until that logic is cleaned up.
function legacyRepresentativeWheel(
  driverWheel: WheelInspection | undefined,
  passengerWheel: WheelInspection | undefined,
): WheelInspection | undefined {
  const present = [driverWheel, passengerWheel].filter((w): w is WheelInspection => w != null);
  const certain = present.filter(w => w.classificationMm != null && !w.uncertain);
  return bestWheel(certain);
}

export function axleEffectiveStatus(
  driverWheel: WheelInspection | undefined,
  passengerWheel: WheelInspection | undefined,
): WheelStatus {
  const present = [driverWheel, passengerWheel].filter((w): w is WheelInspection => w != null);
  if (present.length === 0) return "N/A";
  if (present.every(w => w.classificationMm == null)) return "CHECK IMAGE";
  const withMm = present.filter(w => w.classificationMm != null);
  const certain = withMm.filter(w => !w.uncertain);
  if (certain.length === 0) return "CHECK IMAGE";
  return legacyRepresentativeWheel(driverWheel, passengerWheel)?.status ?? "N/A";
}

export const PILL_COLOR_CLASS: Record<PillColor, string> = {
  green: "pill-green", yellow: "pill-yellow", red: "pill-red", gray: "pill-gray",
};

export const PILL_BORDER_CLASS: Record<PillColor, string> = {
  green: "border-green", yellow: "border-yellow", red: "border-red", gray: "border-gray",
};

// The worse (lowest-score) wheel among those with a present measurement and
// certain reading per the canonical isWheelUncertain rule (which covers the
// scoring service's "Uncertain"/"Cutoff" text). New display code must not
// compare classificationText itself, so this intentionally does not reuse
// legacyRepresentativeWheel/axleEffectiveStatus.
// When no measured wheel is certain, falls back to a wheel the scoring service
// didn't call cut off (an uncertain reading, or one without a thickness), so
// the axle shows "Check Image" like its wheel badges. The axle says "Cut Off"
// only when every wheel is cut off. That's the same order as
// BRAKE_STATUS_RANK: Red, Yellow, Green, Check Image, Cut Off.
function representativeWheel(
  driverWheel: WheelInspection | undefined,
  passengerWheel: WheelInspection | undefined,
): WheelInspection | undefined {
  const present = [driverWheel, passengerWheel].filter((w): w is WheelInspection => w != null);
  const certain = present.filter(w => w.classificationMm != null && !isWheelUncertain(w.confidence, w.score, w));
  if (certain.length > 0) return bestWheel(certain);
  const notCutOff = present.filter(w => !isCutOffVerdict(w));
  return bestWheel(notCutOff.length > 0 ? notCutOff : present);
}

// Selects the representative wheel for the axle and feeds its raw fields into
// getWheelDisplayResult, so axle display conversion lives in one place instead
// of being duplicated across components.
export function getAxleDisplayResult(axle: Axle, customer: CustomerConfig) {
  const wheel = representativeWheel(axle.driverWheel, axle.passengerWheel);
  return getWheelDisplayResult({
    mm: wheel?.classificationMm ?? null,
    confidence: wheel?.confidence ?? null,
    modelScore: wheel?.score ?? null,
    classificationText: wheel?.classificationText,
    customer,
  });
}

export function buildAxles(wheels: WheelInspection[]): Axles {
  const seed = {
    front: { driverWheel: undefined as WheelInspection | undefined, passengerWheel: undefined as WheelInspection | undefined },
    rear:  { driverWheel: undefined as WheelInspection | undefined, passengerWheel: undefined as WheelInspection | undefined },
  };

  const { front, rear } = wheels.reduce((acc, wheel) => {
    switch (wheel.location) {
      case 'driver_front':    acc.front.driverWheel = wheel; break;
      case 'passenger_front': acc.front.passengerWheel = wheel; break;
      case 'driver_rear':     acc.rear.driverWheel = wheel; break;
      case 'passenger_rear':  acc.rear.passengerWheel = wheel; break;
    }
    return acc;
  }, seed);

  return {
    front: { location: 'front', label: 'Front Axle', ...front, effectiveStatus: axleEffectiveStatus(front.driverWheel, front.passengerWheel) },
    rear:  { location: 'rear',  label: 'Rear Axle',  ...rear,  effectiveStatus: axleEffectiveStatus(rear.driverWheel,  rear.passengerWheel)  },
  };
}

// Wheel order used everywhere a vehicle's four wheels are listed.
export const WHEEL_LOCATIONS = ['driver_front', 'passenger_front', 'driver_rear', 'passenger_rear'] as const;
export type WheelLocation = typeof WHEEL_LOCATIONS[number];

// Which status a brake summary shows when its wheels differ, highest first:
// Red, Yellow, Green, Check Image, Cut Off, then Issue Reported (below every
// photo result; see getVehicleBrakeDisplay). Keyed by the service-shop status,
// which getWheelDisplayResult sets for every customer type.
const BRAKE_STATUS_RANK: Record<ServiceShopStatus, number> = {
  RED: 5,
  YELLOW: 4,
  GREEN: 3,
  'CHECK IMAGE': 2,
  'N/A': 2, // shown as Check Image
  CUTOFF: 1,
};

/**
 * The Brakes section's status: the highest-ranked of its axles' results
 * (axles without brake photos are skipped), or Issue Reported when no wheel
 * has a brake photo but the technician reported an issue. Null otherwise.
 */
export function getVehicleBrakeDisplay(
  axles: Axles,
  customer: CustomerConfig,
  hasIssue: boolean,
): Pick<WheelDisplayResult, 'pill'> | null {
  const highest = [axles.front, axles.rear]
    .filter(axle => axle.driverWheel || axle.passengerWheel)
    .map(axle => getAxleDisplayResult(axle, customer))
    .reduce<WheelDisplayResult | null>(
      (best, result) =>
        !best || BRAKE_STATUS_RANK[result.serviceShopStatus] > BRAKE_STATUS_RANK[best.serviceShopStatus] ? result : best,
      null,
    );
  if (highest) return highest;
  return hasIssue ? { pill: ISSUE_REPORTED_PILL } : null;
}

/**
 * The wheels the technician reported an issue for. A report that names no
 * wheels (from app versions before the wheel checkboxes, or with none
 * checked) covers every wheel without a brake photo.
 */
export function getIssueWheels(
  record: Pick<InspectionRecord, 'failureReason' | 'failureNotes' | 'failureWheels' | 'wheels'>,
): Set<WheelLocation> {
  if (record.failureWheels.length > 0) return new Set(record.failureWheels);
  if (!record.failureReason && !record.failureNotes) return new Set();
  const photographed = new Set(getBrakeWheels(record.wheels).map(wheel => wheel.location));
  return new Set(WHEEL_LOCATIONS.filter(location => !photographed.has(location)));
}

/**
 * Failure reasons are stored as the app shows them ("Drum brakes"); reports
 * from before 2026-12 are lowercase ("access blocked inside rim"), so
 * sentence-case them for display.
 */
export const formatFailureReason = (reason: string): string =>
  reason.charAt(0).toUpperCase() + reason.slice(1);

/** A wheel's tread result from its shallowest groove; null without all three readings. */
/** The wheel's tread readings in 1/32 inch, one per groove (null when not measured). */
export function getTreadReadings(wheel: WheelInspection): TreadReadings {
  const toThirtySeconds = (mm: number | null) => (mm == null ? null : convertMmToThirtySeconds(mm));
  return {
    outer: toThirtySeconds(wheel.outerTreadMm),
    center: toThirtySeconds(wheel.centerTreadMm),
    inner: toThirtySeconds(wheel.innerTreadMm),
  };
}

/**
 * The wheel's tread result: its shallowest measured groove, the same rule the
 * mobile app uses (a single reading is the result). Null with no readings.
 */
export function getTreadResult(wheel: WheelInspection): TreadDepthMinimumClassification | null {
  return classifyTreadDepthMinimum(getTreadReadings(wheel));
}

/** The vehicle's tread result: the shallowest wheel. Null when no wheel has tread readings. */
export function getVehicleTreadResult(wheels: WheelInspection[]): TreadDepthMinimumClassification | null {
  return wheels
    .map(getTreadResult)
    .reduce<TreadDepthMinimumClassification | null>(
      (worst, result) => (result && (!worst || result.thirtySeconds < worst.thirtySeconds) ? result : worst),
      null,
    );
}

/** Status color names for the guide headers, e.g. "Green · No action needed". */
export const PILL_COLOR_NAME: Record<PillColor, string> = {
  green: 'Green',
  yellow: 'Yellow',
  red: 'Red',
  gray: 'Gray',
};

/** A guide header's detail line: the color name, then the action. */
export function guideActionText(color: PillColor, action: string): string {
  return `${PILL_COLOR_NAME[color]} · ${action}`;
}

export interface BrakeLegendEntry {
  rangeText: string;
  pill: PillStyle;
  action: string;
  detail: string;
}

// "When to replace" legend. Bands and labels come from the same thresholds
// and pill maps as the results, so the legend can't disagree with them.
export function getBrakeLegend(customer: CustomerConfig): BrakeLegendEntry[] {
  const entry = (mm: number, action: string, detail: string): BrakeLegendEntry => ({
    rangeText: classificationMmToRangeText(mm, false) ?? '',
    pill: getPillStyleFromStatus(mm, false, customer),
    action,
    detail,
  });
  return [
    entry(BRAKE_CHECK_UP_TO_MM + 1, 'No action needed', 'New pads are typically 10 to 12 mm.'),
    entry(BRAKE_REPLACE_BELOW_MM, 'Consider replacing', 'Pads are getting thin; schedule service soon.'),
    entry(0, 'Replace now', 'Worn pads can damage rotors and add cost.'),
  ];
}

export interface TreadLegendEntry {
  rangeText: string;
  rating: string;
  color: PillColor;
  /** e.g. "No action needed"; guides show it after the color name */
  action: string;
  summary: string;
  /** Suggested wording for the customer ("What to say"). */
  script: string;
}

// Tire guide (design 7) from the same 1/32" bands as
// classifyTreadDepthThirtySeconds, so it can't disagree with the results.
// Guidance copy is static, verbatim from the design.
export function getTreadLegend(): TreadLegendEntry[] {
  const entry = (
    thirtySeconds: number,
    rangeText: string,
    copy: Pick<TreadLegendEntry, 'action' | 'summary' | 'script'>,
  ): TreadLegendEntry => {
    const { rating, color } = classifyTreadDepthThirtySeconds(thirtySeconds);
    return { rangeText, rating, color, ...copy };
  };
  return [
    entry(8, '8/32″ or more', {
      action: 'No action needed',
      summary: 'Plenty of tread left. Safe to drive as is.',
      script: '“Good news, your tires have plenty of tread left, so there is nothing you need today.”',
    }),
    entry(4, '4 to 7/32″', {
      action: 'Plan to replace',
      summary: 'Wearing down. Grip in rain and snow is dropping.',
      script: '“Your tires are wearing down and losing grip in rain and snow. We recommend replacing them before winter.”',
    }),
    entry(0, '3/32″ or less', {
      action: 'Replace now',
      summary: 'Worn out. High risk of hydroplaning.',
      script: '“Your tires are worn out and can’t clear water well. We’d like to replace them today.”',
    }),
  ];
}
