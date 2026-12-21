import {
  describeDot,
  dotWeekStart,
  formatTireAge,
  parseDateCode,
  tireAgeMonths,
} from "../utils/tireDot";

const NOW = new Date(2026, 10, 25); // 25 Nov 2026

describe("tire age from the DOT date", () => {
  it("starts week 01 on the year's first full calendar week (49 CFR 574.5), not ISO's", () => {
    // 1 Jan 2026 is a Thursday: ISO week 1 starts 29 Dec 2025, DOT week 01 on Sunday 4 Jan.
    expect(dotWeekStart(1, 2026)).toEqual(new Date(2026, 0, 4));
    // 1 Jan 2023 is a Sunday, so it starts week 01.
    expect(dotWeekStart(11, 2023)).toEqual(new Date(2023, 2, 12));
  });

  it("counts whole months since the week it was made", () => {
    expect(tireAgeMonths(11, 2023, NOW)).toBe(44);
    expect(tireAgeMonths(47, 2026, NOW)).toBe(0);
  });

  it("says the age in years and months", () => {
    expect(formatTireAge(44)).toBe("3 years 8 months old");
    expect(formatTireAge(12)).toBe("1 year old");
    expect(formatTireAge(1)).toBe("1 month old");
    expect(formatTireAge(0)).toBe("under a month old");
  });
});

describe("describeDot", () => {
  it("says when the tire was made", () => {
    expect(describeDot({ week: 11, year: 2023 }, NOW)).toBe("Made week 11 of 2023, 3 years 8 months old.");
  });

  it("points to the DOT close-up when the date wasn't read", () => {
    expect(describeDot(null, NOW)).toBe(
      "DOT date not read: scan the tire again and use the scan button beside DOT date.",
    );
  });
});

describe("reviewed DOT date codes", () => {
  it("reads week then year, and refuses what isn't a date code", () => {
    expect(parseDateCode("2325", NOW)).toEqual({ week: 23, year: 2025 });
    expect(parseDateCode(" 4726 ", NOW)).toEqual({ week: 47, year: 2026 });
    expect(parseDateCode("4826", NOW)).toBeNull(); // starts 29 Nov 2026, after today
    expect(parseDateCode("6025", NOW)).toBeNull(); // no week 60
    expect(parseDateCode("0025", NOW)).toBeNull();
    expect(parseDateCode("23-5", NOW)).toBeNull();
    expect(parseDateCode("232", NOW)).toBeNull();
  });
});
