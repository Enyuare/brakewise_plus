import type { NoteWithPhotos } from "../db/queries";

const mockClearNoteSyncError = jest.fn();
const mockCreateNotePhoto = jest.fn();
const mockDeleteNotePhotos = jest.fn();
const mockDeleteOrphanNotePhotos = jest.fn();
const mockGetPendingNotes = jest.fn();
const mockMarkNoteSynced = jest.fn();
const mockMarkNoteSyncFailed = jest.fn();
const mockSoftDeleteNote = jest.fn();
const mockMovedTo: string[] = [];
const mockDeletedUris: string[] = [];
let mockFileExists = true;

jest.mock("../db/queries", () => ({
  clearNoteSyncError: (...args: unknown[]) => mockClearNoteSyncError(...args),
  createNotePhoto: (...args: unknown[]) => mockCreateNotePhoto(...args),
  deleteNotePhotos: (...args: unknown[]) => mockDeleteNotePhotos(...args),
  deleteOrphanNotePhotos: () => mockDeleteOrphanNotePhotos(),
  getPendingNotes: () => mockGetPendingNotes(),
  markNoteSynced: (...args: unknown[]) => mockMarkNoteSynced(...args),
  markNoteSyncFailed: (...args: unknown[]) => mockMarkNoteSyncFailed(...args),
  softDeleteNote: (...args: unknown[]) => mockSoftDeleteNote(...args),
}));

jest.mock("react-native-device-info", () => ({
  getUniqueId: jest.fn().mockResolvedValue("device-1"),
}));

jest.mock("expo-crypto", () => ({
  randomUUID: () => "photo-new",
}));

jest.mock("expo-file-system", () => {
  class MockDirectory {
    uri = "file:///documents/notes";
    exists = true;
    create = jest.fn();
  }

  class MockFile extends Blob {
    uri: string;

    get exists() {
      return mockFileExists;
    }

    constructor(first: string | MockDirectory, second?: string) {
      super([], { type: "image/jpeg" });
      this.uri =
        typeof first === "string" ? first : `${first.uri}/${second ?? ""}`;
    }

    moveSync(destination: MockFile) {
      mockMovedTo.push(destination.uri);
    }

    delete() {
      mockDeletedUris.push(this.uri);
    }
  }

  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: { document: "file:///documents" },
  };
});

import {
  buildNoteFormData,
  cleanUpAbandonedNoteDrafts,
  deletePendingNote,
  getNoteSyncState,
  onNotesChange,
  persistNotePhoto,
  retryNoteUpload,
  syncPendingNotes,
} from "../services/notes";
import { APP_API_BASE_URL } from "../services/appConfig";

const mockFetch = jest.fn();
globalThis.fetch = mockFetch as unknown as typeof fetch;

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const pendingNote: NoteWithPhotos = {
  id: "note-1",
  sessionId: "session-1",
  body: "CV boot torn, driver side",
  createdAt: Date.UTC(2026, 10, 9, 15, 0, 0),
  updatedAt: Date.UTC(2026, 10, 9, 15, 0, 0),
  deletedAt: null,
  syncedAt: null,
  syncError: null,
  photos: [
    {
      id: "photo-1",
      noteId: "note-1",
      localUri: "file:///documents/notes/note-1_1.jpg",
      gcsUri: null,
      createdAt: 1,
      deletedAt: null,
    },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockMovedTo.length = 0;
  mockDeletedUris.length = 0;
  mockFileExists = true;
  mockDeleteNotePhotos.mockReturnValue([]);
  mockDeleteOrphanNotePhotos.mockReturnValue([]);
  mockGetPendingNotes.mockReturnValue([]);
});

