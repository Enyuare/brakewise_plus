import { Hono } from "hono";
import {
  getExistingReview,
  getInspectionNotes,
  getSessionPadMeasurements,
  getWheelBrakeResult,
  insertInspectionNote,
  insertReview,
  queryInspection,
  queryInspections,
  requestDataformRefresh,
  updateInspectionNote,
  upsertSessionPadMeasurements,
  validateSessionAccess,
  validateShopAccess,
} from "../queries";
import type {
  BrakeResultResponse,
  InspectionNoteResponse,
  InspectionNotesResponse,
  InspectionResponse,
  InspectionsResponse,
  SessionPadMeasurementsResponse,
} from "../../shared/api";
import {
  SESSION_PAD_MEASUREMENT_KEYS,
  type SessionPadMeasurements,
} from "../../shared/models";
import { WHEEL_LOCATIONS } from "../../shared/domain";
import { ReanalysisUnavailableError } from "../brakeReanalysis";

const route = new Hono();
const MAX_NOTE_LENGTH = 4_000;

function parseNote(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const note = value.trim();
  return note && note.length <= MAX_NOTE_LENGTH ? note : null;
}

function parsePadMeasurements(value: unknown): SessionPadMeasurements | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const measurements = {} as SessionPadMeasurements;

  for (const key of SESSION_PAD_MEASUREMENT_KEYS) {
    const measurement = source[key];
    if (measurement !== null && (
      typeof measurement !== "number" ||
      !Number.isFinite(measurement) ||
      measurement < 0
    )) return null;
    measurements[key] = measurement;
  }
  return measurements;
}

route.get("/inspections", async (c) => {
  const shopId = c.req.query("shop_id");
  if (!shopId) return c.text("Missing shop_id", 400);

  const searchTerm = c.req.query("sessionId") ?? null;
  const startMs = Number(c.req.query("startMs")) || 0;
  const endMs = Number(c.req.query("endMs")) || 0;

  // The refresh check runs alongside the (slower) BigQuery query, so it adds
  // no wait; the rows returned are the current ones, and the client polls
  // again soon after `started` or `queued`.
  const [{ inspections, truncated }, refresh] = await Promise.all([
    queryInspections({ shopId, searchTerm, startMs, endMs }),
    requestDataformRefresh(),
  ]);
  return c.json({ inspections, truncated, refresh } satisfies InspectionsResponse);
});

route.get("/inspections/:sessionId", async (c) => {
  const shopId = c.req.query("shop_id");
  if (!shopId) return c.text("Missing shop_id", 400);

  const inspection = await queryInspection(shopId, c.req.param("sessionId"));
  if (!inspection) return c.text("Inspection not found", 404);
  return c.json({ inspection } satisfies InspectionResponse);
});

route.get("/inspections/:sessionId/notes", async (c) => {
  const sessionId = c.req.param("sessionId");
  const shopId = c.req.query("shop_id");
  if (!shopId) return c.text("Missing shop_id", 400);
  if (!await validateSessionAccess(shopId, sessionId)) return c.text("Forbidden", 403);

  const notes = await getInspectionNotes(sessionId);
  return c.json({ notes } satisfies InspectionNotesResponse);
});

route.post("/inspections/:sessionId/notes", async (c) => {
  const sessionId = c.req.param("sessionId");
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.text("Invalid JSON", 400); }
  if (!body || typeof body !== "object") return c.text("Invalid body", 400);

  const { shopId, note: noteValue } = body as Record<string, unknown>;
  if (typeof shopId !== "string" || !shopId) return c.text("Missing or invalid shopId", 400);
  const note = parseNote(noteValue);
  if (!note) return c.text(`Note must be between 1 and ${MAX_NOTE_LENGTH} characters`, 400);
  if (!await validateSessionAccess(shopId, sessionId)) return c.text("Forbidden", 403);

  const created = await insertInspectionNote(sessionId, crypto.randomUUID(), note);
  return c.json({ note: created } satisfies InspectionNoteResponse, 201);
});

