import { act, fireEvent, render, within } from "@testing-library/react-native";

import CreateSessionScreen from "../app/create-session";
import type { PlateScanResult, VinScanResult } from "../services/vehicleScan";

const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockCreateSession = jest.fn();
const mockSearchVehicleMakes = jest.fn();
const mockSearchVehicleModels = jest.fn();
const mockScanModals: {
  plate: { visible: boolean; onResult?: (result: PlateScanResult) => void };
  vin: { visible: boolean; onResult?: (result: VinScanResult) => void };
} = { plate: { visible: false }, vin: { visible: false } };

// The real icon loads its font asynchronously, which warns outside act()
jest.mock("@expo/vector-icons/Ionicons", () => () => null);

jest.mock("../components/ScanModal", () => ({
  ScanModal: (
    props:
      | {
          mode: "plate";
          visible: boolean;
          onResult(result: PlateScanResult): void;
        }
      | { mode: "vin"; visible: boolean; onResult(result: VinScanResult): void },
  ) => {
    if (props.mode === "plate") {
      mockScanModals.plate = { visible: props.visible, onResult: props.onResult };
    } else {
      mockScanModals.vin = { visible: props.visible, onResult: props.onResult };
    }
    return null;
  },
}));

const mockDecodeVin = jest.fn();
jest.mock("../services/vehicleScan", () => ({
  decodeVin: (...args: unknown[]) => mockDecodeVin(...args),
}));

jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: mockReplace, back: mockBack }),
}));

jest.mock("../db/queries", () => ({
  createSession: (...args: unknown[]) => mockCreateSession(...args),
  searchVehicleMakes: (...args: unknown[]) => mockSearchVehicleMakes(...args),
  searchVehicleModels: (...args: unknown[]) => mockSearchVehicleModels(...args),
}));

jest.mock("expo-crypto", () => ({ randomUUID: () => "session-new" }));

jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ status: "denied" }),
  getCurrentPositionAsync: jest.fn(),
}));

