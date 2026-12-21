import { fireEvent, render } from "@testing-library/react-native";
import PhotoDetailScreen from "../app/photo/[photoId]";
import { CustomerConfigContext } from "../context/CustomerConfigContext";
import {
  BRAKE_RESULT_ANALYZING_LABEL,
  BRAKE_RESULT_REANALYZED_NOTE,
  type CustomerConfig,
} from "@brakewise/shared";
import type { Photo } from "../db";

jest.mock("expo-router", () => ({
  useLocalSearchParams: jest.fn(),
  useRouter: jest.fn(() => ({ push: jest.fn() })),
  // Runs the focus callback once on mount (via a real effect) so loadPhoto
  // actually populates state, instead of leaving it at its initial value.
  useFocusEffect: jest.fn((callback: () => void) => {
    require("react").useEffect(callback, []);
  }),
  Stack: { Screen: () => null },
}));

jest.mock("../db/queries", () => ({
  getPhotoById: jest.fn(() => null),
  getWheelMetadataForSession: jest.fn(() => []),
}));

// Re-analysis stays pending unless a test resolves it
jest.mock("../services/api", () => ({
  processPhoto: jest.fn(),
  reanalyzePhoto: jest.fn(() => new Promise(() => {})),
}));

jest.mock("expo-image", () => ({
  Image: "Image",
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockedUseLocalSearchParams = jest.mocked(
  require("expo-router").useLocalSearchParams
);
const mockedGetPhotoById = jest.mocked(require("../db/queries").getPhotoById);
const mockedReanalyzePhoto = jest.mocked(
  require("../services/api").reanalyzePhoto
);

const SCORED_PHOTO: Photo = {
  id: "photo-1",
  sessionId: "session-1",
  wheelLocation: "driver_front",
  localUri: "file://local.jpg",
  outputGcsUrl: null,
  classification: 0.9,
  classificationText: "Good",
  classificationMm: 5.3,
  confidence: 0.95,
  innerClassification: null,
  innerClassificationMm: null,
  innerConfidence: null,
  innerClassificationText: null,
  innerCutOff: null,
  outerClassification: null,
  outerClassificationMm: null,
  outerConfidence: null,
  outerClassificationText: null,
  outerCutOff: null,
  componentCoordinates: null,
  reanalyzedAt: null,
  targetDistanceMm: 72.5,
  distanceMessage: "Measured 72.5 mm; test fixture",
  status: "scored",
  score: 3,
  reason: "Looks good",
  error: null,
  retakeAttempts: 0,
  createdAt: 1000,
  updatedAt: 1000,
  deletedAt: null,
};

// Per-pad result with part locations, as stored at capture or by a re-analysis
const PER_PAD_RESULT = {
  innerClassification: 6.2,
  innerClassificationMm: 6.2,
  innerConfidence: 0.8,
  outerClassification: 3.1,
  outerClassificationMm: 3.1,
  outerConfidence: 0.8,
  componentCoordinates: JSON.stringify({
    inner_pad: [666, 434],
    outer_pad: [326, 236],
    rotor_1: [487, 338],
  }),
};

function renderPhoto(photo: Photo) {
  mockedUseLocalSearchParams.mockReturnValue({ photoId: photo.id });
  mockedGetPhotoById.mockReturnValueOnce(photo);
  return render(
    <CustomerConfigContext.Provider value={{ type: "DEALER", showMm: true }}>
      <PhotoDetailScreen />
    </CustomerConfigContext.Provider>
  );
}

function imageUris(
  getAll: (type: never) => { props: unknown }[]
): string[] {
  return getAll("Image" as never).map(
    (image) => (image.props as { source: { uri: string } }).source.uri
  );
}

function renderScoredPhoto(customerConfig: CustomerConfig) {
  mockedUseLocalSearchParams.mockReturnValue({ photoId: "photo-1" });
  mockedGetPhotoById.mockReturnValueOnce(SCORED_PHOTO);

  return render(
    <CustomerConfigContext.Provider value={customerConfig}>
      <PhotoDetailScreen />
    </CustomerConfigContext.Provider>
  );
}

describe("PhotoDetailScreen", () => {
  beforeEach(() => {
    mockedReanalyzePhoto.mockClear();
  });

  it("renders not found when photoId is missing", () => {
    mockedUseLocalSearchParams.mockReturnValue({ photoId: "missing" });

    const { getByText } = render(<PhotoDetailScreen />);

    expect(getByText("Photo not found")).toBeTruthy();
    expect(getByText(/ID: missing/)).toBeTruthy();
  });

  it("shows the estimated mm reading when the customer config allows it", () => {
    const { getByText } = renderScoredPhoto({ type: "DEALER", showMm: true });

    expect(getByText("Estimated Pad Thickness: ~5.3 mm")).toBeTruthy();
  });

  it("hides the estimated mm reading when the customer config disallows it", () => {
    const { queryByText } = renderScoredPhoto({ type: "SERVICE_SHOP", showMm: false });

    expect(queryByText(/Estimated Pad Thickness/)).toBeNull();
    // A real (if hidden) measurement exists, so the "no estimate" fallback must not show either.
    expect(queryByText(/No thickness estimate available/)).toBeNull();
  });

  it("shows the no-estimate fallback when the reading is uncertain", () => {
    mockedUseLocalSearchParams.mockReturnValue({ photoId: "photo-1" });
    mockedGetPhotoById.mockReturnValueOnce({ ...SCORED_PHOTO, confidence: null });

    const { getByText, queryByText } = render(
      <CustomerConfigContext.Provider value={{ type: "DEALER", showMm: true }}>
        <PhotoDetailScreen />
      </CustomerConfigContext.Provider>
    );

    expect(getByText(/No thickness estimate available/)).toBeTruthy();
    expect(queryByText(/Estimated Pad Thickness/)).toBeNull();
  });

  it("draws the result on the original photo when part locations exist", () => {
    mockedUseLocalSearchParams.mockReturnValue({ photoId: "photo-1" });
    mockedGetPhotoById.mockReturnValueOnce({
      ...SCORED_PHOTO,
      ...PER_PAD_RESULT,
    });

    const {
      getAllByText,
      getByLabelText,
      getByText,
      queryByLabelText,
      queryByText,
      UNSAFE_getAllByType,
    } = render(
      <CustomerConfigContext.Provider value={{ type: "DEALER", showMm: true }}>
        <PhotoDetailScreen />
      </CustomerConfigContext.Provider>
    );

    const result = getByLabelText(
      "Inner Pad: Attention, 4 to 7 mm, ~6.2 mm. Outer Pad: Inspect, < 4 mm, ~3.1 mm. Rotor."
    );

    // The photo mounts once the result knows its width.
    fireEvent(result, "layout", { nativeEvent: { layout: { width: 600 } } });
    const imageUris = UNSAFE_getAllByType("Image" as never).map(
      (image) => (image.props as { source: { uri: string } }).source.uri
    );
    expect(imageUris).toEqual(["file://local.jpg"]);

    fireEvent(UNSAFE_getAllByType("Image" as never)[0]!, "load", {
      source: { width: 1024, height: 576 },
    });

    expect(getByText("Outer Pad")).toBeTruthy();
    expect(getByText("INSPECT")).toBeTruthy();
    expect(getByText("< 4 mm")).toBeTruthy();
    expect(getByText("~6.2 mm")).toBeTruthy();

    // Tapping the result opens the full-screen viewer with the same bubbles
    expect(queryByLabelText("Close")).toBeNull();
    fireEvent.press(result);
    expect(getByLabelText("Close")).toBeTruthy();
    expect(getAllByText("Outer Pad")).toHaveLength(2);

    // Scored with part locations at capture: nothing to re-analyze or label
    expect(mockedReanalyzePhoto).not.toHaveBeenCalled();
    expect(queryByText(BRAKE_RESULT_REANALYZED_NOTE)).toBeNull();
  });

  it("re-analyzes an older photo on the original, then draws the result with a note", async () => {
    mockedReanalyzePhoto.mockResolvedValueOnce(undefined);
    // Reloaded after the re-analysis is stored
    mockedGetPhotoById.mockReturnValueOnce(SCORED_PHOTO).mockReturnValueOnce({
      ...SCORED_PHOTO,
      ...PER_PAD_RESULT,
      reanalyzedAt: 2000,
    });
    mockedUseLocalSearchParams.mockReturnValue({ photoId: "photo-1" });

    const { findByText, getByText, queryByText, UNSAFE_getAllByType } = render(
      <CustomerConfigContext.Provider value={{ type: "DEALER", showMm: true }}>
        <PhotoDetailScreen />
      </CustomerConfigContext.Provider>
    );

    // Loading: the original photo with the analyzing indicator
    expect(getByText(BRAKE_RESULT_ANALYZING_LABEL)).toBeTruthy();
    expect(imageUris(UNSAFE_getAllByType)).toEqual(["file://local.jpg"]);
    expect(mockedReanalyzePhoto).toHaveBeenCalledWith({
      id: "photo-1",
      localUri: "file://local.jpg",
      wheelLocation: "driver_front",
    });

    expect(await findByText(BRAKE_RESULT_REANALYZED_NOTE)).toBeTruthy();
    expect(queryByText(BRAKE_RESULT_ANALYZING_LABEL)).toBeNull();
    // The recorded result is still the one shown in the info card
    expect(getByText("Estimated Pad Thickness: ~5.3 mm")).toBeTruthy();
  });

  it("labels a stored re-analysis without sending the photo again", () => {
    const { getByText, queryByText } = renderPhoto({
      ...SCORED_PHOTO,
      ...PER_PAD_RESULT,
      reanalyzedAt: 2000,
    });

    expect(getByText(BRAKE_RESULT_REANALYZED_NOTE)).toBeTruthy();
    expect(queryByText(BRAKE_RESULT_ANALYZING_LABEL)).toBeNull();
    expect(mockedReanalyzePhoto).not.toHaveBeenCalled();
  });

  it("shows the original photo alone when a re-analysis found no parts", () => {
    const { queryByText, UNSAFE_getAllByType } = renderPhoto({
      ...SCORED_PHOTO,
      reanalyzedAt: 2000,
    });

    expect(imageUris(UNSAFE_getAllByType)).toEqual(["file://local.jpg"]);
    expect(queryByText(BRAKE_RESULT_ANALYZING_LABEL)).toBeNull();
    expect(queryByText(BRAKE_RESULT_REANALYZED_NOTE)).toBeNull();
    expect(queryByText("Outer Pad")).toBeNull();
    expect(mockedReanalyzePhoto).not.toHaveBeenCalled();
  });

  it("does not re-analyze photos that aren't scored", () => {
    renderPhoto({ ...SCORED_PHOTO, status: "retake", score: null });

    expect(mockedReanalyzePhoto).not.toHaveBeenCalled();
  });

  it("offers Try again when a re-analysis fails", async () => {
    const consoleWarn = jest.spyOn(console, "warn").mockImplementation();
    mockedReanalyzePhoto.mockRejectedValueOnce(new Error("Re-analysis failed: HTTP 503"));

    const { findByText, getByText, queryByText } = renderPhoto(SCORED_PHOTO);

    fireEvent.press(await findByText("Try again"));

    expect(mockedReanalyzePhoto).toHaveBeenCalledTimes(2);
    expect(getByText(BRAKE_RESULT_ANALYZING_LABEL)).toBeTruthy();
    expect(queryByText("Try again")).toBeNull();
    consoleWarn.mockRestore();
  });
});
