import { act, fireEvent, render } from "@testing-library/react-native";

import { WheelPicker } from "../components/WheelPicker";

const LABELS = ["—", "0", "1", "2", "3", "4"];
const ROW_HEIGHT = 44;

function renderWheel(initialIndex = 0) {
  const onIndexChanging = jest.fn();
  const onIndexSelected = jest.fn();
  const screen = render(
    <WheelPicker
      labels={LABELS}
      initialIndex={initialIndex}
      onIndexChanging={onIndexChanging}
      onIndexSelected={onIndexSelected}
      accessibilityLabel="Depth"
      rowHeight={ROW_HEIGHT}
      testID="wheel"
    />,
  );
  return { ...screen, onIndexChanging, onIndexSelected };
}

const scrollEvent = (offsetY: number) => ({
  nativeEvent: { contentOffset: { x: 0, y: offsetY } },
});

describe("WheelPicker", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("reports the centered row only when it changes while scrolling", () => {
    const { getByTestId, onIndexChanging, onIndexSelected } = renderWheel();
    const wheel = getByTestId("wheel");

    fireEvent.scroll(wheel, scrollEvent(10));
    fireEvent.scroll(wheel, scrollEvent(30));
    fireEvent.scroll(wheel, scrollEvent(50));

    expect(onIndexChanging.mock.calls).toEqual([[1]]);
    expect(onIndexSelected).not.toHaveBeenCalled();
  });

  it("selects the row it comes to rest on", () => {
    const { getByTestId, getByLabelText, onIndexSelected } = renderWheel();

    fireEvent(getByTestId("wheel"), "momentumScrollEnd", scrollEvent(3 * ROW_HEIGHT));

    expect(onIndexSelected).toHaveBeenCalledWith(3);
    expect(getByLabelText("Depth").props.accessibilityValue).toEqual({
      text: "2",
    });
  });

  it("keeps the selection within the rows", () => {
    const { getByTestId, onIndexSelected } = renderWheel();
    const wheel = getByTestId("wheel");

    fireEvent(wheel, "momentumScrollEnd", scrollEvent(-80));
    fireEvent(wheel, "momentumScrollEnd", scrollEvent(99 * ROW_HEIGHT));

    expect(onIndexSelected.mock.calls).toEqual([[0], [LABELS.length - 1]]);
  });

  it("selects the row after a slow release that starts no momentum", () => {
    jest.useFakeTimers();
    const { getByTestId, onIndexSelected } = renderWheel();

    fireEvent(getByTestId("wheel"), "scrollEndDrag", scrollEvent(2 * ROW_HEIGHT));
    expect(onIndexSelected).not.toHaveBeenCalled();
    act(() => {
      jest.runAllTimers();
    });

    expect(onIndexSelected).toHaveBeenCalledWith(2);
  });

  it("waits for momentum instead when a fling follows the release", () => {
    jest.useFakeTimers();
    const { getByTestId, onIndexSelected } = renderWheel();
    const wheel = getByTestId("wheel");

    fireEvent(wheel, "scrollEndDrag", scrollEvent(2 * ROW_HEIGHT));
    fireEvent(wheel, "momentumScrollBegin", scrollEvent(2 * ROW_HEIGHT));
    act(() => {
      jest.runAllTimers();
    });
    expect(onIndexSelected).not.toHaveBeenCalled();

    fireEvent(wheel, "momentumScrollEnd", scrollEvent(5 * ROW_HEIGHT));
    expect(onIndexSelected.mock.calls).toEqual([[5]]);
  });

  it("selects a row when it is tapped", () => {
    const { getByText, onIndexSelected } = renderWheel();

    fireEvent.press(getByText("3"));

    expect(onIndexSelected).toHaveBeenCalledWith(4);
  });

  it("steps one row at a time for screen readers, stopping at the ends", () => {
    const { getByLabelText, onIndexSelected } = renderWheel(1);
    const adjust = (actionName: string) =>
      fireEvent(getByLabelText("Depth"), "accessibilityAction", {
        nativeEvent: { actionName },
      });

    expect(getByLabelText("Depth").props.accessibilityValue).toEqual({
      text: "0",
    });
    adjust("increment");
    expect(onIndexSelected).toHaveBeenLastCalledWith(2);
    adjust("decrement");
    adjust("decrement");
    expect(onIndexSelected).toHaveBeenLastCalledWith(0);
    adjust("decrement");

    expect(onIndexSelected).toHaveBeenCalledTimes(3);
    expect(getByLabelText("Depth").props.accessibilityValue).toEqual({
      text: "—",
    });
  });
});