route.patch("/inspections/:sessionId/notes/:noteId", async (c) => {
  const sessionId = c.req.param("sessionId");
  const noteId = c.req.param("noteId");
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.text("Invalid JSON", 400); }
  if (!body || typeof body !== "object") return c.text("Invalid body", 400);

  const { shopId, note: noteValue } = body as Record<string, unknown>;
  if (typeof shopId !== "string" || !shopId) return c.text("Missing or invalid shopId", 400);
  const note = parseNote(noteValue);
  if (!note) return c.text(`Note must be between 1 and ${MAX_NOTE_LENGTH} characters`, 400);
  if (!await validateSessionAccess(shopId, sessionId)) return c.text("Forbidden", 403);

  const updated = await updateInspectionNote(sessionId, noteId, note);
  if (!updated) return c.text("Note not found", 404);
  return c.json({ note: updated } satisfies InspectionNoteResponse);
});

route.get("/inspections/:sessionId/pad-measurements", async (c) => {
  const sessionId = c.req.param("sessionId");
  const shopId = c.req.query("shop_id");
  if (!shopId) return c.text("Missing shop_id", 400);
  if (!await validateSessionAccess(shopId, sessionId)) return c.text("Forbidden", 403);

  const measurements = await getSessionPadMeasurements(sessionId);
  return c.json({ measurements } satisfies SessionPadMeasurementsResponse);
});

// Opening a wheel's details. Older photos are re-analyzed on demand here
// (slow the first time, cached afterwards).
route.get("/inspections/:sessionId/wheels/:wheelLocation/brake-result", async (c) => {
  const sessionId = c.req.param("sessionId");
  const wheelLocation = c.req.param("wheelLocation");
  const shopId = c.req.query("shop_id");
  if (!shopId) return c.text("Missing shop_id", 400);
  if (!(WHEEL_LOCATIONS as readonly string[]).includes(wheelLocation)) {
    return c.text("Unknown wheel location", 400);
  }
  if (!await validateSessionAccess(shopId, sessionId)) return c.text("Forbidden", 403);

  try {
    const result = await getWheelBrakeResult(sessionId, wheelLocation);
    if (!result) return c.text("No photo for this wheel", 404);
    return c.json(result satisfies BrakeResultResponse);
  } catch (error) {
    if (!(error instanceof ReanalysisUnavailableError)) throw error;
    console.warn("[brake-result] Re-analysis unavailable:", error.message);
    c.header("Retry-After", "30");
    return c.text("The photo can't be analyzed right now", 503);
  }
});

route.put("/inspections/:sessionId/pad-measurements", async (c) => {
  const sessionId = c.req.param("sessionId");
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.text("Invalid JSON", 400); }
  if (!body || typeof body !== "object") return c.text("Invalid body", 400);

  const { shopId, measurements: measurementValue } = body as Record<string, unknown>;
  if (typeof shopId !== "string" || !shopId) return c.text("Missing or invalid shopId", 400);
  const measurements = parsePadMeasurements(measurementValue);
  if (!measurements) return c.text("Measurements must be non-negative numbers or null", 400);
  if (!await validateSessionAccess(shopId, sessionId)) return c.text("Forbidden", 403);

  await upsertSessionPadMeasurements(sessionId, measurements);
  // Return what the editors should show: the saved values, filled in from mobile
  const saved = await getSessionPadMeasurements(sessionId);
  return c.json({ measurements: saved } satisfies SessionPadMeasurementsResponse);
});

route.post("/log-review", async (c) => {
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.text("Invalid JSON", 400); }
  if (!body || typeof body !== "object") return c.text("Invalid body", 400);
  const { sessionId, sessionCreatedAtMs, shopId } = body as Record<string, unknown>;
  if (typeof shopId !== "string" || !shopId) return c.text("Missing or invalid shopId", 400);
  if (typeof sessionId !== "string" || !sessionId) return c.text("Missing or invalid sessionId", 400);
  if (typeof sessionCreatedAtMs !== "number") return c.text("Missing or invalid sessionCreatedAtMs", 400);

  if (!await validateShopAccess(shopId)) return c.text("Forbidden", 403);

  const existingMs = await getExistingReview(sessionId);
  if (existingMs != null) {
    return c.json({ reviewedAt: new Date(Number(existingMs)).toISOString() });
  }

  const now = new Date();
  await insertReview(sessionId, sessionCreatedAtMs);
  return c.json({ reviewedAt: now.toISOString() });
});

export default route;
