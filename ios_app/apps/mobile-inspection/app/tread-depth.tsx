import { useCallback, useEffect, useRef, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  convertMmToThirtySeconds,
  getTreadOrientation,
  type TreadPosition,
} from "@brakewise/shared";

import type { WheelLocation } from "../db/types";
import { getWheelMetadataForSession, upsertWheelMetadata } from "../db/queries";
import { getLayoutSize } from "../constants/layout";
import { WHEEL_ABBREVIATIONS, WHEEL_LABELS } from "../constants/wheels";
import { brakeWiseBoardService } from "../services/brakeWiseBoard";
import { treadToolService } from "../services/treadTool";
import { PickerField } from "../components/PickerField";
import { TreadDepthSheet } from "../components/TreadDepthSheet";
import { TreadTopView } from "../components/TreadTopView";
import {
  loadInstalledTires,
  updateInstalledTires,
  withInstalledTreadDepths,
} from "../utils/installedTires";
import {
  TREAD_DEPTH_SCALE,
  formatTreadDepth,
  type TreadDepthsMm,
} from "../utils/treadDepth";

const POSITION_LABELS: Record<TreadPosition, string> = {
  outer: "Outer",
  center: "Center",
  inner: "Inner",
};

const POSITION_ORDER: TreadPosition[] = ["outer", "center", "inner"];

const INVALID_READING_NOTICE =
  "The tool reported an invalid reading. Reposition it and press again.";
const MISSED_READING_NOTICE =
  "The tool's reading did not arrive. Press its button again.";
const PASSENGER_POSITION_ORDER: TreadPosition[] = ["inner", "center", "outer"];

/**
 * The first groove to the right of `position` with no depth yet, going left
 * to right in the fields' on-screen `order` and wrapping around.
 */
function nextEmptyPosition(
  position: TreadPosition,
  depthsMm: TreadDepthsMm,
  order: TreadPosition[],
): TreadPosition | undefined {
  const start = order.indexOf(position);
  return [1, 2]
    .map((step) => order[(start + step) % order.length])
    .find((candidate) => depthsMm[candidate] == null);
}

/** A depth for the tire graphic, which colors grooves by 32nds. */
/** How far back the live-depth rate is counted, and how often it is shown. */
const LIVE_DEPTH_WINDOW_MS = 2_000;
const LIVE_DEPTH_REFRESH_MS = 250;

interface LiveDepthReadout {
  depthMm: number;
  /** Live readings per second over the last LIVE_DEPTH_WINDOW_MS. */
  perSecond: number;
}

function toThirtySeconds(mm: number | null): number | null {
  return mm != null ? convertMmToThirtySeconds(mm) : null;
}

function isWheelLocation(value: string | undefined): value is WheelLocation {
  return Boolean(value && value in WHEEL_LABELS);
}

function OrientationLabel({
  arrow,
  title,
  detail,
  align,
}: {
  arrow: string;
  title: string;
  detail: string;
  align: "left" | "right";
}) {
  // Informational only: small, gray, and not a touch target.
  return (
    <View
      className={`absolute top-4 z-10 ${align === "left" ? "left-4 items-start" : "right-4 items-end"}`}
      pointerEvents="none"
      accessible
      accessibilityLabel={`${title} ${detail}, ${align} side of tire`}
    >
      <Text className="text-xs text-brand-text-tertiary">{arrow}</Text>
      <Text className="text-[10px] font-bold uppercase tracking-widest text-brand-text-tertiary">
        {title}
      </Text>
      <Text className="text-[9px] font-bold uppercase tracking-widest text-brand-text-tertiary">
        {detail}
      </Text>
    </View>
  );
}

