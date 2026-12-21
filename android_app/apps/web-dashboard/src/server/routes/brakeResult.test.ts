import { beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { ReanalysisUnavailableError } from "../brakeReanalysis";
import type { BrakeResultResponse } from "../../shared/api";

const validateSessionAccess = mock(async (_shopId: string, _sessionId: string) => true);
const getWheelBrakeResult = mock(
  async (_sessionId: string, _wheel: string): Promise<BrakeResultResponse | null> => null,
);
// mock.module is shared by every test file in this process, so keep the
// module's other exports (another route test may import them).
const actualQueries = await import("../queries");
mock.module("../queries", () => ({
  ...actualQueries,
  getWheelBrakeResult,
  validateSessionAccess,
}));

const { default: route } = await import("./inspections");

const READINGS = {
  inner: { mm: 6.2, confidence: 0.8, modelScore: 6.2, classificationText: null, cutOff: null },
  outer: { mm: 3.1, confidence: 0.8, modelScore: 3.1, classificationText: null, cutOff: null },
  coordinates: { inner_pad: [666, 434] as [number, number] },
};

function get(wheel = "driver_front", shopId: string | null = "shop-1") {
  const query = shopId ? `?shop_id=${shopId}` : "";
  return route.request(`/inspections/session-1/wheels/${wheel}/brake-result${query}`);
}

describe("GET /inspections/:sessionId/wheels/:wheelLocation/brake-result", () => {
  beforeEach(() => {
    validateSessionAccess.mockClear();
    validateSessionAccess.mockImplementation(async () => true);
    getWheelBrakeResult.mockClear();
  });

  it("returns the original photo with re-analyzed readings", async () => {
    const body: BrakeResultResponse = {
      imageUrl: "https://signed.example/input.jpg",
      readings: READINGS,
      reanalyzed: true,
    };
    getWheelBrakeResult.mockImplementationOnce(async () => body);

    const res = await get();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(body);
    expect(getWheelBrakeResult).toHaveBeenCalledWith("session-1", "driver_front");
  });

  it("returns 200 with no readings when there is nothing to draw", async () => {
    getWheelBrakeResult.mockImplementationOnce(async () => ({
      imageUrl: "https://signed.example/input.jpg",
      readings: null,
      reanalyzed: false,
    }));

    const res = await get();

    expect(res.status).toBe(200);
    expect((await res.json()).readings).toBeNull();
  });

  it("returns 404 when the wheel has no photo", async () => {
    getWheelBrakeResult.mockImplementationOnce(async () => null);

    expect((await get()).status).toBe(404);
  });

  it("returns 503 with Retry-After when re-analysis can't run", async () => {
    spyOn(console, "warn").mockImplementation(() => {});
    getWheelBrakeResult.mockImplementationOnce(async () => {
      throw new ReanalysisUnavailableError("Re-analysis is busy");
    });

    const res = await get();

    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("30");
  });

  it("rejects other shops' sessions before analyzing anything", async () => {
    validateSessionAccess.mockImplementationOnce(async () => false);

    expect((await get()).status).toBe(403);
    expect(getWheelBrakeResult).not.toHaveBeenCalled();
  });

  it("rejects unknown wheels and a missing shop", async () => {
    expect((await get("spare_tire")).status).toBe(400);
    expect((await get("driver_front", null)).status).toBe(400);
    expect(getWheelBrakeResult).not.toHaveBeenCalled();
  });
});
