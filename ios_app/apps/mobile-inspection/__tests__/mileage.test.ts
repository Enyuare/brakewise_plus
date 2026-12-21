import {
  formatMileage,
  mileageToInput,
  parseMileage,
  sanitizeMileageInput,
} from "../utils/mileage";

describe("mileage", () => {
  it("keeps only digits, capped at 7", () => {
    expect(sanitizeMileageInput("-48,210.5 mi")).toBe("482105");
    expect(sanitizeMileageInput("123456789")).toBe("1234567");
  });

  it("formats digits with separators and the mi unit", () => {
    expect(formatMileage("48210")).toBe("48,210");
    expect(formatMileage("1234567")).toBe("1,234,567");
    expect(formatMileage("950")).toBe("950");
    expect(formatMileage("")).toBe("");
  });

  it("converts between stored numbers and input digits", () => {
    expect(parseMileage("48210")).toBe(48_210);
    expect(parseMileage("")).toBeNull();
    expect(mileageToInput(42_000.6)).toBe("42001");
    expect(mileageToInput(null)).toBe("");
  });
});
