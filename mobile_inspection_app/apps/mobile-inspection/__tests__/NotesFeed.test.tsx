import {
  Alert,
  Keyboard,
  StyleSheet,
  View,
  type KeyboardEvent,
} from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";

import NotesFeedScreen from "../app/notes/[sessionId]";
import type { NoteWithPhotos } from "../db/queries";

const mockRouterPush = jest.fn();
const mockCreateNote = jest.fn();
const mockGetNotePhotos = jest.fn();
const mockGetNotesForSession = jest.fn();
const mockDiscardNoteDraft = jest.fn();
const mockDeletePendingNote = jest.fn();
const mockEmitNotesChange = jest.fn();
const mockRetryNoteUpload = jest.fn();
const mockSyncPendingNotes = jest.fn();
let mockUuidCount = 0;
let mockNotesListener: (() => void) | undefined;

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockRouterPush }),
  useLocalSearchParams: () => ({ sessionId: "session-1" }),
  useFocusEffect: (callback: () => void) => {
    jest.requireActual<typeof import("react")>("react").useEffect(callback, [callback]);
  },
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: "Image" }));
jest.mock("@expo/vector-icons/Ionicons", () => () => null);
jest.mock("expo-crypto", () => ({
  randomUUID: () => `draft-${++mockUuidCount}`,
}));
jest.mock("../components/PhotoViewer", () => ({
  PhotoViewer: () => {
    const { Text } = jest.requireActual<typeof import("react-native")>(
      "react-native",
    );
    return <Text>photo viewer</Text>;
  },
}));

jest.mock("../db/queries", () => ({
  createNote: (...args: unknown[]) => mockCreateNote(...args),
  getNotePhotos: (...args: unknown[]) => mockGetNotePhotos(...args),
  getNotesForSession: (...args: unknown[]) => mockGetNotesForSession(...args),
}));

