import {
  formatVehicleDescription,
  parseVehicleYear,
  sanitizeYearInput,
} from "../utils/vehicleYear";

describe("vehicle year", () => {
  it("strips non-digits and caps input at 4 characters", () => {
    expect(sanitizeYearInput("2019")).toBe("2019");
    expect(sanitizeYearInput("2a0b1c9")).toBe("2019");
    expect(sanitizeYearInput("201999")).toBe("2019");
    expect(sanitizeYearInput("abc")).toBe("");
  });

  it("parses only exactly 4 digits", () => {
    expect(parseVehicleYear("2019")).toBe(2019);
    expect(parseVehicleYear(2019)).toBe(2019);
    expect(parseVehicleYear("201")).toBeNull();
    expect(parseVehicleYear("20190")).toBeNull();
    expect(parseVehicleYear(20.19)).toBeNull();
    expect(parseVehicleYear("")).toBeNull();
    expect(parseVehicleYear(null)).toBeNull();
    expect(parseVehicleYear(undefined)).toBeNull();
  });

  it("formats year, make, and model for display", () => {
    expect(
      formatVehicleDescription({ year: 2019, make: "Toyota", model: "Camry" }),
    ).toBe("2019 Toyota Camry");
    expect(formatVehicleDescription({ make: "Toyota", model: null })).toBe(
      "Toyota",
    );
    expect(formatVehicleDescription({ year: 2019 })).toBe("2019");
    expect(
      formatVehicleDescription({ year: null, make: " ", model: null }),
    ).toBeNull();
  });
});
