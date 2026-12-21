import { getVehicleIdentifier } from "../utils/licensePlate";

describe("getVehicleIdentifier", () => {
  it("uses the plate when it is real, otherwise the identifier", () => {
    expect(getVehicleIdentifier("ABC123", "UNIT-42")).toBe("ABC123");
    expect(getVehicleIdentifier("UNKNOWN", "UNIT-42")).toBe("UNIT-42");
    expect(getVehicleIdentifier(null, "UNIT-42")).toBe("UNIT-42");
    expect(getVehicleIdentifier("UNKNOWN", "UNKNOWN")).toBe("");
    expect(getVehicleIdentifier("UNKNOWN", null)).toBe("");
    expect(
      getVehicleIdentifier("UNKNOWN", null, "1HGCM82633A004352"),
    ).toBe("1HGCM82633A004352");
  });
});
