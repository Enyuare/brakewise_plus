import {
  createContext,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  Keyboard,
  Platform,
  ScrollView,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from "react-native";

import { FloatingLayerContext, useFloatingLayer } from "./FloatingLayer";

/** Space kept between the bottom of a focused field and the keyboard. */
const KEYBOARD_CLEARANCE = 24;
/** Lets the spacer below the content lay out before measuring. */
const LAYOUT_DELAY_MS = 50;

type Measurable = Pick<View, "measureInWindow">;

/**
 * Scrolls `target` (default: the focused text input's floating suggestion
 * list if it shows one, else the input) above the keyboard.
 * Inputs call it on focus so moving between fields while the keyboard is
 * already open also scrolls; outside a KeyboardAwareScrollView it is a no-op.
 */
export const KeyboardAwareContext = createContext<
  (target?: Measurable | null) => void
>(() => {});

/**
 * Drop-in ScrollView for any screen with text inputs. When the keyboard opens
 * (or focus moves to another field), the focused field is scrolled just above
 * it, wherever it sits in the content. A spacer the height of the keyboard is
 * added below the content so even the last field can scroll clear.
 *
 * It's also the floating layer for its fields' suggestion lists
 * (FloatingLayer): a list showing gets the same treatment, scrolled above
 * the keyboard with room added below the content for it, since near the
 * end of the content it hangs past it.
 *
 * Pure JS on purpose (no keyboard library), so it ships over the air. It does
 * not rely on Android resizing the window, which edge-to-edge disables.
 */
export const KeyboardAwareScrollView = forwardRef<ScrollView, ScrollViewProps>(
  function KeyboardAwareScrollView(
    { children, onScroll, scrollEventThrottle, ...props },
    ref,
  ) {
    const scrollRef = useRef<ScrollView>(null);
    useImperativeHandle(ref, () => scrollRef.current as ScrollView);
    const scrollY = useRef(0);
    const keyboardTop = useRef<number | null>(null);
    const [keyboardHeight, setKeyboardHeight] = useState(0);
    const { floatingLayer, contentRef, floatingView, floatingRef, floatingHeight } =
      useFloatingLayer();
    const pendingScroll = useRef<ReturnType<typeof setTimeout> | null>(null);

    const scrollIntoView = useCallback((target?: Measurable | null) => {
      // Nothing to clear while the keyboard is closed; the show event will
      // call this again once it opens.
      if (keyboardTop.current === null) return;
      if (pendingScroll.current) clearTimeout(pendingScroll.current);
      pendingScroll.current = setTimeout(() => {
        pendingScroll.current = null;
        const top = keyboardTop.current;
        // Only the focused field shows a list, and it hangs below the field.
        const element =
          target ?? floatingRef.current ?? TextInput.State.currentlyFocusedInput();
        if (top === null || !element) return;
        element.measureInWindow((_x, y, _width, height) => {
          const overlap = y + height + KEYBOARD_CLEARANCE - top;
          if (overlap > 0) {
            scrollRef.current?.scrollTo({
              y: scrollY.current + overlap,
              animated: true,
            });
          }
        });
      }, LAYOUT_DELAY_MS);
    }, [floatingRef]);

    useEffect(() => {
      // iOS reports the keyboard before it animates in; Android only after.
      const showEvent =
        Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
      const hideEvent =
        Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
      const show = Keyboard.addListener(showEvent, (event) => {
        keyboardTop.current = event.endCoordinates.screenY;
        setKeyboardHeight(event.endCoordinates.height);
        scrollIntoView();
      });
      const hide = Keyboard.addListener(hideEvent, () => {
        keyboardTop.current = null;
        setKeyboardHeight(0);
      });
      return () => {
        show.remove();
        hide.remove();
        if (pendingScroll.current) clearTimeout(pendingScroll.current);
      };
    }, [scrollIntoView]);

    // A list floating under a field, once laid out (and as it grows or
    // shrinks with what's typed), is scrolled above the keyboard too.
    useEffect(() => {
      if (floatingHeight > 0) scrollIntoView(floatingRef.current);
    }, [floatingHeight, floatingRef, scrollIntoView]);

    const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollY.current = event.nativeEvent.contentOffset.y;
      onScroll?.(event);
    };

    return (
      <KeyboardAwareContext.Provider value={scrollIntoView}>
        <FloatingLayerContext.Provider value={floatingLayer}>
          <ScrollView
            ref={scrollRef}
            innerViewRef={contentRef}
            keyboardShouldPersistTaps="handled"
            {...props}
            onScroll={handleScroll}
            scrollEventThrottle={scrollEventThrottle ?? 16}
          >
            {children}
            <View style={{ height: keyboardHeight + floatingHeight }} />
            {floatingView}
          </ScrollView>
        </FloatingLayerContext.Provider>
      </KeyboardAwareContext.Provider>
    );
  },
);
