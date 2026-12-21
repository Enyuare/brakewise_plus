import { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView,
} from "react-native";

interface WheelPickerProps {
  /** One label per row, top to bottom. */
  labels: readonly string[];
  /** Row centered when the wheel first appears. */
  initialIndex: number;
  /** The centered row changed while the wheel is still moving. */
  onIndexChanging?(index: number): void;
  /** The wheel came to rest on a row (scrolled, tapped, or adjusted by a screen reader). */
  onIndexSelected(index: number): void;
  accessibilityLabel: string;
  /** What a screen reader says for a row; defaults to its label. */
  describeRow?(index: number): string;
  rowHeight?: number;
  /** Odd, so one row sits in the middle. */
  visibleRows?: number;
  width?: number;
  testID?: string;
}

/**
 * Wait this long after a drag ends for momentum to start. A slow release
 * exactly on a row doesn't snap, so no momentum events follow it.
 */
const MOMENTUM_START_WAIT_MS = 120;

/** Opacity, tilt and size of the rows 0, 1 and 2 away from the center. */
const ROW_OPACITY = [1, 0.55, 0.25];
const ROW_TILT_DEG = [0, 28, 52];
const ROW_SCALE = [1, 0.94, 0.86];

/**
 * A scrolling wheel that snaps to one row, like iOS's UIPickerView (the Timer
 * app's wheels). Built from React Native's own ScrollView and Animated: the
 * platform scroll physics do the snapping and the native driver tilts and
 * fades the rows, so nothing runs in JS per frame.
 */
