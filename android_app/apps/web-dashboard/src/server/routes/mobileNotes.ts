import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getShopIdForDevice, uploadNotePhoto, upsertMobileNote } from "../queries";
import type { MobileNoteResponse } from "../../shared/api";

// Inspection notes written by techs in the mobile app: text and/or photos of
// anything that needs attention, stored unscored. Same trust model as
// /customer-config: the caller is identified only by a registered device id.

const MAX_NOTE_LENGTH = 4_000;
/** Photos per note accepted for now; the storage format allows more. */
const MAX_PHOTOS_PER_NOTE = 1;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_PHOTOS_PER_NOTE * MAX_PHOTO_BYTES + 64 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

// Rejection reasons are fixed strings (never request values), so they are
// safe to log and make a device's failed uploads diagnosable.
function reject(c: Context, message: string, status: 400 | 403 | 413) {
  console.warn(`[mobile-notes] ${status} ${message}`);
  return c.text(message, status);
}

const route = new Hono();

route.post(
  "/mobile/notes",
  bodyLimit({ maxSize: MAX_REQUEST_BYTES, onError: c => reject(c, "Request too large", 413) }),
  async c => {
    let body: Record<string, string | File | (string | File)[]>;
    try {
      body = await c.req.parseBody({ all: true });
    } catch {
      return reject(c, "Expected multipart/form-data", 400);
    }

    const noteId = asString(body.noteId);
    const sessionId = asString(body.sessionId);
    const deviceId = asString(body.deviceId);
    const createdAtMs = Date.parse(asString(body.createdAt) ?? "");
    if (!noteId || !UUID_PATTERN.test(noteId)) return reject(c, "Missing or invalid noteId", 400);
    if (!sessionId || !UUID_PATTERN.test(sessionId)) return reject(c, "Missing or invalid sessionId", 400);
    if (!deviceId) return reject(c, "Missing deviceId", 400);
    if (!Number.isFinite(createdAtMs)) return reject(c, "Missing or invalid createdAt", 400);

    const rawNote = body.note;
    if (rawNote !== undefined && typeof rawNote !== "string") return reject(c, "Invalid note", 400);
    const note = rawNote?.trim() || null;
    if (note && note.length > MAX_NOTE_LENGTH) {
      return reject(c, `Note must be at most ${MAX_NOTE_LENGTH} characters`, 400);
    }

    const photoParts = body.photo === undefined ? [] : [body.photo].flat();
    if (photoParts.length > MAX_PHOTOS_PER_NOTE) {
      return reject(c, `At most ${MAX_PHOTOS_PER_NOTE} photo per note`, 400);
    }
    if (!note && photoParts.length === 0) return reject(c, "A note needs text or a photo", 400);

    const photos: { photoId: string; bytes: Uint8Array }[] = [];
    for (const part of photoParts) {
      if (typeof part === "string") return reject(c, "photo must be a file", 400);
      const photoId = part.name.replace(/\.jpe?g$/i, "");
      if (!UUID_PATTERN.test(photoId)) return reject(c, "Photo file name must be <photoId>.jpg", 400);
      if (part.size > MAX_PHOTO_BYTES) return reject(c, "Photo too large", 413);
      const bytes = new Uint8Array(await part.arrayBuffer());
      if (!isJpeg(bytes)) return reject(c, "Photo must be a JPEG", 400);
      photos.push({ photoId, bytes });
    }

    // The session may not have reached dataform_intermediate.inspections yet
    // (the pipeline lags /metadata), so only the device is checked here.
    if (!await getShopIdForDevice(deviceId)) return reject(c, "Forbidden", 403);

    const stored = await Promise.all(
      photos.map(async ({ photoId, bytes }) => ({
        photoId,
        gcsUri: await uploadNotePhoto(sessionId, noteId, photoId, bytes),
      })),
    );
    await upsertMobileNote({
      noteId,
      sessionId,
      deviceId,
      note,
      createdAtMs,
      photoUris: stored.map(photo => photo.gcsUri),
    });

    return c.json({ noteId, photos: stored } satisfies MobileNoteResponse, 201);
  },
);

export default route;
