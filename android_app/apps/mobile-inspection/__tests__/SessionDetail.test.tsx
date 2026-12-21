import { act, render, fireEvent, waitFor, within } from "@testing-library/react-native";
import { Alert, ScrollView, StyleSheet, type AlertButton } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { convertThirtySecondsToMm } from "@brakewise/shared";
import SessionDetailScreen from "../app/session/[sessionId]";
import {
  emptyInstalledTires,
  loadInstalledTires,
  saveInstalledTires,
  withInstalledTreadDepths,
  type InstalledTires,
} from "../utils/installedTires";
import type { Session } from "../db";
import { onPhotoStatusChange } from "../services/photoEvents";
import {
  getSessionById,
  getWheelMetadataForSession,
  searchVehicleMakes,
  searchVehicleModels,
  updateSession,
} from "../db/queries";

const mockRouterPush = jest.fn();
const mockRouterDismissTo = jest.fn();
const mockGetPhotoBySessionAndWheel = jest.fn();
const mockMarkSessionComplete = jest.fn();
const mockUpsertWheelMetadata = jest.fn((data: object) => ({ id: 1, ...data }));
const mockSyncAllDirty = jest.fn(() => Promise.resolve());

// The scan camera has its own tests (ScanModal.test.tsx); here each mode's
// latest props are kept so a test can deliver a scan result.
const mockScanModals: Record<
  string,
  { visible: boolean; onResult(result: object): void; brand?: string }
> = {};
jest.mock("../components/ScanModal", () => ({
  ScanModal: (props: {
    mode: string;
    visible: boolean;
    onResult(result: object): void;
    brand?: string;
  }) => {
    mockScanModals[props.mode] = props;
    return null;
  },
}));

// The notes feed has its own tests (NotesSection.test.tsx)
jest.mock("../components/NotesSection", () => ({
  NotesSection: () => {
    const { Text } = jest.requireActual<typeof import("react-native")>(
      "react-native",
    );
    return <Text>Notes</Text>;
  },
}));

