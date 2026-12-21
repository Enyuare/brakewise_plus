import { act, fireEvent, render } from "@testing-library/react-native";

import { NotesSection } from "../components/NotesSection";
import type { NoteWithPhotos } from "../db/queries";

const mockRouterPush = jest.fn();
const mockGetNotesForSession = jest.fn();
let mockNotesListener: (() => void) | undefined;

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockRouterPush }),
  useFocusEffect: (callback: () => void) => {
    jest.requireActual<typeof import("react")>("react").useEffect(callback, [callback]);
  },
}));

jest.mock("expo-image", () => ({ Image: "Image" }));
jest.mock("@expo/vector-icons/Ionicons", () => () => null);

jest.mock("../db/queries", () => ({
  getNotesForSession: (...args: unknown[]) => mockGetNotesForSession(...args),
}));

jest.mock("../services/notes", () => ({
  ...jest.requireActual<typeof import("../services/notes")>("../services/notes"),
  onNotesChange: (listener: () => void) => {
    mockNotesListener = listener;
    return () => {
      mockNotesListener = undefined;
    };
  },
}));

jest.mock("react-native-device-info", () => ({
  getUniqueId: jest.fn().mockResolvedValue("device-1"),
}));

function makeNote(overrides: Partial<NoteWithPhotos>): NoteWithPhotos {
  return {
    id: "note-1",
    sessionId: "session-1",
    body: "Leaking shock, rear left",
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
    syncedAt: null,
    syncError: null,
    photos: [],
    ...overrides,
  };
}

function makePhoto(id: string, noteId: string) {
  return {
    id,
    noteId,
    localUri: `file:///notes/${id}.jpg`,
    gcsUri: null,
    createdAt: 1,
    deletedAt: null,
  };
}

describe("NotesSection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetNotesForSession.mockReturnValue([]);
  });

  it("invites a first note when there are none", () => {
    const { getByText } = render(
      <NotesSection sessionId="session-1" isLargeLayout={false} />,
    );

    expect(getByText("No notes yet")).toBeTruthy();
    expect(getByText("Add a note")).toBeTruthy();
  });

  it("opens the notes feed for this inspection", () => {
    const { getByLabelText } = render(
      <NotesSection sessionId="session-1" isLargeLayout={false} />,
    );

    fireEvent.press(getByLabelText("Notes, add a note"));

    expect(mockRouterPush).toHaveBeenCalledWith({
      pathname: "/notes/[sessionId]",
      params: { sessionId: "session-1" },
    });
  });

  it("summarizes the count and the latest note, newest first", () => {
    mockGetNotesForSession.mockReturnValue([
      makeNote({ id: "note-2", body: "Newest note", createdAt: 2 }),
      makeNote({ id: "note-1", body: "Older note" }),
    ]);
    const { getByText, queryByText, getByLabelText } = render(
      <NotesSection sessionId="session-1" isLargeLayout={false} />,
    );

    expect(getByText("2 notes")).toBeTruthy();
    expect(getByText("Newest note")).toBeTruthy();
    expect(queryByText("Older note")).toBeNull();
    expect(getByLabelText("Notes, 2 notes")).toBeTruthy();
  });

  it("calls a note with only a photo a photo note", () => {
    mockGetNotesForSession.mockReturnValue([
      makeNote({ body: null, photos: [makePhoto("photo-1", "note-1")] }),
    ]);
    const { getByText } = render(
      <NotesSection sessionId="session-1" isLargeLayout={false} />,
    );

    expect(getByText("1 note")).toBeTruthy();
    expect(getByText("Photo note")).toBeTruthy();
  });

  it("previews at most the two newest photos", () => {
    mockGetNotesForSession.mockReturnValue([
      makeNote({ id: "note-3", photos: [makePhoto("photo-3", "note-3")] }),
      makeNote({ id: "note-2", photos: [makePhoto("photo-2", "note-2")] }),
      makeNote({ id: "note-1", photos: [makePhoto("photo-1", "note-1")] }),
    ]);
    const { UNSAFE_getAllByType } = render(
      <NotesSection sessionId="session-1" isLargeLayout={false} />,
    );

    const uris = UNSAFE_getAllByType("Image" as never).map(
      (image) => (image.props as { source: { uri: string } }).source.uri,
    );
    expect(uris).toEqual(["file:///notes/photo-3.jpg", "file:///notes/photo-2.jpg"]);
  });

  it("flags failed uploads", () => {
    mockGetNotesForSession.mockReturnValue([
      makeNote({ id: "note-2", syncError: "HTTP 500" }),
      makeNote({ id: "note-1", syncError: "HTTP 500" }),
    ]);
    const { getByText } = render(
      <NotesSection sessionId="session-1" isLargeLayout={false} />,
    );

    expect(getByText(/2 uploads failed/)).toBeTruthy();
  });

  it("reloads when notes change, e.g. after a sync", () => {
    const { getByText } = render(
      <NotesSection sessionId="session-1" isLargeLayout={false} />,
    );
    mockGetNotesForSession.mockReturnValue([makeNote({})]);

    act(() => mockNotesListener?.());

    expect(getByText("1 note")).toBeTruthy();
  });
});
