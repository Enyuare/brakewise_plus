import { tireFieldsFromScan } from "../utils/tireScan";

const NOTHING_READ = {
  brand: null,
  model: null,
  size: null,
  loadSpeed: null,
  dot: null,
};

describe("tireFieldsFromScan", () => {
  it("fills every value the scan read, with the rating after the size", () => {
    expect(
      tireFieldsFromScan(
        {
          brand: "General",
          model: "AltiMAX RT45",
          size: "235/45R19",
          loadSpeed: "95H",
          dot: { week: 11, year: 2023 },
        },
        "",
      ),
    ).toEqual({
      make: "General",
      model: "AltiMAX RT45",
      size: "235/45R19 95H",
      year: "2023",
    });
  });

  it("puts a rating read alone in place of the entered size's rating", () => {
    expect(
      tireFieldsFromScan({ ...NOTHING_READ, loadSpeed: "95H" }, "225/45R17 94W")
        .size,
    ).toBe("225/45R17 95H");
  });

  it("leaves what it did not read empty, for the caller to keep", () => {
    expect(tireFieldsFromScan(NOTHING_READ, "")).toEqual({
      make: null,
      model: null,
      size: null,
      year: null,
    });
  });
});
