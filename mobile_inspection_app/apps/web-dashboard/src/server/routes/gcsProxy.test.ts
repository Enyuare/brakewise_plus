import { describe, expect, it } from "bun:test";
import route from "./gcsProxy";

function get(uri: string) {
  return route.request(`/gcs-image?uri=${encodeURIComponent(uri)}`);
}

describe("GET /gcs-image (local user credentials only)", () => {
  it("never serves the scoring service's annotated output or its metadata", async () => {
    expect((await get("gs://bucket/w/d/ABC/output/ABC-driver_front-1.jpg")).status).toBe(404);
    expect((await get("gs://bucket/w/d/ABC/output/ABC-driver_front-1-PASS.json")).status).toBe(404);
    expect((await get("gs://bucket/brake-results/v1/abc.json")).status).toBe(404);
    expect((await get("not-a-gcs-uri")).status).toBe(404);
  });
});