export default function TreadDepthScreen() {
  const { sessionId, wheelLocation, tireSet } = useLocalSearchParams<{
    sessionId: string;
    wheelLocation: string;
    /**
     * "installed": the new tire put on this wheel (Installed Tires proof of
     * concept, Phase 43), kept apart from the inspection's own readings.
     */
    tireSet?: string;
  }>();
  const isInstalledTire = tireSet === "installed";
  const title = isInstalledTire ? "Installed Tread Depth" : "Tread Depth";
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const compact = windowHeight < 720;
  const isLargeLayout = getLayoutSize(windowHeight) === "large";

  const validWheelLocation = isWheelLocation(wheelLocation)
    ? wheelLocation
    : null;
  const wheel = validWheelLocation
    ? {
        abbreviation: WHEEL_ABBREVIATIONS[validWheelLocation],
        name: WHEEL_LABELS[validWheelLocation],
      }
    : null;
  const passengerSide = validWheelLocation?.startsWith("passenger_") ?? false;
  // Fields line up under their grooves, so passenger wheels read inner→outer.
  const visiblePositionOrder = passengerSide
    ? PASSENGER_POSITION_ORDER
    : POSITION_ORDER;
  const { left: leftOrientation, right: rightOrientation } =
    getTreadOrientation(passengerSide);

  // Depths saved for this wheel, in mm as stored. Loaded once per visit.
  const [depthsMm, setDepthsMm] = useState<TreadDepthsMm>(() => {
    if (isInstalledTire) {
      return sessionId && validWheelLocation
        ? loadInstalledTires(sessionId).treadMm[validWheelLocation]
        : { outer: null, center: null, inner: null };
    }
    const saved = sessionId
      ? getWheelMetadataForSession(sessionId).find(
          (item) => item.wheelLocation === validWheelLocation,
        )
      : undefined;
    return {
      outer: saved?.outerTreadMm ?? null,
      center: saved?.centerTreadMm ?? null,
      inner: saved?.innerTreadMm ?? null,
    };
  });
  // The groove highlighted on the tire. Tool readings fill this one.
  const [selected, setSelected] = useState<TreadPosition | null>(null);
  // The groove whose depth picker is open.
  const [pickerPosition, setPickerPosition] = useState<TreadPosition | null>(
    null,
  );
  const [toolConnected, setToolConnected] = useState(false);
  const [toolNotice, setToolNotice] = useState<string | null>(null);
  // BrakeWise Plus: the probe's depth streamed over MIDI, so a tech can see
  // the reading follow the probe (and that MIDI works) before pressing.
  const [liveDepth, setLiveDepth] = useState<LiveDepthReadout | null>(null);
  const liveDepthRef = useRef<{ depthMm: number; times: number[] } | null>(
    null,
  );

  // Saves the grooves given; the others (undefined) stay as saved.
  const saveDepths = useCallback(
    (depths: Partial<TreadDepthsMm>) => {
      if (!sessionId || !validWheelLocation) return;
      if (isInstalledTire) {
        updateInstalledTires(sessionId, (saved) =>
          withInstalledTreadDepths(saved, validWheelLocation, depths),
        );
        return;
      }
      upsertWheelMetadata({
        sessionId,
        wheelLocation: validWheelLocation,
        outerTreadMm: depths.outer,
        centerTreadMm: depths.center,
        innerTreadMm: depths.inner,
      });
    },
    [isInstalledTire, sessionId, validWheelLocation],
  );

  const handlePicked = (depths: Partial<TreadDepthsMm>) => {
    setDepthsMm((current) => ({ ...current, ...depths }));
    setToolNotice(null);
    saveDepths(depths);
  };

  const openPicker = (position: TreadPosition) => {
    setSelected(position);
    setPickerPosition(position);
  };

  // With a tread tool or BrakeWise Plus plugged in (on open or later), start
  // on Outer so the tool is ready right away. Keep a groove the tech already
  // tapped.
  useEffect(() => {
    let active = true;
    Promise.all([
      treadToolService.canMeasureTreads(),
      brakeWiseBoardService.isConnected(),
    ])
      .then(([treadTool, board]) => {
        if (!active) return;
        const boardMessage = brakeWiseBoardService.unreachableMessage();
        if (boardMessage) setToolNotice(boardMessage);
        if (!treadTool && !board) return;
        setToolConnected(true);
        setSelected((current) => current ?? "outer");
      })
      .catch((error: unknown) => {
        console.warn("Tread tool detection failed", error);
      });
    return () => {
      active = false;
    };
  }, []);

  // A tool reading fills the selected groove, then the selection moves on
  // (Outer → Center → Inner). With nothing selected (e.g. the tool was not
  // detected when the screen opened), it fills the first empty groove.
  // Fields stay editable by hand the whole time; a reading closes the picker.
  const applyToolReading = (depthMm: number) => {
    setToolConnected(true);
    setToolNotice(null);
    const position =
      selected ??
      POSITION_ORDER.find((candidate) => depthsMm[candidate] == null);
    if (!position) return;
    setPickerPosition(null);
    setDepthsMm((current) => ({ ...current, [position]: depthMm }));
    saveDepths({ [position]: depthMm });
    const next = POSITION_ORDER[POSITION_ORDER.indexOf(position) + 1];
    setSelected(next ?? null);
  };

  const showInvalidReading = () => {
    setToolConnected(true);
    setToolNotice(INVALID_READING_NOTICE);
  };

  // BrakeWise Plus: a button press records the depth the tool sampled at the
  // press. Read through a ref so the subscription below stays open across
  // renders (reopening it would reconnect to the tool).
  const handleBoardPressRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    handleBoardPressRef.current = () => {
      brakeWiseBoardService
        .recordDepth()
        .then((reading) =>
          reading.valid
            ? applyToolReading(reading.depthMm)
            : showInvalidReading(),
        )
        .catch((error: unknown) => {
          console.warn("BrakeWise Plus depth reading failed", error);
          setToolNotice(MISSED_READING_NOTICE);
        });
    };
  });

  useEffect(() => {
    if (!sessionId || !validWheelLocation) return undefined;

    return brakeWiseBoardService.subscribe((event) => {
      if (event.type === "connected") {
        setToolConnected(true);
        setToolNotice(null);
        setSelected((current) => current ?? "outer");
      } else if (event.type === "disconnected") {
        setToolConnected(false);
      } else {
        handleBoardPressRef.current();
      }
    });
  }, [sessionId, validWheelLocation]);

  // Live depth: collected as it arrives (20 per second), shown 4 times a second.
  useEffect(() => {
    if (!sessionId || !validWheelLocation) return undefined;

    const refresh = () => {
      const current = liveDepthRef.current;
      if (!current) return;
      const now = Date.now();
      current.times = current.times.filter(
        (time) => now - time < LIVE_DEPTH_WINDOW_MS,
      );
      setLiveDepth({
        depthMm: current.depthMm,
        perSecond: Math.round(
          (current.times.length * 1000) / LIVE_DEPTH_WINDOW_MS,
        ),
      });
    };
    // Started by the first live reading, so tools without the stream cost nothing.
    let timer: ReturnType<typeof setInterval> | null = null;
    const unsubscribe = treadToolService.subscribe((event) => {
      if (event.type !== "liveDepth") return;
      const current = liveDepthRef.current;
      const times = current ? current.times : [];
      times.push(event.receivedAt);
      liveDepthRef.current = { depthMm: event.depthMm, times };
      timer ??= setInterval(refresh, LIVE_DEPTH_REFRESH_MS);
    });
    return () => {
      unsubscribe();
      if (timer) clearInterval(timer);
    };
  }, [sessionId, validWheelLocation]);

  // The MIDI tread tool sends its readings itself.
  useEffect(() => {
    if (!sessionId || !validWheelLocation) return undefined;

    return treadToolService.subscribe((event) => {
      if (event.type === "toolConnected") {
        setToolConnected(true);
        setSelected((current) => current ?? "outer");
        return;
      }
      if (event.type === "toolDisconnected") {
        setToolConnected(false);
        return;
      }
      if (event.type === "invalidMeasurement") {
        showInvalidReading();
        return;
      }
      if (event.type === "measurement") applyToolReading(event.depthMm);
    });
    // applyToolReading reads depthsMm, saveDepths and selected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depthsMm, saveDepths, selected, sessionId, validWheelLocation]);

  if (!sessionId || !wheel) {
    return (
      <View className="flex-1 items-center justify-center bg-brand-bg px-6">
        <Stack.Screen options={{ title }} />
        <Text className="mb-2 text-xl font-bold text-status-failed">
          Tread measurement unavailable
        </Text>
        <Text className="text-center text-sm text-brand-text-secondary">
          The session or wheel information is missing.
        </Text>
      </View>
    );
  }

  const selectedLabel = selected ? POSITION_LABELS[selected] : null;
  const nextPickerPosition = pickerPosition
    ? nextEmptyPosition(pickerPosition, depthsMm, visiblePositionOrder)
    : undefined;

  return (
    <View className="flex-1 bg-brand-bg">
      <Stack.Screen options={{ title }} />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) }}
        showsVerticalScrollIndicator={false}
      >
        <View
          className={`w-full max-w-[480px] self-center px-3 ${compact ? "pt-4" : "pt-6"}`}
        >
          <View className="mb-4 flex-row items-start justify-between px-1">
            <View className="mr-4 flex-1">
              <Text className="text-xl font-bold text-brand-text">
                {isInstalledTire ? `${wheel.name}: new tire` : wheel.name}
              </Text>
              <Text className="mt-1 text-sm text-brand-text-secondary">
                {toolConnected
                  ? selectedLabel
                    ? `Insert the tool into the ${selectedLabel} groove and press its button, or pick a value.`
                    : "Tap a field to measure that groove again."
                  : `Tap a field to highlight its groove, then pick the depth in ${TREAD_DEPTH_SCALE.unitName}.`}
              </Text>
            </View>
            <View
              className="rounded-full border border-brand-primary/25 bg-sky-50 px-[9px] py-[6px]"
              accessible
              accessibilityLabel={`${wheel.abbreviation}, ${wheel.name}`}
            >
              <Text className="text-[11px] font-extrabold text-sky-700">
                {wheel.abbreviation}
              </Text>
            </View>
          </View>

          <View
            className={`relative mb-4 items-center justify-end overflow-hidden rounded-2xl border border-brand-border bg-white shadow-sm ${compact ? "h-[280px]" : "h-[326px]"}`}
          >
            <OrientationLabel align="left" {...leftOrientation} />
            <OrientationLabel align="right" {...rightOrientation} />
            <View style={styles.tireShadow}>
              <TreadTopView
                readings={{
                  outer: toThirtySeconds(depthsMm.outer),
                  center: toThirtySeconds(depthsMm.center),
                  inner: toThirtySeconds(depthsMm.inner),
                }}
                highlightedPosition={selected ?? undefined}
                passengerSide={passengerSide}
                width={compact ? 148 : 176}
                height={compact ? 222 : 264}
              />
            </View>
          </View>

          <View
            className="flex-row gap-3"
            accessibilityLabel="Tread depth measurements"
          >
            {visiblePositionOrder.map((position) => (
              <PickerField
                key={position}
                className="flex-1"
                isLargeLayout={isLargeLayout}
                label={POSITION_LABELS[position]}
                placeholder={`— ${TREAD_DEPTH_SCALE.unitSuffix}`}
                accessibilityLabel={`${POSITION_LABELS[position]} tread depth in ${TREAD_DEPTH_SCALE.spokenUnit}`}
                value={formatTreadDepth(depthsMm[position])}
                onPress={() => openPicker(position)}
              />
            ))}
          </View>

          {liveDepth ? (
            <View
              className="mt-4 rounded-xl border border-brand-border bg-white px-4 py-3"
              accessible
              accessibilityLabel={
                liveDepth.perSecond > 0
                  ? `Live tool reading ${liveDepth.depthMm.toFixed(2)} millimeters`
                  : "Live tool reading stopped"
              }
            >
              <Text className="text-xs font-semibold uppercase text-brand-text-secondary">
                Live tool reading (MIDI)
              </Text>
              <Text className="mt-1 text-2xl font-bold text-brand-text">
                {`${liveDepth.depthMm.toFixed(2)} mm · ${formatTreadDepth(liveDepth.depthMm)}`}
              </Text>
              <Text
                className={`mt-1 text-xs ${liveDepth.perSecond > 0 ? "text-brand-text-secondary" : "font-semibold text-red-700"}`}
              >
                {liveDepth.perSecond > 0
                  ? `${liveDepth.perSecond} readings per second`
                  : "No readings in the last 2 seconds"}
              </Text>
            </View>
          ) : null}

          {toolNotice ? (
            <View
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3"
              accessibilityRole="alert"
            >
              <Text className="text-center text-sm font-semibold text-red-700">
                {toolNotice}
              </Text>
            </View>
          ) : null}
        </View>
      </ScrollView>

      {pickerPosition ? (
        <TreadDepthSheet
          positionLabel={POSITION_LABELS[pickerPosition]}
          depthMm={depthsMm[pickerPosition]}
          onChange={(mm) => handlePicked({ [pickerPosition]: mm })}
          onApplyToAll={(mm) =>
            handlePicked({ outer: mm, center: mm, inner: mm })
          }
          onNext={
            nextPickerPosition
              ? () => openPicker(nextPickerPosition)
              : undefined
          }
          onDone={() => {
            // Unmount the sheet's modal so it doesn't cover the screen below.
            setPickerPosition(null);
            router.back();
          }}
          onClose={() => setPickerPosition(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tireShadow: {
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 15 },
    shadowOpacity: 0.21,
    shadowRadius: 11,
    elevation: 8,
  },
});
