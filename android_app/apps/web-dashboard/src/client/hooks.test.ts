import { describe, expect, it } from "bun:test";
import { INSPECTIONS_POLL_INTERVAL_MS, nextPollDelayMs, REFRESH_FOLLOW_UP_MS } from "./hooks";

describe("nextPollDelayMs", () => {
  it("polls again soon after the server started or queued a refresh", () => {
    expect(nextPollDelayMs("started")).toBe(REFRESH_FOLLOW_UP_MS);
    expect(nextPollDelayMs("queued")).toBe(REFRESH_FOLLOW_UP_MS);
  });

  it("keeps the usual interval otherwise", () => {
    for (const status of ["fresh", "disabled", "error", undefined] as const) {
      expect(nextPollDelayMs(status)).toBe(INSPECTIONS_POLL_INTERVAL_MS);
    }
  });
});