jest.mock("expo-router", () => ({
  useLocalSearchParams: jest.fn(),
  useRouter: jest.fn(() => ({
    push: mockRouterPush,
    dismissTo: mockRouterDismissTo,
  })),
  useFocusEffect: jest.fn((callback: () => void) => {
    jest
      .requireActual<typeof import("react")>("react")
      .useEffect(callback, []);
  }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("../assets/images/car-top-view.svg", () => "CarTopView");

// Icon fonts load asynchronously, which updates state outside act().
jest.mock("@expo/vector-icons/Ionicons", () => () => null);
jest.mock("@expo/vector-icons/MaterialCommunityIcons", () => () => null);

jest.mock("../db/queries", () => ({
  getSessionById: jest.fn(),
  getPhotoBySessionAndWheel: (...args: unknown[]) =>
    mockGetPhotoBySessionAndWheel(...args),
  getWheelMetadataForSession: jest.fn(() => []),
  updateSession: jest.fn(),
  upsertWheelMetadata: (data: object) => mockUpsertWheelMetadata(data),
  markSessionComplete: (...args: unknown[]) => mockMarkSessionComplete(...args),
  searchVehicleMakes: jest.fn(() => []),
  searchVehicleModels: jest.fn(() => []),
}));

jest.mock("../services/photoEvents", () => ({
  onPhotoStatusChange: jest.fn(() => () => {}),
}));

jest.mock("../services/sync", () => ({
  syncAllDirty: () => mockSyncAllDirty(),
}));

const mockedUseLocalSearchParams = jest.mocked(useLocalSearchParams);
const mockedGetSessionById = jest.mocked(getSessionById);
const mockedGetWheelMetadataForSession = jest.mocked(
  getWheelMetadataForSession,
);
const mockedUpdateSession = jest.mocked(updateSession);
const mockedSearchVehicleMakes = jest.mocked(searchVehicleMakes);
const mockedSearchVehicleModels = jest.mocked(searchVehicleModels);

const BASE_SESSION: Session = {
  id: "session-1",
  licensePlate: "ABC123",
  identifier: "UNIT-42",
  vin: "1HGCM82633A004352",
  make: "Toyota",
  model: "Camry",
  year: null,
  mileage: 42_000,
  failureReason: null,
  failureNotes: null,
  failureWheels: null,
  createdAt: 1000,
  updatedAt: 1000,
  deletedAt: null,
  isComplete: 0,
  lastSyncedAt: null,
  latitude: null,
  longitude: null,
  geoHash: null,
  wheelLockKeyLocation: null,
  vehicleLocation: null,
  tireMake: null,
  tireModel: null,
  tireYear: null,
  tireSize: null,
};

describe("SessionDetailScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseLocalSearchParams.mockReturnValue({ sessionId: "session-1" });
    mockedGetSessionById.mockReturnValue(BASE_SESSION);
    mockedGetWheelMetadataForSession.mockReturnValue([]);
    mockedUpdateSession.mockReturnValue(BASE_SESSION);
    mockGetPhotoBySessionAndWheel.mockReturnValue(undefined);
    mockSyncAllDirty.mockResolvedValue(undefined);
  });

  it("shows vehicle details as editable fields", () => {
    mockedGetSessionById.mockReturnValue({
      ...BASE_SESSION,
      year: 2019,
      licensePlate: "UNKNOWN",
      wheelLockKeyLocation: "Trunk",
    });

    const { getByLabelText } = render(<SessionDetailScreen />);

    expect(getByLabelText("Vehicle identifier").props.value).toBe("UNIT-42");
    expect(getByLabelText("License plate").props.value).toBe("");
    expect(getByLabelText("Vehicle make").props.value).toBe("Toyota");
    expect(getByLabelText("Vehicle year").props.value).toBe("2019");
    expect(getByLabelText("Vehicle mileage").props.value).toBe("42,000");
    expect(getByLabelText("VIN").props.value).toBe("1HGCM82633A004352");
    expect(getByLabelText("Wheel lock key location").props.value).toBe("Trunk");
    expect(getByLabelText("Vehicle location").props.value).toBe("");
  });

  it("saves an edited identifier as typed, without forcing uppercase", () => {
    const { getByLabelText } = render(<SessionDetailScreen />);

    fireEvent.changeText(getByLabelText("Vehicle identifier"), "unit-99");

    expect(mockedUpdateSession).toHaveBeenCalledWith(
      "session-1",
      expect.objectContaining({ identifier: "unit-99" }),
    );
  });

  it("normalizes an edited license plate and saves the new location fields", () => {
    const { getByLabelText } = render(<SessionDetailScreen />);

    fireEvent.changeText(getByLabelText("License plate"), "xyz 789");
    fireEvent.changeText(getByLabelText("Vehicle location"), " Spot 4 ");

    expect(mockedUpdateSession).toHaveBeenCalledWith(
      "session-1",
      expect.objectContaining({ licensePlate: "XYZ789" }),
    );
    expect(mockedUpdateSession).toHaveBeenCalledWith(
      "session-1",
      expect.objectContaining({ vehicleLocation: "Spot 4" }),
    );
  });

  it("edits mileage as digits and saves it as a number", () => {
    const { getByLabelText } = render(<SessionDetailScreen />);

    fireEvent(getByLabelText("Vehicle mileage"), "focus");
    expect(getByLabelText("Vehicle mileage").props.value).toBe("42000");
    fireEvent.changeText(getByLabelText("Vehicle mileage"), "48,210 mi");

    expect(mockedUpdateSession).toHaveBeenCalledWith(
      "session-1",
      expect.objectContaining({ mileage: 48_210 }),
    );
  });

  it("does not save an invalid VIN and explains why on blur", () => {
    const { getByLabelText, getByText } = render(<SessionDetailScreen />);

    const vin = getByLabelText("VIN");
    fireEvent.changeText(vin, "ABC123");
    fireEvent(vin, "blur");

    expect(mockedUpdateSession).not.toHaveBeenCalled();
    expect(
      getByText("VIN must be 17 letters or numbers (no I, O or Q)."),
    ).toBeTruthy();
  });

  it("keeps at least one vehicle identifier", () => {
    mockedGetSessionById.mockReturnValue({
      ...BASE_SESSION,
      licensePlate: "UNKNOWN",
      vin: null,
    });
    const { getByLabelText, getByText } = render(<SessionDetailScreen />);

    const identifier = getByLabelText("Vehicle identifier");
    fireEvent.changeText(identifier, "");
    fireEvent(identifier, "blur");

    expect(mockedUpdateSession).not.toHaveBeenCalled();
    expect(
      getByText("Keep an ID, license plate, or VIN on this inspection."),
    ).toBeTruthy();
  });

  it("starts with Brake Pad Measurements collapsed", () => {
    const { getByLabelText, queryByLabelText } = render(<SessionDetailScreen />);

    expect(
      getByLabelText("Brake Pad Measurements").props.accessibilityState,
    ).toMatchObject({ expanded: false });
    expect(queryByLabelText("Driver Front outer brake pad mm")).toBeNull();
  });

  it("opens and closes Brake Pad Measurements when its title is tapped", () => {
    const { getByLabelText, queryByLabelText } = render(<SessionDetailScreen />);

    fireEvent.press(getByLabelText("Brake Pad Measurements"));
    expect(
      getByLabelText("Brake Pad Measurements").props.accessibilityState,
    ).toMatchObject({ expanded: true });
    expect(getByLabelText("Driver Front outer brake pad mm")).toBeTruthy();

    fireEvent.press(getByLabelText("Brake Pad Measurements"));
    expect(
      getByLabelText("Brake Pad Measurements").props.accessibilityState,
    ).toMatchObject({ expanded: false });
    expect(queryByLabelText("Driver Front outer brake pad mm")).toBeNull();
  });

  it("remembers whether Brake Pad Measurements was open after reopening", () => {
    const first = render(<SessionDetailScreen />);
    fireEvent.press(first.getByLabelText("Brake Pad Measurements"));
    first.unmount();

    const second = render(<SessionDetailScreen />);
    expect(second.getByLabelText("Driver Front outer brake pad mm")).toBeTruthy();
    fireEvent.press(second.getByLabelText("Brake Pad Measurements"));
    second.unmount();

    const third = render(<SessionDetailScreen />);
    expect(third.queryByLabelText("Driver Front outer brake pad mm")).toBeNull();
  });

  it("shows an outer and an inner pad field for every wheel", () => {
    const { getByLabelText } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Brake Pad Measurements"));

    for (const wheel of [
      "Driver Front",
      "Passenger Front",
      "Driver Rear",
      "Passenger Rear",
    ]) {
      expect(getByLabelText(`${wheel} outer brake pad mm`)).toBeTruthy();
      expect(getByLabelText(`${wheel} inner brake pad mm`)).toBeTruthy();
    }
  });

  it("saves each pad separately as it is typed", () => {
    const { getByLabelText } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Brake Pad Measurements"));

    fireEvent.changeText(getByLabelText("Driver Rear outer brake pad mm"), "6.5");
    fireEvent.changeText(getByLabelText("Driver Rear inner brake pad mm"), "4,25");

    expect(mockUpsertWheelMetadata).toHaveBeenCalledWith({
      sessionId: "session-1",
      wheelLocation: "driver_rear",
      outerPadMm: 6.5,
    });
    expect(mockUpsertWheelMetadata).toHaveBeenCalledWith({
      sessionId: "session-1",
      wheelLocation: "driver_rear",
      innerPadMm: 4.2,
    });
  });

  it("loads saved pads and shows them with the unit", () => {
    mockedGetWheelMetadataForSession.mockReturnValue([
      {
        id: 1,
        sessionId: "session-1",
        wheelLocation: "passenger_front",
        brakeLiningMm: null,
        outerPadMm: 7,
        innerPadMm: 3.5,
        outerTreadMm: null,
        centerTreadMm: null,
        innerTreadMm: null,
        isInvalid: 0,
        createdAt: 1,
        updatedAt: 1,
      },
    ]);
    const { getByLabelText } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Brake Pad Measurements"));

    expect(
      getByLabelText("Passenger Front outer brake pad mm").props.value,
    ).toBe("7 mm");
    expect(
      getByLabelText("Passenger Front inner brake pad mm").props.value,
    ).toBe("3.5 mm");
  });

  it("rejects pad measurements over 20 mm", () => {
    const { getByLabelText, getByText } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Brake Pad Measurements"));

    const input = getByLabelText("Driver Front inner brake pad mm");
    fireEvent.changeText(input, "25");
    fireEvent(input, "blur");

    expect(mockUpsertWheelMetadata).not.toHaveBeenCalled();
    expect(getByText("0 to 20 mm")).toBeTruthy();
  });

  it("opens tread depth for the session and selected wheel", async () => {
    const { findByLabelText } = render(<SessionDetailScreen />);

    fireEvent.press(await findByLabelText("Show tread inspection"));
    fireEvent.press(await findByLabelText("Measure Driver Front tread depth"));

    expect(mockRouterPush).toHaveBeenCalledWith({
      pathname: "/tread-depth",
      params: {
        sessionId: "session-1",
        wheelLocation: "driver_front",
      },
    });
  });

  it("shows a persisted tread result using the lowest measurement", async () => {
    mockedGetWheelMetadataForSession.mockReturnValue([
      {
        id: 1,
        sessionId: "session-1",
        wheelLocation: "driver_front",
        brakeLiningMm: null,
        outerPadMm: null,
        innerPadMm: null,
        outerTreadMm: (2 * 25.4) / 32,
        centerTreadMm: (3 * 25.4) / 32,
        innerTreadMm: (4 * 25.4) / 32,
        isInvalid: 0,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ]);
    const { findByLabelText, getByLabelText, getByText } = render(
      <SessionDetailScreen />,
    );

    fireEvent.press(await findByLabelText("Show tread inspection"));

    const treadResult = getByLabelText(
      "Driver Front minimum tread, Outer, 2 thirty-seconds of an inch, Inspect. Measure again",
    );
    const treadTitle = getByText("Minimum Tread: Outer");
    expect(treadTitle).toBeTruthy();
    expect(getByLabelText("Inspect, 2 thirty-seconds of an inch")).toBeTruthy();
    expect(
      getByLabelText(
        "Top view of a tire with three measurement grooves. Outer is on the left.",
      ),
    ).toBeTruthy();
    // Default test window is 750 × 1334 (large, portrait): 220 cap × 0.85.
    expect(StyleSheet.flatten(treadResult.props.style)).toMatchObject({
      width: 187,
      height: 187,
    });
  });

  it("shows a tread result from a single groove reading", async () => {
    mockedGetWheelMetadataForSession.mockReturnValue([
      {
        id: 1,
        sessionId: "session-1",
        wheelLocation: "driver_rear",
        brakeLiningMm: null,
        outerPadMm: null,
        innerPadMm: null,
        outerTreadMm: null,
        centerTreadMm: (9 * 25.4) / 32,
        innerTreadMm: null,
        isInvalid: 0,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ]);
    const { findByLabelText, getByLabelText } = render(<SessionDetailScreen />);

    fireEvent.press(await findByLabelText("Show tread inspection"));

    expect(
      getByLabelText(
        "Driver Rear minimum tread, Center, 9 thirty-seconds of an inch, Good. Measure again",
      ),
    ).toBeTruthy();
  });

  it("sets a shadow class on both mode tabs so switching never upgrades them", () => {
    const { getByLabelText } = render(<SessionDetailScreen />);

    expect(getByLabelText("Show brake inspection").props.className).toContain(
      "shadow-sm",
    );
    expect(getByLabelText("Show tread inspection").props.className).toContain(
      "shadow-none",
    );

    fireEvent.press(getByLabelText("Show tread inspection"));

    expect(getByLabelText("Show brake inspection").props.className).toContain(
      "shadow-none",
    );
    expect(getByLabelText("Show tread inspection").props.className).toContain(
      "shadow-sm",
    );
  });

  it.each([
    // [window width, window height, expected card size]
    [360, 740, 92], // narrow phone, portrait: fits beside the car, then × 0.85
    [932, 430, 96], // phone, landscape: capped, so cards stay near the car
  ])(
    "sizes wheel cards for a %i × %i window",
    (width, height, expected) => {
      const dimensions = jest
        .spyOn(
          jest.requireActual<{ default: () => object }>(
            "react-native/Libraries/Utilities/useWindowDimensions",
          ),
          "default",
        )
        .mockReturnValue({ width, height, scale: 2, fontScale: 1 });

      const { getByLabelText } = render(<SessionDetailScreen />);

      expect(
        StyleSheet.flatten(getByLabelText("Capture Driver Front photo").props.style),
      ).toMatchObject({ width: expected, height: expected });
      dimensions.mockRestore();
    },
  );

  it.each([
    // [window width, window height, title, beside Vehicle Information?]
    [1180, 820, "Additional Information", true], // iPad landscape: top row
    [1180, 820, "Notes", false], // landscape: beside the wheels
    [820, 1180, "Additional Information", false], // iPad portrait: one column
  ])(
    "for a %i × %i window places %s beside Vehicle Information: %s",
    (width, height, title, besideVehicle) => {
      const dimensions = jest
        .spyOn(
          jest.requireActual<{ default: () => object }>(
            "react-native/Libraries/Utilities/useWindowDimensions",
          ),
          "default",
        )
        .mockReturnValue({ width, height, scale: 2, fontScale: 1 });

      const { getByText } = render(<SessionDetailScreen />);

      // The closest element containing both titles is the two-column row
      // when they sit side by side, and the scroll content otherwise.
      const ancestors = new Set();
      for (
        let node = getByText("Vehicle Information").parent;
        node;
        node = node.parent
      ) {
        ancestors.add(node);
      }
      let shared = getByText(title).parent;
      while (shared && !ancestors.has(shared)) shared = shared.parent;
      const className = String(shared?.props.className ?? "");
      expect(className.includes("flex-row")).toBe(besideVehicle);
      dimensions.mockRestore();
    },
  );

  it.each([
    [1180, 820], // landscape: in the column beside the wheels
    [820, 1180], // portrait
  ])("puts Notes between Additional Information and Brake Pad Measurements for a %i × %i window", (width, height) => {
    const dimensions = jest
      .spyOn(
        jest.requireActual<{ default: () => object }>(
          "react-native/Libraries/Utilities/useWindowDimensions",
        ),
        "default",
      )
      .mockReturnValue({ width, height, scale: 2, fontScale: 1 });

    const { getByText, toJSON } = render(<SessionDetailScreen />);

    expect(getByText("Brake Pad Measurements")).toBeTruthy();
    const rendered = JSON.stringify(toJSON());
    expect(rendered.indexOf('"Notes"')).toBeLessThan(
      rendered.indexOf('"Brake Pad Measurements"'),
    );
    expect(rendered.indexOf('"Notes"')).toBeGreaterThan(
      rendered.indexOf('"Additional Information"'),
    );
    dimensions.mockRestore();
  });

  it("shows Tire Information only in Tires mode and saves its fields", () => {
    const { getByLabelText, queryByLabelText } = render(<SessionDetailScreen />);

    expect(queryByLabelText("Tire Make")).toBeNull();
    fireEvent.press(getByLabelText("Show tread inspection"));

    fireEvent.changeText(getByLabelText("Tire Make"), "Michelin");
    fireEvent.changeText(getByLabelText("Tire size"), "225/45r17");
    fireEvent.changeText(getByLabelText("DOT year"), "2020");

    expect(mockedUpdateSession).toHaveBeenCalledWith(
      "session-1",
      expect.objectContaining({ tireMake: "Michelin" }),
    );
    expect(mockedUpdateSession).toHaveBeenCalledWith(
      "session-1",
      expect.objectContaining({ tireSize: "225/45R17" }),
    );
    expect(mockedUpdateSession).toHaveBeenCalledWith(
      "session-1",
      expect.objectContaining({ tireYear: 2020 }),
    );
    expect(queryByLabelText("Driver Front outer brake pad mm")).toBeNull();
    expect(queryByLabelText("Brake Pad Measurements")).toBeNull();
  });

  it("suggests vehicle makes and models, as New Inspection does", () => {
    mockedGetSessionById.mockReturnValue({ ...BASE_SESSION, make: null, model: null });
    mockedSearchVehicleMakes.mockReturnValue([{ id: 1, name: "Honda" }]);
    mockedSearchVehicleModels.mockReturnValue([{ id: 7, name: "Civic", make: "Honda" }]);
    const { getByLabelText, queryByLabelText } = render(<SessionDetailScreen />);

    // A model names its make: picking one with no make entered fills both.
    fireEvent.changeText(getByLabelText("Vehicle model"), "Civ");
    expect(mockedSearchVehicleModels).toHaveBeenLastCalledWith("Civ", "");
    fireEvent.press(getByLabelText("Use Civic, Honda"));
    expect(getByLabelText("Vehicle model").props.value).toBe("Civic");
    expect(getByLabelText("Vehicle make").props.value).toBe("Honda");
    expect(mockedUpdateSession).toHaveBeenLastCalledWith(
      "session-1",
      expect.objectContaining({ make: "Honda", model: "Civic" }),
    );
    expect(queryByLabelText("Vehicle model suggestions")).toBeNull();

    // With a make entered, models are searched within it.
    fireEvent.changeText(getByLabelText("Vehicle make"), "Hon");
    expect(mockedSearchVehicleMakes).toHaveBeenLastCalledWith("Hon");
    fireEvent.press(getByLabelText("Use Honda"));
    fireEvent.changeText(getByLabelText("Vehicle model"), "Acc");
    expect(mockedSearchVehicleModels).toHaveBeenLastCalledWith("Acc", "Honda");

    // A list that would only repeat what the field says isn't shown.
    fireEvent(getByLabelText("Vehicle make"), "focus");
    expect(getByLabelText("Vehicle make").props.value).toBe("Honda");
    expect(queryByLabelText("Vehicle make suggestions")).toBeNull();
  });

  it("suggests the usual wheel lock key places, and takes any other", () => {
    const { getByLabelText } = render(<SessionDetailScreen />);

    fireEvent.changeText(getByLabelText("Wheel lock key location"), "cup");
    fireEvent.press(getByLabelText("Use Cup holder"));
    expect(getByLabelText("Wheel lock key location").props.value).toBe("Cup holder");
    expect(mockedUpdateSession).toHaveBeenLastCalledWith(
      "session-1",
      expect.objectContaining({ wheelLockKeyLocation: "Cup holder" }),
    );

    fireEvent.changeText(getByLabelText("Wheel lock key location"), "Hanging on the mirror");
    expect(mockedUpdateSession).toHaveBeenLastCalledWith(
      "session-1",
      expect.objectContaining({ wheelLockKeyLocation: "Hanging on the mirror" }),
    );
  });

  it("suggests vehicle locations, and takes any other", () => {
    const { getByLabelText } = render(<SessionDetailScreen />);

    fireEvent.changeText(getByLabelText("Vehicle location"), "rea");
    fireEvent.press(getByLabelText("Use Rear"));
    expect(mockedUpdateSession).toHaveBeenLastCalledWith(
      "session-1",
      expect.objectContaining({ vehicleLocation: "Rear" }),
    );

    fireEvent.changeText(getByLabelText("Vehicle location"), "Lot B");
    expect(mockedUpdateSession).toHaveBeenLastCalledWith(
      "session-1",
      expect.objectContaining({ vehicleLocation: "Lot B" }),
    );
  });

  it("suggests tire models, and a picked model fills in an empty make", () => {
    const { getByLabelText, queryByLabelText } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Show tread inspection"));

    fireEvent.changeText(getByLabelText("Tire Model"), "altimax rt45");
    fireEvent.press(getByLabelText("Use ALTIMAX RT45, General"));

    expect(getByLabelText("Tire Model").props.value).toBe("ALTIMAX RT45");
    expect(getByLabelText("Tire Make").props.value).toBe("General");
    expect(mockedUpdateSession).toHaveBeenLastCalledWith(
      "session-1",
      expect.objectContaining({ tireMake: "General", tireModel: "ALTIMAX RT45" }),
    );
    expect(queryByLabelText("Tire Model suggestions")).toBeNull();
  });

  it("suggests only the entered make's models, and keeps that make", () => {
    const { getByLabelText, queryByLabelText } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Show tread inspection"));

    fireEvent.changeText(getByLabelText("Tire Make"), "mich");
    fireEvent.press(getByLabelText("Use Michelin"));
    fireEvent.changeText(getByLabelText("Tire Model"), "altimax");
    // General's Altimax isn't a Michelin.
    expect(queryByLabelText("Tire Model suggestions")).toBeNull();
    fireEvent.changeText(getByLabelText("Tire Model"), "defender ltx");
    fireEvent.press(getByLabelText("Use DEFENDER LTX, Michelin"));

    expect(getByLabelText("Tire Make").props.value).toBe("Michelin");
    expect(getByLabelText("Tire Model").props.value).toBe("DEFENDER LTX");
    expect(mockedUpdateSession).toHaveBeenLastCalledWith(
      "session-1",
      expect.objectContaining({ tireModel: "DEFENDER LTX" }),
    );

    // Leaving the field closes its suggestions.
    fireEvent.changeText(getByLabelText("Tire Make"), "Mich");
    expect(getByLabelText("Tire Make suggestions")).toBeTruthy();
    fireEvent(getByLabelText("Tire Make"), "blur");
    expect(queryByLabelText("Tire Make suggestions")).toBeNull();
  });

  it("floats the suggestions over the page, for touches too, without closing the keyboard", () => {
    const screen = render(<SessionDetailScreen />);
    const { getByLabelText, queryByLabelText } = screen;
    fireEvent.press(getByLabelText("Show tread inspection"));
    // The styles of every view around the field, from the input up.
    const viewsAroundField = () => {
      const styles: string[] = [];
      for (let node = getByLabelText("Tire Make").parent; node; node = node.parent) {
        styles.push(JSON.stringify(StyleSheet.flatten(node.props.style) ?? null));
      }
      return styles;
    };
    // The page's spacer below the content: the keyboard's height plus room
    // for a list hanging past the content.
    const spacerHeight = () => {
      const [page] = screen.UNSAFE_getAllByType(ScrollView);
      const children = (page.props.children as ({ props: { style?: { height?: number } } } | null)[])
        .filter(Boolean);
      return children.find((child) => child?.props.style?.height !== undefined)?.props.style?.height;
    };

    fireEvent(getByLabelText("Tire Make"), "focus");
    const before = viewsAroundField();
    fireEvent.changeText(getByLabelText("Tire Make"), "mich");
    const list = getByLabelText("Tire Make suggestions");
    expect(viewsAroundField()).toEqual(before);

    // The list is drawn after the page's content, over it, not in the field.
    let floating = list.parent;
    while (floating && !floating.props.onLayout) floating = floating.parent;
    expect(within(floating!).queryByLabelText("Tire Make")).toBeNull();
    fireEvent(floating!, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 220 } } });
    expect(spacerHeight()).toBe(220);
    // Android hands touches to raised views first, and the field cards are
    // raised by their shadow-sm (elevation 1): the list is raised higher, or
    // a drag on it over a card scrolls the page instead of the list.
    expect(StyleSheet.flatten(floating!.props.style).elevation).toBeGreaterThan(1);

    // Touching the list, rows or not, never counts as a tap outside the
    // field, which would close the keyboard.
    expect(list.props.onStartShouldSetResponder()).toBe(true);
    expect(list.props.onResponderTerminationRequest()).toBe(false);
    expect(list.findByType(ScrollView).props.keyboardShouldPersistTaps).toBe("always");

    fireEvent(getByLabelText("Tire Make"), "blur");
    expect(queryByLabelText("Tire Make suggestions")).toBeNull();
    expect(viewsAroundField()).toEqual(before);
    expect(spacerHeight()).toBe(0);
  });

  it("lists every match up to 50, in a list that scrolls", () => {
    const { getByLabelText } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Show tread inspection"));

    fireEvent.changeText(getByLabelText("Tire Model"), "touring");
    const list = getByLabelText("Tire Model suggestions");
    expect(within(list).getAllByRole("button")).toHaveLength(50);
    expect(list.findByType(ScrollView)).toBeTruthy();
  });

  it("formats the tire size as it's typed and suggests the sizes NHTSA lists", () => {
    const { getByLabelText, queryByLabelText } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Show tread inspection"));

    fireEvent.changeText(getByLabelText("Tire size"), "2154517");
    expect(getByLabelText("Tire size").props.value).toBe("215/45R17");
    expect(mockedUpdateSession).toHaveBeenLastCalledWith(
      "session-1",
      expect.objectContaining({ tireSize: "215/45R17" }),
    );
    expect(queryByLabelText("Size suggestions")).toBeNull();

    fireEvent.changeText(getByLabelText("Tire size"), "21555");
    expect(getByLabelText("Tire size").props.value).toBe("215/55");
    fireEvent.press(getByLabelText("Use 215/55R17"));
    expect(getByLabelText("Tire size").props.value).toBe("215/55R17");
    expect(mockedUpdateSession).toHaveBeenLastCalledWith(
      "session-1",
      expect.objectContaining({ tireSize: "215/55R17" }),
    );
    expect(queryByLabelText("Size suggestions")).toBeNull();

    // The load index and speed rating follow, spaced.
    fireEvent.changeText(getByLabelText("Tire size"), "215/55R1794v");
    expect(mockedUpdateSession).toHaveBeenLastCalledWith(
      "session-1",
      expect.objectContaining({ tireSize: "215/55R17 94V" }),
    );
  });

  it("fills tire fields from a tire scan and shows when it was made", () => {
    jest.useFakeTimers({ now: new Date(2026, 10, 25) });
    const { getByLabelText, getByTestId, queryByTestId } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Show tread inspection"));

    fireEvent.press(getByLabelText("Tire scan"));
    expect(mockScanModals.tire.visible).toBe(true);
    act(() =>
      mockScanModals.tire.onResult({
        brand: "General",
        model: "AltiMAX RT45",
        size: "235/45R19",
        loadSpeed: "95H",
        dot: { week: 11, year: 2023 },
      }),
    );

    // One save for the whole scan
    expect(mockedUpdateSession).toHaveBeenCalledTimes(1);
    expect(mockedUpdateSession).toHaveBeenCalledWith(
      "session-1",
      expect.objectContaining({
        tireMake: "General",
        tireModel: "AltiMAX RT45",
        tireSize: "235/45R19 95H",
        tireYear: 2023,
      }),
    );
    expect(mockScanModals.tire.visible).toBe(false);
    expect(getByLabelText("Tire Model").props.value).toBe("AltiMAX RT45");
    expect(getByTestId("tire-dot-note").props.children).toBe(
      "Made week 11 of 2023, 3 years 8 months old.",
    );
    // A corrected year makes the scan's note stale.
    fireEvent.changeText(getByLabelText("DOT year"), "2020");
    expect(queryByTestId("tire-dot-note")).toBeNull();
    jest.useRealTimers();
  });

  it("keeps what the tech entered when a tire scan reads nothing for it", () => {
    mockedGetSessionById.mockReturnValue({ ...BASE_SESSION, tireYear: 2019 });
    const { getByLabelText, getByTestId } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Show tread inspection"));

    fireEvent.press(getByLabelText("Tire scan"));
    act(() =>
      mockScanModals.tire.onResult({
        brand: "Kenda",
        model: null,
        size: null,
        loadSpeed: null,
        dot: null,
      }),
    );

    const saved = mockedUpdateSession.mock.calls[0][1];
    expect(saved).toEqual(expect.objectContaining({ tireMake: "Kenda" }));
    expect(saved).not.toHaveProperty("tireYear");
    expect(getByLabelText("DOT year").props.value).toBe("2019");
    expect(getByTestId("tire-dot-note").props.children).toBe(
      "DOT date not read: scan the tire again and use the scan button beside DOT date.",
    );
  });

  it("puts a rating read without a size with the size already entered", () => {
    mockedGetSessionById.mockReturnValue({ ...BASE_SESSION, tireSize: "225/45R17 94W" });
    const { getByLabelText } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Show tread inspection"));

    fireEvent.press(getByLabelText("Tire scan"));
    act(() =>
      mockScanModals.tire.onResult({ brand: "Kenda", model: null, size: null, loadSpeed: "95H", dot: null }),
    );

    expect(mockedUpdateSession.mock.calls[0][1]).toEqual(expect.objectContaining({ tireSize: "225/45R17 95H" }));
    expect(getByLabelText("Tire size").props.value).toBe("225/45R17 95H");
  });

  it("fills a rating alone when no size was entered, for the tech to add the size", () => {
    const { getByLabelText } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Show tread inspection"));

    fireEvent.press(getByLabelText("Tire scan"));
    act(() =>
      mockScanModals.tire.onResult({ brand: null, model: null, size: null, loadSpeed: "95H", dot: null }),
    );

    expect(getByLabelText("Tire size").props.value).toBe("95H");
  });

  it("has one scan button for the tire, beside Tire Model", () => {
    const { getAllByLabelText, getByLabelText, queryByLabelText } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Show tread inspection"));

    expect(getAllByLabelText("Tire scan")).toHaveLength(1);
    expect(queryByLabelText("DOT scan")).toBeNull();
    // In the Tire Model field: the closest container holding the button and
    // Tire Model holds no other field.
    let field = getByLabelText("Tire scan").parent;
    while (field && !within(field).queryByLabelText("Tire Model")) field = field.parent;
    expect(field !== null && !within(field).queryByLabelText("Tire Make")).toBe(true);
  });

  it("keeps typed values when the inspection reloads", () => {
    let photoStatusListener: (photoId: string) => void = () => {};
    jest
      .mocked(onPhotoStatusChange)
      .mockImplementation((listener) => {
        photoStatusListener = listener;
        return () => {};
      });
    const { getByLabelText } = render(<SessionDetailScreen />);

    fireEvent.changeText(getByLabelText("VIN"), "1HGCM826");
    act(() => photoStatusListener("photo-1"));

    expect(getByLabelText("VIN").props.value).toBe("1HGCM826");
  });

  it("does not save a tire year that is not 4 digits", () => {
    const { getByLabelText, getByText } = render(<SessionDetailScreen />);

    fireEvent.press(getByLabelText("Show tread inspection"));
    const tireYear = getByLabelText("DOT year");
    fireEvent.changeText(tireYear, "20");
    fireEvent(tireYear, "blur");

    expect(mockedUpdateSession).not.toHaveBeenCalled();
    expect(getByText("Year must be 4 digits.")).toBeTruthy();
  });

  it("opens the Report Issue sheet and saves the report on Submit", () => {
    const { getByLabelText, getByText, queryByText } = render(
      <SessionDetailScreen />,
    );

    expect(getByText("Report an issue")).toBeTruthy();
    fireEvent.press(getByLabelText("Report an issue"));

    // Reason is a dropdown: closed until opened, closes again on pick.
    expect(queryByText("Steel wheels blocking caliper")).toBeNull();
    fireEvent.press(getByLabelText("Reason, Select a reason"));
    fireEvent.press(getByLabelText("Drum brakes"));
    expect(queryByText("Steel wheels blocking caliper")).toBeNull();
    expect(getByLabelText("Reason, Drum brakes")).toBeTruthy();
    fireEvent.press(getByLabelText("Driver Rear"));
    fireEvent.press(getByLabelText("Passenger Rear"));
    fireEvent.changeText(getByLabelText("Issue notes"), " Drums on the rear ");
    fireEvent.press(getByLabelText("Submit issue report"));

    expect(mockedUpdateSession).toHaveBeenCalledWith(
      "session-1",
      expect.objectContaining({
        failureReason: "Drum brakes",
        failureNotes: "Drums on the rear",
        failureWheels: JSON.stringify(["driver_rear", "passenger_rear"]),
      }),
    );
    expect(queryByText("Submit")).toBeNull();
    expect(getByText("Issue reported")).toBeTruthy();
    expect(mockMarkSessionComplete).not.toHaveBeenCalled();
  });

  it("opens the sheet with the saved report and Cancel closes without saving", async () => {
    mockedGetSessionById.mockReturnValue({
      ...BASE_SESSION,
      failureReason: "Other",
      failureWheels: JSON.stringify(["driver_front"]),
      failureNotes: "Lug nut stuck",
    });
    const { getByLabelText, queryByLabelText } = render(<SessionDetailScreen />);

    fireEvent.press(getByLabelText("Edit issue report"));

    expect(getByLabelText("Reason, Other")).toBeTruthy();
    expect(getByLabelText("Driver Front").props.accessibilityState).toMatchObject(
      { checked: true },
    );
    expect(getByLabelText("Issue notes").props.value).toBe("Lug nut stuck");

    fireEvent.press(getByLabelText("Cancel report issue"));
    await waitFor(() =>
      expect(queryByLabelText("Submit issue report")).toBeNull(),
    );
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });

  it("Finish goes straight Home with no prompt", () => {
    const { getByLabelText, queryByText } = render(<SessionDetailScreen />);

    fireEvent.press(getByLabelText("Finish inspection"));

    expect(mockRouterDismissTo).toHaveBeenCalledWith("/");
    expect(queryByText("Review Report")).toBeNull();
    // Completing and syncing happen when the screen unmounts, as for Back.
    expect(mockMarkSessionComplete).not.toHaveBeenCalled();
  });

  it("completes and syncs the inspection when the user leaves it", () => {
    const { unmount } = render(<SessionDetailScreen />);

    unmount();

    expect(mockMarkSessionComplete).toHaveBeenCalledWith("session-1");
    expect(mockSyncAllDirty).toHaveBeenCalledTimes(1);
    expect(mockMarkSessionComplete.mock.invocationCallOrder[0]).toBeLessThan(
      mockSyncAllDirty.mock.invocationCallOrder[0],
    );
  });
});

