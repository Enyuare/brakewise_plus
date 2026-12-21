import { beforeEach, describe, expect, it, mock } from "bun:test";

const getShopIdForDevice = mock(async (_deviceId: string): Promise<string | null> => "shop-1");
const uploadNotePhoto = mock(
  async (sessionId: string, noteId: string, photoId: string, _jpeg: Uint8Array) =>
    `gs://bucket/notes/${sessionId}/${noteId}/${photoId}.jpg`,
);
const upsertMobileNote = mock(async (_note: unknown) => {});

// mock.module is shared by every test file in this process, so keep the
// module's other exports (another route test may import them).
const actualQueries = await import("../queries");
mock.module("../queries", () => ({
  ...actualQueries,
  getShopIdForDevice,
  uploadNotePhoto,
  upsertMobileNote,
}));

const { default: route } = await import("./mobileNotes");

const NOTE_ID = "11111111-1111-4111-8111-111111111111";
const SESSION_ID = "22222222-2222-4222-8222-222222222222";
const PHOTO_ID = "33333333-3333-4333-8333-333333333333";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);

function noteForm(overrides: Record<string, string | null> = {}, photos = [jpegFile()]) {
  const form = new FormData();
  const fields: Record<string, string | null> = {
    noteId: NOTE_ID,
    sessionId: SESSION_ID,
    deviceId: "device-1",
    createdAt: "2026-11-09T15:00:00.000Z",
    note: "  CV boot torn  ",
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== null) form.append(key, value);
  }
  for (const photo of photos) form.append("photo", photo);
  return form;
}

function jpegFile(name = `${PHOTO_ID}.jpg`, bytes: Uint8Array<ArrayBuffer> = JPEG) {
  return new File([bytes], name, { type: "image/jpeg" });
}

function post(form: FormData) {
  return route.request("/mobile/notes", { method: "POST", body: form });
}

describe("POST /mobile/notes", () => {
  beforeEach(() => {
    getShopIdForDevice.mockClear();
    getShopIdForDevice.mockImplementation(async () => "shop-1");
    uploadNotePhoto.mockClear();
    upsertMobileNote.mockClear();
  });

  it("stores the photo and the note, keyed by the device's ids", async () => {
    const res = await post(noteForm());

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      noteId: NOTE_ID,
      photos: [{ photoId: PHOTO_ID, gcsUri: `gs://bucket/notes/${SESSION_ID}/${NOTE_ID}/${PHOTO_ID}.jpg` }],
    });
    expect(uploadNotePhoto.mock.calls[0]?.slice(0, 3)).toEqual([SESSION_ID, NOTE_ID, PHOTO_ID]);
    expect(upsertMobileNote).toHaveBeenCalledWith({
      noteId: NOTE_ID,
      sessionId: SESSION_ID,
      deviceId: "device-1",
      note: "CV boot torn",
      createdAtMs: Date.parse("2026-11-09T15:00:00.000Z"),
      photoUris: [`gs://bucket/notes/${SESSION_ID}/${NOTE_ID}/${PHOTO_ID}.jpg`],
    });
  });

  it("accepts a photo-only note", async () => {
    const res = await post(noteForm({ note: null }));

    expect(res.status).toBe(201);
    expect(upsertMobileNote.mock.calls[0]?.[0]).toMatchObject({ note: null });
  });

  it("accepts a text-only note", async () => {
    const res = await post(noteForm({}, []));

    expect(res.status).toBe(201);
    expect(uploadNotePhoto).not.toHaveBeenCalled();
    expect(upsertMobileNote.mock.calls[0]?.[0]).toMatchObject({ photoUris: [] });
  });

  it("rejects an unknown device without storing anything", async () => {
    getShopIdForDevice.mockImplementation(async () => null);

    const res = await post(noteForm());

    expect(res.status).toBe(403);
    expect(uploadNotePhoto).not.toHaveBeenCalled();
    expect(upsertMobileNote).not.toHaveBeenCalled();
  });

  it.each([
    ["an empty note", noteForm({ note: null }, [])],
    ["a non-UUID note id", noteForm({ noteId: "abc" })],
    ["a missing createdAt", noteForm({ createdAt: null })],
    ["a non-JPEG photo", noteForm({}, [jpegFile(`${PHOTO_ID}.jpg`, new Uint8Array([0x89, 0x50, 0x4e, 0x47]))])],
    ["a photo not named by its id", noteForm({}, [jpegFile("photo.jpg")])],
    ["more than one photo", noteForm({}, [jpegFile(), jpegFile()])],
    ["text over 4000 characters", noteForm({ note: "x".repeat(4_001) })],
  ])("rejects %s", async (_label, form) => {
    const res = await post(form);

    expect(res.status).toBe(400);
    expect(upsertMobileNote).not.toHaveBeenCalled();
  });
});