describe("create-session workflow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchVehicleMakes.mockReturnValue([]);
    mockSearchVehicleModels.mockReturnValue([]);
    mockCreateSession.mockReturnValue({ id: "session-new" });
    // Pending by default so tests that don't care never see a late update.
    mockDecodeVin.mockReturnValue(new Promise(() => undefined));
  });

  it("looks up vehicle details for a VIN typed in by hand", async () => {
    mockDecodeVin.mockResolvedValue({
      make: "Honda",
      model: "Accord",
      year: 2003,
    });
    const { getByLabelText, findByTestId, queryByTestId } = render(
      <CreateSessionScreen />,
    );

    fireEvent.changeText(getByLabelText("VIN"), "1hgcm82633a00435");
    expect(mockDecodeVin).not.toHaveBeenCalled();

    fireEvent.changeText(getByLabelText("VIN"), "1hgcm82633a004352");
    expect(await findByTestId("vin-decode-status")).toBeTruthy();
    await act(async () => undefined);

    expect(mockDecodeVin).toHaveBeenCalledTimes(1);
    expect(mockDecodeVin).toHaveBeenCalledWith("1HGCM82633A004352");
    expect(getByLabelText("Vehicle make").props.value).toBe("Honda");
    expect(getByLabelText("Vehicle model").props.value).toBe("Accord");
    expect(getByLabelText("Vehicle year").props.value).toBe("2003");
    expect(queryByTestId("vin-decode-status")).toBeNull();
  });

  it("keeps typed details a manual VIN lookup did not return", async () => {
    mockDecodeVin.mockResolvedValue({ make: null, model: null, year: null });
    const { getByLabelText } = render(<CreateSessionScreen />);

    fireEvent.changeText(getByLabelText("Vehicle make"), "Toyota");
    fireEvent.changeText(getByLabelText("VIN"), "1HGCM82633A004352");
    await act(async () => undefined);

    expect(getByLabelText("Vehicle make").props.value).toBe("Toyota");
  });

  it("ignores a lookup for a VIN that was edited before it finished", async () => {
    let resolveDecode!: (details: object) => void;
    mockDecodeVin.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDecode = resolve;
      }),
    );
    const { getByLabelText } = render(<CreateSessionScreen />);

    fireEvent.changeText(getByLabelText("VIN"), "1HGCM82633A004352");
    fireEvent.changeText(getByLabelText("VIN"), "1HGCM82633A00435");
    await act(async () => {
      resolveDecode({ make: "Honda", model: "Accord", year: 2003 });
    });

    expect(getByLabelText("Vehicle make").props.value).toBe("");
  });

  it("does not look up a scanned VIN again", () => {
    const { getByLabelText } = render(<CreateSessionScreen />);

    fireEvent.press(getByLabelText("Scan VIN"));
    act(() => {
      mockScanModals.vin.onResult?.({
        vin: "4T1B11HKXKU000001",
        make: "Toyota",
        model: "Camry",
        year: 2019,
      });
    });

    expect(mockDecodeVin).not.toHaveBeenCalled();
  });

  it("shows every field on one page", () => {
    const { getByLabelText, getByText } = render(<CreateSessionScreen />);

    for (const label of [
      "Vehicle identifier",
      "License plate",
      "VIN",
      "Vehicle make",
      "Vehicle model",
      "Vehicle year",
      "Vehicle mileage",
      "Wheel lock key location",
      "Vehicle location",
    ]) {
      expect(getByLabelText(label)).toBeTruthy();
    }
    expect(getByText("Enter at least one vehicle identifier.")).toBeTruthy();
  });

  it("saves the wheel lock key and vehicle locations", () => {
    const { getByLabelText } = render(<CreateSessionScreen />);

    fireEvent.changeText(getByLabelText("Vehicle identifier"), "UNIT-42");
    fireEvent.changeText(getByLabelText("Wheel lock key location"), " Trunk ");
    fireEvent.changeText(getByLabelText("Vehicle location"), "Spot 4");
    fireEvent.press(getByLabelText("Start inspection"));

    expect(mockCreateSession).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: "UNIT-42",
        wheelLockKeyLocation: "Trunk",
        vehicleLocation: "Spot 4",
      }),
      undefined,
    );
  });

  it("suggests the usual wheel lock key places, and takes any other", () => {
    const { getByLabelText, queryByLabelText } = render(<CreateSessionScreen />);
    const field = getByLabelText("Wheel lock key location");

    // The whole list as soon as the empty field is tapped.
    fireEvent(field, "focus");
    expect(
      within(getByLabelText("Wheel lock key location suggestions")).getAllByRole("button"),
    ).toHaveLength(11);
    fireEvent.changeText(field, "glove");
    fireEvent.press(getByLabelText("Use Glove box"));
    expect(getByLabelText("Wheel lock key location").props.value).toBe("Glove box");
    expect(queryByLabelText("Wheel lock key location suggestions")).toBeNull();

    // A place of the tech's own is kept as typed.
    fireEvent.changeText(getByLabelText("Vehicle identifier"), "UNIT-42");
    fireEvent.changeText(getByLabelText("Wheel lock key location"), "Under the driver mat");
    expect(queryByLabelText("Wheel lock key location suggestions")).toBeNull();
    fireEvent.press(getByLabelText("Start inspection"));
    expect(mockCreateSession).toHaveBeenCalledWith(
      expect.objectContaining({ wheelLockKeyLocation: "Under the driver mat" }),
      undefined,
    );
  });

  it("suggests vehicle locations, the spots after Front, Rear, Back and Side", () => {
    const { getByLabelText, queryByLabelText } = render(<CreateSessionScreen />);

    fireEvent(getByLabelText("Vehicle location"), "focus");
    const rows = within(getByLabelText("Vehicle location suggestions")).getAllByRole("button");
    expect(rows).toHaveLength(29);
    expect(rows.slice(0, 5).map((row) => row.props.accessibilityLabel)).toEqual([
      "Use Front",
      "Use Rear",
      "Use Back",
      "Use Side",
      "Use Spot 1",
    ]);

    fireEvent.changeText(getByLabelText("Vehicle location"), "spot 1");
    fireEvent.press(getByLabelText("Use Spot 12"));
    expect(getByLabelText("Vehicle location").props.value).toBe("Spot 12");
    expect(queryByLabelText("Vehicle location suggestions")).toBeNull();

    // Done on the keyboard still starts the inspection.
    fireEvent.changeText(getByLabelText("Vehicle identifier"), "UNIT-42");
    fireEvent(getByLabelText("Vehicle location"), "submitEditing");
    expect(mockCreateSession).toHaveBeenCalledWith(
      expect.objectContaining({ vehicleLocation: "Spot 12" }),
      undefined,
    );
  });

  it("accepts VIN as the only identifier and creates the session", () => {
    const { getByLabelText } = render(<CreateSessionScreen />);

    fireEvent.changeText(getByLabelText("VIN"), "1hgcm82633a004352");
    fireEvent.press(getByLabelText("Start inspection"));

    expect(mockCreateSession).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "session-new",
        identifier: null,
        licensePlate: null,
        vin: "1HGCM82633A004352",
        make: null,
        model: null,
        year: null,
        mileage: null,
      }),
      undefined,
    );
    expect(mockReplace).toHaveBeenCalledWith("/session/session-new");
  });

  it("does not create a session when an entered VIN is invalid", () => {
    const { getByLabelText, getByText } = render(<CreateSessionScreen />);

    fireEvent.changeText(getByLabelText("Vehicle identifier"), "UNIT-42");
    fireEvent.changeText(getByLabelText("VIN"), "ABC123");

    expect(getByText("VIN must be 17 letters or numbers (no I, O or Q).")).toBeTruthy();
    fireEvent.press(getByLabelText("Start inspection"));
    expect(mockCreateSession).not.toHaveBeenCalled();
  });

  it("rejects a VIN containing I, O or Q", () => {
    const { getByLabelText, getByText } = render(<CreateSessionScreen />);

    fireEvent.changeText(getByLabelText("VIN"), "1HGCM82633A00O352");

    expect(getByText("VIN must be 17 letters or numbers (no I, O or Q).")).toBeTruthy();
    fireEvent.press(getByLabelText("Start inspection"));
    expect(mockCreateSession).not.toHaveBeenCalled();
  });

  it("warns on a check digit mismatch without blocking", () => {
    const { getByLabelText, getByText, queryByText } = render(
      <CreateSessionScreen />,
    );
    const warning =
      "VIN check digit doesn't match. Double-check it before continuing.";

    fireEvent.changeText(getByLabelText("VIN"), "1HGCM82633A004352");
    expect(queryByText(warning)).toBeNull();

    fireEvent.changeText(getByLabelText("VIN"), "1HGCM82634A004352");
    expect(getByText(warning)).toBeTruthy();
    fireEvent.press(getByLabelText("Start inspection"));
    expect(mockCreateSession).toHaveBeenCalledWith(
      expect.objectContaining({ vin: "1HGCM82634A004352" }),
      undefined,
    );
  });

  it("opens the right scanner from each scan button", () => {
    const { getByLabelText } = render(<CreateSessionScreen />);

    fireEvent.press(getByLabelText("Scan license plate"));
    expect(mockScanModals.plate.visible).toBe(true);
    expect(mockScanModals.vin.visible).toBe(false);

    act(() => {
      mockScanModals.plate.onResult?.({ licensePlate: "ABC1234" });
    });
    fireEvent.press(getByLabelText("Scan VIN"));
    expect(mockScanModals.plate.visible).toBe(false);
    expect(mockScanModals.vin.visible).toBe(true);
  });

  it("fills only the plate from a plate scan", () => {
    const { getByLabelText } = render(<CreateSessionScreen />);

    fireEvent.press(getByLabelText("Scan license plate"));
    act(() => {
      // Even if a response ever carried details, the form must ignore them
      mockScanModals.plate.onResult?.({
        licensePlate: "ABC1234",
        make: "Toyota",
        model: "Camry",
        year: 2019,
      } as PlateScanResult);
    });

    expect(getByLabelText("License plate").props.value).toBe("ABC1234");
    expect(getByLabelText("VIN").props.value).toBe("");
    expect(getByLabelText("Vehicle make").props.value).toBe("");
    expect(getByLabelText("Vehicle model").props.value).toBe("");
    expect(getByLabelText("Vehicle year").props.value).toBe("");
    expect(mockScanModals.plate.visible).toBe(false);
  });

  it("fills VIN and vehicle details from a VIN scan, overwriting typed values", () => {
    const { getByLabelText } = render(<CreateSessionScreen />);

    fireEvent.changeText(getByLabelText("Vehicle make"), "Honda");
    fireEvent.press(getByLabelText("Scan VIN"));
    act(() => {
      mockScanModals.vin.onResult?.({
        vin: "4T1B11HKXKU000001",
        make: "Toyota",
        model: "Camry",
        year: 2019,
      });
    });

    expect(getByLabelText("VIN").props.value).toBe("4T1B11HKXKU000001");
    expect(getByLabelText("Vehicle make").props.value).toBe("Toyota");
    expect(getByLabelText("Vehicle model").props.value).toBe("Camry");
    expect(getByLabelText("Vehicle year").props.value).toBe("2019");
    expect(getByLabelText("License plate").props.value).toBe("");
    expect(mockScanModals.vin.visible).toBe(false);
  });

  it("keeps typed details the VIN decode did not return", () => {
    const { getByLabelText } = render(<CreateSessionScreen />);

    fireEvent.changeText(getByLabelText("Vehicle model"), "Accord");
    fireEvent.press(getByLabelText("Scan VIN"));
    act(() => {
      mockScanModals.vin.onResult?.({
        vin: "4T1B11HKXKU000001",
        make: null,
        model: null,
        year: null,
      });
    });

    expect(getByLabelText("Vehicle model").props.value).toBe("Accord");
    expect(getByLabelText("Vehicle year").props.value).toBe("");
  });

  it("creates a session with every field after both scans", () => {
    const { getByLabelText } = render(<CreateSessionScreen />);

    fireEvent.changeText(getByLabelText("Vehicle identifier"), "UNIT-42");
    fireEvent.press(getByLabelText("Scan license plate"));
    act(() => {
      mockScanModals.plate.onResult?.({ licensePlate: "ABC1234" });
    });
    fireEvent.press(getByLabelText("Scan VIN"));
    act(() => {
      mockScanModals.vin.onResult?.({
        vin: "4T1B11HKXKU000001",
        make: "Toyota",
        model: "Camry",
        year: 2019,
      });
    });
    fireEvent.changeText(getByLabelText("Vehicle mileage"), "72,500");
    fireEvent.press(getByLabelText("Start inspection"));

    expect(mockCreateSession).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: "UNIT-42",
        licensePlate: "ABC1234",
        vin: "4T1B11HKXKU000001",
        make: "Toyota",
        model: "Camry",
        year: 2019,
        mileage: 72_500,
      }),
      undefined,
    );
  });

  it("autocompletes make and model", () => {
    mockSearchVehicleMakes.mockReturnValue([{ id: 1, name: "Toyota" }]);
    mockSearchVehicleModels.mockReturnValue([
      { id: 2, make: "Toyota", name: "Camry" },
    ]);
    const { getByLabelText } = render(<CreateSessionScreen />);

    fireEvent.changeText(getByLabelText("Vehicle make"), "Toy");
    fireEvent.press(getByLabelText("Use Toyota"));
    fireEvent.changeText(getByLabelText("Vehicle model"), "Cam");
    fireEvent.press(getByLabelText("Use Camry, Toyota"));

    expect(mockSearchVehicleModels).toHaveBeenCalledWith("Cam", "Toyota");
    expect(getByLabelText("Vehicle make").props.value).toBe("Toyota");
    expect(getByLabelText("Vehicle model").props.value).toBe("Camry");
  });

  it("keeps only digits in the year input, capped at 4", () => {
    const { getByLabelText } = render(<CreateSessionScreen />);

    fireEvent.changeText(getByLabelText("Vehicle year"), "2a0b19-7");

    expect(getByLabelText("Vehicle year").props.value).toBe("2019");
  });

  it("does not create a session with a partial year", () => {
    const { getByLabelText, getByText } = render(<CreateSessionScreen />);

    fireEvent.changeText(getByLabelText("Vehicle identifier"), "UNIT-42");
    fireEvent.changeText(getByLabelText("Vehicle year"), "201");

    expect(getByText("Year must be 4 digits.")).toBeTruthy();
    fireEvent.press(getByLabelText("Start inspection"));
    expect(mockCreateSession).not.toHaveBeenCalled();
  });

  it("keeps mileage numeric and adds the unit once editing is done", () => {
    const { getByLabelText } = render(<CreateSessionScreen />);
    const mileage = getByLabelText("Vehicle mileage");

    expect(mileage.props.placeholder).toBe("e.g. 48,210");
    fireEvent(mileage, "focus");
    fireEvent.changeText(mileage, "-48,2a10.");
    expect(getByLabelText("Vehicle mileage").props.value).toBe("48210");

    fireEvent(getByLabelText("Vehicle mileage"), "blur");
    expect(getByLabelText("Vehicle mileage").props.value).toBe("48,210");
  });
});
