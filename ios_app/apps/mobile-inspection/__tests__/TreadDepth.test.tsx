import {
  act,
  fireEvent,
  render,
  waitFor,
  type RenderResult,
} from "@testing-library/react-native";
import { convertThirtySecondsToMm } from "@brakewise/shared";

import TreadDepthScreen from "../app/tread-depth";
import {
  getWheelMetadataForSession,
  upsertWheelMetadata,
} from "../db/queries";
import type { TreadToolEvent } from "../services/treadTool";
import {
  loadInstalledTires,
  updateInstalledTires,
  withInstalledTreadDepths,
} from "../utils/installedTires";

const mockUseLocalSearchParams = jest.fn();
const mockBack = jest.fn();

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockUseLocalSearchParams(),
  useRouter: () => ({ back: mockBack }),
  Stack: { Screen: () => null },
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockCanMeasureTreads = jest.fn();
const mockUnsubscribe = jest.fn();
let mockToolListener: ((event: TreadToolEvent) => void) | undefined;

jest.mock("../services/treadTool", () => ({
  treadToolService: {
    canMeasureTreads: () => mockCanMeasureTreads(),
    subscribe: (listener: (event: TreadToolEvent) => void) => {
      mockToolListener = listener;
      return () => {
        mockToolListener = undefined;
        mockUnsubscribe();
      };
    },
  },
}));

const mockBoardIsConnected = jest.fn();
const mockBoardUnreachableMessage = jest.fn();
const mockRecordDepth = jest.fn();
const mockBoardUnsubscribe = jest.fn();
let mockBoardListener:
  | ((event: { type: string; count?: number }) => void)
  | undefined;
let mockBoardSubscriptions = 0;

jest.mock("../services/brakeWiseBoard", () => ({
  brakeWiseBoardService: {
    isConnected: () => mockBoardIsConnected(),
    unreachableMessage: () => mockBoardUnreachableMessage(),
    recordDepth: () => mockRecordDepth(),
    subscribe: (listener: (event: { type: string; count?: number }) => void) => {
      mockBoardSubscriptions += 1;
      mockBoardListener = listener;
      return () => {
        mockBoardListener = undefined;
        mockBoardUnsubscribe();
      };
    },
  },
}));

jest.mock("../db/queries", () => ({
  getWheelMetadataForSession: jest.fn(() => []),
  upsertWheelMetadata: jest.fn(),
}));

const mockedUpsertWheelMetadata = jest.mocked(upsertWheelMetadata);
const mockedGetWheelMetadata = jest.mocked(getWheelMetadataForSession);

const ROW_HEIGHT = 44;
// The sheet closes when its slide-away animation ends. Jest has no native
// driver, so that runs in JS, and the first close in a file can take most of a
// second under a full parallel run: past waitFor's 1 s default.
const SHEET_CLOSE_WAIT = { timeout: 5000 };

const fieldLabel = (position: string) =>
  `${position} tread depth in thirty-seconds of an inch`;
const fieldValue = (screen: RenderResult, position: string) =>
  screen.getByLabelText(fieldLabel(position)).props.accessibilityValue.text;
const wheelLabel = (position: string) => `${position} tread depth`;
// Wheel rows: "—" (not measured), then 0 to 32.
const rowOffset = (thirtySeconds: number | null) =>
  (thirtySeconds == null ? 0 : thirtySeconds + 1) * ROW_HEIGHT;
const scrollEvent = (thirtySeconds: number | null) => ({
  nativeEvent: { contentOffset: { x: 0, y: rowOffset(thirtySeconds) } },
});

function savedWheel(
  depths: Partial<Record<"outer" | "center" | "inner", number>>,
) {
  return [
    {
      wheelLocation: "driver_front",
      outerTreadMm: depths.outer ?? null,
      centerTreadMm: depths.center ?? null,
      innerTreadMm: depths.inner ?? null,
    },
  ] as ReturnType<typeof getWheelMetadataForSession>;
}
const tireWith = (highlight: string | null, outerSide = "left") =>
  `Top view of a tire with three measurement grooves. ${
    highlight ? `${highlight} groove is highlighted. ` : ""
  }Outer is on the ${outerSide}.`;

function sendReading(thirtySeconds: number) {
  const quarterMm = Math.round(convertThirtySecondsToMm(thirtySeconds) / 0.25);
  act(() => {
    mockToolListener?.({
      type: "measurement",
      quarterMm,
      depthMm: quarterMm * 0.25,
      receivedAt: Date.now(),
    });
  });
  return quarterMm * 0.25;
}