export function WheelPicker({
  labels,
  initialIndex,
  onIndexChanging,
  onIndexSelected,
  accessibilityLabel,
  describeRow = (index) => labels[index] ?? "",
  rowHeight = 44,
  visibleRows = 5,
  width = 120,
  testID,
}: WheelPickerProps) {
  const scrollRef = useRef<ScrollView>(null);
  const [scrollY] = useState(() => new Animated.Value(initialIndex * rowHeight));
  // Read out by screen readers; updated when the wheel comes to rest.
  const [selectedIndex, setSelectedIndex] = useState(initialIndex);
  // Kept in a ref so scrolling doesn't re-render the rows.
  const centeredIndex = useRef(initialIndex);
  const hasScrolledToInitial = useRef(false);
  const momentumStartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const edgePadding = (rowHeight * (visibleRows - 1)) / 2;
  const lastIndex = labels.length - 1;

  useEffect(
    () => () => {
      if (momentumStartTimer.current) clearTimeout(momentumStartTimer.current);
    },
    [],
  );

  const indexAtOffset = (offsetY: number) =>
    Math.min(lastIndex, Math.max(0, Math.round(offsetY / rowHeight)));

  const updateCenteredIndex = (index: number) => {
    if (index === centeredIndex.current) return;
    centeredIndex.current = index;
    onIndexChanging?.(index);
  };

  const selectIndex = (index: number) => {
    updateCenteredIndex(index);
    setSelectedIndex(index);
    onIndexSelected(index);
  };

  // The scroll handler is created once (a new Animated.event each render would
  // re-attach it natively); it reaches the latest callbacks through this ref.
  const handleScrollOffset = useRef<(offsetY: number) => void>(() => {});
  useEffect(() => {
    handleScrollOffset.current = (offsetY) =>
      updateCenteredIndex(indexAtOffset(offsetY));
  });
  // The listener reads the ref when a scroll event arrives, not during render.
  // eslint-disable-next-line react-hooks/refs
  const [handleScroll] = useState(() =>
    Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
      useNativeDriver: true,
      listener: (event: NativeSyntheticEvent<NativeScrollEvent>) =>
        handleScrollOffset.current(event.nativeEvent.contentOffset.y),
    }),
  );

  const scrollToIndex = (index: number) => {
    scrollRef.current?.scrollTo({ y: index * rowHeight, animated: true });
    selectIndex(index);
  };

  const cancelMomentumStartWait = () => {
    if (momentumStartTimer.current) clearTimeout(momentumStartTimer.current);
    momentumStartTimer.current = null;
  };

  const handleScrollEndDrag = (
    event: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    const offsetY = event.nativeEvent.contentOffset.y;
    cancelMomentumStartWait();
    momentumStartTimer.current = setTimeout(() => {
      momentumStartTimer.current = null;
      selectIndex(indexAtOffset(offsetY));
    }, MOMENTUM_START_WAIT_MS);
  };

  // Each row tilts and fades with its distance from the center. Built once:
  // new interpolations on every render would re-attach native nodes.
  const rowStyles = useMemo(
    () =>
      labels.map((_, index) => {
        const center = index * rowHeight;
        const inputRange = [-2, -1, 0, 1, 2].map(
          (rowsAway) => center + rowsAway * rowHeight,
        );
        const bySide = <T,>(values: T[]): T[] => [
          values[2],
          values[1],
          values[0],
          values[1],
          values[2],
        ];
        return {
          opacity: scrollY.interpolate({
            inputRange,
            outputRange: bySide(ROW_OPACITY),
            extrapolate: "clamp",
          }),
          transform: [
            { perspective: 600 },
            {
              // Rows below the center lean back at the bottom, rows above at the top.
              rotateX: scrollY.interpolate({
                inputRange,
                outputRange: [
                  `-${ROW_TILT_DEG[2]}deg`,
                  `-${ROW_TILT_DEG[1]}deg`,
                  "0deg",
                  `${ROW_TILT_DEG[1]}deg`,
                  `${ROW_TILT_DEG[2]}deg`,
                ],
                extrapolate: "clamp",
              }),
            },
            {
              scale: scrollY.interpolate({
                inputRange,
                outputRange: bySide(ROW_SCALE),
                extrapolate: "clamp",
              }),
            },
          ],
        };
      }),
    [labels, rowHeight, scrollY],
  );

  return (
    <View
      style={{ width, height: rowHeight * visibleRows }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: describeRow(selectedIndex) }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => {
        const step = event.nativeEvent.actionName === "increment" ? 1 : -1;
        const next = Math.min(lastIndex, Math.max(0, selectedIndex + step));
        if (next !== selectedIndex) scrollToIndex(next);
      }}
    >
      {/* Band behind the centered row */}
      <View
        className="absolute left-0 right-0 rounded-lg bg-slate-100"
        style={{ top: edgePadding, height: rowHeight }}
        pointerEvents="none"
      />
      <Animated.ScrollView
        ref={scrollRef}
        testID={testID}
        showsVerticalScrollIndicator={false}
        snapToInterval={rowHeight}
        decelerationRate="fast"
        contentOffset={{ x: 0, y: initialIndex * rowHeight }}
        contentContainerStyle={{ paddingVertical: edgePadding }}
        scrollEventThrottle={16}
        onLayout={() => {
          // Android doesn't reliably apply contentOffset.
          if (hasScrolledToInitial.current) return;
          hasScrolledToInitial.current = true;
          scrollRef.current?.scrollTo({
            y: initialIndex * rowHeight,
            animated: false,
          });
        }}
        onScroll={handleScroll}
        onScrollBeginDrag={cancelMomentumStartWait}
        onScrollEndDrag={handleScrollEndDrag}
        onMomentumScrollBegin={cancelMomentumStartWait}
        onMomentumScrollEnd={(event) =>
          selectIndex(indexAtOffset(event.nativeEvent.contentOffset.y))
        }
      >
        {labels.map((label, index) => (
          <Pressable
            key={label}
            onPress={() => scrollToIndex(index)}
            style={{ height: rowHeight }}
            className="items-center justify-center"
          >
            <Animated.Text
              className="text-2xl font-bold text-brand-text"
              style={rowStyles[index]}
            >
              {label}
            </Animated.Text>
          </Pressable>
        ))}
      </Animated.ScrollView>
    </View>
  );
}
