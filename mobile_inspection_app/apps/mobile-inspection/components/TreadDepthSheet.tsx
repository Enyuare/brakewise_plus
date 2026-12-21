import { useEffect, useRef, useState } from "react";
import { Animated, Modal, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TREAD_DEPTH_SCALE, treadMmToScaleValue } from "../utils/treadDepth";
import { WheelPicker } from "./WheelPicker";

/** First wheel row: the groove has no depth yet. */
const NOT_MEASURED_ROW = 0;
const ROW_LABELS = ["—", ...TREAD_DEPTH_SCALE.values.map(String)];

const SHEET_SLIDE_DISTANCE = 420;
const BACKDROP_OPACITY = 0.4;

function rowForDepth(depthMm: number | null): number {
  return depthMm == null
    ? NOT_MEASURED_ROW
    : TREAD_DEPTH_SCALE.values.indexOf(treadMmToScaleValue(depthMm)) + 1;
}

function depthForRow(row: number): number | null {
  return row === NOT_MEASURED_ROW
    ? null
    : TREAD_DEPTH_SCALE.toMm(TREAD_DEPTH_SCALE.values[row - 1]);
}

function describeRow(row: number): string {
  return row === NOT_MEASURED_ROW
    ? "Not measured"
    : `${ROW_LABELS[row]} ${TREAD_DEPTH_SCALE.spokenUnit}`;
}

/** The wheel for one groove: the row it opened on and the row now centered. */
function startWheel(positionLabel: string, depthMm: number | null) {
  const row = rowForDepth(depthMm);
  return { positionLabel, initialRow: row, centeredRow: row };
}

function SheetButton({
  label,
  onPress,
  primary = false,
  disabled = false,
}: {
  label: string;
  onPress(): void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      className={`h-12 flex-1 items-center justify-center rounded-[10px] ${
        primary
          ? "bg-brand-primary active:opacity-80"
          : "border border-[#D3D8DF] bg-white active:opacity-70"
      } ${disabled ? "opacity-40" : ""}`}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
    >
      <Text
        className={`text-[15px] font-semibold ${primary ? "text-white" : "text-brand-text"}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Bottom sheet with one wheel for picking a groove's tread depth. A depth is
 * saved (`onChange`) as soon as the wheel comes to rest. Next moves the sheet
 * to another groove (`positionLabel` and `depthMm` change). Done, and Apply To
 * All after giving every groove the picked depth, close it and then call
 * `onDone`. The backdrop and Android back only close it (`onClose`).
 * Mount it only while open: it starts from `depthMm` each time.
 */
export function TreadDepthSheet({
  positionLabel,
  depthMm,
  onChange,
  onApplyToAll,
  onNext,
  onDone,
  onClose,
}: {
  /** The groove, e.g. "Outer". */
  positionLabel: string;
  depthMm: number | null;
  onChange(depthMm: number | null): void;
  onApplyToAll(depthMm: number): void;
  /** Moves to the next empty groove; leave out when none is empty. */
  onNext?(): void;
  /** Done or Apply To All was tapped; called once the sheet has slid away. */
  onDone(): void;
  /** Closed by the backdrop or Android back. */
  onClose(): void;
}) {
  const insets = useSafeAreaInsets();
  const [wheel, setWheel] = useState(() => startWheel(positionLabel, depthMm));
  if (wheel.positionLabel !== positionLabel) {
    // Next moved the sheet to another groove: start from that groove's depth.
    setWheel(startWheel(positionLabel, depthMm));
  }
  const isClosing = useRef(false);
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: 220,
      useNativeDriver: true,
    }).start();
    // Closed from outside (a tool reading) mid-animation: stop it, so its
    // finish doesn't call onClose and close the next picker opened.
    return () => progress.stopAnimation();
  }, [progress]);

  const setCenteredRow = (row: number) =>
    setWheel((current) =>
      current.centeredRow === row ? current : { ...current, centeredRow: row },
    );

  // The depth a row stands for. On the saved depth's own row that is the saved
  // depth itself, so a tool reading's finer mm value is kept (and copied by
  // Apply To All) unless another row is picked.
  const depthAtRow = (row: number) =>
    row === rowForDepth(depthMm) ? depthMm : depthForRow(row);

  const save = (row: number) => {
    setCenteredRow(row);
    const depth = depthAtRow(row);
    if (depth !== depthMm) onChange(depth);
  };

  const dismiss = (whenClosed: () => void) => {
    isClosing.current = true;
    Animated.timing(progress, {
      toValue: 0,
      duration: 180,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) whenClosed();
    });
  };

  // A wheel still spinning keeps the row it was on.
  const saveAndDismiss = (whenClosed: () => void) => {
    if (isClosing.current) return;
    save(wheel.centeredRow);
    dismiss(whenClosed);
  };
  const close = () => saveAndDismiss(onClose);
  const done = () => saveAndDismiss(onDone);

  const next = () => {
    if (isClosing.current || !onNext) return;
    save(wheel.centeredRow);
    onNext();
  };

  const applyToAll = () => {
    const depth = depthAtRow(wheel.centeredRow);
    if (isClosing.current || depth == null) return;
    onApplyToAll(depth);
    dismiss(onDone);
  };

  return (
    <Modal transparent visible statusBarTranslucent onRequestClose={close}>
      <View className="flex-1 justify-end">
        <Animated.View
          className="absolute inset-0 bg-black"
          style={{
            opacity: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [0, BACKDROP_OPACITY],
            }),
          }}
        >
          <Pressable
            className="flex-1"
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel="Close tread depth picker"
          />
        </Animated.View>

        <Animated.View
          className="w-full max-w-[480px] self-center rounded-t-[20px] bg-brand-card px-5 pt-4"
          style={{
            paddingBottom: Math.max(insets.bottom, 12) + 4,
            transform: [
              {
                translateY: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [SHEET_SLIDE_DISTANCE, 0],
                }),
              },
            ],
          }}
          accessibilityViewIsModal
        >
          <Text
            className="mb-2 text-[19px] font-bold text-brand-text"
            accessibilityRole="header"
          >
            {positionLabel} tread
          </Text>

          <View className="flex-row items-center justify-center pb-3">
            <WheelPicker
              // A new wheel for each groove Next moves to.
              key={wheel.positionLabel}
              labels={ROW_LABELS}
              initialIndex={wheel.initialRow}
              onIndexChanging={setCenteredRow}
              onIndexSelected={save}
              accessibilityLabel={`${positionLabel} tread depth`}
              describeRow={describeRow}
              testID="tread-depth-wheel"
            />
            <Text className="ml-1 text-2xl font-bold text-brand-text">
              {TREAD_DEPTH_SCALE.unitSuffix}
            </Text>
          </View>

          <View className="flex-row gap-3">
            <SheetButton
              label="Apply To All"
              onPress={applyToAll}
              disabled={wheel.centeredRow === NOT_MEASURED_ROW}
            />
            {onNext ? <SheetButton label="Next" onPress={next} /> : null}
            <SheetButton label="Done" onPress={done} primary />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}
