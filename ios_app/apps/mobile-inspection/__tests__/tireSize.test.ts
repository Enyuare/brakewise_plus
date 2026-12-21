import { formatTireSize } from "../utils/tireSize";

describe("formatTireSize", () => {
  it("puts in the / and R as the digits are typed", () => {
    const typed = "2254517";
    const shown = [...typed].map((_, i) => formatTireSize(typed.slice(0, i + 1)));
    expect(shown).toEqual(["2", "22", "225", "225/4", "225/45", "225/45R1", "225/45R17"]);
  });

  it("formats a size typed or pasted all at once", () => {
    expect(formatTireSize("2254517")).toBe("225/45R17");
    expect(formatTireSize("225 45 17")).toBe("225/45R17");
    expect(formatTireSize("225/45-17")).toBe("225/45R17");
    expect(formatTireSize("225/45 r 17")).toBe("225/45R17");
    expect(formatTireSize("225/45/R17")).toBe("225/45R17");
  });

  it("keeps a P or LT and a ZR, in capitals", () => {
    expect(formatTireSize("p2056016")).toBe("P205/60R16");
    expect(formatTireSize("lt2657516")).toBe("LT265/75R16");
    expect(formatTireSize("225/45z")).toBe("225/45Z");
    expect(formatTireSize("225/45z1")).toBe("225/45ZR1");
    expect(formatTireSize("225/45zr17")).toBe("225/45ZR17");
  });

  it("spaces a load index typed straight after the rim", () => {
    expect(formatTireSize("225/45R1794w")).toBe("225/45R17 94W");
    expect(formatTireSize("225/45R17 94W")).toBe("225/45R17 94W");
    expect(formatTireSize("215/65R16C")).toBe("215/65R16C");
    expect(formatTireSize("225/45R17 94W XL")).toBe("225/45R17 94W XL");
  });

  it("lets backspace take off one character at a time", () => {
    expect(formatTireSize("225/45R")).toBe("225/45R");
    expect(formatTireSize("225/45ZR")).toBe("225/45ZR");
    expect(formatTireSize("225/")).toBe("225/");
    expect(formatTireSize("225/45R17 ")).toBe("225/45R17 ");
  });

  it("leaves other shapes and half-formed edits as typed, in capitals", () => {
    expect(formatTireSize("")).toBe("");
    expect(formatTireSize("lt")).toBe("LT");
    expect(formatTireSize("31x10.50r15lt")).toBe("31X10.50R15LT");
    expect(formatTireSize("11R22.5")).toBe("11R22.5");
    expect(formatTireSize("205R16C")).toBe("205R16C");
    expect(formatTireSize("225/4R17 94W")).toBe("225/4R17 94W");
    expect(formatTireSize("225/45R1 94W")).toBe("225/45R1 94W");
    expect(formatTireSize("265/60R2O")).toBe("265/60R2O");
  });
});
