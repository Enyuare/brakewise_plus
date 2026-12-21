import { describe, expect, test } from "bun:test";
import {
  BRAKE_RESULT_COLORS,
  DEALER_DEFAULT,
  SERVICE_SHOP_DEFAULT,
  TREAD_TIRE_ARTWORK,
  getTreadGrooveArtwork,
} from "@brakewise/shared";
import type { WheelInspection } from "./models";
import { makeInspection } from "./reportFixture";
import {
  ISSUE_REPORTED_PILL,
  buildAxles,
  formatFailureReason,
  getBrakeLegend,
  getBrakeWheels,
  getIssueWheels,
  getVehicleBrakeDisplay,
  getTreadResult,
  getVehicleTreadResult,
  getWheelDisplayResult,
} from "./domain";
import { inputsToMeasurements, mergePadMeasurements, parsePadMeasurementInput, emptyPadMeasurementInputs } from "./padMeasurements";

function wheel(location: string, mm: number | null, tread: number | null = null): WheelInspection {
  return {
    location,
    label: location,
    status: "PASS",
    uncertain: false,
    hasPhoto: true,
    imageUrl: "",
    classificationMm: mm,
    confidence: 0.99,
    score: mm,
    actualMm: null,
    outerTreadMm: tread,
    centerTreadMm: tread,
    innerTreadMm: tread,
  };
}

// A brake photo the model couldn't read with confidence: "Check Image"
const checkImage = (location: string) => ({ ...wheel(location, 6), confidence: null });
// A brake photo whose pad the scoring service says is cut off
const cutOff = (location: string) => ({ ...wheel(location, 6), classificationText: "Cutoff" });
// A brake photo with no thickness at all ("N/A" in the shared rules)
const noThickness = (location: string) => ({ ...wheel(location, null), confidence: null, score: null });

describe("getWheelDisplayResult", () => {
  const display = (w: WheelInspection, customer = DEALER_DEFAULT) =>
    getWheelDisplayResult({
      mm: w.classificationMm,
      confidence: w.confidence,
      modelScore: w.score,
      classificationText: w.classificationText,
      customer,
    });

  test("shows a reading without a thickness as Check Image", () => {
    for (const customer of [DEALER_DEFAULT, SERVICE_SHOP_DEFAULT]) {
      const result = display(noThickness("driver_front"), customer);
      expect(result.pill).toEqual({ label: "Check Image", color: "gray" });
      expect(result.serviceShopStatus).toBe("CHECK IMAGE");
      expect(result.dealerStatus).toBe("CHECK IMAGE");
    }
  });

  test("shows Cut Off only when the scoring service says the pad is cut off", () => {
    for (const customer of [DEALER_DEFAULT, SERVICE_SHOP_DEFAULT]) {
      expect(display(cutOff("driver_front"), customer).pill).toEqual({ label: "Cut Off", color: "gray" });
      // Even without a thickness
      expect(display({ ...noThickness("driver_front"), classificationText: "Cutoff" }, customer).pill.label).toBe("Cut Off");
    }
  });

  test("leaves the other statuses as the shared rules word them", () => {
    expect(display(checkImage("driver_front")).pill).toEqual({ label: "Check Image", color: "gray" });
    expect(display(wheel("driver_front", 9)).pill).toEqual({ label: "Good", color: "green" });
    expect(display(wheel("driver_front", 3), SERVICE_SHOP_DEFAULT).pill).toEqual({ label: "Inspect", color: "red" });
  });
});