describe("Installed tires (Installed tab)", () => {
  const SESSION_WITH_TIRES: Session = {
    ...BASE_SESSION,
    tireMake: "Goodyear",
    tireModel: "Assurance",
    tireYear: 2021,
    tireSize: "215/55R17 94V",
  };
  // Added, with details and the driver front measured at 10, 11 and 10/32".
  const MICHELIN_SET: InstalledTires = withInstalledTreadDepths(
    {
      ...emptyInstalledTires(),
      isAdded: true,
      make: "Michelin",
      model: "Defender2",
      dotYear: 2026,
      size: "225/45R17 94V",
    },
    "driver_front",
    {
      outer: convertThirtySecondsToMm(10),
      center: convertThirtySecondsToMm(11),
      inner: convertThirtySecondsToMm(10),
    },
  );
  const openInstalledTab = (screen: ReturnType<typeof render>) =>
    fireEvent.press(screen.getByLabelText("Add installed tires tab"));

  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseLocalSearchParams.mockReturnValue({ sessionId: "session-1" });
    mockedGetSessionById.mockReturnValue(BASE_SESSION);
    mockedGetWheelMetadataForSession.mockReturnValue([]);
    mockedUpdateSession.mockReturnValue(BASE_SESSION);
    mockGetPhotoBySessionAndWheel.mockReturnValue(undefined);
    mockSyncAllDirty.mockResolvedValue(undefined);
  });

  it("starts with two tabs and a quiet button that adds the Installed tab", () => {
    const screen = render(<SessionDetailScreen />);
    const { getByLabelText, getByText, queryByLabelText } = screen;

    // Brakes and Tires only, until the tech asks for the third tab.
    expect(queryByLabelText("Show installed tires")).toBeNull();
    expect(getByLabelText("Show brake inspection")).toBeTruthy();
    expect(getByLabelText("Show tread inspection")).toBeTruthy();

    openInstalledTab(screen);

    expect(getByLabelText("Show installed tires").props.accessibilityState).toEqual({
      selected: true,
    });
    expect(getByText("Installed Tire Information")).toBeTruthy();
    expect(queryByLabelText("Add installed tires tab")).toBeNull();
    // The added tab is kept for the inspection.
    expect(loadInstalledTires("session-1").isAdded).toBe(true);
  });

  it("saves the new tires on the device, never to the inspection", () => {
    const screen = render(<SessionDetailScreen />);
    const { getByLabelText, getByText } = screen;
    openInstalledTab(screen);

    fireEvent.changeText(getByLabelText("Installed tire make"), "Bridgestone");
    fireEvent.changeText(getByLabelText("Installed tire size"), "235/40r18");
    fireEvent.changeText(getByLabelText("Installed tire DOT year"), "26");
    fireEvent(getByLabelText("Installed tire DOT year"), "blur");
    expect(getByText("Year must be 4 digits.")).toBeTruthy();
    fireEvent.changeText(getByLabelText("Installed tire DOT year"), "2026");

    expect(loadInstalledTires("session-1")).toMatchObject({
      make: "Bridgestone",
      size: "235/40R18",
      dotYear: 2026,
    });
    expect(mockedUpdateSession).not.toHaveBeenCalled();
    expect(mockUpsertWheelMetadata).not.toHaveBeenCalled();
  });

  it("suggests the new tires' model, filling in an empty make", () => {
    const screen = render(<SessionDetailScreen />);
    const { getByLabelText } = screen;
    openInstalledTab(screen);

    fireEvent.changeText(getByLabelText("Installed tire model"), "defender ltx m/s 2");
    fireEvent.press(getByLabelText("Use DEFENDER LTX M/S 2, Michelin"));

    expect(loadInstalledTires("session-1")).toMatchObject({
      make: "Michelin",
      model: "DEFENDER LTX M/S 2",
    });
    expect(getByLabelText("Installed tire make").props.value).toBe("Michelin");
    expect(getByLabelText("Installed tire model").props.value).toBe("DEFENDER LTX M/S 2");
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });

  it("formats the new tires' size as it's typed and suggests sizes", () => {
    const screen = render(<SessionDetailScreen />);
    const { getByLabelText } = screen;
    openInstalledTab(screen);

    fireEvent.changeText(getByLabelText("Installed tire size"), "23540");
    expect(getByLabelText("Installed tire size").props.value).toBe("235/40");
    fireEvent.press(getByLabelText("Use 235/40R18"));

    expect(getByLabelText("Installed tire size").props.value).toBe("235/40R18");
    expect(loadInstalledTires("session-1")).toMatchObject({ size: "235/40R18" });
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });

  it("copies every current tire field, DOT year included", () => {
    mockedGetSessionById.mockReturnValue(SESSION_WITH_TIRES);
    const screen = render(<SessionDetailScreen />);
    openInstalledTab(screen);

    fireEvent.press(
      screen.getByLabelText(
        "Copy make, model, DOT year and size from the current tires",
      ),
    );

    expect(screen.getByLabelText("Installed tire make").props.value).toBe("Goodyear");
    expect(screen.getByLabelText("Installed tire model").props.value).toBe(
      "Assurance",
    );
    expect(screen.getByLabelText("Installed tire DOT year").props.value).toBe("2021");
    expect(screen.getByLabelText("Installed tire size").props.value).toBe(
      "215/55R17 94V",
    );
    expect(loadInstalledTires("session-1")).toMatchObject({
      make: "Goodyear",
      model: "Assurance",
      dotYear: 2021,
      size: "215/55R17 94V",
    });
  });

  it("fills the new tires from their own scan, leaving the current tires alone", () => {
    const screen = render(<SessionDetailScreen />);
    const { getByLabelText, queryByTestId } = screen;
    openInstalledTab(screen);

    fireEvent.press(getByLabelText("Installed tire scan"));
    expect(mockScanModals.tire.visible).toBe(true);
    act(() =>
      mockScanModals.tire.onResult({
        brand: "Michelin",
        model: "Defender2",
        size: "225/45R17",
        loadSpeed: "94V",
        dot: { week: 3, year: 2026 },
      }),
    );

    expect(mockScanModals.tire.visible).toBe(false);
    expect(loadInstalledTires("session-1")).toMatchObject({
      make: "Michelin",
      model: "Defender2",
      size: "225/45R17 94V",
      dotYear: 2026,
    });
    expect(getByLabelText("Installed tire model").props.value).toBe("Defender2");
    expect(mockedUpdateSession).not.toHaveBeenCalled();
    expect(queryByTestId("tire-dot-note")).toBeNull();
  });

  it("opens the new tire's tread screen from the Installed tab's wheels", () => {
    saveInstalledTires("session-1", MICHELIN_SET);
    const { getByLabelText, getByText, queryByLabelText } = render(
      <SessionDetailScreen />,
    );

    // Already recording installed tires: the tab is there from the start.
    expect(queryByLabelText("Add installed tires tab")).toBeNull();
    fireEvent.press(getByLabelText("Show installed tires"));
    expect(getByText("Installed Tire Information")).toBeTruthy();
    fireEvent.press(
      getByLabelText(
        "Driver Front minimum tread, Outer, 10 thirty-seconds of an inch, Good. Measure again",
      ),
    );
    expect(mockRouterPush).toHaveBeenLastCalledWith({
      pathname: "/tread-depth",
      params: {
        sessionId: "session-1",
        wheelLocation: "driver_front",
        tireSet: "installed",
      },
    });

    // The Tires tab still measures the current tire.
    fireEvent.press(getByLabelText("Show tread inspection"));
    fireEvent.press(getByLabelText("Measure Driver Front tread depth"));
    expect(mockRouterPush).toHaveBeenLastCalledWith({
      pathname: "/tread-depth",
      params: { sessionId: "session-1", wheelLocation: "driver_front" },
    });
  });

  it("takes the tab away when installed tires with nothing entered are removed", () => {
    const alertSpy = jest.spyOn(Alert, "alert");
    const screen = render(<SessionDetailScreen />);
    const { getByLabelText, queryByLabelText } = screen;
    openInstalledTab(screen);

    // Nothing entered yet, so it goes without asking.
    fireEvent.press(getByLabelText("Remove installed tires"));

    expect(alertSpy).not.toHaveBeenCalled();
    expect(queryByLabelText("Show installed tires")).toBeNull();
    expect(getByLabelText("Show tread inspection").props.accessibilityState).toEqual({
      selected: true,
    });
    expect(getByLabelText("Add installed tires tab")).toBeTruthy();
    expect(loadInstalledTires("session-1").isAdded).toBe(false);
    alertSpy.mockRestore();
  });

  it("asks before removing installed tires that have values", () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    saveInstalledTires("session-1", MICHELIN_SET);
    const { getByLabelText, queryByLabelText } = render(<SessionDetailScreen />);
    fireEvent.press(getByLabelText("Show installed tires"));

    fireEvent.press(getByLabelText("Remove installed tires"));
    expect(loadInstalledTires("session-1").make).toBe("Michelin");
    const buttons = alert.mock.calls[0][2] as AlertButton[];
    act(() => buttons.find(({ text }) => text === "Remove")?.onPress?.());

    expect(queryByLabelText("Show installed tires")).toBeNull();
    expect(getByLabelText("Add installed tires tab")).toBeTruthy();
    expect(loadInstalledTires("session-1").make).toBeNull();
    alert.mockRestore();
  });
});