describe("TreadDepthScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedGetWheelMetadata.mockReturnValue([]);
    mockCanMeasureTreads.mockResolvedValue(false);
    mockBoardIsConnected.mockResolvedValue(false);
    mockBoardUnreachableMessage.mockReturnValue(null);
    mockBoardSubscriptions = 0;
  });

  describe("picking depths (no tool)", () => {
    beforeEach(() => {
      mockUseLocalSearchParams.mockReturnValue({
        sessionId: "session-1",
        wheelLocation: "driver_front",
      });
    });

    it("shows three fields under the tire with subdued orientation labels", () => {
      const screen = render(<TreadDepthScreen />);
      const { getByLabelText, getByText, getAllByText, queryByText } = screen;

      expect(getByText("Driver Front")).toBeTruthy();
      expect(fieldValue(screen, "Outer")).toBe("Not set");
      expect(fieldValue(screen, "Center")).toBe("Not set");
      expect(fieldValue(screen, "Inner")).toBe("Not set");
      expect(getAllByText('— /32"')).toHaveLength(3);
      expect(getByLabelText("Away from car, left side of tire")).toBeTruthy();
      expect(getByLabelText("Toward the car, right side of tire")).toBeTruthy();
      expect(getByLabelText(tireWith(null))).toBeTruthy();
      expect(
        getByText(
          "Tap a field to highlight its groove, then pick the depth in 32nds of an inch.",
        ),
      ).toBeTruthy();
      expect(queryByText("Finish")).toBeNull();
      expect(queryByText("Save")).toBeNull();
      expect(queryByText("Done")).toBeNull();
    });

    it("highlights the groove of a tapped field and opens its picker", () => {
      const { getByLabelText, getByText } = render(<TreadDepthScreen />);

      fireEvent.press(getByLabelText(fieldLabel("Center")));

      expect(getByLabelText(tireWith("Center"))).toBeTruthy();
      expect(getByText("Center tread")).toBeTruthy();
      expect(
        getByLabelText(wheelLabel("Center")).props.accessibilityValue,
      ).toEqual({ text: "Not measured" });
    });

    it("saves a depth as soon as the wheel comes to rest, without a save step", () => {
      const screen = render(<TreadDepthScreen />);

      fireEvent.press(screen.getByLabelText(fieldLabel("Center")));
      fireEvent(
        screen.getByTestId("tread-depth-wheel"),
        "momentumScrollEnd",
        scrollEvent(5),
      );

      expect(mockedUpsertWheelMetadata).toHaveBeenCalledTimes(1);
      expect(mockedUpsertWheelMetadata).toHaveBeenCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        centerTreadMm: convertThirtySecondsToMm(5),
      });
      expect(fieldValue(screen, "Center")).toBe('5/32"');
    });

    it("keeps the row the wheel was on when Done is tapped mid-spin", async () => {
      const screen = render(<TreadDepthScreen />);

      fireEvent.press(screen.getByLabelText(fieldLabel("Outer")));
      fireEvent.scroll(screen.getByTestId("tread-depth-wheel"), scrollEvent(7));
      expect(mockedUpsertWheelMetadata).not.toHaveBeenCalled();
      fireEvent.press(screen.getByText("Done"));

      expect(mockedUpsertWheelMetadata).toHaveBeenCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        outerTreadMm: convertThirtySecondsToMm(7),
      });
      await waitFor(
        () => expect(screen.queryByText("Outer tread")).toBeNull(),
        SHEET_CLOSE_WAIT,
      );
      expect(fieldValue(screen, "Outer")).toBe('7/32"');
    });

    it("goes back to the previous screen once the sheet closes after Done", async () => {
      const screen = render(<TreadDepthScreen />);

      fireEvent.press(screen.getByLabelText(fieldLabel("Center")));
      fireEvent(
        screen.getByTestId("tread-depth-wheel"),
        "momentumScrollEnd",
        scrollEvent(5),
      );
      fireEvent.press(screen.getByText("Done"));
      // The sheet slides away first.
      expect(mockBack).not.toHaveBeenCalled();

      await waitFor(
        () => expect(mockBack).toHaveBeenCalledTimes(1),
        SHEET_CLOSE_WAIT,
      );
      expect(screen.queryByText("Center tread")).toBeNull();
      expect(mockedUpsertWheelMetadata).toHaveBeenCalledTimes(1);
    });

    it("saves nothing when the picker is opened and closed", async () => {
      const { getByLabelText, queryByText } = render(<TreadDepthScreen />);

      fireEvent.press(getByLabelText(fieldLabel("Inner")));
      // Behind the modal sheet, so hidden from screen readers (Done and back still close it).
      fireEvent.press(
        getByLabelText("Close tread depth picker", {
          includeHiddenElements: true,
        }),
      );

      await waitFor(
        () => expect(queryByText("Inner tread")).toBeNull(),
        SHEET_CLOSE_WAIT,
      );
      expect(mockedUpsertWheelMetadata).not.toHaveBeenCalled();
      expect(mockBack).not.toHaveBeenCalled();
    });

    it("saves 0/32", () => {
      const screen = render(<TreadDepthScreen />);

      fireEvent.press(screen.getByLabelText(fieldLabel("Outer")));
      fireEvent(
        screen.getByTestId("tread-depth-wheel"),
        "momentumScrollEnd",
        scrollEvent(0),
      );

      expect(mockedUpsertWheelMetadata).toHaveBeenCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        outerTreadMm: 0,
      });
      expect(fieldValue(screen, "Outer")).toBe('0/32"');
    });

    it("clears a saved depth when the wheel is set back to —", () => {
      mockedGetWheelMetadata.mockReturnValue(
        savedWheel({ outer: convertThirtySecondsToMm(6) }),
      );
      const screen = render(<TreadDepthScreen />);

      fireEvent.press(screen.getByLabelText(fieldLabel("Outer")));
      expect(
        screen.getByLabelText(wheelLabel("Outer")).props.accessibilityValue,
      ).toEqual({ text: "6 thirty-seconds of an inch" });
      fireEvent(
        screen.getByTestId("tread-depth-wheel"),
        "momentumScrollEnd",
        scrollEvent(null),
      );

      expect(mockedUpsertWheelMetadata).toHaveBeenCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        outerTreadMm: null,
      });
      expect(fieldValue(screen, "Outer")).toBe("Not set");
    });

    it("steps the wheel with a screen reader's swipe up and down", () => {
      const screen = render(<TreadDepthScreen />);

      fireEvent.press(screen.getByLabelText(fieldLabel("Inner")));
      fireEvent(screen.getByLabelText(wheelLabel("Inner")), "accessibilityAction", {
        nativeEvent: { actionName: "increment" },
      });

      expect(mockedUpsertWheelMetadata).toHaveBeenCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        innerTreadMm: 0,
      });
    });

    it("loads depths already saved for the wheel", () => {
      mockedGetWheelMetadata.mockReturnValue([
        {
          id: 1,
          sessionId: "session-1",
          wheelLocation: "driver_front",
          brakeLiningMm: null,
          outerPadMm: null,
          innerPadMm: null,
          outerTreadMm: convertThirtySecondsToMm(6),
          centerTreadMm: null,
          innerTreadMm: null,
          isInvalid: 0,
          createdAt: 1,
          updatedAt: 1,
        },
      ]);
      const screen = render(<TreadDepthScreen />);

      expect(fieldValue(screen, "Outer")).toBe('6/32"');
      expect(fieldValue(screen, "Center")).toBe("Not set");
    });

    it("moves to the next empty groove with Next, keeping the row it leaves", () => {
      const screen = render(<TreadDepthScreen />);

      fireEvent.press(screen.getByLabelText(fieldLabel("Outer")));
      // Still spinning when Next is tapped.
      fireEvent.scroll(screen.getByTestId("tread-depth-wheel"), scrollEvent(7));
      fireEvent.press(screen.getByText("Next"));

      expect(mockedUpsertWheelMetadata.mock.calls).toEqual([
        [
          {
            sessionId: "session-1",
            wheelLocation: "driver_front",
            outerTreadMm: convertThirtySecondsToMm(7),
          },
        ],
      ]);
      expect(fieldValue(screen, "Outer")).toBe('7/32"');
      expect(screen.queryByText("Outer tread")).toBeNull();
      expect(screen.getByText("Center tread")).toBeTruthy();
      expect(screen.getByLabelText(tireWith("Center"))).toBeTruthy();
      expect(
        screen.getByLabelText(wheelLabel("Center")).props.accessibilityValue,
      ).toEqual({ text: "Not measured" });

      fireEvent(
        screen.getByTestId("tread-depth-wheel"),
        "momentumScrollEnd",
        scrollEvent(6),
      );
      expect(mockedUpsertWheelMetadata).toHaveBeenLastCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        centerTreadMm: convertThirtySecondsToMm(6),
      });
    });

    it("skips filled grooves with Next, wrapping around, and hides it when none is empty", () => {
      mockedGetWheelMetadata.mockReturnValue(
        savedWheel({ center: convertThirtySecondsToMm(8) }),
      );
      const screen = render(<TreadDepthScreen />);

      fireEvent.press(screen.getByLabelText(fieldLabel("Inner")));
      fireEvent(
        screen.getByTestId("tread-depth-wheel"),
        "momentumScrollEnd",
        scrollEvent(5),
      );
      fireEvent.press(screen.getByText("Next"));

      expect(screen.getByText("Outer tread")).toBeTruthy();
      expect(screen.queryByText("Next")).toBeNull();
      expect(screen.getByText("Done")).toBeTruthy();
    });

    it("goes left to right with Next on passenger wheels, where Inner is on the left", () => {
      mockUseLocalSearchParams.mockReturnValue({
        sessionId: "session-1",
        wheelLocation: "passenger_front",
      });
      const screen = render(<TreadDepthScreen />);

      fireEvent.press(screen.getByLabelText(fieldLabel("Center")));
      fireEvent.press(screen.getByText("Next"));
      expect(screen.getByText("Outer tread")).toBeTruthy();
      // Outer is the rightmost field, so Next cycles back to the left.
      fireEvent.press(screen.getByText("Next"));
      expect(screen.getByText("Inner tread")).toBeTruthy();
      fireEvent.press(screen.getByText("Next"));
      expect(screen.getByText("Center tread")).toBeTruthy();
    });

    it("goes left to right with Next on driver wheels, where Outer is on the left", () => {
      const screen = render(<TreadDepthScreen />);

      fireEvent.press(screen.getByLabelText(fieldLabel("Center")));
      fireEvent.press(screen.getByText("Next"));
      expect(screen.getByText("Inner tread")).toBeTruthy();
      fireEvent.press(screen.getByText("Next"));
      expect(screen.getByText("Outer tread")).toBeTruthy();
    });

    it("doesn't offer Next when every other groove has a depth", () => {
      mockedGetWheelMetadata.mockReturnValue(
        savedWheel({
          outer: convertThirtySecondsToMm(9),
          inner: convertThirtySecondsToMm(7),
        }),
      );
      const screen = render(<TreadDepthScreen />);

      fireEvent.press(screen.getByLabelText(fieldLabel("Center")));

      expect(screen.getByText("Center tread")).toBeTruthy();
      expect(screen.queryByText("Next")).toBeNull();
    });

    it("gives every groove the picked depth with Apply To All, then goes back", async () => {
      mockedGetWheelMetadata.mockReturnValue(
        savedWheel({ outer: convertThirtySecondsToMm(9) }),
      );
      const screen = render(<TreadDepthScreen />);

      fireEvent.press(screen.getByLabelText(fieldLabel("Center")));
      // Still spinning when Apply To All is tapped.
      fireEvent.scroll(screen.getByTestId("tread-depth-wheel"), scrollEvent(6));
      fireEvent.press(screen.getByText("Apply To All"));

      const sixMm = convertThirtySecondsToMm(6);
      expect(mockedUpsertWheelMetadata.mock.calls).toEqual([
        [
          {
            sessionId: "session-1",
            wheelLocation: "driver_front",
            outerTreadMm: sixMm,
            centerTreadMm: sixMm,
            innerTreadMm: sixMm,
          },
        ],
      ]);
      expect(fieldValue(screen, "Outer")).toBe('6/32"');
      expect(fieldValue(screen, "Center")).toBe('6/32"');
      expect(fieldValue(screen, "Inner")).toBe('6/32"');
      // The sheet slides away first.
      expect(mockBack).not.toHaveBeenCalled();
      await waitFor(
        () => expect(mockBack).toHaveBeenCalledTimes(1),
        SHEET_CLOSE_WAIT,
      );
      expect(screen.queryByText("Center tread")).toBeNull();
    });

    it("disables Apply To All while the wheel is on —", () => {
      const screen = render(<TreadDepthScreen />);
      const applyToAll = () =>
        screen.getByRole("button", { name: "Apply To All" });

      fireEvent.press(screen.getByLabelText(fieldLabel("Outer")));
      expect(applyToAll().props.accessibilityState).toEqual({ disabled: true });
      fireEvent.press(applyToAll());
      expect(mockedUpsertWheelMetadata).not.toHaveBeenCalled();
      expect(screen.getByText("Outer tread")).toBeTruthy();
      expect(mockBack).not.toHaveBeenCalled();

      fireEvent.scroll(screen.getByTestId("tread-depth-wheel"), scrollEvent(0));
      expect(applyToAll().props.accessibilityState).toEqual({ disabled: false });
    });

    it("lines the fields up under the grooves for passenger-side wheels", () => {
      mockUseLocalSearchParams.mockReturnValue({
        sessionId: "session-1",
        wheelLocation: "passenger_front",
      });
      const { getAllByLabelText, getByLabelText } = render(
        <TreadDepthScreen />,
      );

      expect(
        getAllByLabelText(/tread depth in thirty-seconds of an inch$/).map(
          (field) => field.props.accessibilityLabel,
        ),
      ).toEqual([fieldLabel("Inner"), fieldLabel("Center"), fieldLabel("Outer")]);
      expect(getByLabelText("Toward the car, left side of tire")).toBeTruthy();
      expect(getByLabelText(tireWith(null, "right"))).toBeTruthy();
    });
  });

  describe("tread tool", () => {
    beforeEach(() => {
      mockUseLocalSearchParams.mockReturnValue({
        sessionId: "session-1",
        wheelLocation: "driver_front",
      });
    });

    it("starts on Outer when a tool is connected, then fills each groove in turn", async () => {
      mockCanMeasureTreads.mockResolvedValue(true);
      const screen = render(<TreadDepthScreen />);
      const { getByLabelText, findByLabelText } = screen;

      await findByLabelText(tireWith("Outer"));
      const outerMm = sendReading(8);

      expect(mockedUpsertWheelMetadata).toHaveBeenCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        outerTreadMm: outerMm,
      });
      expect(fieldValue(screen, "Outer")).toBe('8/32"');
      expect(getByLabelText(tireWith("Center"))).toBeTruthy();

      const centerMm = sendReading(6);
      expect(mockedUpsertWheelMetadata).toHaveBeenLastCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        centerTreadMm: centerMm,
      });
      expect(getByLabelText(tireWith("Inner"))).toBeTruthy();

      sendReading(7);
      expect(getByLabelText(tireWith(null))).toBeTruthy();
    });

    it("detects a tool plugged in while the screen is open", async () => {
      const { getByLabelText, getByText } = render(<TreadDepthScreen />);
      await waitFor(() => expect(mockCanMeasureTreads).toHaveBeenCalled());
      expect(getByLabelText(tireWith(null))).toBeTruthy();

      act(() => {
        mockToolListener?.({ type: "toolConnected", receivedAt: 1 });
      });

      expect(getByLabelText(tireWith("Outer"))).toBeTruthy();
      expect(
        getByText(
          "Insert the tool into the Outer groove and press its button, or pick a value.",
        ),
      ).toBeTruthy();

      act(() => {
        mockToolListener?.({ type: "toolDisconnected", receivedAt: 2 });
      });
      expect(
        getByText(
          "Tap a field to highlight its groove, then pick the depth in 32nds of an inch.",
        ),
      ).toBeTruthy();
    });

    it("fills a groove the tech tapped and closes its picker", async () => {
      const screen = render(<TreadDepthScreen />);
      await waitFor(() => expect(mockCanMeasureTreads).toHaveBeenCalled());

      fireEvent.press(screen.getByLabelText(fieldLabel("Inner")));
      expect(screen.getByText("Inner tread")).toBeTruthy();
      const innerMm = sendReading(4);

      expect(mockedUpsertWheelMetadata).toHaveBeenCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        innerTreadMm: innerMm,
      });
      expect(screen.queryByText("Inner tread")).toBeNull();
      expect(fieldValue(screen, "Inner")).toBe('4/32"');
    });

    it("fills the first empty groove when the tool was not detected on open", async () => {
      mockedGetWheelMetadata.mockReturnValue(
        savedWheel({ outer: convertThirtySecondsToMm(9) }),
      );
      const screen = render(<TreadDepthScreen />);
      await waitFor(() => expect(mockCanMeasureTreads).toHaveBeenCalled());
      expect(screen.getByLabelText(tireWith(null))).toBeTruthy();

      const centerMm = sendReading(6);

      expect(mockedUpsertWheelMetadata).toHaveBeenCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        centerTreadMm: centerMm,
      });
      expect(fieldValue(screen, "Center")).toBe('6/32"');
      expect(screen.getByLabelText(tireWith("Inner"))).toBeTruthy();
    });

    it("counts a 0 mm depth as filled", async () => {
      mockedGetWheelMetadata.mockReturnValue(savedWheel({ outer: 0 }));
      const screen = render(<TreadDepthScreen />);
      await waitFor(() => expect(mockCanMeasureTreads).toHaveBeenCalled());

      const centerMm = sendReading(5);

      expect(mockedUpsertWheelMetadata).toHaveBeenCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        centerTreadMm: centerMm,
      });
      expect(fieldValue(screen, "Outer")).toBe('0/32"');
    });

    it("keeps a tool reading's exact mm when its picker is opened and closed", async () => {
      mockCanMeasureTreads.mockResolvedValue(true);
      const screen = render(<TreadDepthScreen />);
      await screen.findByLabelText(tireWith("Outer"));
      sendReading(4);
      mockedUpsertWheelMetadata.mockClear();

      fireEvent.press(screen.getByLabelText(fieldLabel("Outer")));
      fireEvent(
        screen.getByTestId("tread-depth-wheel"),
        "momentumScrollEnd",
        scrollEvent(4),
      );
      fireEvent.press(screen.getByText("Done"));

      await waitFor(
        () => expect(screen.queryByText("Outer tread")).toBeNull(),
        SHEET_CLOSE_WAIT,
      );
      expect(mockedUpsertWheelMetadata).not.toHaveBeenCalled();
    });

    it("copies a tool reading's exact mm with Apply To All", async () => {
      mockCanMeasureTreads.mockResolvedValue(true);
      const screen = render(<TreadDepthScreen />);
      await screen.findByLabelText(tireWith("Outer"));
      const outerMm = sendReading(4);
      mockedUpsertWheelMetadata.mockClear();

      fireEvent.press(screen.getByLabelText(fieldLabel("Outer")));
      fireEvent.press(screen.getByText("Apply To All"));

      expect(mockedUpsertWheelMetadata.mock.calls).toEqual([
        [
          {
            sessionId: "session-1",
            wheelLocation: "driver_front",
            outerTreadMm: outerMm,
            centerTreadMm: outerMm,
            innerTreadMm: outerMm,
          },
        ],
      ]);
    });

    it("fills the groove Next moved to when a reading arrives", async () => {
      const screen = render(<TreadDepthScreen />);
      await waitFor(() => expect(mockCanMeasureTreads).toHaveBeenCalled());

      fireEvent.press(screen.getByLabelText(fieldLabel("Outer")));
      fireEvent.press(screen.getByText("Next"));
      const centerMm = sendReading(5);

      expect(mockedUpsertWheelMetadata.mock.calls).toEqual([
        [
          {
            sessionId: "session-1",
            wheelLocation: "driver_front",
            centerTreadMm: centerMm,
          },
        ],
      ]);
      expect(screen.queryByText("Center tread")).toBeNull();
      expect(fieldValue(screen, "Outer")).toBe("Not set");
      expect(screen.getByLabelText(tireWith("Inner"))).toBeTruthy();
    });

    it("keeps a tool reading when the wheel it interrupted would have come to rest", async () => {
      jest.useFakeTimers();
      try {
        const screen = render(<TreadDepthScreen />);
        await waitFor(() => expect(mockCanMeasureTreads).toHaveBeenCalled());

        fireEvent.press(screen.getByLabelText(fieldLabel("Outer")));
        // A slow release: the wheel would settle on 3/32 after a short wait.
        fireEvent(
          screen.getByTestId("tread-depth-wheel"),
          "scrollEndDrag",
          scrollEvent(3),
        );
        const outerMm = sendReading(8);
        act(() => {
          jest.runAllTimers();
        });

        expect(mockedUpsertWheelMetadata.mock.calls).toEqual([
          [
            {
              sessionId: "session-1",
              wheelLocation: "driver_front",
              outerTreadMm: outerMm,
            },
          ],
        ]);
        expect(fieldValue(screen, "Outer")).toBe('8/32"');
      } finally {
        jest.useRealTimers();
      }
    });

    it("doesn't close the next picker when a reading arrives as one is closing", async () => {
      const screen = render(<TreadDepthScreen />);
      await waitFor(() => expect(mockCanMeasureTreads).toHaveBeenCalled());

      fireEvent.press(screen.getByLabelText(fieldLabel("Outer")));
      fireEvent.press(screen.getByText("Done"));
      sendReading(8);
      fireEvent.press(screen.getByLabelText(fieldLabel("Center")));
      // Longer than the closing animation of the first picker.
      await act(() => new Promise((resolve) => setTimeout(resolve, 400)));

      expect(screen.getByText("Center tread")).toBeTruthy();
      // The reading cut Done's slide-away short, so the tech stays to see it.
      expect(mockBack).not.toHaveBeenCalled();
    });

    it("clears the invalid-reading notice when a depth is picked", async () => {
      mockCanMeasureTreads.mockResolvedValue(true);
      const screen = render(<TreadDepthScreen />);
      await screen.findByLabelText(tireWith("Outer"));
      act(() => {
        mockToolListener?.({ type: "invalidMeasurement", receivedAt: 1 });
      });
      const notice =
        "The tool reported an invalid reading. Reposition it and press again.";
      expect(screen.getByText(notice)).toBeTruthy();

      fireEvent.press(screen.getByLabelText(fieldLabel("Outer")));
      fireEvent(
        screen.getByTestId("tread-depth-wheel"),
        "momentumScrollEnd",
        scrollEvent(6),
      );

      expect(screen.queryByText(notice)).toBeNull();
    });

    it("ignores readings once every groove is filled and none is selected", async () => {
      mockedGetWheelMetadata.mockReturnValue(
        savedWheel({
          outer: convertThirtySecondsToMm(9),
          center: convertThirtySecondsToMm(8),
          inner: convertThirtySecondsToMm(7),
        }),
      );
      render(<TreadDepthScreen />);
      await waitFor(() => expect(mockCanMeasureTreads).toHaveBeenCalled());

      sendReading(4);

      expect(mockedUpsertWheelMetadata).not.toHaveBeenCalled();
    });

    it("shows a notice for an invalid reading and clears it on the next one", async () => {
      mockCanMeasureTreads.mockResolvedValue(true);
      const { findByLabelText, getByText, queryByText } = render(
        <TreadDepthScreen />,
      );
      await findByLabelText(tireWith("Outer"));

      act(() => {
        mockToolListener?.({ type: "invalidMeasurement", receivedAt: 1 });
      });
      const notice =
        "The tool reported an invalid reading. Reposition it and press again.";
      expect(getByText(notice)).toBeTruthy();
      expect(mockedUpsertWheelMetadata).not.toHaveBeenCalled();

      sendReading(8);
      expect(queryByText(notice)).toBeNull();
    });

    it("stops listening when leaving the screen", async () => {
      const { unmount } = render(<TreadDepthScreen />);
      await waitFor(() => expect(mockCanMeasureTreads).toHaveBeenCalled());

      unmount();

      expect(mockToolListener).toBeUndefined();
      expect(mockUnsubscribe).toHaveBeenCalled();
    });
  });

  describe("BrakeWise Plus", () => {
    const pressButton = async (count: number) => {
      await act(async () => {
        mockBoardListener?.({ type: "buttonPressed", count });
      });
    };

    beforeEach(() => {
      mockUseLocalSearchParams.mockReturnValue({
        sessionId: "session-1",
        wheelLocation: "driver_front",
      });
      mockBoardIsConnected.mockResolvedValue(true);
      // The board's MIDI port looks like a tread tool too.
      mockCanMeasureTreads.mockResolvedValue(true);
    });

    it("records the depth at each button press, groove by groove", async () => {
      mockRecordDepth
        .mockResolvedValueOnce({ depthMm: 6.35, valid: true })
        .mockResolvedValueOnce({ depthMm: 4.76, valid: true });
      const screen = render(<TreadDepthScreen />);
      await screen.findByLabelText(tireWith("Outer"));

      await pressButton(1);

      expect(mockRecordDepth).toHaveBeenCalledTimes(1);
      expect(mockedUpsertWheelMetadata).toHaveBeenCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        outerTreadMm: 6.35,
      });
      expect(fieldValue(screen, "Outer")).toBe('8/32"');
      expect(screen.getByLabelText(tireWith("Center"))).toBeTruthy();

      await pressButton(2);

      expect(mockedUpsertWheelMetadata).toHaveBeenLastCalledWith({
        sessionId: "session-1",
        wheelLocation: "driver_front",
        centerTreadMm: 4.76,
      });
      expect(screen.getByLabelText(tireWith("Inner"))).toBeTruthy();
      // Readings don't reopen the tool's connection.
      expect(mockBoardSubscriptions).toBe(1);
    });

    it("shows a notice for a reading outside the probe's range", async () => {
      mockRecordDepth.mockResolvedValue({ depthMm: 26, valid: false });
      const screen = render(<TreadDepthScreen />);
      await screen.findByLabelText(tireWith("Outer"));

      await pressButton(1);

      expect(
        screen.getByText(
          "The tool reported an invalid reading. Reposition it and press again.",
        ),
      ).toBeTruthy();
      expect(mockedUpsertWheelMetadata).not.toHaveBeenCalled();
    });

    it("asks for another press when the reading does not arrive", async () => {
      const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
      mockRecordDepth.mockRejectedValue(new Error("timeout"));
      const screen = render(<TreadDepthScreen />);
      await screen.findByLabelText(tireWith("Outer"));

      await pressButton(1);

      expect(
        screen.getByText("The tool's reading did not arrive. Press its button again."),
      ).toBeTruthy();
      expect(mockedUpsertWheelMetadata).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it("follows the tool being plugged in and out", async () => {
      mockBoardIsConnected.mockResolvedValue(false);
      mockCanMeasureTreads.mockResolvedValue(false);
      const { getByLabelText, getByText } = render(<TreadDepthScreen />);
      await waitFor(() => expect(mockBoardIsConnected).toHaveBeenCalled());
      expect(getByLabelText(tireWith(null))).toBeTruthy();

      act(() => {
        mockBoardListener?.({ type: "connected" });
      });
      expect(getByLabelText(tireWith("Outer"))).toBeTruthy();

      act(() => {
        mockBoardListener?.({ type: "disconnected" });
      });
      expect(
        getByText(
          "Tap a field to highlight its groove, then pick the depth in 32nds of an inch.",
        ),
      ).toBeTruthy();
    });

    it("explains a plugged-in tool that does not answer", async () => {
      mockBoardIsConnected.mockResolvedValue(false);
      mockBoardUnreachableMessage.mockReturnValue(
        "Allow Local Network for BrakeWise in Settings to use the BrakeWise Plus tool.",
      );
      const { findByText } = render(<TreadDepthScreen />);

      expect(
        await findByText(
          "Allow Local Network for BrakeWise in Settings to use the BrakeWise Plus tool.",
        ),
      ).toBeTruthy();
    });

    it("stops listening to the tool when leaving the screen", async () => {
      const { unmount } = render(<TreadDepthScreen />);
      await waitFor(() => expect(mockBoardIsConnected).toHaveBeenCalled());

      unmount();

      expect(mockBoardListener).toBeUndefined();
      expect(mockBoardUnsubscribe).toHaveBeenCalledTimes(1);
    });
  });
});