describe("note photos", () => {
  it("moves the capture into notes/ and replaces the note's previous photo", () => {
    jest.spyOn(Date, "now").mockReturnValue(5000);
    mockDeleteNotePhotos.mockReturnValue([
      { ...pendingNote.photos[0], localUri: "file:///documents/notes/old.jpg" },
    ]);

    const photoId = persistNotePhoto("note-1", {
      uri: "file:///camera/capture.jpg",
      timestamp: 1,
    });

    expect(photoId).toBe("photo-new");
    expect(mockMovedTo).toEqual(["file:///documents/notes/photo-new.jpg"]);
    expect(mockDeleteNotePhotos).toHaveBeenCalledWith("note-1");
    expect(mockDeletedUris).toEqual(["file:///documents/notes/old.jpg"]);
    expect(mockCreateNotePhoto).toHaveBeenCalledWith({
      id: "photo-new",
      noteId: "note-1",
      localUri: "file:///documents/notes/photo-new.jpg",
      createdAt: 5000,
    });
    jest.mocked(Date.now).mockRestore();
  });

  it("deletes a pending note with its photo files and notifies listeners", () => {
    const listener = jest.fn();
    const unsubscribe = onNotesChange(listener);
    mockDeleteNotePhotos.mockReturnValue(pendingNote.photos);

    deletePendingNote("note-1");

    expect(mockSoftDeleteNote).toHaveBeenCalledWith("note-1");
    expect(mockDeletedUris).toEqual([pendingNote.photos[0].localUri]);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("removes files of abandoned drafts at startup", () => {
    mockDeleteOrphanNotePhotos.mockReturnValue(pendingNote.photos);

    cleanUpAbandonedNoteDrafts();

    expect(mockDeletedUris).toEqual([pendingNote.photos[0].localUri]);
  });
});

describe("getNoteSyncState", () => {
  it("reports pending, failed and synced", () => {
    expect(getNoteSyncState({ syncedAt: null, syncError: null })).toBe("pending");
    expect(getNoteSyncState({ syncedAt: null, syncError: "HTTP 503" })).toBe(
      "failed",
    );
    expect(getNoteSyncState({ syncedAt: 1, syncError: null })).toBe("synced");
  });
});

describe("buildNoteFormData", () => {
  it("sends note fields and one photo part named by photo id", () => {
    const append = jest.spyOn(FormData.prototype, "append");

    buildNoteFormData(pendingNote, "device-1");

    expect(append).toHaveBeenCalledWith("noteId", "note-1");
    expect(append).toHaveBeenCalledWith("sessionId", "session-1");
    expect(append).toHaveBeenCalledWith("deviceId", "device-1");
    expect(append).toHaveBeenCalledWith("createdAt", "2026-11-09T15:00:00.000Z");
    expect(append).toHaveBeenCalledWith("note", "CV boot torn, driver side");
    expect(append).toHaveBeenCalledWith(
      "photo",
      expect.objectContaining({ uri: pendingNote.photos[0].localUri }),
      "photo-1.jpg",
    );
    append.mockRestore();
  });

  it("omits the text part for a photo-only note", () => {
    const append = jest.spyOn(FormData.prototype, "append");

    buildNoteFormData({ ...pendingNote, body: null }, "device-1");

    expect(append.mock.calls.map(([key]) => key)).not.toContain("note");
    append.mockRestore();
  });
});

describe("syncPendingNotes", () => {
  const warn = jest.spyOn(console, "warn");

  beforeEach(() => {
    warn.mockImplementation(() => {});
    mockGetPendingNotes.mockReturnValue([pendingNote]);
  });

  it("posts the note to the dashboard server and stores the GCS URI", async () => {
    mockFetch.mockResolvedValue(
      jsonResponse(201, {
        noteId: "note-1",
        photos: [{ photoId: "photo-1", gcsUri: "gs://bucket/notes/x.jpg" }],
      }),
    );

    await syncPendingNotes();

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`${APP_API_BASE_URL}/api/mobile/notes`);
    expect(url.startsWith("https://")).toBe(true);
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
    expect(mockMarkNoteSynced).toHaveBeenCalledWith(
      "note-1",
      expect.any(Number),
      { "photo-1": "gs://bucket/notes/x.jpg" },
    );
    expect(mockMarkNoteSyncFailed).not.toHaveBeenCalled();
  });

  it("retries a server error", async () => {
    mockFetch
      .mockResolvedValueOnce(jsonResponse(503, {}))
      .mockResolvedValueOnce(jsonResponse(201, { noteId: "note-1", photos: [] }));

    await syncPendingNotes();

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockMarkNoteSynced).toHaveBeenCalledWith("note-1", expect.any(Number), {});
  });

  it("does not retry a client error and keeps the note pending", async () => {
    mockFetch.mockResolvedValue(jsonResponse(400, {}));

    await syncPendingNotes();

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockMarkNoteSynced).not.toHaveBeenCalled();
    expect(mockMarkNoteSyncFailed).toHaveBeenCalledWith(
      "note-1",
      "Note upload failed: HTTP 400",
    );
  });

  it("never logs the note text or file URI on failure", async () => {
    mockFetch.mockRejectedValue(
      new TypeError(`Network request failed ${pendingNote.photos[0].localUri}`),
    );

    await syncPendingNotes();

    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain(pendingNote.photos[0].localUri);
    expect(logged).not.toContain("CV boot");
    expect(mockMarkNoteSyncFailed).toHaveBeenCalledWith("note-1", "TypeError");
  });

  it("runs again when a retry arrives during a sync, so it is not dropped", async () => {
    let releaseFirstUpload: () => void = () => {};
    mockFetch
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseFirstUpload = () =>
              resolve(jsonResponse(201, { noteId: "note-1", photos: [] }));
          }),
      )
      .mockResolvedValue(jsonResponse(201, { noteId: "note-2", photos: [] }));

    const firstSync = syncPendingNotes();
    await new Promise<void>((resolve) => setImmediate(resolve));
    mockGetPendingNotes.mockReturnValue([{ ...pendingNote, id: "note-2" }]);
    const retry = retryNoteUpload("note-2");
    releaseFirstUpload();
    await Promise.all([firstSync, retry]);

    expect(mockClearNoteSyncError).toHaveBeenCalledWith("note-2");
    expect(mockMarkNoteSynced.mock.calls.map(([noteId]) => noteId)).toEqual([
      "note-1",
      "note-2",
    ]);
  });

  it("fails a note whose photo file is gone without sending it", async () => {
    mockFileExists = false;

    await syncPendingNotes();

    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockMarkNoteSyncFailed).toHaveBeenCalledWith(
      "note-1",
      "Photo file missing",
    );
  });
});
