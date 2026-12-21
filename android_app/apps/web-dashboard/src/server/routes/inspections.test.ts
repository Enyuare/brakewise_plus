import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { InspectionsResponse, RefreshStatus } from "../../shared/api";
import type { InspectionQueryParams } from "../queries";

const queryInspections = mock(async (_params: InspectionQueryParams) => ({ inspections: [], truncated: false }));
const requestDataformRefresh = mock(async (): Promise<RefreshStatus> => "started");
// mock.module is shared by every test file in this process, so keep the
// module's other exports (another route test may import them).
const actualQueries = await import("../queries");
mock.module("../queries", () => ({
  ...actualQueries,
  queryInspections,
  requestDataformRefresh,
}));

const { default: route } = await import("./inspections");

describe("GET /inspections", () => {
  beforeEach(() => {
    queryInspections.mockClear();
    requestDataformRefresh.mockClear();
    requestDataformRefresh.mockImplementation(async () => "started");
  });

  it("returns the inspections and what it did to refresh them", async () => {
    const res = await route.request("/inspections?shop_id=shop-1&startMs=1&endMs=2");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ inspections: [], truncated: false, refresh: "started" } satisfies InspectionsResponse);
    expect(queryInspections).toHaveBeenCalledWith({ shopId: "shop-1", searchTerm: null, startMs: 1, endMs: 2 });
    expect(requestDataformRefresh).toHaveBeenCalledTimes(1);
  });

  it("still returns the inspections when the refresh fails", async () => {
    requestDataformRefresh.mockImplementation(async () => "error");

    const res = await route.request("/inspections?shop_id=shop-1");

    expect(res.status).toBe(200);
    expect(((await res.json()) as InspectionsResponse).refresh).toBe("error");
  });

  it("does not refresh without a shop", async () => {
    const res = await route.request("/inspections");

    expect(res.status).toBe(400);
    expect(requestDataformRefresh).not.toHaveBeenCalled();
  });
});