describe("TreadDepthScreen for an installed tire", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedGetWheelMetadata.mockReturnValue([]);
    mockCanMeasureTreads.mockResolvedValue(false);
    mockUseLocalSearchParams.mockReturnValue({
      sessionId: "session-1",
      wheelLocation: "passenger_rear",
      tireSet: "installed",
    });
  });

  it("starts from the new tire's depths, not the inspection's", () => {
    mockedGetWheelMetadata.mockReturnValue(
      savedWheel({ outer: convertThirtySecondsToMm(3) }),
    );
    updateInstalledTires("session-1", (saved) =>
      withInstalledTreadDepths(saved, "passenger_rear", {
        inner: convertThirtySecondsToMm(11),
      }),
    );
    const screen = render(<TreadDepthScreen />);

    expect(screen.getByText("Passenger Rear: new tire")).toBeTruthy();
    expect(fieldValue(screen, "Inner")).toBe('11/32"');
    expect(fieldValue(screen, "Outer")).toBe("Not set");
    expect(mockedGetWheelMetadata).not.toHaveBeenCalled();
  });

  it("saves picked depths and tool readings to the new tire only", async () => {
    mockCanMeasureTreads.mockResolvedValue(true);
    const screen = render(<TreadDepthScreen />);
    await waitFor(() => expect(mockToolListener).toBeDefined());

    const toolMm = sendReading(10);
    fireEvent.press(screen.getByLabelText(fieldLabel("Center")));
    fireEvent(
      screen.getByTestId("tread-depth-wheel"),
      "momentumScrollEnd",
      scrollEvent(11),
    );

    expect(loadInstalledTires("session-1").treadMm.passenger_rear).toEqual({
      outer: toolMm,
      center: convertThirtySecondsToMm(11),
      inner: null,
    });
    expect(mockedUpsertWheelMetadata).not.toHaveBeenCalled();
  });
});
