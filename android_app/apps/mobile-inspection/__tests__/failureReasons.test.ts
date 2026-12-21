import {
  isFailureReason,
  parseFailureWheels,
  serializeFailureWheels,
} from "../constants/failureReasons";

describe("failure report helpers", () => {
  it("accepts only the current reasons, as shown", () => {
    expect(isFailureReason("BrakeWise is unable to fit")).toBe(true);
    expect(isFailureReason("Other")).toBe(true);
    expect(isFailureReason("other")).toBe(false);
    expect(isFailureReason("access blocked inside rim")).toBe(false);
    expect(isFailureReason(null)).toBe(false);
  });

  it("round-trips affected wheels and ignores bad values", () => {
    const json = serializeFailureWheels(["passenger_rear", "driver_front"]);
    expect(parseFailureWheels(json)).toEqual(["driver_front", "passenger_rear"]);
    expect(serializeFailureWheels([])).toBeNull();
    expect(parseFailureWheels(null)).toEqual([]);
    expect(parseFailureWheels('["spare", "driver_rear"]')).toEqual([
      "driver_rear",
    ]);
  });
});
