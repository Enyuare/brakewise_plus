import { Hono } from "hono";
import { Storage } from "@google-cloud/storage";
import { signingAvailable } from "../queries";

const storage = new Storage({ projectId: "ati-inspections" });
const route = new Hono();

// Original photos (<dir>/input/<name>.jpg) and note photos
// (notes/<session>/<note>/<photo>.jpg) only: never the scoring service's
// annotated output or its metadata.
const SERVABLE_OBJECT = /^gs:\/\/([^/]+)\/((?:.+\/input\/[^/]+|notes\/[^/]+\/[^/]+\/[^/]+)\.jpe?g)$/i;

// Local fallback: proxy GCS photos through the server when the credentials
// can't sign URLs (user ADC), which is exactly when queries.ts hands out these
// URLs. With service-account credentials (Cloud Run) it serves nothing.
route.get("/gcs-image", async (c) => {
  const uri = c.req.query("uri") ?? "";
  const match = uri.match(SERVABLE_OBJECT);
  if (!match || await signingAvailable()) return c.text("Not found", 404);

  const [contents] = await storage.bucket(match[1]!).file(match[2]!).download();
  return new Response(new Uint8Array(contents), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "max-age=86400" },
  });
});

export default route;
