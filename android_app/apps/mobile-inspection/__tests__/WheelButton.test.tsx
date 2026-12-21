import { StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import { classifyTreadDepthMinimum } from "@brakewise/shared";

import { WheelButton } from "../components/WheelButton";
import type { LayoutSize } from "../constants/layout";

const READINGS = { outer: 4, center: 6, inner: 7 };

const tireStyle = (size: LayoutSize, tileSize: number, measured: boolean) => {
  const { getByTestId } = render(
    <WheelButton
      name="Driver Front"
      onPress={jest.fn()}
      variant="tread"
      size={size}
      tileSize={tileSize}
      treadResult={
        measured ? (classifyTreadDepthMinimum(READINGS) ?? undefined) : undefined
      }
      treadReadings={measured ? READINGS : {}}
    />,
  );
  return StyleSheet.flatten(getByTestId("tread-tile-tire").props.style);
};

describe("WheelButton, tread tile", () => {
  it.each<[LayoutSize, number]>([
    ["small", 56],
    ["small", 92],
    ["medium", 119],
    ["large", 187],
    ["large", 220],
  ])("keeps a %s %idp tile's tire the same size once measured", (size, tileSize) => {
    const unmeasured = tireStyle(size, tileSize, false);
    const measured = tireStyle(size, tileSize, true);

    expect(measured).toEqual(unmeasured);
    // The tire still fits under the "Minimum Tread" line inside the border.
    const minimumTreadLineHeight = size === "large" ? 24 : 16;
    expect(Number(measured.height) + minimumTreadLineHeight).toBeLessThan(
      tileSize - 8,
    );
  });

  it("lays the status pill over the tire", () => {
    const { getByLabelText, getByTestId } = render(
      <WheelButton
        name="Driver Front"
        onPress={jest.fn()}
        variant="tread"
        size="large"
        tileSize={187}
        treadResult={classifyTreadDepthMinimum(READINGS) ?? undefined}
        treadReadings={READINGS}
      />,
    );

    expect(getByLabelText("Attention, 4 thirty-seconds of an inch")).toBeTruthy();
    // Out of the layout, so the tire keeps its place under it.
    expect(getByTestId("tread-tile-status").props.className).toContain("absolute");
  });
});
