import { mockDb } from "../jest.setup";
import {
  clearNoteSyncError,
  createNote,
  getNotesForSession,
  markNoteSynced,
} from "../db/queries";

describe("note queries", () => {
  beforeEach(() => jest.clearAllMocks());

  it("creates a note with updated_at equal to created_at", () => {
    createNote({ id: "note-1", sessionId: "session-1", body: null, createdAt: 10 });

    expect(mockDb.values).toHaveBeenCalledWith({
      id: "note-1",
      sessionId: "session-1",
      body: null,
      createdAt: 10,
      updatedAt: 10,
    });
  });

  it("attaches each note's photos", () => {
    mockDb.all
      .mockReturnValueOnce([{ id: "note-1" }, { id: "note-2" }])
      .mockReturnValueOnce([
        { id: "photo-1", noteId: "note-2" },
        { id: "photo-2", noteId: "note-2" },
      ]);

    const notes = getNotesForSession("session-1");

    expect(notes.map((note) => note.photos.map((photo) => photo.id))).toEqual([
      [],
      ["photo-1", "photo-2"],
    ]);
  });

  it("skips the photo query when there are no notes", () => {
    mockDb.all.mockReturnValueOnce([]);

    expect(getNotesForSession("session-1")).toEqual([]);
    expect(mockDb.all).toHaveBeenCalledTimes(1);
  });

  it("stores photo GCS URIs and clears the sync error when synced", () => {
    markNoteSynced("note-1", 99, { "photo-1": "gs://bucket/a.jpg" });

    expect(mockDb.set).toHaveBeenCalledWith({ gcsUri: "gs://bucket/a.jpg" });
    expect(mockDb.set).toHaveBeenCalledWith({ syncedAt: 99, syncError: null });
  });

  it("clears the sync error so a failed note is pending again", () => {
    clearNoteSyncError("note-1");

    expect(mockDb.set).toHaveBeenCalledWith(
      expect.objectContaining({ syncError: null }),
    );
  });
});
