import type { DotInfo } from "../services/vehicleScan";

const FIRST_DOT_YEAR = 2000; // 4-digit DOT dates began in 2000

/**
 * The Sunday that starts DOT week `week` of `year`. 49 CFR 574.5(b)(3): week
 * "01" is the first full calendar week of the year (not ISO's week 1); US
 * calendar weeks start on Sunday.
 * https://www.ecfr.gov/current/title-49/subtitle-B/chapter-V/part-574/section-574.5
 */
export function dotWeekStart(week: number, year: number): Date {
  // Counting in calendar days (not milliseconds) keeps daylight-saving
  // changes out of it.
  const firstSunday = 1 + ((7 - new Date(year, 0, 1).getDay()) % 7);
  return new Date(year, 0, firstSunday + (week - 1) * 7);
}

/**
 * The week and year of a DOT date code ("2325" = week 23 of 2025), or null
 * when it isn't one: 4 digits, a week from 01 to 53, not in the future.
 */
export function parseDateCode(code: string, now = new Date()): DotInfo | null {
  const match = /^(\d{2})(\d{2})$/.exec(code.trim());
  if (!match) return null;
  const week = Number(match[1]);
  const year = 2000 + Number(match[2]);
  if (week < 1 || week > 53 || year < FIRST_DOT_YEAR) return null;
  return dotWeekStart(week, year) <= now ? { week, year } : null;
}

/** Whole months from the week the tire was made to `now` (never negative). */
export function tireAgeMonths(week: number, year: number, now = new Date()): number {
  const made = dotWeekStart(week, year);
  let months =
    (now.getFullYear() - made.getFullYear()) * 12 +
    (now.getMonth() - made.getMonth());
  if (now.getDate() < made.getDate()) months -= 1;
  return Math.max(0, months);
}

/** "3 years 8 months old", "1 year old", "8 months old", "under a month old". */
export function formatTireAge(months: number): string {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts = [];
  if (years) parts.push(`${years} ${years === 1 ? "year" : "years"}`);
  if (rest) parts.push(`${rest} ${rest === 1 ? "month" : "months"}`);
  return parts.length ? `${parts.join(" ")} old` : "under a month old";
}

/**
 * One line for the tech about a DOT read, e.g. "Made week 11 of 2023, 3 years
 * 8 months old." Without a date it says how to get one.
 */
export function describeDot(dot: DotInfo | null, now = new Date()): string {
  if (!dot) return "DOT date not read: scan the tire again and use the scan button beside DOT date.";
  return `Made week ${dot.week} of ${dot.year}, ${formatTireAge(tireAgeMonths(dot.week, dot.year, now))}.`;
}
