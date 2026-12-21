import { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  BackHandler,
  Keyboard,
  PanResponder,
  Platform,
  Pressable,
  Text,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";

import { FAILURE_REASONS, type FailureReason } from "../constants/failureReasons";
import type { WheelLocation } from "../db/types";
import { KeyboardAwareScrollView } from "./KeyboardAwareScrollView";
import { LabeledInput } from "./LabeledInput";

export interface IssueReport {
  reason: FailureReason | null;
  wheels: WheelLocation[];
  notes: string;
}

const WHEEL_OPTIONS: { id: WheelLocation; name: string }[] = [
  { id: "driver_front", name: "Driver Front" },
  { id: "passenger_front", name: "Passenger Front" },
  { id: "driver_rear", name: "Driver Rear" },
  { id: "passenger_rear", name: "Passenger Rear" },
];

/** Resting heights, as a share of the screen area the sheet covers. */
const MEDIUM_FRACTION = 0.62;
/** Space left above the sheet when fully expanded. */
const TOP_GAP = 24;
/** Drag this far below the medium height (or flick down) to dismiss. */
const DISMISS_DISTANCE = 80;
const DISMISS_VELOCITY = 1.2;
/** Background dims only over the last stretch towards full height. */
const DIM_START = 0.6;
const DIM_OPACITY = 0.4;

const ACCENT = "#00AEEF";

function Checkbox({ checked }: { checked: boolean }) {
  return (
    <View
      className={`h-5 w-5 items-center justify-center rounded border-2 ${
        checked ? "border-brand-primary bg-brand-primary" : "border-slate-400 bg-white"
      }`}
    >
      {checked ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : null}
    </View>
  );
}

function FieldLabel({ children }: { children: string }) {
  return (
    <Text className="mb-1.5 text-[13px] font-semibold text-slate-600">
      {children}
    </Text>
  );
}

/**
 * Draggable bottom sheet for reporting why part of an inspection could not be
 * done: a reason (dropdown), the affected wheels, and optional notes.
 *
 * Rendered as an overlay on the screen rather than a Modal so the screen
 * behind stays visible and usable at the medium height; it dims only as the
 * sheet is dragged near the top. Drag the handle to resize; drag down past the
 * medium height, Cancel, or Android back to dismiss. Mount it only while open
 * so it starts from `initial` each time.
 */
export function ReportIssueSheet({
  initial,
  onClose,
  onSubmit,
}: {
  initial: IssueReport;
  onClose(): void;
  onSubmit(report: IssueReport): void;
}) {
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState(initial.reason);
  const [isReasonOpen, setIsReasonOpen] = useState(false);
  const [wheels, setWheels] = useState(initial.wheels);
  const [notes, setNotes] = useState(initial.notes);

  // Height of the screen area the sheet covers; known after first layout.
  const [areaHeight, setAreaHeight] = useState(0);
  const [isExpanded, setIsExpanded] = useState(false);
  const [height] = useState(() => new Animated.Value(0));
  const currentHeight = useRef(0);
  const dragStartHeight = useRef(0);
  const snaps = useRef({ medium: 0, full: 0 });
  const isClosing = useRef(false);

  const mediumHeight = Math.round(areaHeight * MEDIUM_FRACTION);
  const fullHeight = Math.max(areaHeight - TOP_GAP, mediumHeight);

  useEffect(() => {
    const id = height.addListener(({ value }) => {
      currentHeight.current = value;
    });
    return () => height.removeListener(id);
  }, [height]);

  const snapTo = useCallback(
    (target: "medium" | "full") => {
      setIsExpanded(target === "full");
      Animated.spring(height, {
        toValue: snaps.current[target],
        useNativeDriver: false,
        bounciness: 0,
        speed: 16,
      }).start();
    },
    [height],
  );

  const dismiss = useCallback(() => {
    if (isClosing.current) return;
    isClosing.current = true;
    Keyboard.dismiss();
    setIsExpanded(false);
    Animated.timing(height, {
      toValue: 0,
      duration: 200,
      useNativeDriver: false,
    }).start(() => onClose());
  }, [height, onClose]);

  // Open to the medium height once the area is measured; re-snap on resize.
  useEffect(() => {
    if (!areaHeight) return;
    snaps.current = { medium: mediumHeight, full: fullHeight };
    if (!isClosing.current) snapTo(isExpanded ? "full" : "medium");
    // Only re-run when the available area changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaHeight]);

  // Typing needs room: expand fully while the keyboard is open.
  useEffect(() => {
    const event = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const subscription = Keyboard.addListener(event, () => snapTo("full"));
    return () => subscription.remove();
  }, [snapTo]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      dismiss();
      return true;
    });
    return () => subscription.remove();
  }, [dismiss]);

  // The responder is created once; reach the latest callbacks through refs.
  const dismissRef = useRef(dismiss);
  const snapToRef = useRef(snapTo);
  useEffect(() => {
    dismissRef.current = dismiss;
    snapToRef.current = snapTo;
  }, [dismiss, snapTo]);

  const [panResponder] = useState(() =>
    PanResponder.create({
      // Claim vertical drags on the handle area; taps fall through.
      onMoveShouldSetPanResponder: (_event, gesture) =>
        Math.abs(gesture.dy) > 4 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderGrant: () => {
        height.stopAnimation();
        dragStartHeight.current = currentHeight.current;
      },
      onPanResponderMove: (_event, gesture) => {
        const next = dragStartHeight.current - gesture.dy;
        height.setValue(Math.max(0, Math.min(next, snaps.current.full)));
      },
      onPanResponderRelease: (_event, gesture) => {
        const { medium, full } = snaps.current;
        const released = currentHeight.current;
        if (
          released < medium - DISMISS_DISTANCE ||
          (gesture.vy > DISMISS_VELOCITY && released < medium)
        ) {
          dismissRef.current();
          return;
        }
        const towardsFull =
          gesture.vy < -0.5 || (gesture.vy <= 0.5 && released > (medium + full) / 2);
        snapToRef.current(towardsFull ? "full" : "medium");
      },
    }),
  );

  const backdropOpacity = height.interpolate({
    inputRange: [
      mediumHeight + (fullHeight - mediumHeight) * DIM_START,
      Math.max(fullHeight, mediumHeight + 1),
    ],
    outputRange: [0, DIM_OPACITY],
    extrapolate: "clamp",
  });

  const toggleWheel = (wheel: WheelLocation) =>
    setWheels((current) =>
      current.includes(wheel)
        ? current.filter((item) => item !== wheel)
        : [...current, wheel],
    );

  return (
    <View
      className="absolute inset-0"
      pointerEvents="box-none"
      onLayout={(event: LayoutChangeEvent) =>
        setAreaHeight(event.nativeEvent.layout.height)
      }
    >
      {/* Dims and blocks the screen only once the sheet is near the top */}
      <Animated.View
        className="absolute inset-0 bg-black"
        style={{ opacity: backdropOpacity }}
        pointerEvents={isExpanded ? "auto" : "none"}
      >
        <Pressable
          className="flex-1"
          onPress={dismiss}
          accessibilityRole="button"
          accessibilityLabel="Close report issue"
        />
      </Animated.View>

      <Animated.View
        className="absolute bottom-0 left-0 right-0 overflow-hidden rounded-t-[20px] bg-white"
        style={{
          height,
          shadowColor: "#0F172A",
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.12,
          shadowRadius: 16,
          elevation: 16,
        }}
        accessibilityViewIsModal={isExpanded}
      >
        <View
          {...panResponder.panHandlers}
          className="px-5 pb-3 pt-3"
          accessibilityHint="Drag to resize, or drag down to close"
        >
          <View className="mb-3 h-1 w-9 self-center rounded-full bg-slate-300" />
          <Text className="text-[19px] font-bold text-brand-text">
            Report Issue
          </Text>
          <Text className="mt-0.5 text-[13px] text-brand-text-secondary">
            Why couldn&apos;t this inspection be completed?
          </Text>
        </View>

        <KeyboardAwareScrollView
          className="flex-1"
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }}
        >
          <FieldLabel>Reason</FieldLabel>
          <Pressable
            className="h-[52px] flex-row items-center justify-between rounded-[10px] bg-white px-3.5"
            style={{
              borderWidth: isReasonOpen ? 2 : 1,
              borderColor: isReasonOpen ? ACCENT : "#D3D8DF",
            }}
            onPress={() => setIsReasonOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityLabel={`Reason, ${reason ?? "Select a reason"}`}
            accessibilityState={{ expanded: isReasonOpen }}
          >
            <Text
              className={`flex-1 text-[15px] ${reason ? "font-semibold text-brand-text" : "text-brand-text-secondary"}`}
              numberOfLines={1}
            >
              {reason ?? "Select a reason"}
            </Text>
            <Ionicons
              name={isReasonOpen ? "chevron-up" : "chevron-down"}
              size={20}
              color="#3D4452"
            />
          </Pressable>
          {isReasonOpen ? (
            <View
              className="mt-1.5 rounded-[10px] border border-brand-border bg-white py-1.5 shadow-md"
              accessibilityRole="list"
            >
              {FAILURE_REASONS.map((option) => {
                const selected = reason === option;
                return (
                  <Pressable
                    key={option}
                    className={`min-h-12 flex-row items-center justify-between px-4 active:bg-slate-100 ${
                      selected ? "bg-sky-50" : ""
                    }`}
                    onPress={() => {
                      setReason(option);
                      setIsReasonOpen(false);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={option}
                  >
                    <Text className="flex-1 text-[15px] text-brand-text">
                      {option}
                    </Text>
                    {selected ? (
                      <Ionicons name="checkmark" size={18} color={ACCENT} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <View className="mt-4">
            <FieldLabel>Affected wheels</FieldLabel>
            <View className="flex-row flex-wrap" style={{ margin: -5 }}>
              {WHEEL_OPTIONS.map((wheel) => {
                const checked = wheels.includes(wheel.id);
                return (
                  <View key={wheel.id} style={{ width: "50%", padding: 5 }}>
                    <Pressable
                      className="min-h-[52px] flex-row items-center gap-3 rounded-[10px] border border-brand-border bg-white px-3.5 active:opacity-70"
                      onPress={() => toggleWheel(wheel.id)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      accessibilityLabel={wheel.name}
                    >
                      <Checkbox checked={checked} />
                      <Text className="flex-1 text-[15px] font-medium text-brand-text">
                        {wheel.name}
                      </Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>

          <View className="mt-4">
            <FieldLabel>Notes</FieldLabel>
            <LabeledInput
              placeholder="Add notes (optional)"
              value={notes}
              onChangeText={setNotes}
              multiline
              textAlignVertical="top"
              style={{ minHeight: 64 }}
              accessibilityLabel="Issue notes"
            />
          </View>
        </KeyboardAwareScrollView>

        <View
          className="flex-row gap-3 border-t border-brand-border bg-white px-5 pt-3"
          style={{ paddingBottom: Math.max(insets.bottom, 12) + 4 }}
        >
          <Pressable
            className="h-12 flex-1 items-center justify-center rounded-[10px] border border-[#D3D8DF] bg-white active:opacity-70"
            onPress={dismiss}
            accessibilityRole="button"
            accessibilityLabel="Cancel report issue"
          >
            <Text className="text-[15px] font-semibold text-brand-text">
              Cancel
            </Text>
          </Pressable>
          <Pressable
            className="h-12 flex-1 items-center justify-center rounded-[10px] bg-brand-primary active:opacity-80"
            onPress={() => onSubmit({ reason, wheels, notes: notes.trim() })}
            accessibilityRole="button"
            accessibilityLabel="Submit issue report"
          >
            <Text className="text-[15px] font-semibold text-white">Submit</Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}
