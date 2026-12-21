import { computeVinCheckDigit } from "@brakewise/shared";

import { hasValidVinCheckDigit, isValidVin, normalizeVin } from "../utils/vin";

describe("VIN utilities", () => {
  it("normalizes case and surrounding whitespace", () => {
    expect(normalizeVin(" 1hgcm82633a004352 ")).toBe("1HGCM82633A004352");
  });

  it("requires exactly 17 letters or numbers", () => {
    expect(isValidVin("1HGCM82633A004352")).toBe(true);
    expect(isValidVin("1hgcm82633a004352")).toBe(true);
    expect(isValidVin("1HGCM82633A00435")).toBe(false);
    expect(isValidVin("1HGCM82633A0043529")).toBe(false);
    expect(isValidVin("1HGCM8263-3A004352")).toBe(false);
  });

  it.each(["I", "O", "Q"])("rejects the letter %s, which VINs never use", (letter) => {
    expect(isValidVin(`1HGCM82633A00${letter}352`)).toBe(false);
  });

  it("checks the North American check digit", () => {
    expect(hasValidVinCheckDigit("1HGCM82633A004352")).toBe(true);
    expect(hasValidVinCheckDigit("4T1B11HKXKU000001")).toBe(true);
    expect(hasValidVinCheckDigit("1HGCM82634A004352")).toBe(false);
    expect(hasValidVinCheckDigit("1HGCM82633A00I352")).toBe(false);
  });

  it("computes X when the remainder is 10", () => {
    expect(computeVinCheckDigit("4T1B11HK5KU000001")).toBe("X");
    expect(computeVinCheckDigit("not a vin")).toBeNull();
  });
});
