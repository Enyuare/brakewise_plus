import { Hono } from "hono";
import access from "./routes/access";
import customerConfig from "./routes/customerConfig";
import inspections from "./routes/inspections";
import gcsProxy from "./routes/gcsProxy";
import mobileNotes from "./routes/mobileNotes";

export const app = new Hono();

app.route("/api", access);
app.route("/api", customerConfig);
app.route("/api", inspections);
app.route("/api", mobileNotes);
// Local user ADC only: the proxy serves nothing when the credentials can sign
// URLs (service account, i.e. Cloud Run). See routes/gcsProxy.ts.
app.route("/api", gcsProxy);

// Local vehicle inspection images: /images/:vehicle/:filename
app.get("/images/:vehicle/:filename", async (c) => {
  const vehicle = c.req.param("vehicle");
  const filename = c.req.param("filename");
  if (!/^\d+$/.test(vehicle) || !/^[\w\-]+\.jpe?g$/i.test(filename)) {
    return c.text("Not found", 404);
  }
  const file = Bun.file(`${import.meta.dir}/../../${vehicle}/${filename}`);
  if (await file.exists()) return new Response(file);
  return c.text("Not found", 404);
});
