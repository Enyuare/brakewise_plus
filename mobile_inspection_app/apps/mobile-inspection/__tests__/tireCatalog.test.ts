import { TIRE_BRANDS, TIRE_MODELS_BY_BRAND, TIRE_SIZES } from "@brakewise/shared/tireCatalog";

import { searchTireBrands, searchTireModels, searchTireSizes } from "../utils/tireCatalog";

const names = (results: { name: string }[]) => results.map((result) => result.name);

describe("tire catalog", () => {
  it("has the brands a scan looks for, with their models in capitals", () => {
    expect(TIRE_BRANDS).toEqual(expect.arrayContaining(["Michelin", "General", "BFGoodrich"]));
    expect(TIRE_MODELS_BY_BRAND.General).toContain("ALTIMAX RT45");
    for (const models of Object.values(TIRE_MODELS_BY_BRAND)) {
      expect(models.length).toBeGreaterThan(0);
      for (const model of models) expect(model).toBe(model.toUpperCase());
    }
  });

  it("has sizes spelled as a scan returns them, the most common first", () => {
    expect(TIRE_SIZES.length).toBeGreaterThan(500);
    expect(new Set(TIRE_SIZES).size).toBe(TIRE_SIZES.length);
    for (const size of TIRE_SIZES) expect(size).toMatch(/^\d{3}\/\d{2}Z?R\d{2}$/);
    expect(TIRE_SIZES.indexOf("205/55R16")).toBeLessThan(TIRE_SIZES.indexOf("355/25ZR21"));
  });
});

describe("searchTireBrands", () => {
  it("finds brands by any part of the name, ignoring case and punctuation", () => {
    expect(names(searchTireBrands("mich"))).toEqual(["Michelin"]);
    expect(names(searchTireBrands("bf good"))).toEqual(["BFGoodrich"]);
    expect(names(searchTireBrands("radial"))).toContain("GT Radial");
  });

  it("finds nothing for an empty query", () => {
    expect(searchTireBrands("")).toEqual([]);
    expect(searchTireBrands(" / ")).toEqual([]);
  });
});

describe("searchTireModels", () => {
  it("matches the way a scan writes the name, ignoring case, spaces and punctuation", () => {
    expect(searchTireModels("altimax rt-45", "General")).toEqual([
      expect.objectContaining({ name: "ALTIMAX RT45", brand: "General" }),
    ]);
  });

  it("keeps to the brand entered, however it is written", () => {
    const results = searchTireModels("as", "bf goodrich");
    expect(results.length).toBeGreaterThan(0);
    expect(new Set(results.map((result) => result.brand))).toEqual(new Set(["BFGoodrich"]));
  });

  it("searches every brand when none is entered, or the one entered has no models", () => {
    for (const brand of [null, "", "Not A Brand", "Gene"]) {
      expect(searchTireModels("altimax rt45", brand)).toContainEqual(
        expect.objectContaining({ name: "ALTIMAX RT45", brand: "General" }),
      );
    }
  });

  it("puts names that start with the query first, then the brands a scan looks for", () => {
    const listed = new Set(TIRE_BRANDS);
    const results = searchTireModels("touring");
    const startsWith = results.map((result) => result.name.startsWith("TOURING"));
    expect(startsWith).toContain(true);
    expect(startsWith).toContain(false);
    // Every name starting with it comes before every other.
    expect(startsWith.indexOf(false)).toBeGreaterThan(startsWith.lastIndexOf(true));

    // Within the names that don't start with it, listed brands come first.
    const rest = results.filter((result) => !result.name.startsWith("TOURING"));
    const isListed = rest.map((result) => listed.has(result.brand));
    expect(isListed).toContain(false);
    expect(isListed.indexOf(false)).toBeGreaterThan(isListed.lastIndexOf(true));
  });
});

describe("searchTireSizes", () => {
  it("finds the sizes that start with what's typed, formatted or not", () => {
    expect(names(searchTireSizes("265/60"))).toEqual(["265/60R18", "265/60R20", "265/60R17"]);
    expect(names(searchTireSizes("26560"))).toEqual(names(searchTireSizes("265/60")));
    expect(names(searchTireSizes("225/45z"))).toEqual(
      expect.arrayContaining(["225/45ZR17", "225/45ZR18"]),
    );
    expect(names(searchTireSizes("225/45z")).every((size) => size.startsWith("225/45ZR"))).toBe(
      true,
    );
  });

  it("puts the sizes the most tire lines come in first", () => {
    const sizes = names(searchTireSizes("2"));
    expect(sizes[0]).toBe("205/55R16");
    expect(sizes.map((size) => TIRE_SIZES.indexOf(size))).toEqual(
      [...sizes.map((size) => TIRE_SIZES.indexOf(size))].sort((a, b) => a - b),
    );
  });

  it("keeps a P or LT typed first", () => {
    expect(names(searchTireSizes("lt265/7"))).toContain("LT265/75R16");
    expect(names(searchTireSizes("P2056")).every((size) => size.startsWith("P205/6"))).toBe(true);
    expect(searchTireSizes("P")).toEqual([]);
    expect(searchTireSizes("LT")).toEqual([]);
  });

  it("suggests nothing once the size is whole, or for other shapes", () => {
    expect(searchTireSizes("265/60R20")).toEqual([]);
    expect(searchTireSizes("265/60R20 112H")).toEqual([]);
    expect(searchTireSizes("31X10.50R15LT")).toEqual([]);
    expect(searchTireSizes("")).toEqual([]);
  });
});
