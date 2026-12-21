import { fireEvent, render, waitFor } from "@testing-library/react-native";

import CaptureCompleteScreen from "../app/capture-complete";
import type { Photo } from "../db";

const mockRouterReplace = jest.fn();
const mockGetPhotoById = jest.fn<Photo | undefined, [string]>();

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ photoId: "photo-1" }),
  useRouter: () => ({ replace: mockRouterReplace }),
  useFocusEffect: jest.fn((callback: () => void) => {
    jest.requireActual<typeof import("react")>("react").useEffect(callback, []);
  }),
  Stack: { Screen: () => null },
}));

jest.mock("../db/queries", () => ({
  getPhotoById: (photoId: string) => mockGetPhotoById(photoId),
}));

jest.mock("expo-image", () => ({
  Image: "Image",
}));

const CAPTURED_PHOTO: Photo = {
  id: "photo-1",
  sessionId: "session-1",
  wheelLocation: "driver_front",
  localUri: "file:///captured-photo.jpg",
  outputGcsUrl: null,
  classification: null,
  classificationText: null,
  classificationMm: null,
  confidence: null,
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
  targetDistanceMm: null,
  distanceMessage: "No distance: test fixture",
  status: "uploading",
  score: null,
  reason: null,
  error: null,
  retakeAttempts: 0,
  createdAt: 1_000,
  updatedAt: 1_000,
  deletedAt: null,
};

describe("CaptureCompleteScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetPhotoById.mockReturnValue(CAPTURED_PHOTO);
  });

  it("shows the new local photo and starts a retake for the same wheel", async () => {
    const { getByLabelText } = render(<CaptureCompleteScreen />);

    await waitFor(() =>
      expect(getByLabelText("Newly captured brake photo")).toBeTruthy(),
    );
    fireEvent.press(getByLabelText("Retake Photo"));

    expect(mockRouterReplace).toHaveBeenCalledWith({
      pathname: "/capture",
      params: {
        sessionId: "session-1",
        wheelLocation: "driver_front",
      },
    });
  });

  it("replaces the review screen with tread measurement", async () => {
    const { getByLabelText } = render(<CaptureCompleteScreen />);

    await waitFor(() =>
      expect(getByLabelText("Measure Treads")).toBeTruthy(),
    );
    fireEvent.press(getByLabelText("Measure Treads"));

    expect(mockRouterReplace).toHaveBeenCalledWith({
      pathname: "/tread-depth",
      params: {
        sessionId: "session-1",
        wheelLocation: "driver_front",
      },
    });
  });
});
