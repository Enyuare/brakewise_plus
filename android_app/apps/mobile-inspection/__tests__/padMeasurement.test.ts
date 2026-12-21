import {
  formatPadMm,
  padMmToInput,
  parsePadInput,
  sanitizePadInput,
} from "../utils/padMeasurement";

describe("pad measurement input", () => {
  it("keeps digits and one decimal place, accepting a comma", () => {
    expect(sanitizePadInput("6.55")).toBe("6.5");
    expect(sanitizePadInput("4,25")).toBe("4.2");
    expect(sanitizePadInput("1.2.3")).toBe("1.2");
    expect(sanitizePadInput("-7 mm")).toBe("7");
    expect(sanitizePadInput("5.")).toBe("5.");
  });

  it("formats with the mm unit", () => {
    expect(formatPadMm("5.5")).toBe("5.5 mm");
    expect(formatPadMm("5.")).toBe("5 mm");
    expect(formatPadMm("")).toBe("");
  });

  it("parses 0 to 20 mm, empty to null, and rejects more", () => {
    expect(parsePadInput("20")).toBe(20);
    expect(parsePadInput("0")).toBe(0);
    expect(parsePadInput("")).toBeNull();
    expect(parsePadInput("20.5")).toBeUndefined();
  });

  it("shows stored mm to one decimal place", () => {
    expect(padMmToInput(4.25)).toBe("4.3");
    expect(padMmToInput(7)).toBe("7");
    expect(padMmToInput(null)).toBe("");
  });
});
