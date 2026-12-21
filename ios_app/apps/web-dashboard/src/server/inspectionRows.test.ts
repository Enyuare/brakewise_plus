import { describe, expect, test } from "bun:test";
import { groupInspectionRows, parseFailureWheels, type InspectionRow } from "./inspectionRows";

function row(overrides: Partial<InspectionRow> = {}): InspectionRow {
  return {
    session_id: "session-1",
    customer_vehicle_id: "840535720",
    session_identifier: "840535720",
    license_plate: null,
    vin: null,
    make: "Toyota",
    model: "RAV4",
    year: 2019,
    mileage: 90338,
    updated_at: 2000,
    wheel_location: "driver_front",
    classification_mm: 8,
    classification_text: null,
    confidence: 0.99,
    score: 8,
    output_gcs_url: "gs://bucket/dir/output/driver_front.jpg",
    created_at: 1500,
    brake_lining_mm: null,
    outer_pad_mm: null,
    inner_pad_mm: null,
    outer_tread_mm: null,
    center_tread_mm: null,
    inner_tread_mm: null,
    reviewed_at_ms: null,
    failure_reason: null,
    failure_notes: null,
    failure_wheels: [],
    tire_make: null,
    tire_model: null,
    tire_year: null,
    tire_size: null,
    wheel_lock_key_location: null,
    vehicle_location: null,
    ...overrides,
  };
}

/** A wheel measured in Tires mode without a brake photo. */
const treadOnly = (wheel_location: string, overrides: Partial<InspectionRow> = {}) =>
  row({
    wheel_location,
    output_gcs_url: null,
    classification_mm: null,
    confidence: null,
    score: null,
    outer_tread_mm: 4.8,
    center_tread_mm: 4.8,
    inner_tread_mm: 4.8,
    ...overrides,
  });

const only = (rows: InspectionRow[]) => {
  const sessions = groupInspectionRows(rows);
  expect(sessions.size).toBe(1);
  return [...sessions.values()][0]!;
};

describe("groupInspectionRows", () => {
  test("keeps a wheel measured without a brake photo, with no photo URI", () => {
    const session = only([row(), treadOnly("driver_rear")]);
    expect([...session.wheels.keys()]).toEqual(["driver_front", "driver_rear"]);
    expect(session.wheels.get("driver_front")?.gcsUri).toBe("gs://bucket/dir/output/driver_front.jpg");
    expect(session.wheels.get("driver_rear")).toMatchObject({ gcsUri: null, model_mm: null, outerTreadMm: 4.8 });
  });

  test("keeps a wheel with only pad readings, drops one with no photo and no readings", () => {
    const session = only([
      treadOnly("driver_front", { outer_tread_mm: null, center_tread_mm: null, inner_tread_mm: null, outer_pad_mm: 6 }),
      treadOnly("driver_rear", { outer_tread_mm: null, center_tread_mm: null, inner_tread_mm: null }),
    ]);
    expect([...session.wheels.keys()]).toEqual(["driver_front"]);
  });

  test("a session row with only tire details is an inspection with no wheels", () => {
    const session = only([
      row({
        wheel_location: null,
        output_gcs_url: null,
        classification_mm: null,
        tire_make: "Hankook",
        tire_model: "Ion Evos",
        tire_year: 2026,
        tire_size: "235/55R18",
      }),
    ]);
    expect(session.wheels.size).toBe(0);
    expect(session.tire).toEqual({ make: "Hankook", model: "Ion Evos", year: 2026, size: "235/55R18" });
  });

  test("session values come from the newest sync whatever the row order; a cleared value stays cleared", () => {
    // Written before any wheel was measured and never deleted by Dataform's incremental merge
    const stale = row({
      wheel_location: null,
      output_gcs_url: null,
      updated_at: 1000,
      session_identifier: "OLD-ID",
      tire_make: "Old",
      failure_reason: "access blocked inside rim",
      failure_wheels: ["driver_rear"],
      mileage: 90000,
    });
    const cleared = { session_identifier: null, tire_make: null };
    const current = [treadOnly("driver_front", cleared), treadOnly("passenger_front", cleared)];
    for (const rows of [[stale, ...current], [...current, stale], [current[0]!, stale, current[1]!]]) {
      const session = only(rows);
      expect(session.identifier).toBeNull();
      expect(session.tire.make).toBeNull();
      expect(session.failureReason).toBeNull();
      expect(session.failureWheels).toEqual([]);
      expect(session.mileage).toBe(90338);
      expect(session.updatedAt).toBe(2000);
    }
  });

  test("photo rows group as before: latest photo per wheel, max created_at, reviewed time", () => {
    const sessions = groupInspectionRows([
      row({ reviewed_at_ms: Date.UTC(2026, 10, 24), tire_make: "Michelin" }),
      row({ created_at: 1800, classification_mm: 3, output_gcs_url: "gs://bucket/dir/output/retake.jpg" }),
      row({ wheel_location: "passenger_rear", created_at: 1700 }),
      row({ session_id: "session-2", customer_vehicle_id: "840536477" }),
    ]);
    expect([...sessions.keys()]).toEqual(["session-1", "session-2"]);
    const session = sessions.get("session-1")!;
    expect(session.maxCreatedAt).toBe(1800);
    expect(session.reviewedAt).toBe("2026-11-24T00:00:00.000Z");
    expect(session.tire.make).toBe("Michelin");
    expect(session.wheels.get("driver_front")).toMatchObject({ model_mm: 3, gcsUri: "gs://bucket/dir/output/retake.jpg" });
    expect([...session.wheels.keys()]).toEqual(["driver_front", "passenger_rear"]);
  });

  test("a reported issue keeps the wheels it covers", () => {
    const session = only([
      row({ failure_reason: "access blocked inside rim", failure_wheels: ["passenger_rear", "driver_front"] }),
    ]);
    expect(session.failureReason).toBe("access blocked inside rim");
    expect(session.failureWheels).toEqual(["driver_front", "passenger_rear"]);
  });
});

describe("parseFailureWheels", () => {
  test("reads a list of wheel locations in wheel order, once each", () => {
    expect(parseFailureWheels(["passenger_rear", "driver_front", "driver_front"])).toEqual(["driver_front", "passenger_rear"]);
  });

  test("reads the list from JSON text", () => {
    expect(parseFailureWheels('["driver_rear"]')).toEqual(["driver_rear"]);
  });

  test("drops anything that isn't a wheel location", () => {
    expect(parseFailureWheels(["driver_front", "spare", 3, null])).toEqual(["driver_front"]);
  });

  test("is empty without a list", () => {
    expect(parseFailureWheels(null)).toEqual([]);
    expect(parseFailureWheels(undefined)).toEqual([]);
    expect(parseFailureWheels("not json")).toEqual([]);
    expect(parseFailureWheels('{"driver_front": true}')).toEqual([]);
  });
});
