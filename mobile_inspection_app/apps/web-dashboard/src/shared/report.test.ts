import { describe, expect, test } from "bun:test";
import { DEALER_DEFAULT } from "@brakewise/shared";
import { buildClipboardForm, buildGeneralReport, getBrakeRangeText, worstColor } from "./report";
import type { InspectionRecord } from "./models";
import { makeInspection, makeWheel } from "./reportFixture";

describe("worstColor", () => {
  test("red beats yellow beats green; gray and missing are ignored", () => {
    expect(worstColor(["green", "yellow", "gray"])).toBe("yellow");
    expect(worstColor(["green", null, "red", "yellow"])).toBe("red");
    expect(worstColor(["gray", undefined])).toBeNull();
  });
});

describe("getBrakeRangeText", () => {
  test("bands follow the brake thresholds", () => {
    expect(getBrakeRangeText("red")).toBe("0-3 mm");
    expect(getBrakeRangeText("yellow")).toBe("4-7 mm");
    expect(getBrakeRangeText("green")).toBe("8+ mm");
    expect(getBrakeRangeText("gray")).toBeNull();
  });
});

describe("buildGeneralReport", () => {
  test("brakes and tires in driver front, passenger front, driver rear, passenger rear order", () => {
    const report = buildGeneralReport(makeInspection(), DEALER_DEFAULT);
    expect(report.brakes.map(cell => cell.name)).toEqual(["Driver Front", "Passenger Front", "Driver Rear", "Passenger Rear"]);
    expect(report.brakes.map(cell => (cell.kind === "result" ? cell.label : "Incomplete")))
      .toEqual(["Inspect", "Good", "Attention", "Incomplete"]);
    expect(report.brakeColor).toBe("red");
    expect(report.tires.map(cell => cell.label)).toEqual(["Good", "Good", "Attention", null]);
    expect(report.tireColor).toBe("yellow");
  });

  test("a wheel measured without a brake photo is an incomplete brake with a tire result", () => {
    const inspection = makeInspection({
      wheels: [
        makeWheel("driver_front", { classificationMm: 9 }),
        makeWheel("driver_rear", {
          hasPhoto: false,
          imageUrl: null,
          classificationMm: null,
          confidence: null,
          score: null,
          outerTreadMm: 4,
          centerTreadMm: 4,
          innerTreadMm: 4,
        }),
      ],
    });
    const report = buildGeneralReport(inspection, DEALER_DEFAULT);
    expect(report.brakes[2]).toEqual({ kind: "incomplete", name: "Driver Rear", photoUrl: null });
    expect(report.brakeColor).toBe("green");
    expect(report.tires[2]).toMatchObject({ name: "Driver Rear", color: "yellow" });
  });

  test("brake pills carry the range band, not a measurement", () => {
    const brakes = buildGeneralReport(makeInspection(), DEALER_DEFAULT).brakes;
    expect(brakes.map(cell => (cell.kind === "result" ? cell.rangeText : "incomplete")))
      .toEqual(["0-3 mm", "8+ mm", "4-7 mm", "incomplete"]);
  });
});

describe("buildClipboardForm", () => {
  test("prefills only the check-in details", () => {
    const form = buildClipboardForm(makeInspection());
    expect(form).toEqual({
      plate: "F22VMF",
      invoice: "4899",
      vin: "JTMRWRFV3KD008618",
      vehicle: "2019 Toyota RAV4",
      mileage: "90,338",
      vehicleLocation: "Spot 4",
      wheelLockLocation: "Glove Box",
      currentTireDetails: "Bridgestone",
      currentTires: expect.any(Array),
    });
  });

  test("Invoice # is left blank without an Identifier, not filled with the plate or VIN", () => {
    const form = buildClipboardForm(makeInspection({ customerVehicleId: "F22VMF", identifier: null }));
    expect(form.invoice).toBe("");
    expect(form.plate).toBe("F22VMF");
    expect(form.vin).toBe("JTMRWRFV3KD008618");
  });

  test("current tire details read size / make / model, skipping what wasn't entered; no year", () => {
    const details = (tire: InspectionRecord["tire"]) =>
      buildClipboardForm(makeInspection({ tire })).currentTireDetails;
    expect(details({ make: "Hankook", model: "Ion Evos", year: 2026, size: "235/55R18" }))
      .toBe("235/55R18 / Hankook / Ion Evos");
    expect(details({ make: " Nokian ", model: null, year: null, size: "225/65R17" })).toBe("225/65R17 / Nokian");
    expect(details({ make: null, model: "", year: 2024, size: null })).toBe("");
  });

  test("current tires: LF/RF/LR/RR map to driver/passenger front/rear in 1/32 inch, no result selection", () => {
    expect(buildClipboardForm(makeInspection()).currentTires).toEqual([
      { code: "LF", value: "10" },
      { code: "RF", value: "10" },
      { code: "LR", value: "5" },
      { code: "RR", value: "" },
    ]);
  });

  test("a tire-only inspection (no brake photos) fills its tire details and every tread depth", () => {
    const treadOnly = (location: string, mm: number) =>
      makeWheel(location, {
        hasPhoto: false,
        imageUrl: null,
        classificationMm: null,
        confidence: null,
        score: null,
        outerTreadMm: mm,
        centerTreadMm: mm,
        innerTreadMm: mm,
      });
    const form = buildClipboardForm(makeInspection({
      tire: { make: "Hankook", model: "Ion Evos", year: 2026, size: "235/55R18" },
      wheels: [
        treadOnly("driver_front", 5.55625),
        treadOnly("passenger_front", 6.35),
        treadOnly("driver_rear", 5.55625),
        treadOnly("passenger_rear", 6.35),
      ],
    }));
    expect(form.currentTireDetails).toBe("235/55R18 / Hankook / Ion Evos");
    expect(form.currentTires.map(wheel => wheel.value)).toEqual(["7", "8", "7", "8"]);
  });
});
