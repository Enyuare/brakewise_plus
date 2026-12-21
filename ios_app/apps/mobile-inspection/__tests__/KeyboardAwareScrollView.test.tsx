import { createRef } from "react";
import {
  Keyboard,
  ScrollView,
  Text,
  TextInput,
  type KeyboardEvent,
} from "react-native";
import { act, render } from "@testing-library/react-native";

import { KeyboardAwareScrollView } from "../components/KeyboardAwareScrollView";

type Listener = (event: KeyboardEvent) => void;

describe("KeyboardAwareScrollView", () => {
  const listeners: Record<string, Listener> = {};

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest
      .spyOn(Keyboard, "addListener")
      .mockImplementation((event, listener) => {
        listeners[event] = listener as Listener;
        return { remove: jest.fn() } as never;
      });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const showKeyboard = (screenY: number, height: number) => {
    const event = { endCoordinates: { screenY, height } } as KeyboardEvent;
    act(() => {
      (listeners.keyboardWillShow ?? listeners.keyboardDidShow)(event);
      jest.runAllTimers();
    });
  };

  const focusInputAt = (y: number, height: number) =>
    jest.spyOn(TextInput.State, "currentlyFocusedInput").mockReturnValue({
      measureInWindow: (
        callback: (x: number, y: number, w: number, h: number) => void,
      ) => callback(0, y, 300, height),
    } as never);

  it("scrolls a field the keyboard would cover just above the keyboard", () => {
    const ref = createRef<ScrollView>();
    render(
      <KeyboardAwareScrollView ref={ref}>
        <Text>Form</Text>
      </KeyboardAwareScrollView>,
    );
    const scrollTo = jest.spyOn(ref.current!, "scrollTo");
    // Field bottom at 700 + 50 = 750; keyboard top at 600; 24 dp clearance.
    focusInputAt(700, 50);

    showKeyboard(600, 300);

    expect(scrollTo).toHaveBeenCalledWith({ y: 174, animated: true });
  });

  it("leaves a field that is already above the keyboard alone", () => {
    const ref = createRef<ScrollView>();
    render(
      <KeyboardAwareScrollView ref={ref}>
        <Text>Form</Text>
      </KeyboardAwareScrollView>,
    );
    const scrollTo = jest.spyOn(ref.current!, "scrollTo");
    scrollTo.mockClear();
    focusInputAt(200, 50);

    showKeyboard(600, 300);

    expect(scrollTo).not.toHaveBeenCalled();
  });
});