describe("getVehicleBrakeDisplay", () => {
  const sectionLabel = (wheels: WheelInspection[], hasIssue = false) =>
    getVehicleBrakeDisplay(buildAxles(wheels), DEALER_DEFAULT, hasIssue)?.pill.label ?? null;

  test("uses the worse axle", () => {
    const axles = buildAxles([
      wheel("driver_front", 9),
      wheel("passenger_front", 9),
      wheel("driver_rear", 3),
      wheel("passenger_rear", 9),
    ]);
    expect(getVehicleBrakeDisplay(axles, SERVICE_SHOP_DEFAULT, false)?.pill).toEqual({ label: "Inspect", color: "red" });
  });

  test("ranks Red, Yellow, Green, Check Image, Cut Off, then Issue Reported", () => {
    expect(sectionLabel([wheel("driver_front", 5), wheel("driver_rear", 3)])).toBe("Inspect");
    expect(sectionLabel([wheel("driver_front", 9), wheel("driver_rear", 5)])).toBe("Attention");
    // A Green result now outranks the gray statuses
    expect(sectionLabel([checkImage("driver_front"), wheel("driver_rear", 9)])).toBe("Good");
    expect(sectionLabel([cutOff("driver_front"), wheel("driver_rear", 9)])).toBe("Good");
    expect(sectionLabel([checkImage("driver_front"), cutOff("driver_rear")])).toBe("Check Image");
    // A photo without a thickness is Check Image, so it outranks Cut Off too
    expect(sectionLabel([cutOff("driver_front"), noThickness("driver_rear")])).toBe("Check Image");
    expect(sectionLabel([cutOff("driver_front"), cutOff("driver_rear")])).toBe("Cut Off");
    // Any brake photo's result outranks a reported issue
    expect(sectionLabel([cutOff("driver_front")], true)).toBe("Cut Off");
    expect(sectionLabel([], true)).toBe(ISSUE_REPORTED_PILL.label);
  });

  test("an axle shows Check Image over Cut Off, whichever wheel has no thickness", () => {
    // Same axle: one pad cut off, the other photo returned no thickness
    expect(sectionLabel([cutOff("driver_front"), noThickness("passenger_front")])).toBe("Check Image");
    expect(sectionLabel([noThickness("driver_front"), cutOff("passenger_front")])).toBe("Check Image");
    expect(sectionLabel([cutOff("driver_front"), cutOff("passenger_front")])).toBe("Cut Off");
    expect(sectionLabel([noThickness("driver_front"), wheel("passenger_front", 9)])).toBe("Good");
  });

  test("skips axles without wheels", () => {
    const axles = buildAxles([wheel("driver_front", 9)]);
    expect(getVehicleBrakeDisplay(axles, DEALER_DEFAULT, false)?.pill.color).toBe("green");
  });

  test("is null without brake photos or a reported issue", () => {
    expect(getVehicleBrakeDisplay(buildAxles([]), DEALER_DEFAULT, false)).toBeNull();
  });

  test("ignores wheels measured without a brake photo", () => {
    const treadOnly = (location: string) => ({ ...wheel(location, null, 5), hasPhoto: false, imageUrl: null });
    const wheels = [wheel("driver_front", 9), wheel("passenger_front", 9), treadOnly("driver_rear"), treadOnly("passenger_rear")];
    expect(getBrakeWheels(wheels).map(w => w.location)).toEqual(["driver_front", "passenger_front"]);
    expect(getVehicleBrakeDisplay(buildAxles(getBrakeWheels(wheels)), DEALER_DEFAULT, false)?.pill.color).toBe("green");
    // Their tread still counts
    expect(getVehicleTreadResult(wheels)?.thirtySeconds).toBe(6);
  });
});

describe("getIssueWheels", () => {
  test("is empty without a reported issue", () => {
    expect(getIssueWheels(makeInspection()).size).toBe(0);
  });

  test("covers the wheels the report names, photo or not", () => {
    const record = makeInspection({ failureReason: "other", failureWheels: ["driver_front", "passenger_rear"] });
    expect([...getIssueWheels(record)]).toEqual(["driver_front", "passenger_rear"]);
  });

  test("a report that names no wheels covers every wheel without a brake photo", () => {
    // makeInspection has photos on driver_front, passenger_front and driver_rear
    expect([...getIssueWheels(makeInspection({ failureReason: "access blocked inside rim" }))]).toEqual(["passenger_rear"]);
    expect(getIssueWheels(makeInspection({ wheels: [], failureNotes: "Lug nuts seized" })).size).toBe(4);
  });
});

describe("formatFailureReason", () => {
  test("sentence-cases the app's lowercase reason", () => {
    expect(formatFailureReason("no viewing window (drum brakes)")).toBe("No viewing window (drum brakes)");
  });
});

