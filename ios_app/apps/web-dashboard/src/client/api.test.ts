import { afterEach, describe, expect, it, mock } from "bun:test";
import { fetchBrakeResult } from "./api";

const realFetch = globalThis.fetch;

function stubFetch(...responses: Response[]) {
  const fetchMock = mock(async (_url: string) => responses.shift() ?? new Response(null, { status: 500 }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

const RESULT = { imageUrl: "https://signed.example/input.jpg", readings: null, reanalyzed: false };

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("fetchBrakeResult", () => {
  it("asks the server once per wheel for the page's lifetime", async () => {
    const fetchMock = stubFetch(Response.json(RESULT));

    const first = await fetchBrakeResult("session-a", "driver_front", "shop-1");
    const again = await fetchBrakeResult("session-a", "driver_front", "shop-1");

    expect(first).toEqual(RESULT);
    expect(again).toEqual(RESULT);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      "/api/inspections/session-a/wheels/driver_front/brake-result?shop_id=shop-1",
    );
  });

  it("asks again after a failure (Try again)", async () => {
    const fetchMock = stubFetch(new Response(null, { status: 503 }), Response.json(RESULT));

    await expect(fetchBrakeResult("session-b", "driver_front", "shop-1")).rejects.toThrow("503");
    expect(await fetchBrakeResult("session-b", "driver_front", "shop-1")).toEqual(RESULT);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns null when the wheel has no photo", async () => {
    stubFetch(new Response(null, { status: 404 }));

    expect(await fetchBrakeResult("session-c", "driver_front", "shop-1")).toBeNull();
  });
});