jest.mock("../services/notes", () => ({
  getNoteSyncState: jest.requireActual<typeof import("../services/notes")>(
    "../services/notes",
  ).getNoteSyncState,
  deletePendingNote: (...args: unknown[]) => mockDeletePendingNote(...args),
  discardNoteDraft: (...args: unknown[]) => mockDiscardNoteDraft(...args),
  emitNotesChange: () => mockEmitNotesChange(),
  retryNoteUpload: (...args: unknown[]) => mockRetryNoteUpload(...args),
  syncPendingNotes: () => mockSyncPendingNotes(),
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

const DRAFT_PHOTO = {
  id: "photo-1",
  noteId: "draft-1",
  localUri: "file:///notes/photo-1.jpg",
  gcsUri: null,
  createdAt: 1,
  deletedAt: null,
};

describe("NotesFeedScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUuidCount = 0;
    mockGetNotesForSession.mockReturnValue([]);
    mockGetNotePhotos.mockReturnValue([]);
    mockSyncPendingNotes.mockResolvedValue(undefined);
    mockRetryNoteUpload.mockResolvedValue(undefined);
  });

  it("shows an empty state with the composer", () => {
    const { getByText, getByLabelText } = render(<NotesFeedScreen />);

    expect(getByText("No notes yet. Add one below.")).toBeTruthy();
    expect(getByLabelText("Note text")).toBeTruthy();
    expect(getByLabelText("Add photo")).toBeTruthy();
  });

  it("lists notes oldest first, so the newest sits by the composer", () => {
    // getNotesForSession returns newest first
    mockGetNotesForSession.mockReturnValue([
      makeNote({ id: "note-2", body: "Newer", createdAt: 2 }),
      makeNote({ id: "note-1", body: "Older" }),
    ]);
    const { getAllByTestId } = render(<NotesFeedScreen />);

    expect(getAllByTestId(/^note-/).map((node) => node.props.testID)).toEqual([
      "note-note-1",
      "note-note-2",
    ]);
  });

  it("shows each note's upload state", () => {
    mockGetNotesForSession.mockReturnValue([
      makeNote({ id: "note-3", syncedAt: 5 }),
      makeNote({ id: "note-2", syncError: "HTTP 500" }),
      makeNote({ id: "note-1" }),
    ]);
    const { getByText } = render(<NotesFeedScreen />);

    expect(getByText("Uploaded")).toBeTruthy();
    expect(getByText("Upload failed")).toBeTruthy();
    expect(getByText("Pending upload")).toBeTruthy();
  });

  it("cannot add an empty note", () => {
    const { getByLabelText } = render(<NotesFeedScreen />);

    fireEvent.press(getByLabelText("Add note"));

    expect(mockCreateNote).not.toHaveBeenCalled();
  });

  it("adds trimmed text, syncs, and starts a new draft", () => {
    jest.spyOn(Date, "now").mockReturnValue(1234);
    const { getByLabelText, unmount } = render(<NotesFeedScreen />);

    fireEvent.changeText(getByLabelText("Note text"), "  Cracked rotor shield  ");
    fireEvent.press(getByLabelText("Add note"));

    expect(mockCreateNote).toHaveBeenCalledWith({
      id: "draft-1",
      sessionId: "session-1",
      body: "Cracked rotor shield",
      createdAt: 1234,
    });
    expect(mockEmitNotesChange).toHaveBeenCalled();
    expect(mockSyncPendingNotes).toHaveBeenCalled();
    expect(getByLabelText("Note text").props.value).toBe("");

    // Leaving drops only the new, empty draft, never the saved note's photo
    unmount();
    expect(mockDiscardNoteDraft).not.toHaveBeenCalledWith("draft-1");
    expect(mockDiscardNoteDraft).toHaveBeenCalledWith("draft-2");
    jest.mocked(Date.now).mockRestore();
  });

  it("opens the capture screen in note mode for the draft", () => {
    const { getByLabelText } = render(<NotesFeedScreen />);

    fireEvent.press(getByLabelText("Add photo"));

    expect(mockRouterPush).toHaveBeenCalledWith({
      pathname: "/capture",
      params: { sessionId: "session-1", noteId: "draft-1", purpose: "note" },
    });
  });

  it("adds a photo-only note", () => {
    mockGetNotePhotos.mockReturnValue([DRAFT_PHOTO]);
    const { getByLabelText } = render(<NotesFeedScreen />);

    expect(getByLabelText("Retake photo")).toBeTruthy();
    fireEvent.press(getByLabelText("Add note"));

    expect(mockCreateNote).toHaveBeenCalledWith(
      expect.objectContaining({ id: "draft-1", body: null }),
    );
  });

  it("removes the draft photo", () => {
    mockGetNotePhotos.mockReturnValue([DRAFT_PHOTO]);
    const { getByLabelText, queryByLabelText } = render(<NotesFeedScreen />);

    fireEvent.press(getByLabelText("Remove photo"));

    expect(mockDiscardNoteDraft).toHaveBeenCalledWith("draft-1");
    expect(queryByLabelText("Remove photo")).toBeNull();
  });

  it("drops the draft photo when leaving without adding", () => {
    mockGetNotePhotos.mockReturnValue([DRAFT_PHOTO]);
    const { unmount } = render(<NotesFeedScreen />);

    unmount();

    expect(mockDiscardNoteDraft).toHaveBeenCalledWith("draft-1");
    expect(mockCreateNote).not.toHaveBeenCalled();
  });

  it("opens a note's photo full screen", () => {
    mockGetNotesForSession.mockReturnValue([
      makeNote({ photos: [{ ...DRAFT_PHOTO, noteId: "note-1" }] }),
    ]);
    const { getByLabelText, queryByText } = render(<NotesFeedScreen />);
    expect(queryByText("photo viewer")).toBeNull();

    fireEvent.press(getByLabelText("View photo full screen"));

    expect(queryByText("photo viewer")).toBeTruthy();
  });

  it("retries a failed upload only when the tech asks", () => {
    mockGetNotesForSession.mockReturnValue([makeNote({ syncError: "HTTP 500" })]);
    const { getByLabelText } = render(<NotesFeedScreen />);
    expect(mockRetryNoteUpload).not.toHaveBeenCalled();

    fireEvent.press(getByLabelText("Retry upload"));

    expect(mockRetryNoteUpload).toHaveBeenCalledWith("note-1");
  });

  it("deletes an unsynced note after confirmation; synced notes can't be deleted", () => {
    const alertSpy = jest.spyOn(Alert, "alert");
    mockGetNotesForSession.mockReturnValue([makeNote({})]);
    const { getByLabelText, rerender, queryByLabelText } = render(<NotesFeedScreen />);

    fireEvent.press(getByLabelText("Delete note"));
    const buttons = alertSpy.mock.calls[0]?.[2] ?? [];
    buttons.find((button) => button.text === "Delete")?.onPress?.();
    expect(mockDeletePendingNote).toHaveBeenCalledWith("note-1");

    mockGetNotesForSession.mockReturnValue([makeNote({ syncedAt: 5 })]);
    act(() => mockNotesListener?.());
    rerender(<NotesFeedScreen />);
    expect(queryByLabelText("Delete note")).toBeNull();
    alertSpy.mockRestore();
  });

  describe("keyboard", () => {
    const listeners: Record<string, (event: KeyboardEvent) => void> = {};

    beforeEach(() => {
      jest
        .spyOn(Keyboard, "addListener")
        .mockImplementation((event, listener) => {
          listeners[event] = listener as (event: KeyboardEvent) => void;
          return { remove: jest.fn() } as never;
        });
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("lifts the composer above the keyboard, and drops it when it closes", () => {
      const { UNSAFE_getAllByType } = render(<NotesFeedScreen />);
      const screen = UNSAFE_getAllByType(View)[0];
      const bottomPadding = () =>
        StyleSheet.flatten(screen.props.style).paddingBottom;
      // Screen spans y 80–1080 in the window; the keyboard's top edge is at
      // 700. It's taller than the overlap (it also covers the system bar), so
      // the inset must come from measuring, not from the keyboard's height.
      jest
        .spyOn(screen.instance as View, "measureInWindow")
        .mockImplementation((callback) => callback(0, 80, 800, 1000));

      act(() => {
        (listeners.keyboardWillShow ?? listeners.keyboardDidShow)({
          endCoordinates: { screenX: 0, screenY: 700, width: 800, height: 420 },
          duration: 0,
          easing: "keyboard",
        } as KeyboardEvent);
      });

      expect(bottomPadding()).toBe(380);

      act(() => {
        (listeners.keyboardWillHide ?? listeners.keyboardDidHide)(
          {} as KeyboardEvent,
        );
      });

      expect(bottomPadding()).toBe(0);
    });
  });
});