describe("getVehicleTreadResult", () => {
  test("returns the shallowest wheel", () => {
    const result = getVehicleTreadResult([wheel("driver_front", 9, 8), wheel("driver_rear", 9, 2)]);
    expect(result?.color).toBe("red");
  });

  test("is null when no wheel has tread readings", () => {
    expect(getVehicleTreadResult([wheel("driver_front", 9)])).toBeNull();
  });
  test("counts a wheel with only some grooves measured, like mobile", () => {
    // 1.6 mm ≈ 2/32": a single center reading is the result
    const partial = { ...wheel("driver_front", 9), centerTreadMm: 1.5875 };
    expect(getTreadResult(partial)).toMatchObject({ position: "center", thirtySeconds: 2, color: "red" });
    expect(getVehicleTreadResult([partial])?.color).toBe("red");
  });
});

describe("getBrakeLegend", () => {
  test("lists the bands from good to inspect", () => {
    expect(getBrakeLegend(SERVICE_SHOP_DEFAULT).map(entry => [entry.rangeText, entry.pill.label])).toEqual([
      ["> 7 mm", "Good"],
      ["4 to 7 mm", "Attention"],
      ["< 4 mm", "Inspect"],
    ]);
  });
});

describe("pad measurement inputs", () => {
  test("parses empty, valid and invalid input", () => {
    expect(parsePadMeasurementInput("  ")).toBeNull();
    expect(parsePadMeasurementInput("4.5")).toBe(4.5);
    expect(parsePadMeasurementInput("-1")).toBeUndefined();
    expect(parsePadMeasurementInput("abc")).toBeUndefined();
  });

  test("rejects the whole set when one input is invalid", () => {
    const inputs = { ...emptyPadMeasurementInputs(), driver_front_outer: "x" };
    expect(inputsToMeasurements(inputs)).toBeNull();
  });
});

describe("getTreadGrooveArtwork", () => {
  test("only the shallowest measured groove is colored, in its status color", () => {
    const grooves = getTreadGrooveArtwork({ readings: { outer: 9, center: 5 }, passengerSide: false });
    expect(grooves.map(groove => groove.fill)).toEqual([
      TREAD_TIRE_ARTWORK.colors.groove,
      BRAKE_RESULT_COLORS.status.yellow,
      TREAD_TIRE_ARTWORK.colors.groove,
    ]);
    expect(getTreadGrooveArtwork({ readings: {}, passengerSide: false }).every(groove => groove.fill === TREAD_TIRE_ARTWORK.colors.groove))
      .toBe(true);
    expect(getTreadGrooveArtwork({ readings: { inner: 2 }, passengerSide: false }).at(-1)?.fill)
      .toBe(BRAKE_RESULT_COLORS.status.red);
  });

  test("outer is on the left for driver wheels and on the right for passenger wheels", () => {
    const outerMinusInner = (passengerSide: boolean) => {
      const grooves = getTreadGrooveArtwork({ readings: {}, passengerSide });
      const x = (position: string) => grooves.find(groove => groove.position === position)?.x ?? Number.NaN;
      return x("outer") - x("inner");
    };
    expect(outerMinusInner(false)).toBeLessThan(0);
    expect(outerMinusInner(true)).toBeGreaterThan(0);
  });
});

describe("mergePadMeasurements", () => {
  test("dashboard values win; mobile values fill the rest", () => {
    const dashboard = { ...inputsToMeasurements(emptyPadMeasurementInputs())!, driver_front_outer: 6 };
    const merged = mergePadMeasurements(dashboard, [
      { wheelLocation: "driver_front", outerPadMm: 4.5, innerPadMm: 5 },
      { wheelLocation: "passenger_rear", outerPadMm: null, innerPadMm: 3 },
    ]);
    expect(merged.driver_front_outer).toBe(6);
    expect(merged.driver_front_inner).toBe(5);
    expect(merged.passenger_rear_inner).toBe(3);
    expect(merged.passenger_rear_outer).toBeNull();
    expect(merged.driver_rear_outer).toBeNull();
  });
});
