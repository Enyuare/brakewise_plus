import { render } from "@testing-library/react-native";

import { WheelPhotoButton } from "../components/WheelPhotoButton";
import { CustomerConfigContext } from "../context/CustomerConfigContext";
import type { Photo } from "../db";

jest.mock("expo-image", () => ({
  Image: "Image",
}));

const SCORED_PHOTO: Photo = {
  id: "photo-1",
  sessionId: "session-1",
  wheelLocation: "driver_front",
  localUri: "file://local.jpg",
  outputGcsUrl: null,
  classification: 0.9,
  classificationText: "Good",
  classificationMm: 5.34,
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
  score: 2,
  reason: "Inspect soon",
  error: null,
  retakeAttempts: 0,
  createdAt: 1000,
  updatedAt: 1000,
  deletedAt: null,
};

describe("WheelPhotoButton", () => {
  it("shows the normally cased brake result with rounded millimeters", () => {
    const { getByLabelText, getByText } = render(
      <CustomerConfigContext.Provider value={{ type: "DEALER", showMm: true }}>
        <WheelPhotoButton
          name="Driver Front"
          photo={SCORED_PHOTO}
          onPress={jest.fn()}
        />
      </CustomerConfigContext.Provider>
    );

    expect(getByText("Attention")).toBeTruthy();
    expect(getByText("5 mm")).toBeTruthy();
    expect(getByLabelText("Attention, 5 mm")).toBeTruthy();
  });

  it("shows the original photo for an older score without part locations", () => {
    const { UNSAFE_getByType } = render(
      <CustomerConfigContext.Provider value={{ type: "DEALER", showMm: true }}>
        <WheelPhotoButton
          name="Driver Front"
          photo={SCORED_PHOTO}
          onPress={jest.fn()}
        />
      </CustomerConfigContext.Provider>
    );

    expect(
      (UNSAFE_getByType("Image" as never).props as { source: { uri: string } })
        .source.uri,
    ).toBe("file://local.jpg");
  });

  it("shows the original photo when the app draws the result itself", () => {
    const { UNSAFE_getByType } = render(
      <CustomerConfigContext.Provider value={{ type: "DEALER", showMm: true }}>
        <WheelPhotoButton
          name="Driver Front"
          photo={{
            ...SCORED_PHOTO,
            componentCoordinates: JSON.stringify({ inner_pad: [100, 200] }),
          }}
          onPress={jest.fn()}
        />
      </CustomerConfigContext.Provider>
    );

    expect(
      (UNSAFE_getByType("Image" as never).props as { source: { uri: string } })
        .source.uri,
    ).toBe("file://local.jpg");
  });
});
