import { serve } from "bun";
import index from "../index.html";
import { app } from "./app";

// Bun routes: more specific paths take priority over /*
// /api/* and /images/* are forwarded to Hono; everything else serves the React SPA.
const server = serve({
  routes: {
    "/api/*": req => app.fetch(req),
    "/images/*": req => app.fetch(req),
    "/robots.txt": () => new Response("User-agent: *\nDisallow: /\n", { headers: { "Content-Type": "text/plain" } }),
    "/ati-logo.png": () => new Response(Bun.file(`${import.meta.dir}/../../ati-logo.png`), { headers: { "Content-Type": "image/png" } }),
    "/brakewise-banner.png": () => new Response(Bun.file(`${import.meta.dir}/../brakewise-banner.png`)),
    // Solid black logo used only on the printed/PDF customer report
    "/brakewise-logo-pdf.png": () => new Response(Bun.file(`${import.meta.dir}/../brakewise-logo-pdf.png`), { headers: { "Content-Type": "image/png" } }),
    "/brake-rotor.png": () => new Response(Bun.file(`${import.meta.dir}/../brake-rotor.png`), { headers: { "Content-Type": "image/png" } }),
    "/*": index,
  },
  development: process.env.NODE_ENV !== "production" && { hmr: true, console: true },
});

console.log(`BrakeWise server running at ${server.url}`);
